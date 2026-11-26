"""
Factory de LLM — espelha get_llm_provider() do api-personas-sinteticas-quali,
mas provider-agnóstico via interface mínima complete(system, user) -> str.

Providers:
  · ollama (default) — endpoint compatível com OpenAI em /v1; local, grátis.
  · groq            — opt-in (precisa CREW_GROQ_API_KEY); OpenAI-compat, rápido.
  · openai          — opt-in (precisa OPENAI_API_KEY).
  · azure           — opt-in (AZURE_OPENAI_*); deployment como modelo.
  · anthropic       — opt-in (ANTHROPIC_API_KEY); SDK oficial.
  · litellm         — opt-in (LITELLM_BASE_URL + LITELLM_API_KEY); gateway OpenAI-compat.
  · stub            — determinístico, offline; usado nos testes.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from contextlib import contextmanager
from typing import Any, Callable, Optional

import config
from llm.usage import (
    UsageEvent,
    UsageIdentity,
    agora_utc,
    event_key_de,
    get_usage_sink,
)

logger = logging.getLogger(__name__)


# ── Paridade com o api-personas-sinteticas-quali ────────────────────────────
# Helpers portados 1:1 de adapters/llm/openai_client.py (async → sync). Roteiam o
# structured output e o tratamento de reasoning models (o1/o3/o4/gpt-5).

def is_reasoning_model(model: str) -> bool:
    """True para reasoning models (o1/o3/o4/gpt-5) que NÃO aceitam temperature e
    exigem max_completion_tokens no lugar de max_tokens."""
    if not model:
        return False
    m = model.lower()
    return m.startswith("o1") or m.startswith("o3") or m.startswith("o4") or m.startswith("gpt-5")


def _is_responses_api_model(model: str) -> bool:
    """True para modelos gpt-5+ que usam a Responses API (client.responses.parse)."""
    m = re.match(r"gpt-(\d+)", (model or "").lower())
    return bool(m and int(m.group(1)) >= 5)


def _normalize_endpoint(endpoint: str) -> str:
    """Endpoint base do Azure (sem o sufixo /openai/…), com barra final."""
    return endpoint.split("/openai/")[0].rstrip("/") + "/"


def _parse_json_response(texto: str) -> dict[str, Any]:
    """Remove fences markdown e parseia JSON (equivalente ao _extract_json do
    deliverable.py; mantido aqui idêntico ao personas para o caminho structured)."""
    texto = (texto or "").strip()
    if texto.startswith("```"):
        partes = texto.split("```")
        if len(partes) > 1:
            texto = partes[1]
            if texto.startswith("json"):
                texto = texto[4:]
            texto = texto.strip()
    return json.loads(texto)


def _json_from_text(text: str) -> dict[str, Any]:
    """Extrai o primeiro objeto JSON de um texto LIVRE (tolera fences ``` e prosa ao
    redor). Usado no caminho de texto do structured (providers que não devolvem parsed
    nativo do SDK: ollama/anthropic/stub e o fallback manual). Mais tolerante que
    _parse_json_response (que só desembrulha fence no início) — preserva a tolerância
    do _extract_json do motor. Tenta o parse fiel primeiro; se falhar, varre chaves
    balanceadas."""
    try:
        return _parse_json_response(text)
    except Exception:
        pass
    s = (text or "").strip()
    start = s.find("{")
    if start == -1:
        raise ValueError("sem JSON na resposta")
    depth = 0
    for i in range(start, len(s)):
        if s[i] == "{":
            depth += 1
        elif s[i] == "}":
            depth -= 1
            if depth == 0:
                return json.loads(s[start : i + 1])
    raise ValueError("JSON não balanceado na resposta")


def _strict_response_format(model_cls) -> Optional[dict[str, Any]]:
    """Monta o response_format json_schema strict garantindo additionalProperties=false.

    Contorna o bug do openai 1.58.1 (não copia additionalProperties ao inlinar $ref).
    Retorna None se a API interna do SDK sumir (aí usa o parse nativo beta)."""
    try:
        from openai.lib._parsing._completions import type_to_response_format_param
    except Exception:
        return None
    rf = type_to_response_format_param(model_cls)

    def _ensure_strict(node: Any) -> None:
        if isinstance(node, dict):
            if node.get("type") == "object" and "properties" in node and "additionalProperties" not in node:
                node["additionalProperties"] = False
            for value in node.values():
                _ensure_strict(value)
        elif isinstance(node, list):
            for value in node:
                _ensure_strict(value)

    _ensure_strict(rf.get("json_schema", {}).get("schema", {}))
    return rf

# qwen3 e afins emitem blocos <think>…</think>; tiramos pra manter o artefato limpo.
_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)


def _strip_think(text: str) -> str:
    return _THINK_RE.sub("", text or "").strip()


# Alguns modelos embrulham a resposta INTEIRA numa cerca de código (```markdown …
# ```); no preview do front isso vira um único code block monoespaçado sem quebra
# de linha. Só desembrulha quando a cerca cobre o documento todo — cercas internas
# de trechos de código legítimos ficam intactas.
_DOC_FENCE_RE = re.compile(r"^```[\w-]*[ \t]*\r?\n(.*?)\r?\n?```$", re.DOTALL)


def _strip_doc_fence(text: str) -> str:
    m = _DOC_FENCE_RE.match((text or "").strip())
    return m.group(1) if m else (text or "")


# Tom de voz Aira: travessão longo (— U+2014, ― U+2015) nunca no meio de frase em
# texto visível ao cliente (regra categórica — ver aira-ux-writing/KNOWLEDGE.md,
# 2026-06-16). Os LLMs locais (qwen e afins) abusam dele em pt-BR; aqui é o
# chokepoint por onde TODO output do motor passa (fases, consolidação e chat),
# então a limpeza vale pra tudo. Vira vírgula. Não toca en-dash (– U+2013) de
# faixas ("30–69 anos") nem hífen de palavras ("pt-BR", "e-mail").
_DASH_REPL = [
    (" —, ", ", "), ("—, ", ", "), (" — ", ", "),
    ("— ", ", "), (" —", ", "), ("—", ", "),
]


def _clean_dash(text: str) -> str:
    s = (text or "").replace("―", "—")
    if "—" not in s:
        return text or ""
    for a, b in _DASH_REPL:
        s = s.replace(a, b)
    return s.replace("  ", " ")


def _sanitize(text: str) -> str:
    """Limpeza padrão de toda saída do LLM: tira <think>, cerca de documento e
    travessão."""
    return _clean_dash(_strip_doc_fence(_strip_think(text)))


class _ThinkStream:
    """Separa <think>…</think> de um stream de texto, emitindo (kind, delta) via
    on_delta('reasoning'|'content', texto) para o display ao vivo (estilo DeepSeek).
    Lida com a tag partida entre chunks segurando uma cauda. `raw` acumula tudo,
    para a sanitização final, esta é a garantia, o parser é só pro display."""

    _OPEN = "<think>"
    _CLOSE = "</think>"

    def __init__(self, on_delta: Callable[[str, str], None]):
        self._on = on_delta
        self._in_think = False
        self._buf = ""
        self.raw: list[str] = []

    def feed(self, text: str) -> None:
        if not text:
            return
        self.raw.append(text)
        self._buf += text
        while self._buf:
            tag = self._CLOSE if self._in_think else self._OPEN
            kind = "reasoning" if self._in_think else "content"
            idx = self._buf.find(tag)
            if idx == -1:
                safe, self._buf = self._hold(self._buf, tag)
                if safe:
                    self._on(kind, safe)
                return
            if idx:
                self._on(kind, self._buf[:idx])
            self._buf = self._buf[idx + len(tag):]
            self._in_think = not self._in_think

    @staticmethod
    def _hold(s: str, tag: str) -> tuple[str, str]:
        """(emitível, cauda) onde a cauda é o maior sufixo de s que é prefixo de
        tag, ou seja, poderia ser o começo de uma tag partida no próximo chunk."""
        for k in range(min(len(tag) - 1, len(s)), 0, -1):
            if tag.startswith(s[-k:]):
                return s[:-k], s[-k:]
        return s, ""

    def finish(self) -> None:
        if self._buf:
            self._on("reasoning" if self._in_think else "content", self._buf)
            self._buf = ""


def _emit_usage(
    on_usage: Optional[Callable[[dict], None]],
    usage: Any,
    *,
    provider: str = "",
    model: str = "",
    response_id: Optional[str] = None,
) -> None:
    """Publica o consumo de tokens de UMA chamada, nos TRÊS coletores.

    O choke point da medição: as 6 emissões do arquivo passam por aqui, e é por isso que
    o evento remoto é montado neste ponto e não em cada call site.

    Ausência vira None, NUNCA 0: zero é uma medição ("não gastou token"), ausência é
    "o provider não contou". Confundir os dois faz a soma da sessão mentir para baixo.

    Args:
        on_usage: Callback do trace de execução (coletor 3). `None` = sem trace.
        usage: O objeto de contagem do provedor. `None` = não gastou token.
        provider: Nome do provider (`self.provider_name`). Só o ledger remoto usa.
        model: Modelo que de fato respondeu (`resp.model or self.model`). Idem.
        response_id: Id da resposta, para a chave de deduplicação. Idem.

    Os três últimos são keyword-only COM DEFAULT de propósito: os 6 call sites são
    atualizados nesta feature, mas um 7º que nasça sem eles ainda alimenta `medindo()` e
    `on_usage` — degrada a medição remota, não quebra a geração.

    A ordem é normativa (RN-003): **acumular → enfileirar → `on_usage`**. A telemetria
    local que já existia não pode passar a depender de a nova funcionar, então ela vem
    primeiro e cada etapa se blinda por conta própria.

    ⚠ A ÚNICA exceção que sai daqui é o `RuntimeError` do strict mode, e ela é
    deliberada — ver `_publica_usage`. Todo o resto é engolido com log.
    """
    # Coletor 1 — bloco `medindo()` desta thread, quando há um aberto (motor da v2).
    # No-op fora dele, que é o caso de toda chamada da v1. INALTERADO.
    _acumular_usage(usage)

    # Coletor 2 — ledger de custo do api-app. NOVO.
    _publica_usage(usage, provider=provider, model=model, response_id=response_id)

    # Coletor 3 — trace de execução. INALTERADO, inclusive no caso `usage is None`, em
    # que o trace recebe as duas chaves nulas (é o que o StubProvider produz hoje).
    if on_usage is None:
        return
    try:
        on_usage({
            "prompt_tokens": getattr(usage, "prompt_tokens", None) if usage else None,
            "completion_tokens": getattr(usage, "completion_tokens", None) if usage else None,
        })
    # Exceção ampla proposital: telemetria nunca propaga para o motor.
    except Exception:  # noqa: BLE001
        logger.warning("on_usage falhou", exc_info=True)


def _extrai_tokens(usage: Any) -> dict:
    """Lê as contagens do objeto de usage, tentando os dois nomes de cada par.

    A OpenAI usa `prompt_tokens`/`completion_tokens` em `chat.completions` e
    `input_tokens`/`output_tokens` na Responses API, para a MESMA grandeza. Tentar os
    dois num helper único evita três cópias divergentes da extração e cobre a Responses
    API sem ramo próprio — como o quali já faz (`openai_client.py:201-220`).

    Ausente vira `None`, nunca `0` (RN-018). `isinstance(..., int)` e não `is not None`
    porque um dublê de provider devolve objeto para qualquer atributo, e um Mock somado
    a um inteiro produziria um erro longe daqui.

    É o ÚNICO lugar da extração, para os três provedores (design §5). Os opcionais moram
    em lugares diferentes em cada um, e a tolerância a nome cobre todos sem ramo por
    provider:

    | Campo | chat.completions | Responses API | Anthropic |
    | --- | --- | --- | --- |
    | `cached_tokens` | `prompt_tokens_details.cached_tokens` | `input_tokens_details.cached_tokens` | `cache_read_input_tokens` |
    | `cache_write_tokens` | — | — | `cache_creation_input_tokens` |
    | `reasoning_tokens` | `completion_tokens_details.reasoning_tokens` | `output_tokens_details.reasoning_tokens` | — |

    O nome do PRÓPRIO campo do evento também é tentado como atributo direto: é o que
    permite a uma forma comum (`_Usage`, do Anthropic) entregar o valor já traduzido sem
    que este helper ganhe um ramo para ela.
    """
    def _int_ou_none(*nomes: str) -> Optional[int]:
        for nome in nomes:
            valor = getattr(usage, nome, None)
            if isinstance(valor, int):
                return valor
        return None

    def _detalhe(campo: str, *blocos: str) -> Optional[int]:
        """`campo` dentro do primeiro bloco de detalhes que existir e o carregar.

        Um provedor compat que não reporte detalhes simplesmente não tem o bloco — daí
        `continue` em vez de parar no primeiro nome encontrado."""
        for bloco in blocos:
            alvo = getattr(usage, bloco, None)
            if alvo is None:
                continue
            valor = getattr(alvo, campo, None)
            if isinstance(valor, int):
                return valor
        return None

    def _primeiro(*candidatos: Optional[int]) -> Optional[int]:
        """Primeiro candidato presente. ⚠ `a or b` NÃO serve aqui: `0 or None` devolve
        `None`, e zero é uma medição legítima ("nada veio do cache nesta chamada")."""
        for valor in candidatos:
            if valor is not None:
                return valor
        return None

    return {
        "input_tokens": _int_ou_none("prompt_tokens", "input_tokens"),
        "output_tokens": _int_ou_none("completion_tokens", "output_tokens"),
        "cached_tokens": _primeiro(
            _detalhe("cached_tokens", "prompt_tokens_details", "input_tokens_details"),
            _int_ou_none("cached_tokens", "cache_read_input_tokens"),
        ),
        "cache_write_tokens": _primeiro(
            _detalhe("cache_write_tokens", "prompt_tokens_details", "input_tokens_details"),
            _int_ou_none("cache_write_tokens", "cache_creation_input_tokens"),
        ),
        "reasoning_tokens": _primeiro(
            _detalhe("reasoning_tokens", "completion_tokens_details", "output_tokens_details"),
            _int_ou_none("reasoning_tokens"),
        ),
    }


def _origem_do_provider(resp: Any, modelo_configurado: str) -> dict:
    """`model` e `response_id` de UMA resposta, no formato dos kwargs de `_emit_usage`.

    `model` prefere o que o provedor DEVOLVEU ao que pedimos: um deployment Azure é um
    alias, e um `-latest` é resolvido pelo servidor — em ambos os casos o nome que
    precifica é o da resposta, e registrar o pedido faria o ledger atribuir custo a um
    modelo que não rodou. Cai para o configurado quando a resposta não diz (Ollama e
    boa parte dos compat locais omitem).

    `isinstance(..., str)` pelo mesmo motivo do `_extrai_tokens`: um dublê de cliente
    devolve objeto para qualquer atributo, e um Mock viajando até a serialização JSON só
    falharia lá — a três camadas de distância de quem o produziu.
    """
    devolvido = getattr(resp, "model", None)
    resp_id = getattr(resp, "id", None)
    return {
        "model": devolvido if isinstance(devolvido, str) and devolvido else modelo_configurado,
        "response_id": resp_id if isinstance(resp_id, str) and resp_id else None,
    }


def _monta_evento(
    usage: Any,
    identidade: UsageIdentity,
    provider: str,
    model: str,
    response_id: Optional[str],
) -> Optional[UsageEvent]:
    """Monta o evento do ledger, ou `None` quando ele nasceria inválido.

    As duas recusas devolvem `None` em vez de publicar, e as duas têm a mesma razão: o
    DTO do api-app as rejeitaria com 4xx, e 5 rejeições consecutivas abrem o circuit
    breaker do sink — calando a coleta LEGÍTIMA por 30 s por causa de um evento que
    nunca teve chance. É a mesma lógica do descarte por tenant vazio (RN-015).
    """
    tokens = _extrai_tokens(usage)
    if tokens["input_tokens"] is None or tokens["output_tokens"] is None:
        # RN-018: o DTO exige os dois. Enviar `0` seria afirmar "não gastou token", que
        # é uma medição — e faria a soma da sessão mentir para baixo em silêncio.
        logger.error(
            "usage_contagem_ausente provider=%s model=%s operation=%s correlation_id=%s "
            "input=%s output=%s — evento descartado; o provedor não contou",
            provider,
            model,
            identidade.operation,
            identidade.correlation_id,
            tokens["input_tokens"],
            tokens["output_tokens"],
        )
        return None

    if not provider or not model:
        # Só alcançável por um call site novo que nasça sem os parâmetros. O DTO exige
        # ambos não-vazios (`z.string().min(1)`), então publicar seria gastar um POST
        # para tomar 400 e empurrar o breaker.
        logger.error(
            "usage_origem_ausente provider=%r model=%r operation=%s — evento descartado; "
            "call site de provider sem `provider=`/`model=` em _emit_usage",
            provider,
            model,
            identidade.operation,
        )
        return None

    return UsageEvent(
        event_key=event_key_de(provider, response_id),
        provider_response_id=response_id,
        tenant_id=identidade.tenant_id,
        user_id=identidade.user_id,
        correlation_id=identidade.correlation_id,
        operation=identidade.operation,
        provider=provider,
        model=model,
        occurred_at=agora_utc(),
        **tokens,
    )


def _publica_usage(
    usage: Any, *, provider: str, model: str, response_id: Optional[str]
) -> None:
    """Enfileira o evento de custo no sink do processo. Custo O(1), nunca bloqueia.

    Três guardas, nesta ordem exata, e cada uma existe por um motivo diferente:

    1. **`usage is None`** — não gastou token. É o que faz o `StubProvider` e as falhas
       de contagem passarem sem cobrança; sem isto, todo teste com stub quebraria sob
       strict.
    2. **`sink is None`** — sink não CONSTRUÍDO neste processo. Não existe mais chave
       para desligar a coleta (ver o bloco `llm_usage` em `config.py`), então em
       serviço isto significa só uma coisa: o `init_usage_sink` do `lifespan` falhou, e
       o `main.py` já logou `llm_usage=falhou`. Fora do serviço é o estado normal de
       quem importa `llm.provider` sem subir o app — os testes de provider isolado
       (`test_openai_compat_provider`, `test_anthropic_provider`, `test_medindo`) e
       qualquer script.
    3. **`identidade is None`** — chamada LLM fora de um bloco `medindo(usage_id=…)`.

    ⚠ A guarda 3 é a única que LEVANTA, e só com `config.LLM_USAGE_STRICT` ligado. Isso
    contraria de propósito a regra "telemetria nunca propaga" que vale no resto do
    arquivo: sem ela, um ponto de chamada novo que nasça sem escopo produz apenas uma
    linha de log que ninguém lê, e o sintoma aparece semanas depois como uma fatura que
    não fecha. Strict é ligado na SUÍTE, não em produção — lá o log basta, porque
    derrubar uma geração já concluída para reclamar de telemetria seria trocar o
    problema por um pior.

    `config.LLM_USAGE_STRICT` é lido A CADA CHAMADA, não capturado no import: é o que
    permite à suíte ligá-lo por fixture, e o custo é um lookup de atributo diante de uma
    chamada de rede que acabou de acontecer.
    """
    if usage is None:
        return

    sink = get_usage_sink()
    if sink is None:
        return

    identidade = getattr(_medicao, "identidade", None)
    if identidade is None:
        if config.LLM_USAGE_STRICT:
            raise RuntimeError(
                f"usage_scope_missing provider={provider} model={model}: chamada LLM "
                "fora de um bloco medindo(usage_id=…). Abra o escopo DENTRO da thread "
                "que faz a chamada — um bloco em volta de ex.map/run_in_threadpool "
                "mede zero, porque o threading.local() do worker é outro."
            )
        logger.error(
            "usage_scope_missing provider=%s model=%s — chamada LLM fora de um bloco "
            "medindo(usage_id=…); o custo desta resposta não vai para o ledger",
            provider,
            model,
        )
        return

    # Só daqui para baixo há exceção a engolir: as guardas acima são de fluxo, e
    # embrulhá-las esconderia justamente o `raise` do strict mode.
    try:
        evento = _monta_evento(usage, identidade, provider, model, response_id)
        if evento is not None:
            sink.enqueue(evento)
    # Exceção ampla proposital: telemetria nunca propaga para o motor (RN-028).
    except Exception:  # noqa: BLE001
        logger.warning("publicação de usage falhou", exc_info=True)


def _is_param_error(exc: Exception) -> bool:
    """True quando o erro tem cara de "parâmetro que este servidor não conhece".

    Só isso justifica reabrir o stream sem `stream_options`. Um 400 de contexto estourado
    ou um 401 NÃO entram aqui: repetir a chamada nesses casos só gastaria uma segunda
    chamada para falhar igual, e desligaria a captura de usage por um motivo errado."""
    msg = str(exc).lower()
    if "stream_options" in msg:
        return True
    return any(w in msg for w in ("unknown", "unrecognized", "unsupported", "unexpected")) and any(
        w in msg for w in ("param", "argument", "field", "propert")
    )


# ── Superfície acrescentada para o motor da v2 ───────────────────────────────
#
# `src/v2/` (o motor portado do aira-demo-febraban) usava um provider próprio, de 1.260
# linhas. Ter DOIS providers lendo as MESMAS envs `CREW_*` significava duas construções de
# client, dois tratamentos de erro e dois lugares onde a credencial entra — e nada garantia
# que continuassem concordando.
#
# O que segue é o que aquele arquivo tinha a mais, trazido para cá como SUPERCONJUNTO
# ADITIVO: nenhuma assinatura existente mudou, e todo parâmetro novo é keyword-only com
# default que reproduz exatamente o comportamento anterior quando não é passado. A v1 não
# chama nada disto; a garantia é a suíte dela, inalterada.
#
# Ver `.specs/features/squad-endpoints-v2/` (D8).


# Regra de tom de voz Aira, em todo system prompt voltado a texto visível (ver
# aira-ux-writing/KNOWLEDGE.md). É só o nudge — a garantia é o `_clean_dash` acima, que
# limpa a saída de qualquer jeito.
NO_DASH_RULE = (
    "Nunca use travessão (—) no meio de frases: prefira vírgula, dois-pontos ou "
    "ponto final."
)

# Marcadores de falha que REPETIR não resolve. Casam pelo TEXTO e não pelo tipo de
# propósito: os providers da factory usam o mesmo SDK compatível mas não propagam as
# mesmas classes, e o `code` da OpenAI é o sinal estável.
_TERMINAL_MARKERS = (
    "insufficient_quota",
    "billing_hard_limit_reached",
    "account_deactivated",
    "invalid_api_key",
)


class ProviderUnavailable(RuntimeError):
    """O provider não vai atender mais nenhuma chamada desta sessão.

    Sobe por cima do fail-soft até a rota, que marca a sessão como `error` com o motivo
    legível — em vez de um `done` oco."""


def is_terminal_provider_error(exc: BaseException) -> bool:
    """Falha que repetir NÃO resolve (sem crédito, chave inválida, conta morta)."""
    if isinstance(exc, ProviderUnavailable):
        return True
    texto = f"{type(exc).__name__}: {exc}".lower()
    if any(m in texto for m in _TERMINAL_MARKERS):
        return True
    # 401/403: chave errada ou sem escopo. Não melhora sozinho.
    return getattr(exc, "status_code", None) in (401, 403)


def raise_if_terminal(exc: BaseException, *, onde: str) -> None:
    """Converte a falha terminal em `ProviderUnavailable` e a deixa subir.

    Chamada no topo de cada `except` de fail-soft que embrulha chamada de LLM e que roda
    ANTES de existir entregável — é o que separa "esta lente falhou" de "o provider
    morreu".

    **Deliberadamente NÃO é chamada no quality-gate.** Quando o gate roda, o entregável já
    está construído: derrubar a sessão ali jogaria fora trabalho pronto para relatar um
    problema que não impede a entrega.

    A fronteira, em uma linha: **antes do entregável, morrer; depois dele, degradar.**"""
    if is_terminal_provider_error(exc):
        raise ProviderUnavailable(f"provider indisponível em {onde}: {exc}") from exc


# Coletor de consumo por BLOCO (fase, lente, fragmento…), por thread.
#
# `threading.local` e não atributo de instância: o provider é compartilhado entre as
# threads do `ThreadPoolExecutor` dos spawns, e um acumulador de instância misturaria
# lentes concorrentes. Cada thread tem o seu — logo o `medindo()` tem de embrulhar o que
# roda DENTRO da thread, nunca a submissão dela.
#
# Dois atributos, com ciclos de vida IRMÃOS e propósitos distintos:
#
#   · `alvo`       — acumulador do timing LOCAL (dict mutável, agrega o bloco inteiro);
#   · `identidade` — `UsageIdentity` do ledger REMOTO (imutável, viaja por valor).
#
# São separados porque o evento local não pode ganhar chaves de tenant (RN-002): o
# `timing.record(kind="usage", …)` é lido por scripts de análise que esperam o conjunto
# de chaves de hoje. E porque os dois mecanismos passam a discordar de propósito — o
# timing agrega `complete_tools` em um evento com `rodadas=N`, o ledger emite N eventos.
_medicao = threading.local()


def _acumular_usage(usage) -> None:
    """Soma o `usage` de UMA chamada ao bloco `medindo()` ativo nesta thread.

    No-op quando não há bloco — que é o caso de toda chamada da v1. Blindado: telemetria
    nunca derruba uma geração já concluída."""
    alvo = getattr(_medicao, "alvo", None)
    if alvo is None or usage is None:
        return
    try:
        alvo["rodadas"] += 1
        for campo in ("prompt_tokens", "completion_tokens"):
            valor = getattr(usage, campo, None)
            if isinstance(valor, int):
                alvo[campo] += valor
    except Exception:  # noqa: BLE001
        logger.warning("acúmulo de usage falhou", exc_info=True)


@contextmanager
def medindo(usage_id: Optional[UsageIdentity] = None, **contexto):
    """Coleta o `usage` de toda chamada feita NESTA thread dentro do bloco.

    Ao sair, grava um evento `kind="usage"` no timing do motor da v2, com o contexto do
    chamador (fase, agente, fragmento…) somado ao que o fornecedor reportou. Fail-soft em
    tudo: medir não pode derrubar sessão.

    Args:
        usage_id: Identidade do ledger REMOTO (tenant + correlation + operation). `None`
            = não publicar, que é o comportamento de todo call site da v1 e de todo
            teste unitário de provider.
        **contexto: Chaves do evento LOCAL de timing (`session`, `bloco`, `phase`,
            `agent`, `role`, `fragmento`, `claims`, `amostra`).

    `usage_id` é posicional-ou-nomeado e vem ANTES do `**contexto` porque nenhum call
    site atual passa argumento posicional — a mudança é retrocompatível, e as chaves de
    `contexto` em uso não colidem com o nome.

    ⚠ `usage_id` NÃO entra em `contexto` e portanto não chega ao `timing.record`
    (RN-002). O evento local mantém exatamente as chaves de hoje; misturar tenant nele
    quebraria os scripts que já leem `timing.jsonl`.

    ⚠ `usage_id=None` LIMPA a identidade do bloco, não a herda de um bloco externo. É a
    mesma regra do `alvo`, que também é sempre substituído por um acumulador novo: um
    bloco interno não soma no timing do externo, e não publica na operação dele. Herdar
    seria pior nos dois sentidos — atribuiria custo à `operation` errada e cegaria o
    strict mode, que existe justamente para achar chamada sem escopo.

    ⚠ O import do `timing` é TARDIO e tolerante: `llm/` não depende de `engine/`, e este
    módulo tem de seguir importável mesmo sem `src/v2/` no disco."""
    anterior = getattr(_medicao, "alvo", None)
    identidade_anterior = getattr(_medicao, "identidade", None)
    alvo: dict = {"rodadas": 0, "prompt_tokens": 0, "completion_tokens": 0}
    _medicao.alvo = alvo
    _medicao.identidade = usage_id
    try:
        yield alvo
    finally:
        _medicao.alvo = anterior
        # Restaurada junto do `alvo` e ANTES da gravação do timing, pelo mesmo motivo:
        # um bloco externo não pode continuar apontando para a identidade do interno se o
        # interno morreu no meio. Duas atribuições simples, sem `try` — nenhuma das duas
        # pode falhar, e um `try` aqui esconderia a única coisa que o `finally` precisa
        # garantir.
        _medicao.identidade = identidade_anterior
        # ⚠ NUNCA `return` aqui dentro. Num `@contextmanager`, o `contextlib` injeta a
        # exceção do bloco no gerador; um `return` no `finally` faz o gerador RETORNAR em
        # vez de relevantar, e `__exit__` devolve `True` — o `with` engole o erro. Com
        # `rodadas == 0`, que é justamente a falha na PRIMEIRA chamada ao provider, a
        # sessão seguia como se tivesse dado certo. Guardar com `if` mantém a mesma regra
        # (bloco vazio não polui o timing) e deixa o `finally` terminar sozinho, que é o
        # que relevanta. `python:S1143`.
        if alvo["rodadas"]:
            try:
                from v2.engine import timing

                timing.record(kind="usage", **contexto, **alvo)
            # Sem o motor da v2 (ou sem disco), só não mede.
            except Exception:  # noqa: BLE001
                logger.debug("medindo(): timing indisponível", exc_info=True)


def _named(provider: "LLMProvider", name: str) -> "LLMProvider":
    """Carimba o NOME do provider na instância. O objeto sabe o modelo (`.model`) mas não
    sabia de quem ele é: um `OpenAICompatProvider` serve azure, groq, openai e ollama sem
    distinção. O histórico de execução registra o par (provider, modelo) por chamada, e
    derivar isso da config global mentiria assim que houvesse override por fase."""
    provider.provider_name = name
    return provider


class LLMProvider:
    # Nome do provider configurado (azure|groq|openai|anthropic|ollama|stub). Preenchido
    # pelas factories; vazio quando a instância é construída direto (testes).
    provider_name: str = ""

    # Tentativas de `structured` quando o chamador não passa `retries`. None = usa
    # `config.LLM_MAX_RETRIES`. É atributo de CLASSE, e não parâmetro, de propósito: a
    # assinatura de `structured` tem de ficar idêntica em toda subclasse (`python:S2638`).
    #
    # ⚠️ MEDIDO: retry só faz sentido para falha TRANSITÓRIA (rede, rate limit, 5xx). O
    # `StubProvider` é local e determinístico — o que falhou uma vez falha igual nas
    # outras — e o laço lhe custava 5 s por chamada de `structured`. Na suíte inteira
    # isso deu **+107 s** (26 s → 133 s) sem trocar um único resultado.
    default_retries: Optional[int] = None

    # Espera entre tentativas de `structured`, em segundos. É o que dá ao provider a
    # chance de se recuperar de uma falha transitória.
    #
    # ⚠️ Existe como ATRIBUTO para poder ser zerado na suíte sem tocar em `time.sleep`.
    # Neutralizar o `sleep` do módulo `time` alcança o processo inteiro — e os testes de
    # `parallel_ratio` dormem de propósito, para medir razão de paralelismo e wall time.
    # Foi assim que 6 deles quebraram na primeira tentativa deste fixture.
    retry_sleep_seconds: float = 1.0

    # Motivo pelo qual o fallback de provider NÃO está disponível nesta instância. Vazio =
    # nada a relatar. Existe como atributo de CLASSE para que `provider.sem_fallback` seja
    # sempre legível: o motor da v2 o lê para registrar a degradação, e um `getattr` com
    # default espalhado pelos call sites esconderia a ausência em vez de declará-la.
    sem_fallback: str = ""

    def complete(
        self, system: str, user: str, *, temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        on_delta: Optional[Callable[[str, str], None]] = None,
        on_usage: Optional[Callable[[dict], None]] = None,
        response_format: Optional[dict] = None,
    ) -> str:
        raise NotImplementedError

    def supports_tools(self) -> bool:
        """True quando o provider sabe rodar o laço de function calling. O chamador NUNCA
        assume: quem não suporta segue no caminho de pré-injeção, sem perder material."""
        return False

    def supports_json_schema(self) -> bool:
        """True quando o provider aceita `response_format` json_schema. Mesma regra do
        `supports_tools`: quem não anuncia segue no contrato de texto, sem mudança nenhuma
        de prompt."""
        return False

    def complete_tools(
        self, system: str, user: str, *, tools: list[dict],
        dispatch: Callable[[str, str], str],
        temperature: Optional[float] = None, max_tokens: Optional[int] = None,
        on_delta: Optional[Callable[[str, str], None]] = None,
        on_usage: Optional[Callable[[dict], None]] = None,
        max_rounds: int = 4, force_first: bool = False,
        response_format: Optional[dict] = None,
    ) -> str:
        """Laço de ferramenta. O default DEGRADA para `complete()` sem ferramenta nenhuma.

        Não levanta `NotImplementedError` de propósito: quem chama já consultou
        `supports_tools()`, e um provider que não suporta (Anthropic, Stub) tem de produzir
        texto, não exceção — a alternativa seria a fase inteira cair porque o modelo não
        sabe abrir dossiê.

        ⚠ `tools`, `dispatch`, `max_rounds` e `force_first` são IGNORADOS aqui, e isso é a
        degradação em si, não esquecimento: sem laço, não há ferramenta a oferecer, ninguém
        a despachar, rodada a repetir nem primeira chamada a forçar. Eles seguem na
        assinatura porque o contrato é o do override — `OpenAICompatProvider.complete_tools`
        usa os quatro, e base e override têm de casar (`python:S2638`). Trocar seus nomes
        por `_` quebraria todo call site, que passa por palavra-chave.

        ⚠ O log abaixo NÃO é decorativo, e não está aqui só por causa do `python:S1172`
        (que a menção na docstring, ao contrário do que a regra documenta, não isentou):
        até ele existir, esta degradação era **silenciosa**. Um provider sem suporte a
        ferramenta descartava o catálogo inteiro e o dossiê nunca era aberto, sem uma linha
        no log — e a fase saía com o agente "não tendo consultado nada", indistinguível de
        um agente que consultou e não achou."""
        if tools:
            logger.debug(
                "complete_tools: %s não suporta laço de ferramenta — %d ferramenta(s), "
                "até %d rodada(s) e force_first=%s descartados; %s não será chamado",
                type(self).__name__, len(tools), max_rounds, force_first,
                getattr(dispatch, "__name__", "dispatch"),
            )
        return self.complete(
            system, user, temperature=temperature, max_tokens=max_tokens,
            on_delta=on_delta, on_usage=on_usage, response_format=response_format,
        )

    def is_reasoning(self) -> bool:
        """Reasoning models (o1/o3/o4/gpt-5) que rejeitam temperature. Default False;
        o OpenAICompatProvider decide pelo modelo. Paridade com o port do personas."""
        return False

    def structured(
        self, system: str, user: str, response_model, *,
        temperature: Optional[float] = None, retries: Optional[int] = None,
    ):
        """Structured output tipado (pydantic), com retry e fallback — para TODO provider.

        Este é o laço; a TENTATIVA é o `_structured_once`, que cada provider especializa.
        Quem sobrescreve é o `_structured_once` (o OpenAICompatProvider o faz, com o
        roteamento rico: Responses API / response_format strict / beta.parse); Anthropic e
        Stub herdam a tentativa default, que é `complete()` + extração de JSON.

        `retries` governa o laço de verdade — não é decorativo. Esgotadas as tentativas,
        cai UMA vez no `_structured_fallback` (complete + instrução de schema explícita),
        que é o caminho mais tolerante que existe: qualquer modelo que produza texto
        consegue tentar.

        ⚠️ O laço morava só no override do `OpenAICompatProvider`, e a base não aceitava
        `retries`. A diferença de assinatura era `python:S2638` (HIGH), e a assimetria era
        real: o mesmo `structured(...)` fazia N tentativas num provider e UMA em outro,
        sem nada no tipo que avisasse. Subir o laço fecha as duas coisas — e dá retry a
        Anthropic/Stub, que não tinham."""
        if retries is None:
            retries = (
                config.LLM_MAX_RETRIES if self.default_retries is None else self.default_retries
            )
        last_exc: Optional[Exception] = None
        for attempt in range(retries):
            try:
                return self._structured_once(
                    system, user, response_model, temperature=temperature
                )
            # Exceção ampla proposital: aqui há retry e, no fim, fallback JSON manual.
            except Exception as e:  # noqa: BLE001
                last_exc = e
                if attempt < retries - 1:
                    logger.warning(
                        "structured: tentativa %d/%d falhou: %s", attempt + 1, retries, e
                    )
                    time.sleep(self.retry_sleep_seconds)
                    continue
                logger.warning(
                    "structured falhou (%s); usando fallback JSON manual via complete()", e
                )
                return self._structured_fallback(
                    system, user, response_model, temperature=temperature
                )
        raise last_exc or RuntimeError("Falha em structured após múltiplas tentativas")

    def _structured_once(
        self, system: str, user: str, response_model, *,
        temperature: Optional[float] = None,
    ):
        """UMA tentativa de structured output. Default: `complete()` + extração de JSON.

        É o ponto de especialização do `structured`: quem tem API tipada sobrescreve
        aqui, e ganha o laço de retry e o fallback de graça. Levantar exceção é o
        contrato — é assim que o laço sabe que a tentativa falhou."""
        raw = self.complete(system, user, temperature=temperature)
        return response_model.model_validate(_json_from_text(raw))

    def _structured_fallback(
        self, system: str, user: str, response_model, *,
        temperature: Optional[float] = None,
    ):
        """Último recurso, depois de esgotadas as tentativas: pede o JSON em linguagem
        natural, com o schema no prompt, e faz o parse à mão. Não sobrescrever sem
        motivo — a graça dele é não depender de nenhum recurso do provider."""
        instruction = (
            "\n\nResponda APENAS com JSON válido seguindo este schema: "
            f"{response_model.model_json_schema()}"
        )
        raw = self.complete(system, user + instruction, temperature=temperature)
        return response_model.model_validate(_json_from_text(raw))


def _mensagem_do_assistente(texto: str, chamadas: list) -> dict:
    """A rodada do assistente que PEDIU ferramenta, no formato que a API espera de
    volta. Precisa voltar inteira: a API é sem estado e o histórico é o contexto."""
    return {
        "role": "assistant",
        "content": texto,
        "tool_calls": [
            {
                "id": c.id, "type": "function",
                "function": {"name": c.function.name, "arguments": c.function.arguments},
            }
            for c in chamadas
        ],
    }


def _mensagens_das_ferramentas(chamadas: list, dispatch, on_delta) -> list[dict]:
    """Executa cada abertura e devolve as mensagens de resultado.

    Cada abertura é anunciada como `reasoning` para a sessão não parecer travada
    enquanto o agente lê. O `dispatch` não levanta — abertura inválida volta como
    texto, que é o que o modelo sabe tratar.
    """
    out: list[dict] = []
    for c in chamadas:
        if on_delta is not None:
            on_delta(
                "reasoning",
                f"\n[abrindo {c.function.name}: {c.function.arguments}]\n",
            )
        out.append({
            "role": "tool",
            "tool_call_id": c.id,
            "content": dispatch(c.function.name, c.function.arguments),
        })
    return out


class OpenAICompatProvider(LLMProvider):
    """Serve OpenAI e Ollama (ambos expõem a API chat.completions)."""

    def __init__(self, client, model: str, temperature: float, max_tokens: int,
                 reasoning_effort: str = "", stream_usage: bool = False):
        self._client = client
        self.model = model
        self.temperature = temperature
        self.max_tokens = max_tokens
        self.reasoning_effort = reasoning_effort
        # Pedir o `usage` no caminho STREAMING exige `stream_options`, que é um campo
        # extra no corpo. Servidores compat locais quebram com campo desconhecido (é a
        # mesma armadilha do `max_completion_tokens`, ver DEV-1 no _create_kwargs), então
        # isto é opt-in por provider e ainda se desliga sozinho ao primeiro sinal de
        # rejeição. O caminho NÃO-streaming não precisa de nada: o usage já vem na
        # resposta.
        self._stream_usage = stream_usage

    def is_reasoning(self) -> bool:
        return is_reasoning_model(self.model)

    @property
    def _extra(self) -> dict:
        """kwargs extra do create(). reasoning_effort='none' desliga o thinking (ver
        config.OLLAMA_REASONING_EFFORT). Vazio → nem manda o campo, pra não alterar o
        default de provider que não conhece o parâmetro."""
        if not self.reasoning_effort:
            return {}
        return {"extra_body": {"reasoning_effort": self.reasoning_effort}}

    def supports_tools(self) -> bool:
        """A API compat expõe `tools`/`tool_choice` em OpenAI, Azure, Groq e Ollama. Onde
        um modelo recusar, o chamador tem fallback — anunciar aqui nunca é promessa de
        sucesso, é permissão para tentar."""
        return True

    def supports_json_schema(self) -> bool:
        return True

    def _create_kwargs(self, messages, temp, maxt, *, stream=False,
                       tools=None, tool_choice=None, response_format=None) -> dict:
        """Monta os kwargs de chat.completions.create com roteamento de reasoning model
        (paridade com o api-personas):
          · reasoning (o1/o3/o4/gpt-5): SEM temperature (400) e max_completion_tokens.
          · demais (ollama/groq/openai/azure não-reasoning): temperature + max_tokens,
            exatamente como antes (DEV-1: servidores compat locais só conhecem
            max_tokens; trocar por max_completion_tokens os quebraria)."""
        kwargs: dict = {"model": self.model, "messages": messages, **self._extra}
        if stream:
            kwargs["stream"] = True
        if self.is_reasoning():
            if maxt:
                kwargs["max_completion_tokens"] = maxt
        else:
            kwargs["temperature"] = temp
            kwargs["max_tokens"] = maxt
        # Campos do motor da v2 (tool-use e JSON schema). ⚠ Só entram quando pedidos: um
        # `tools=None` no corpo não é o mesmo que ausência do campo — servidores compat
        # locais quebram com campo desconhecido (é a mesma armadilha do DEV-1 acima), e é
        # isto que mantém toda chamada da v1 byte a byte como era.
        if tools:
            kwargs["tools"] = tools
        if tool_choice:
            kwargs["tool_choice"] = tool_choice
        if response_format:
            kwargs["response_format"] = response_format
        return kwargs

    def _open_stream(self, messages, temp, maxt):
        """Abre o stream pedindo o `usage` quando este provider o suporta.

        Se o servidor rejeitar `stream_options` como campo desconhecido, reabre SEM ele e
        desliga a captura nesta instância pelo resto do processo. O 400 do parâmetro
        acontece ANTES do primeiro chunk, então a reabertura não duplica texto já emitido
        — e a geração sai íntegra. Telemetria não pode custar uma geração."""
        kwargs = self._create_kwargs(messages, temp, maxt, stream=True)
        if self._stream_usage:
            try:
                return self._client.chat.completions.create(
                    **kwargs, stream_options={"include_usage": True}
                )
            except Exception as exc:  # noqa: BLE001
                if not _is_param_error(exc):
                    raise  # erro real (contexto, auth, rate): propaga sem gastar 2ª chamada
                self._stream_usage = False
                logger.warning(
                    "stream_options rejeitado pelo provider (%s); contagem de tokens "
                    "desligada para model=%s", exc, self.model,
                )
        return self._client.chat.completions.create(**kwargs)

    def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                 on_usage=None, response_format=None) -> str:
        messages = [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ]
        temp = self.temperature if temperature is None else temperature
        maxt = self.max_tokens if max_tokens is None else max_tokens
        if on_delta is None:
            resp = self._client.chat.completions.create(
                **self._create_kwargs(messages, temp, maxt, response_format=response_format)
            )
            _emit_usage(
                on_usage, getattr(resp, "usage", None),
                provider=self.provider_name,
                **_origem_do_provider(resp, self.model),
            )
            return _sanitize(resp.choices[0].message.content)
        # Streaming: emite deltas de raciocínio (<think> inline do qwen, ou o campo
        # reasoning_content de modelos como deepseek) e de resposta, pro display ao
        # vivo. O texto retornado continua sanitizado, a garantia é o _sanitize sobre
        # o conteúdo acumulado (não os fragmentos), idêntico ao caminho não-streaming.
        parser = _ThinkStream(on_delta)
        stream = self._open_stream(messages, temp, maxt)
        usage = None
        origem = None
        for chunk in stream:
            # ⚠ O usage TEM de ser lido antes do `continue` abaixo: com
            # stream_options.include_usage o servidor manda um chunk final que carrega o
            # usage e vem com `choices` VAZIO — exatamente o que aquele guard descarta.
            # Ler depois dele é ler nunca.
            chunk_usage = getattr(chunk, "usage", None)
            if chunk_usage is not None:
                usage = chunk_usage
            if origem is None:
                # `id`/`model` vêm iguais em todo chunk, então o PRIMEIRO basta — e não
                # se pode esperar pelo chunk de usage: com `stream_options` desligado
                # (ou rejeitado pelo servidor) ele nunca chega, e aí o evento sairia sem
                # id, caindo no `event_key` de uuid e perdendo a deduplicação.
                origem = _origem_do_provider(chunk, self.model)
            if not getattr(chunk, "choices", None):
                continue
            delta = chunk.choices[0].delta
            reasoning = getattr(delta, "reasoning_content", None) or getattr(delta, "reasoning", None)
            if reasoning:
                on_delta("reasoning", reasoning)
            content = getattr(delta, "content", None)
            if content:
                parser.feed(content)
        parser.finish()
        _emit_usage(
            on_usage, usage,
            provider=self.provider_name,
            **(origem or {"model": self.model, "response_id": None}),
        )
        return _sanitize("".join(parser.raw))

    def _rodada_com_ferramenta(self, criar, tools, escolha):
        """Uma rodada do laço, com o fail-soft do `tool_choice`.

        Provider que recusa `tool_choice=required` cai no modo livre COM LOG — é o
        guard silencioso de maior impacto em qualidade que existe neste arquivo:
        sem ele, um modelo mais fraco responde de cara sem abrir nada e a lente
        sai PIOR do que saía com pré-injeção, com o mesmo prompt e menos material.

        `criar` é a chamada já parametrizada pelo `complete_tools` — passá-la como
        callable evita repetir aqui os seis argumentos que ela fecha.
        """
        try:
            return criar(tools=tools, tool_choice=escolha)
        except Exception as exc:
            if escolha is None or "tool_choice" not in str(exc):
                raise
            logger.info("[LLM] %s recusou tool_choice=required; modo livre", self.model)
            return criar(tools=tools)

    def complete_tools(
        self, system, user, *, tools, dispatch, temperature=None, max_tokens=None,
        on_delta=None, on_usage=None, max_rounds=4, force_first=False,
        response_format=None,
    ) -> str:
        """Laço de ferramenta: o modelo pede, o motor entrega, o modelo responde.

        `dispatch(nome, argumentos_json) -> str` é o executor (`v2/engine/toolbox.py`) e
        não levanta — o resultado de uma abertura inválida volta como texto, que é o que o
        modelo sabe tratar.

        `force_first=True` obriga a PRIMEIRA rodada a chamar uma ferramenta. Sem isso, um
        modelo mais fraco responde de cara sem abrir nada e a lente sai PIOR do que saía
        com pré-injeção — o mesmo prompt, com menos material. Provider que recusa
        `tool_choice` cai no modo livre (fail-soft), com log: é o guard silencioso de maior
        impacto em qualidade que existe aqui.

        Não faz streaming das rodadas intermediárias: o texto final sai de uma vez. Cada
        abertura é anunciada como `reasoning` para a sessão não parecer travada enquanto o
        agente lê."""
        messages = [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ]
        temp = self.temperature if temperature is None else temperature
        maxt = self.max_tokens if max_tokens is None else max_tokens

        def _criar(**extra):
            resp = self._client.chat.completions.create(
                **self._create_kwargs(
                    messages, temp, maxt, response_format=response_format, **extra
                )
            )
            # Uma emissão por RODADA: cada `create` é uma resposta do provedor, com id
            # próprio, e o laço de ferramenta faz até `max_rounds` delas. Somar as
            # rodadas num evento só esconderia o custo real de uma fase com tool-use.
            _emit_usage(
                on_usage, getattr(resp, "usage", None),
                provider=self.provider_name,
                **_origem_do_provider(resp, self.model),
            )
            return resp

        escolha = "required" if force_first else None
        texto = ""
        for _ in range(max(1, max_rounds)):
            msg = self._rodada_com_ferramenta(_criar, tools, escolha).choices[0].message
            escolha = None
            chamadas = list(getattr(msg, "tool_calls", None) or [])
            texto = msg.content or ""
            if not chamadas:
                break
            messages.append(_mensagem_do_assistente(texto, chamadas))
            messages += _mensagens_das_ferramentas(chamadas, dispatch, on_delta)
            texto = ""
        else:
            # Esgotou as rodadas ainda pedindo ferramenta: fecha SEM tools, para a fase sair
            # com resposta em vez de sair vazia. O schema segue aqui também — esta é
            # justamente a chamada que responde.
            texto = _criar().choices[0].message.content or ""
        if on_delta is not None and texto:
            on_delta("content", texto)
        return _sanitize(texto)

    def _structured_once(self, system, user, response_model, *, temperature=None):
        """UMA tentativa de structured output — porta 1:1 (async→sync) o structured() do
        adapter do api-personas. Roteamento version-tolerant:
          · gpt-5+ E cliente com Responses API → client.responses.parse
          · demais → chat.completions.create com response_format json_schema strict
            (fix additionalProperties do openai 1.58.1) ou, se o helper interno do SDK
            sumir, client.beta.chat.completions.parse
        Respeita o roteamento de reasoning model (sem temperature).

        O laço de retry e o fallback JSON manual ficam na BASE (`LLMProvider.structured`),
        que chama este método. Levantar exceção aqui é o contrato — é assim que o laço
        sabe que a tentativa falhou."""
        messages = [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ]
        temp = self.temperature if temperature is None else temperature

        if _is_responses_api_model(self.model) and hasattr(self._client, "responses"):
            return self._via_responses_api(messages, response_model)

        response_format = _strict_response_format(response_model)
        if response_format is not None:
            completion = self._client.chat.completions.create(
                **self._structured_kwargs(messages, temp, response_format=response_format)
            )
        else:
            completion = self._client.beta.chat.completions.parse(
                **self._structured_kwargs(messages, temp, response_format=response_model)
            )

        # `structured()` NÃO recebe `on_usage` — o trace de execução não passa por aqui.
        # Isso não faz destas chamadas de graça: elas gastam tokens como qualquer outra,
        # e são a via das duas rotas de triagem. `_emit_usage(None, ...)` alimenta os
        # coletores 1 e 2 e ignora o 3, que é exatamente o que se quer.
        _emit_usage(
            None, getattr(completion, "usage", None),
            provider=self.provider_name,
            **_origem_do_provider(completion, self.model),
        )

        msg = completion.choices[0].message
        if getattr(msg, "refusal", None):
            raise RuntimeError(f"LLM recusou a requisição: {msg.refusal}")
        parsed = getattr(msg, "parsed", None)
        if parsed is not None:
            return parsed
        return response_model.model_validate(_parse_json_response(msg.content or ""))

    def _structured_kwargs(self, messages, temp, *, response_format) -> dict:
        """kwargs comuns às duas rotas de chat.completions. O `response_format` é o que
        muda: o dict json_schema strict na rota `create`, o próprio modelo pydantic na
        rota `beta.parse`. Reasoning model não leva temperature (400)."""
        kwargs: dict = {
            "model": self.model, "messages": messages, "response_format": response_format,
        }
        if not self.is_reasoning():
            kwargs["temperature"] = temp
        return kwargs

    def _via_responses_api(self, messages, response_model):
        """Rota da Responses API (gpt-5+ com cliente que a expõe).

        O `usage` daqui usa os nomes `input_tokens`/`output_tokens` e o bloco
        `input_tokens_details` — os MESMOS campos com nomes diferentes dos de
        `chat.completions`. `_extrai_tokens` tenta os dois pares, então esta rota não
        precisa de extração própria (design §5)."""
        resp = self._client.responses.parse(
            model=self.model,
            input=messages,
            text_format=response_model,
            reasoning={"effort": "low"},
            text={"verbosity": "low"},
        )
        # ⚠ Emitido ANTES da checagem de `output_parsed`: o custo já foi pago pelo
        # tenant, quer o parse tenha vindo pronto ou vá cair no JSON manual abaixo. Um
        # `return` antecipado aqui é dinheiro que sai do ledger.
        _emit_usage(
            None, getattr(resp, "usage", None),
            provider=self.provider_name,
            **_origem_do_provider(resp, self.model),
        )
        parsed = resp.output_parsed
        if parsed is not None:
            return parsed
        return response_model.model_validate(_parse_json_response(resp.output_text or ""))


