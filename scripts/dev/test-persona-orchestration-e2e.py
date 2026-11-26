#!/usr/bin/env python3
"""Simula localmente o pipeline assíncrono de geração de personas
(feature `.specs/features/personas-orquestracao-assincrona/`), encadeando
as 3 lambdas de verdade (aira-orchestration -> aira-persona-orchestration ->
aira-persona-generate) num único processo Python, sem precisar de Lambda,
SQS ou VPC reais.

⚠️ CORREÇÃO (26/08/2026): a justificativa original deste script dizia que "o ministack
local não emula o data-plane de Lambda nem VPC, então rodar de verdade na AWS emulada
não é viável localmente". **A parte sobre Lambda está errada** — medido na ministack
3.0.0.dev: CreateFunction, Invoke (sync e `InvocationType=Event`), PublishLayerVersion e
event source mapping de SQS funcionam. Para rodar a cadeia DE VERDADE (fila real, fan-out
concorrente de verdade, 3 funções separadas), use:

    node scripts/dev/provision-orchestration-local.mjs

e veja `.specs/features/personas-orquestracao-ministack/`. Só a VPC continua sem emulação
— e localmente ela é dispensável, porque a rede do Docker já conecta lambda ↔ Redis ↔ host.

Este script continua valendo para o que ele faz melhor: roda **sem Docker**, encadeia tudo
em UM processo (ponto de parada do debugger atravessa as 3 lambdas) e não precisa
empacotar layer nenhum. O que ele NÃO consegue mostrar é o paralelismo: as invocações aqui
são sequenciais. Ele chama `lambda_handler` de cada função diretamente e substitui
`boto3.client("lambda").invoke(...)` por uma chamada síncrona ao handler seguinte.

Pré-requisitos:
  1. `docker compose up -d redis` (e `postgres` se quiser testar a
     persistência final via a api-personas rodando de verdade).
  2. Um Python com boto3/redis/openai/pydantic instalados. O venv da
     aira-persona-orchestration já tem tudo isso (criado pela task T15):
         apps/microservices/persona/aira-persona-orchestration/.venv/bin/python \\
             scripts/dev/test-persona-orchestration-e2e.py --mock-llm
  3. (Opcional) api-personas rodando (`uvicorn main:app --port 5802`) para
     receber o callback de conclusão de verdade e persistir no Postgres.
     Sem isso, o script ainda mostra o estado final no Redis, só que o
     callback HTTP falha (logado, não derruba nada — mesmo comportamento
     de produção documentado no handler).

Uso:
  python scripts/dev/test-persona-orchestration-e2e.py --mock-llm
  python scripts/dev/test-persona-orchestration-e2e.py --quantidade 2   # usa LLM real (precisa de OPENAI_API_KEY)
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
import uuid
from pathlib import Path
from types import ModuleType
from typing import Any
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[2]
DOMAIN_LAYER_PYTHON = REPO_ROOT / "apps/microservices/layers/aira-persona-domain-layer/python"
MICROSERVICES = REPO_ROOT / "apps/microservices"

HANDLERS = {
    "aira-orchestration": MICROSERVICES / "aira-orchestration/src/handler.py",
    "aira-persona-orchestration": MICROSERVICES / "persona/aira-persona-orchestration/src/handler.py",
    "aira-persona-generate": MICROSERVICES / "persona/aira-persona-generate/src/handler.py",
}


def _carregar_handler(nome: str, caminho: Path) -> ModuleType:
    """Carrega um handler.py sob um nome de módulo único (os 3 arquivos se
    chamam `handler.py` — importar todos como `import handler` colidiria no
    sys.modules)."""
    spec = importlib.util.spec_from_file_location(f"_e2e_{nome.replace('-', '_')}", caminho)
    modulo = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = modulo
    spec.loader.exec_module(modulo)
    return modulo


def _fake_pydantic_instance(model_cls, _depth: int = 0):
    """Constrói uma instância válida (respeitando tipos/constraints básicos)
    de qualquer BaseModel Pydantic v2, sem precisar conhecer os campos de
    antemão. Usado só no modo --mock-llm para substituir as respostas de LLM
    por dados sintéticos, gratuito e offline — não tenta ser realista."""
    from typing import Literal, Union, get_args, get_origin

    import annotated_types
    from pydantic import BaseModel

    if _depth > 8:
        raise RecursionError(f"Fake instance recursion too deep for {model_cls}")

    def fake_value(annotation, field_info=None, depth=0):
        origin = get_origin(annotation)
        args = get_args(annotation)

        if origin is Union:
            nao_none = [a for a in args if a is not type(None)]
            return fake_value(nao_none[0], field_info, depth) if nao_none else None

        if origin is list:
            item_type = args[0] if args else str
            min_len, max_len = 1, None
            for m in getattr(field_info, "metadata", []) or []:
                if isinstance(m, annotated_types.MinLen):
                    min_len = m.min_length
                if isinstance(m, annotated_types.MaxLen):
                    max_len = m.max_length
            n = max(min_len, 1)
            if max_len is not None:
                n = min(n, max_len)
            return [fake_value(item_type, None, depth + 1) for _ in range(n)]

        if origin is Literal:
            return args[0]

        if isinstance(annotation, type) and issubclass(annotation, BaseModel):
            return _fake_pydantic_instance(annotation, depth + 1)

        if annotation is int:
            lo, hi = 1, None
            for m in getattr(field_info, "metadata", []) or []:
                if isinstance(m, annotated_types.Ge):
                    lo = m.ge
                if isinstance(m, annotated_types.Gt):
                    lo = m.gt + 1
                if isinstance(m, annotated_types.Le):
                    hi = m.le
            return min(lo, hi) if hi is not None else lo
        if annotation is float:
            return 1.0
        if annotation is bool:
            return True
        return "mock"

    kwargs = {nome: fake_value(campo.annotation, campo) for nome, campo in model_cls.model_fields.items()}
    return model_cls(**kwargs)


def _instalar_mock_llm(camada_psicografica_mod: ModuleType):
    """Substitui CamadaPsicografica._llm_structured por um gerador de dados
    sintéticos — cobre TODAS as 6 chamadas LLM do pipeline (perfis básicos +
    5 etapas por persona), já que todas passam por este único método."""

    def fake_llm_structured(self, *, messages, response_model, temperature=0.0, **kwargs):
        return _fake_pydantic_instance(response_model)

    return patch.object(camada_psicografica_mod.CamadaPsicografica, "_llm_structured", fake_llm_structured)


def _boto3_lambda_stub(handlers_por_nome: dict[str, ModuleType]):
    """Substitui boto3.client("lambda").invoke por uma chamada síncrona,
    direto no handler certo, resolvendo o nome da função por prefixo (o
    payload real usa `aira-persona-orchestration-dev`/`aira-persona-generate-dev`;
    aqui não criamos ambiente/env real, só mapeamos pelo prefixo do nome).

    Também stuba `boto3.client("secretsmanager")`: desde o commit 4c337394 a
    `aira-orchestration` não lê mais o nome da função de uma env var — resolve
    `PERSONA_ORCHESTRATION_FUNCTION_NAME` no Secrets Manager. Sem este stub o
    script morre em `KeyError: ORCHESTRATION_CONFIG_SECRET_ARN` antes do
    primeiro invoke, e o lote inteiro volta como `batchItemFailures`.
    """

    class _FakeLambdaClient:
        def invoke(self, *, FunctionName: str, InvocationType: str, Payload: bytes):
            for prefixo, modulo in handlers_por_nome.items():
                if FunctionName.startswith(prefixo):
                    evento = json.loads(Payload)
                    print(f"  -> invoke síncrono simulado: {FunctionName}")
                    modulo.lambda_handler(evento, None)
                    return {"StatusCode": 202}
            raise RuntimeError(f"Nenhum handler mapeado para FunctionName={FunctionName!r}")

    class _FakeSecretsManagerClient:
        def get_secret_value(self, *, SecretId: str):
            return {
                "SecretString": json.dumps(
                    {
                        "PERSONA_ORCHESTRATION_FUNCTION_NAME": os.environ[
                            "PERSONA_ORCHESTRATION_FUNCTION_NAME"
                        ]
                    }
                )
            }

    def fake_boto3_client(service_name, *args, **kwargs):
        if service_name == "lambda":
            return _FakeLambdaClient()
        if service_name == "secretsmanager":
            return _FakeSecretsManagerClient()
        raise RuntimeError(
            f"boto3.client({service_name!r}) não mockado neste script — só 'lambda' e 'secretsmanager'"
        )

    return patch("boto3.client", side_effect=fake_boto3_client)


def _imprimir_estado_redis(job_id: str, total_personas: int):
    import os

    import redis

    r = redis.Redis(host=os.environ["REDIS_HOST"], port=int(os.environ["REDIS_PORT"]))
    meta = r.hgetall(f"persona_job:{job_id}:meta")
    print(f"\n--- Estado final no Redis (job {job_id}) ---")
    print("meta:", {k.decode(): v.decode() for k, v in meta.items()})
    for i in range(total_personas):
        persona = r.hgetall(f"persona_job:{job_id}:persona:{i}")
        campos = {k.decode(): v.decode() for k, v in persona.items()}
        if "dados_completos" in campos:
            campos["dados_completos"] = f"<{len(campos['dados_completos'])} bytes JSON>"
        print(f"persona[{i}]:", campos)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--quantidade", type=int, default=1, help="Nº de personas no lote (default: 1)")
    parser.add_argument("--mock-llm", action="store_true", help="Substitui as chamadas LLM por dados sintéticos (offline, grátis)")
    parser.add_argument("--grupo-id", default=None)
    parser.add_argument("--redis-host", default="localhost")
    parser.add_argument("--redis-port", type=int, default=6379)
    args = parser.parse_args()

    import os

    os.environ.setdefault("REDIS_HOST", args.redis_host)
    os.environ.setdefault("REDIS_PORT", str(args.redis_port))
    os.environ.setdefault("PERSONA_ORCHESTRATION_FUNCTION_NAME", "aira-persona-orchestration-dev")
    # Referência (não segredo) exigida pelo handler da aira-orchestration; o valor
    # em si vem do _FakeSecretsManagerClient acima.
    os.environ.setdefault(
        "ORCHESTRATION_CONFIG_SECRET_ARN",
        "arn:aws:secretsmanager:us-east-1:000000000000:secret:local/aira/orchestration-config",
    )
    os.environ.setdefault("PERSONA_GENERATE_FUNCTION_NAME", "aira-persona-generate-dev")
    os.environ.setdefault("API_INTERNAL_BASE_URL", "http://localhost:5802")
    os.environ.setdefault("INTERNAL_ORCHESTRATION_TOKEN", "dev-local-token")

    if args.mock_llm:
        # get_llm_provider() instancia um client OpenAI real mesmo em modo mock
        # (só as *chamadas* são substituídas por _instalar_mock_llm) — uma
        # chave dummy é suficiente, nunca sai uma requisição de verdade.
        os.environ.setdefault("OPENAI_API_KEY", "sk-mock-key-for-local-e2e-test")
    elif not (os.environ.get("OPENAI_API_KEY") or os.environ.get("AZURE_OPENAI_API_KEY")):
        print(
            "Sem --mock-llm e sem OPENAI_API_KEY/AZURE_OPENAI_API_KEY no ambiente.\n"
            "Rode com --mock-llm para simular offline, ou exporte uma chave real."
        )
        return 1
    os.environ.setdefault("LLM_PROVIDER", "openai")
    os.environ.setdefault("LLM_MODEL", "gpt-4o-mini")

    sys.path.insert(0, str(DOMAIN_LAYER_PYTHON))

    handlers = {nome: _carregar_handler(nome, caminho) for nome, caminho in HANDLERS.items()}
    handlers_por_prefixo = {
        "aira-persona-orchestration": handlers["aira-persona-orchestration"],
        "aira-persona-generate": handlers["aira-persona-generate"],
    }

    import camada_psicografica  # noqa: E402 — só resolve depois do sys.path.insert acima

    job_id = str(uuid.uuid4())
    payload = {
        "job_id": job_id,
        "quantidade": args.quantidade,
        "instrucoes": "Público jovem urbano interessado em tecnologia",
        "grupo": None,
        "grupo_id": args.grupo_id,
        "atributos": {
            "tipo_publico": "B2C",
            "genero": {"Masculino": 50, "Feminino": 50},
            "faixa_etaria": {"25-34": 100},
        },
        "contexto_produto": "App de delivery",
        "user_id": "local-test-user",
    }
    evento_sqs = {"Records": [{"messageId": "local-test-msg-1", "body": json.dumps(payload)}]}

    print(f"Job de teste: {job_id} (quantidade={args.quantidade}, mock_llm={args.mock_llm})")

    with _boto3_lambda_stub(handlers_por_prefixo):
        if args.mock_llm:
            with _instalar_mock_llm(camada_psicografica):
                resultado = handlers["aira-orchestration"].lambda_handler(evento_sqs, None)
        else:
            resultado = handlers["aira-orchestration"].lambda_handler(evento_sqs, None)

    print("Resultado do aira-orchestration:", resultado)
    _imprimir_estado_redis(job_id, args.quantidade)

    print(
        "\nSe a api-personas estiver rodando em http://localhost:5802 com o "
        "mesmo REDIS_HOST/PORT e INTERNAL_ORCHESTRATION_TOKEN=dev-local-token, "
        "o callback de conclusão já deve ter persistido as personas no "
        "Postgres — confira via GET /personas/orquestracao/{job}/status "
        "(header x-user-sub) ou consultando a tabela personas diretamente."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
