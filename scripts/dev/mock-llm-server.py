#!/usr/bin/env python3
"""Servidor HTTP compatível com a API da OpenAI que devolve structured output
SINTÉTICO, derivado do próprio JSON Schema que veio no request.

Para que serve: rodar a cadeia assíncrona de geração de personas na ministack
(ver `.specs/features/personas-orquestracao-ministack/`) **offline e de graça**.
As 3 lambdas usam o `llm_provider` de produção, que instancia um client OpenAI
de verdade; apontando `OPENAI_BASE_URL` para cá, as chamadas param neste
processo em vez de sair para a internet. Nenhuma linha de produção muda — é só
configuração, do mesmo jeito que o `--mock-llm` do
`test-persona-orchestration-e2e.py` (que faz o equivalente por monkeypatch, mas
só serve para o simulador em processo único).

O conteúdo gerado NÃO tenta ser realista: o objetivo é exercitar o pipeline
(fan-out, Redis, callback, persistência), não avaliar qualidade de persona.

Uso:
    python3 scripts/dev/mock-llm-server.py --port 8099
    # e provisione as lambdas com:
    #   OPENAI_BASE_URL=http://host.docker.internal:8099/v1 OPENAI_API_KEY=sk-mock \\
    #   node scripts/dev/provision-orchestration-local.mjs --skip-deps
"""
from __future__ import annotations

import argparse
import itertools
import json
import logging
import re
from http.server import BaseHTTPRequestHandler, HTTPServer

logger = logging.getLogger("mock-llm")

_MAX_PROFUNDIDADE = 12

# O prompt do lote de perfis diz quantas personas quer ("**QUANTIDADE DE PERSONAS A GERAR:** 5",
# `gerador_personas.py`). Sem ler isso, o mock devolveria 1 item por array (o `minItems`) e o
# `gerar_perfis_basicos` falharia de verdade com PersonaCountError — "obtidas 4 de 5 após 3
# tentativas" —, que é o comportamento CORRETO do sistema diante de uma LLM que não obedece.
# Ou seja: o mock precisa obedecer ao prompt como uma LLM obedeceria.
_RE_QUANTIDADE = re.compile(r"QUANTIDADE DE PERSONAS A GERAR:?\**\s*(\d+)", re.IGNORECASE)


def _quantidade_pedida(messages: list) -> int | None:
    for mensagem in reversed(messages or []):
        conteudo = mensagem.get("content")
        if not isinstance(conteudo, str):
            continue
        achado = _RE_QUANTIDADE.search(conteudo)
        if achado:
            return int(achado.group(1))
    return None


def _do_schema(schema: dict, defs: dict, profundidade: int = 0, n_raiz: int | None = None):
    """Constrói um valor que satisfaz `schema`.

    Cobre o subconjunto que o `_strict_response_format` da CamadaPsicografica
    produz a partir de modelos Pydantic v2: object/array/string/integer/number/
    boolean, `$ref` para `$defs`, `enum`, `anyOf` e `minItems`.
    """
    if profundidade > _MAX_PROFUNDIDADE:
        return None

    if "$ref" in schema:
        nome = schema["$ref"].rsplit("/", 1)[-1]
        return _do_schema(defs.get(nome, {}), defs, profundidade + 1, n_raiz)

    if "enum" in schema and schema["enum"]:
        return schema["enum"][0]

    if "anyOf" in schema:
        # Campo Optional: o primeiro ramo não-nulo, para exercitar o caminho "com valor".
        for ramo in schema["anyOf"]:
            if ramo.get("type") != "null":
                return _do_schema(ramo, defs, profundidade + 1, n_raiz)
        return None

    tipo = schema.get("type")

    if tipo == "object":
        props = schema.get("properties", {})
        # `strict: true` exige TODAS as propriedades presentes — gerar só as `required`
        # produziria uma resposta que o SDK recusa, e o erro apareceria longe daqui.
        return {
            nome: _do_schema(sub, defs, profundidade + 1, n_raiz)
            for nome, sub in props.items()
        }

    if tipo == "array":
        minimo = max(int(schema.get("minItems", 1) or 1), 1)
        # Só a lista de topo (a de personas) recebe a quantidade pedida no prompt; listas
        # aninhadas (dores, ganhos, tags…) continuam no mínimo do schema.
        if n_raiz is not None and profundidade <= 1:
            minimo = max(minimo, n_raiz)
        item = schema.get("items", {"type": "string"})
        return [_do_schema(item, defs, profundidade + 1, None) for _ in range(minimo)]

    if tipo == "integer":
        return int(schema.get("minimum", 1) or 1)
    if tipo == "number":
        return float(schema.get("minimum", 1) or 1)
    if tipo == "boolean":
        return True
    if tipo == "null":
        return None

    return "mock"


def gerar_resposta(response_format: dict, messages: list | None = None) -> str:
    schema_wrapper = (response_format or {}).get("json_schema", {})
    schema = schema_wrapper.get("schema", {})
    defs = schema.get("$defs", {}) or schema.get("definitions", {}) or {}
    return json.dumps(_do_schema(schema, defs, 0, _quantidade_pedida(messages)), ensure_ascii=False)