class _Usage:
    """Forma comum de usage, para o `_emit_usage` ler por getattr tanto do SDK openai
    quanto da tradução do anthropic.

    Os nomes dos campos de cache são os do EVENTO (`cached_tokens`,
    `cache_write_tokens`), não os do SDK anthropic: a tradução acontece uma vez, em
    `_anthropic_usage`, e `_extrai_tokens` já aceita o nome do próprio campo como
    atributo direto. Assim esta classe não obriga o helper de extração a ganhar um ramo
    por provider.

    ⚠ É a única classe PREEXISTENTE que a coleta de consumo altera (design §5). O motivo
    é que ela perdia dados: `prompt_tokens`/`completion_tokens` não têm onde carregar o
    prompt caching do Claude, que é justamente o mecanismo que mais muda a fatura de uma
    sessão com dossiê grande — e a economia ficava invisível no ledger.
    """

    def __init__(self, prompt_tokens, completion_tokens, *,
                 cached_tokens=None, cache_write_tokens=None):
        self.prompt_tokens = prompt_tokens
        self.completion_tokens = completion_tokens
        self.cached_tokens = cached_tokens
        self.cache_write_tokens = cache_write_tokens


def _anthropic_usage(msg) -> Optional[_Usage]:
    """Traduz o usage do SDK anthropic para a forma comum.

    O mapeamento é a terceira coluna do design §5: `input_tokens`/`output_tokens` viram
    prompt/completion, `cache_read_input_tokens` vira `cached_tokens` e
    `cache_creation_input_tokens` vira `cache_write_tokens`.

    ⚠ Os dois de cache NÃO entram em `prompt_tokens`. A Anthropic os cobra a preços
    DIFERENTES do input normal (leitura de cache mais barata, escrita mais cara), então
    somá-los ali faria o ledger precificar tokens de cache como se fossem input comum —
    errado nas duas direções. Eles viajam em campos próprios, e `_acumular_usage`
    continua somando só prompt/completion, mantendo o evento local `kind="usage"` com o
    mesmo significado de antes.

    Tolerante a forma (getattr) pra não quebrar com fakes de teste; ausente vira `None`,
    nunca `0` (RN-018) — um modelo sem cache configurado não reporta os campos, e afirmar
    `0` seria dizer que o cache existe e não foi usado.
    """
    u = getattr(msg, "usage", None)
    if u is None:
        return None
    return _Usage(
        getattr(u, "input_tokens", None),
        getattr(u, "output_tokens", None),
        cached_tokens=getattr(u, "cache_read_input_tokens", None),
        cache_write_tokens=getattr(u, "cache_creation_input_tokens", None),
    )


def _text_of(msg) -> str:
    """Concatena os blocos `text` de uma resposta do SDK anthropic (ignora thinking/
    tool_use). Tolerante a forma (usa getattr) pra facilitar o teste com fakes."""
    blocks = getattr(msg, "content", None) or []
    return "".join(getattr(b, "text", "") for b in blocks if getattr(b, "type", "") == "text")


class AnthropicProvider(LLMProvider):
    """Provider Claude via SDK OFICIAL `anthropic` (não o cliente openai — Anthropic
    tem API própria). `system` vai top-level; uma mensagem `user`.

    Decisões de engenharia (lab):
      · `thinking` é OMITIDO por default. Cada chamada é uma geração curta por lente,
        e uma sessão tem ~40 chamadas serializadas — ligar adaptive thinking
        multiplicaria latência/custo. Os system prompts dos agentes já pedem saída
        concisa. (Pra ligar no futuro, é só passar thinking={"type":"adaptive"}.)
      · `temperature` NÃO é enviada: opus-4-8/4.7 (e Fable 5) a rejeitam com 400;
        a direção vem do prompt. O arg é aceito por compat de interface e ignorado.
    """

    def __init__(self, client, model: str, max_tokens: int):
        self._client = client
        self.model = model
        self.max_tokens = max_tokens

    def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                 on_usage=None, response_format=None) -> str:
        # `response_format` é aceito e IGNORADO: a assinatura tem de casar com a da base
        # (o motor da v2 o passa sem consultar ninguém), mas este provider não fala
        # json_schema — e é por isso que `supports_json_schema()` responde False. Quem
        # pergunta antes de passar continua no contrato de texto, sem surpresa.
        kwargs = {
            "model": self.model,
            "max_tokens": (self.max_tokens if max_tokens is None else max_tokens),
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        if on_delta is None:
            msg = self._client.messages.create(**kwargs)
            _emit_usage(
                on_usage, _anthropic_usage(msg),
                provider=self.provider_name,
                **_origem_do_provider(msg, self.model),
            )
            return _sanitize(_text_of(msg))
        # Streaming pro display ao vivo: a Anthropic entrega blocos de texto; emitimos
        # os deltas como 'content'. A garantia final é o _sanitize sobre o acumulado.
        # O usage sai de graça: o get_final_message() já era chamado aqui.
        with self._client.messages.stream(**kwargs) as stream:
            for delta in stream.text_stream:
                on_delta("content", delta)
            final = stream.get_final_message()
        # A mensagem FINAL do stream é a que carrega usage, `id` e `model` — os deltas
        # não trazem nenhum dos três.
        _emit_usage(
            on_usage, _anthropic_usage(final),
            provider=self.provider_name,
            **_origem_do_provider(final, self.model),
        )
        return _sanitize(_text_of(final))


class StubProvider(LLMProvider):
    """Resposta determinística — prova o wiring do pipeline sem rede/custo."""

    # Ao contrário dos demais, o stub é construído direto (inclusive nos testes), sem
    # passar pelas factories que carimbam o nome. Fixo aqui para o histórico não sair
    # com provider vazio numa execução offline.
    provider_name = "stub"

    # UMA tentativa. O stub é offline e determinístico: se `_structured_once` falhou (o
    # texto canônico não é JSON), repetir devolve exatamente o mesmo texto — só dormindo
    # 1 s entre as cópias. Ver a nota em `LLMProvider.default_retries`: isto valia +107 s
    # na suíte. O fallback com o schema no prompt continua acontecendo, e é ele que dá
    # ao stub a chance real de produzir algo parseável.
    default_retries = 1

    def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                 on_usage=None, response_format=None) -> str:
        # `response_format` é aceito e IGNORADO: a assinatura tem de casar com a da base
        # (o motor da v2 o passa sem consultar ninguém), mas este provider não fala
        # json_schema — e é por isso que `supports_json_schema()` responde False. Quem
        # pergunta antes de passar continua no contrato de texto, sem surpresa.
        persona = next((ln.strip() for ln in system.splitlines() if ln.strip()), "")
        task = " ".join(user.split())
        text = f"[STUB] {persona[:90]}\n› {task[:160]}"
        if on_delta is not None:
            on_delta("content", text)
        # Sem rede não há contagem real: publica ausência (None), não zero — o stub não
        # deve fabricar uma métrica que a suíte poderia confundir com medição.
        _emit_usage(on_usage, None)
        return text