# Injeção de falha (--falhar-a-cada N): faz a Nª, 2Nª... chamada de ETAPA responder 500,
# para exercitar o caminho de falha do fan-out sem depender de derrubar o servidor no
# instante certo. A chamada de LOTE (a que traz `quantidade_pedida`) nunca é sacrificada:
# sem ela não existe persona nenhuma e o job falha inteiro, que é outro cenário.
#
# `--falhar-a-cada N` produz falha TRANSITÓRIA: o cliente de LLM tenta de novo e a persona
# ainda conclui (medido em 27/08: 10 injeções de 500 e 4 de 4 personas concluídas). Daí a
# segunda flag: `--falhar-a-partir-de N` torna a falha PERSISTENTE — da Nª chamada de etapa
# em diante, ninguém mais é atendido.
# Com o fan-out concorrente, quem já passou conclui inteiro e quem não passou fica DEGRADADO.
#
# ⚠️ MEDIDO em 27/08: nenhuma das duas produz `status=falha`. Com --falhar-a-partir-de 8, 234
# respostas 500 e 8 atendidas ainda deram 4 de 4 personas `concluido`, SSE dizendo "4 personas
# geradas com sucesso!" e `falhas: 0` — só o tamanho do `dados` no banco denuncia. O critério
# "o job termina mesmo assim e reporta a contagem de falhas" NÃO se exercita por aqui; o
# gatilho realista dele é timeout da Lambda.
_FALHAR_A_CADA = 0
_FALHAR_A_PARTIR_DE = 0
_CHAMADAS_DE_ETAPA = itertools.count(1)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # silencia o log padrão, ruidoso demais
        logger.debug(fmt, *args)

    def _responder(self, status: int, payload: dict) -> None:
        corpo = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def do_POST(self) -> None:  # noqa: N802 — assinatura da stdlib
        tamanho = int(self.headers.get("Content-Length", 0))
        try:
            corpo = json.loads(self.rfile.read(tamanho) or b"{}")
        except json.JSONDecodeError:
            self._responder(400, {"error": {"message": "body não é JSON"}})
            return

        if not self.path.endswith("/chat/completions"):
            self._responder(404, {"error": {"message": f"rota não mockada: {self.path}"}})
            return

        quantidade = _quantidade_pedida(corpo.get("messages"))
        if (_FALHAR_A_CADA or _FALHAR_A_PARTIR_DE) and quantidade is None:
            n = next(_CHAMADAS_DE_ETAPA)
            if (_FALHAR_A_PARTIR_DE and n >= _FALHAR_A_PARTIR_DE) or (
                _FALHAR_A_CADA and n % _FALHAR_A_CADA == 0
            ):
                logger.info("chat/completions etapa #%d -> 500 INJETADO", n)
                self._responder(500, {"error": {"message": "falha injetada pelo mock"}})
                return
        conteudo = gerar_resposta(corpo.get("response_format") or {}, corpo.get("messages"))
        logger.info("chat/completions model=%s quantidade_pedida=%s -> %d bytes sintéticos",
                    corpo.get("model"), quantidade, len(conteudo))
        self._responder(200, {
            "id": "chatcmpl-mock",
            "object": "chat.completion",
            "created": 0,
            "model": corpo.get("model", "mock"),
            "choices": [{
                "index": 0,
                "message": {"role": "assistant", "content": conteudo, "refusal": None},
                "logprobs": None,
                "finish_reason": "stop",
            }],
            "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        })


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8099)
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument(
        "--falhar-a-cada",
        type=int,
        default=0,
        metavar="N",
        help="responde 500 na Nª chamada de etapa (0 = nunca). Exercita o caminho de falha "
             "do fan-out; a chamada de lote nunca falha. É falha TRANSITÓRIA: o cliente "
             "de LLM tenta de novo e a persona costuma concluir assim mesmo.",
    )
    parser.add_argument(
        "--falhar-a-partir-de",
        type=int,
        default=0,
        metavar="N",
        help="responde 500 da Nª chamada de etapa EM DIANTE (0 = nunca). Falha PERSISTENTE. "
             "MEDIDO em 27/08: nem assim a persona falha — o `except` de camada_psicografica.py "
             "devolve blocos vazios e ela é persistida DEGRADADA (8,4 KB contra 11,9 KB), com o "
             "SSE reportando `falhas: 0`. Serve para exibir essa degradação, não para produzir "
             "`status=falha`.",
    )
    args = parser.parse_args()

    global _FALHAR_A_CADA, _FALHAR_A_PARTIR_DE
    _FALHAR_A_CADA = args.falhar_a_cada
    _FALHAR_A_PARTIR_DE = args.falhar_a_partir_de

    logging.basicConfig(level=logging.INFO, format="[mock-llm] %(message)s")
    servidor = HTTPServer((args.host, args.port), Handler)
    logger.info("ouvindo em http://%s:%d/v1 (Ctrl+C para parar)", args.host, args.port)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        logger.info("encerrando")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