# O `FallbackProvider` foi REMOVIDO. Ele encadeava providers e, quando o escolhido
# falhava, respondia com outro — sem registrar qual. Isso é a violação mais direta do
# princípio do serviço: o usuário/operador escolheu um modelo e recebia a saída de
# outro, indistinguível na resposta. A indisponibilidade do provider escolhido continua
# tratada, mas de forma VISÍVEL: o fail-soft de conteúdo do runner marca a contribuição
# como indisponível, zera `phase_ok` e o entregável sai com `degraded=true`.


def get_llm_provider(provider: Optional[str] = None) -> LLMProvider:
    """Provider das fases. Sem cadeia de fallback: um só provider, o configurado."""
    return _make_provider((provider or config.LLM_PROVIDER).lower())


def _anthropic_client(*, timeout: float):
    """Cliente do SDK oficial `anthropic` (NÃO o cliente openai). Key só do .env."""
    import anthropic

    if not config.ANTHROPIC_API_KEY:
        raise RuntimeError(
            "ANTHROPIC_API_KEY ausente (provider=anthropic). Ponha a key no .env do motor."
        )
    kwargs = {
        "api_key": config.ANTHROPIC_API_KEY,
        "max_retries": config.LLM_MAX_RETRIES,
        "timeout": timeout,
    }
    if config.ANTHROPIC_BASE_URL:
        kwargs["base_url"] = config.ANTHROPIC_BASE_URL
    return anthropic.Anthropic(**kwargs)


def _azure_client(*, timeout: float):
    """Cliente AzureOpenAI (sync) — espelha o AsyncAzureOpenAI do api-personas. O
    deployment é passado como `model` ao OpenAICompatProvider. Credenciais só do .env."""
    from openai import AzureOpenAI

    if not config.AZURE_OPENAI_API_KEY:
        raise RuntimeError("AZURE_OPENAI_API_KEY ausente (provider=azure). Ponha no .env do motor.")
    if not config.AZURE_OPENAI_ENDPOINT:
        raise RuntimeError("AZURE_OPENAI_ENDPOINT ausente (provider=azure).")
    return AzureOpenAI(
        api_key=config.AZURE_OPENAI_API_KEY,
        azure_endpoint=_normalize_endpoint(config.AZURE_OPENAI_ENDPOINT),
        api_version=config.AZURE_OPENAI_API_VERSION,
        max_retries=config.LLM_MAX_RETRIES,
        timeout=timeout,
    )


def _litellm_client(*, timeout: float):
    """Cliente openai apontado para o gateway LiteLLM (OpenAI-compatível). Mesmo SDK do
    provider `openai`; muda só o destino e a key."""
    from openai import OpenAI

    if not config.LITELLM_BASE_URL:
        raise RuntimeError("LITELLM_BASE_URL ausente (provider=litellm).")
    if not config.LITELLM_API_KEY:
        raise RuntimeError("LITELLM_API_KEY ausente (provider=litellm).")
    return OpenAI(
        base_url=config.LITELLM_BASE_URL,
        api_key=config.LITELLM_API_KEY,
        max_retries=config.LLM_MAX_RETRIES,
        timeout=timeout,
    )


# Providers em que `stream_options.include_usage` é enviado. O `ollama` fica de fora de
# propósito: é o servidor compat local, o mesmo que quebra com campo desconhecido no
# corpo (DEV-1). Lá o caminho streaming reporta tokens como None e o histórico segue
# íntegro no resto. A lista é o teto — cada instância ainda se desliga sozinha se o
# servidor rejeitar o campo (ver _open_stream).
_STREAM_USAGE_PROVIDERS = ("openai", "azure", "groq", "litellm")


def _make_provider(provider: str) -> LLMProvider:
    if provider == "stub":
        return _named(StubProvider(), "stub")

    if provider == "azure":
        if not config.AZURE_OPENAI_MODEL:
            raise RuntimeError(
                "CREW_AZURE_OPENAI_MODEL ausente (CREW_LLM_PROVIDER=azure): informe o "
                "nome do deployment do Azure OpenAI."
            )
        logger.info("[LLM] provider=azure deployment=%s", config.AZURE_OPENAI_MODEL)
        return _named(OpenAICompatProvider(
            _azure_client(timeout=config.LLM_TIMEOUT),
            config.AZURE_OPENAI_MODEL, config.LLM_TEMPERATURE, config.LLM_MAX_TOKENS,
            stream_usage=True,
        ), "azure")

    if provider == "anthropic":
        logger.info("[LLM] provider=anthropic model=%s", config.ANTHROPIC_MODEL)
        return _named(AnthropicProvider(
            _anthropic_client(timeout=config.LLM_TIMEOUT),
            config.ANTHROPIC_MODEL,
            config.LLM_MAX_TOKENS,
        ), "anthropic")

    if provider == "groq":
        from openai import OpenAI

        if not config.GROQ_API_KEY:
            raise RuntimeError(
                "CREW_GROQ_API_KEY ausente (CREW_LLM_PROVIDER=groq). "
                "Pegue a key em console.groq.com e ponha no .env."
            )
        client = OpenAI(
            base_url=config.GROQ_BASE_URL,
            api_key=config.GROQ_API_KEY,
            max_retries=config.LLM_MAX_RETRIES,
            timeout=config.LLM_TIMEOUT,
        )
        logger.info("[LLM] provider=groq model=%s", config.GROQ_MODEL)
        return _named(OpenAICompatProvider(
            client, config.GROQ_MODEL, config.LLM_TEMPERATURE, config.LLM_MAX_TOKENS,
            stream_usage=True,
        ), "groq")

    if provider == "openai":
        from openai import OpenAI

        if not config.OPENAI_API_KEY:
            raise RuntimeError(
                "OPENAI_API_KEY ausente (CREW_LLM_PROVIDER=openai). "
                "Use ollama (default) ou configure a chave."
            )
        client = OpenAI(
            api_key=config.OPENAI_API_KEY,
            max_retries=config.LLM_MAX_RETRIES,
            timeout=config.LLM_TIMEOUT,
        )
        logger.info("[LLM] provider=openai model=%s", config.OPENAI_MODEL)
        return _named(OpenAICompatProvider(
            client, config.OPENAI_MODEL, config.LLM_TEMPERATURE, config.LLM_MAX_TOKENS,
            stream_usage=True,
        ), "openai")

    if provider == "litellm":
        if not config.LITELLM_MODEL:
            raise RuntimeError(
                "CREW_LITELLM_MODEL ausente (CREW_LLM_PROVIDER=litellm): informe o alias "
                "do modelo no gateway."
            )
        logger.info("[LLM] provider=litellm model=%s", config.LITELLM_MODEL)
        return _named(OpenAICompatProvider(
            _litellm_client(timeout=config.LLM_TIMEOUT),
            config.LITELLM_MODEL, config.LLM_TEMPERATURE, config.LLM_MAX_TOKENS,
            stream_usage=True,
        ), "litellm")

    if provider == "ollama":
        from openai import OpenAI

        # max_retries também aqui: cold-load do modelo/socket local falha transiente
        # com a mesma frequência dos providers remotos.
        client = OpenAI(
            base_url=config.OLLAMA_BASE_URL, api_key="ollama",
            max_retries=config.LLM_MAX_RETRIES, timeout=config.LLM_TIMEOUT,
        )
        logger.info(
            "[LLM] provider=ollama model=%s base_url=%s",
            config.OLLAMA_MODEL, config.OLLAMA_BASE_URL,
        )
        return _named(OpenAICompatProvider(
            client, config.OLLAMA_MODEL, config.LLM_TEMPERATURE, config.LLM_MAX_TOKENS,
            reasoning_effort=config.OLLAMA_REASONING_EFFORT,
        ), "ollama")

    # Provider desconhecido é ERRO. Este ramo era o Ollama sem `if`: qualquer valor não
    # reconhecido caía nele em silêncio e a sessão inteira rodava num modelo que ninguém
    # escolheu, contra um host que no Fargate nem existe.
    raise UnknownProviderError(provider)


class UnknownProviderError(ValueError):
    """Provider fora do conjunto suportado. Nunca é substituído por outro."""

    def __init__(self, provider: str):
        super().__init__(
            f"provider '{provider}' não é suportado; use um de "
            f"{'|'.join(config.PROVIDERS)}. Este serviço não substitui a escolha por um "
            "default."
        )


def _model_for(provider: str) -> str:
    """Modelo CONFIGURADO de um provider. Sem fallback: provider desconhecido levanta,
    em vez de devolver o modelo do Ollama travestido do modelo pedido."""
    modelos = {
        "openai": config.OPENAI_MODEL,
        "groq": config.GROQ_MODEL,
        "anthropic": config.ANTHROPIC_MODEL,
        "azure": config.AZURE_OPENAI_MODEL,
        "litellm": config.LITELLM_MODEL,
        "ollama": config.OLLAMA_MODEL,
    }
    if provider not in modelos:
        raise UnknownProviderError(provider)
    return modelos[provider]


def _client_for(provider: str, *, timeout: float):
    """Client OpenAI-compat de um provider, SEM fixar modelo (reuso por build_provider)."""
    from openai import OpenAI

    if provider == "azure":
        return _azure_client(timeout=timeout)
    if provider == "litellm":
        return _litellm_client(timeout=timeout)
    if provider == "groq":
        if not config.GROQ_API_KEY:
            raise RuntimeError("CREW_GROQ_API_KEY ausente para provider=groq.")
        return OpenAI(
            base_url=config.GROQ_BASE_URL, api_key=config.GROQ_API_KEY,
            max_retries=config.LLM_MAX_RETRIES, timeout=timeout,
        )
    if provider == "openai":
        if not config.OPENAI_API_KEY:
            raise RuntimeError("OPENAI_API_KEY ausente para provider=openai.")
        return OpenAI(
            api_key=config.OPENAI_API_KEY, max_retries=config.LLM_MAX_RETRIES, timeout=timeout,
        )
    if provider == "ollama":
        return OpenAI(
            base_url=config.OLLAMA_BASE_URL, api_key="ollama",
            max_retries=config.LLM_MAX_RETRIES, timeout=timeout,
        )
    # Sexto site da mesma armadilha: este ramo também era o Ollama sem `if`, e é o
    # caminho de `build_provider` COM modelo explícito ('gemini:pro') — que nem passa
    # por `_model_for`. Um override de sessão com provider inexistente virava, calado,
    # uma chamada ao Ollama com o nome do modelo pedido.
    raise UnknownProviderError(provider)


def build_provider(spec: str) -> LLMProvider:
    """Resolve um provider a partir de um spec explícito da sessão.

    spec: 'stub' → StubProvider; 'ollama:llama3.2:3b' / 'azure:gpt-5.4' / 'groq:…' →
    provider+modelo explícitos; 'azure' (só provider) → o deployment CONFIGURADO daquele
    provider. Split no PRIMEIRO ':' (o modelo pode conter ':', ex.: llama3.2:3b).

    Spec vazio LEVANTA. Antes ele caía no provider global, e era assim que um override
    malformado vindo da sessão rodava calado no default — o chamador achava que tinha
    escolhido."""
    spec = (spec or "").strip()
    if not spec:
        raise ValueError(
            "spec de modelo vazio. Informe 'provider:modelo' (ex.: 'azure:gpt-5.4'); "
            "não há default para assumir."
        )
    if spec == "stub":
        return _named(StubProvider(), "stub")
    provider, _, model = spec.partition(":")
    provider = provider.lower()
    if provider == "stub":
        return _named(StubProvider(), "stub")
    model = model.strip() or _model_for(provider)
    if provider == "anthropic":
        logger.info("[LLM] build_provider provider=anthropic model=%s", model)
        return _named(AnthropicProvider(
            _anthropic_client(timeout=config.LLM_TIMEOUT), model, config.LLM_MAX_TOKENS
        ), "anthropic")
    if provider == "azure" and not model:
        raise RuntimeError(
            "spec 'azure' sem deployment e CREW_AZURE_OPENAI_MODEL vazio: use "
            "'azure:<deployment>' ou defina o deployment no .env."
        )
    client = _client_for(provider, timeout=config.LLM_TIMEOUT)
    logger.info("[LLM] build_provider provider=%s model=%s", provider, model)
    return _named(OpenAICompatProvider(
        client, model, config.LLM_TEMPERATURE, config.LLM_MAX_TOKENS,
        reasoning_effort=config.OLLAMA_REASONING_EFFORT if provider == "ollama" else "",
        stream_usage=provider in _STREAM_USAGE_PROVIDERS,
    ), provider)


# `available_models()` foi REMOVIDO junto com a rota `GET /squad/models` que era seu
# único chamador. Montava o catálogo de providers/modelos configurados — inclusive
# sondando o Ollama local — para o seletor da lab UI. Como o cliente não escolhe mais
# modelo, o catálogo não tem consumidor legítimo, e publicá-lo em `/squad/*` (que o ALB
# expõe sem auth) entregava a config de LLM da plataforma para a internet.


def get_synth_provider() -> LLMProvider:
    """Provider da estruturação do entregável (split de provider).

    Pode divergir do provider das fases: a estruturação é extração determinística
    (JSON → template), não criação — daí a temperatura própria.

    ⚠ Esta função NÃO suportava `azure`: o antigo ramo `else` fazia qualquer provider
    não listado virar um cliente apontando para o Ollama. Ou seja, apontar a síntese
    para o Azure no secret não bastava para consertar o entregável vazio — a chamada
    continuava indo para `localhost:11434`. Agora cada provider é explícito e o
    desconhecido levanta.
    """
    provider = config.SYNTH_PROVIDER
    model = config.SYNTH_MODEL
    timeout = config.SYNTH_TIMEOUT

    if provider == "stub":
        return _named(StubProvider(), "stub")

    if provider == "anthropic":
        logger.info("[LLM] synth provider=anthropic model=%s", model)
        return _named(AnthropicProvider(
            _anthropic_client(timeout=timeout), model, config.SYNTH_MAX_TOKENS
        ), "anthropic")

    from openai import OpenAI

    if provider == "azure":
        client = _azure_client(timeout=timeout)
    elif provider == "litellm":
        client = _litellm_client(timeout=timeout)
    elif provider == "groq":
        client = OpenAI(
            base_url=config.GROQ_BASE_URL, api_key=config.GROQ_API_KEY,
            max_retries=config.LLM_MAX_RETRIES, timeout=timeout,
        )
    elif provider == "openai":
        client = OpenAI(
            api_key=config.OPENAI_API_KEY,
            max_retries=config.LLM_MAX_RETRIES, timeout=timeout,
        )
    elif provider == "ollama":
        client = OpenAI(
            base_url=config.SYNTH_BASE_URL, api_key="ollama",
            max_retries=config.LLM_MAX_RETRIES, timeout=timeout,
        )
    else:
        raise UnknownProviderError(provider)

    logger.info("[LLM] synth provider=%s model=%s", provider, model)
    return _named(OpenAICompatProvider(
        client, model, config.SYNTH_TEMPERATURE, config.SYNTH_MAX_TOKENS,
        reasoning_effort=config.OLLAMA_REASONING_EFFORT if provider == "ollama" else "",
        stream_usage=provider in _STREAM_USAGE_PROVIDERS,
    ), provider)
