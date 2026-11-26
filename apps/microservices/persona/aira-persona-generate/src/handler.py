"""aira-persona-generate — entrypoint da Lambda invocada diretamente por
`aira-persona-orchestration` (uma invocação por persona do lote,
`InvocationType=Event`, sem envelope SQS).

Contrato de entrada (mudança em relação ao scaffold anterior, que consumia
SQS em lote — ver `tests/test_handler.py` para a versão anterior no
histórico do git): `event` é o payload direto de UMA persona:

    {
        "job_id": str,
        "indice": int,
        "perfil": dict,
        "grupo": str | None,
        "grupo_id": str | None,
        "user_id": str,
        "contexto_produto": str | None,
        "instrucoes": str | None,
    }

Fluxo: constrói a persona completa via `persona_worker.construir_persona`
(domain layer), atualiza o progresso dessa persona no Redis
(`redis_job_store`, domain layer), decrementa atomicamente o contador
`pendentes` do job (`redis_job_store.decrementar_pendentes`) e, se esta for
a última invocação do job (retorno `0`), notifica a api-personas via
callback HTTP interno.

Progresso fino (ROLL-16): `construir_persona` recebe `on_etapa`, e cada etapa
concluída grava `sub_etapa` na hash da persona. É desse campo que o SSE do job
na api-personas deriva a barra de progresso granular — sem ele, a barra só
consegue contar personas inteiras.

Runtime alvo: Python 3.13. Layers (ver template.yaml — task T18):
`aira-deps-layer` (openai/pydantic/redis) + `aira-persona-domain-layer`
(persona_worker/redis_job_store/camada_psicografica/llm_provider).

Env vars necessárias (documentadas aqui; provisionamento real é T18):
`REDIS_HOST`, `REDIS_PORT`, `API_INTERNAL_BASE_URL`,
`INTERNAL_ORCHESTRATION_TOKEN`.

Escolha de client HTTP para o callback: `urllib.request` (stdlib), não
`httpx`/`requests`. Esta lambda não tem `requirements.txt` de produção
próprio — suas dependências de terceiros vêm inteiramente das layers
(`aira-deps-layer`, que hoje publica `openai`/`pydantic`/`redis`, não
`httpx`). Uma única chamada POST simples (sem streaming, sem retry
sofisticado) não justifica adicionar uma dependência nova só para isso.
"""

from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.request
from typing import Any

from persona_worker import construir_persona
import redis_job_store

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def _get_redis_client() -> Any:
    """Cria o client Redis (import lazy — `redis` vem do `aira-deps-layer`)."""
    import redis

    return redis.Redis(
        host=os.environ["REDIS_HOST"],
        port=int(os.environ.get("REDIS_PORT", "6379")),
    )


def _montar_camada() -> Any:
    """Resolve o provider LLM e instancia `CamadaPsicografica` (import lazy)."""
    from camada_psicografica import CamadaPsicografica
    from llm_provider import get_llm_provider

    provider = get_llm_provider()
    return CamadaPsicografica(client=provider.client, model=provider.model)


def _notificar_conclusao(job_id: str) -> None:
    """POST no callback interno da api-personas avisando que o job terminou.

    Falha aqui (timeout, conexão recusada, HTTP de erro) é logada mas nunca
    propagada: os dados da(s) persona(s) já estão salvos no Redis, e o TTL
    de 24h cobre uma tentativa de reprocessamento manual.
    """
    base_url = os.environ["API_INTERNAL_BASE_URL"].rstrip("/")
    url = f"{base_url}/personas/interno/orquestracao/{job_id}/concluido"
    request = urllib.request.Request(
        url,
        method="POST",
        data=json.dumps({"job_id": job_id}).encode("utf-8"),
        headers={
            "X-Internal-Token": os.environ.get("INTERNAL_ORCHESTRATION_TOKEN", ""),
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            logger.info(
                "Callback de conclusão enviado (job=%s, status=%s)", job_id, response.status,
            )
    except Exception:  # noqa: BLE001 — falha do callback não derruba a lambda
        logger.exception("Falha ao notificar conclusão do job %s via callback HTTP", job_id)


def lambda_handler(event: dict[str, Any], context: Any) -> None:
    """Processa a construção de UMA persona a partir de uma invocação direta.

    Não espera envelope SQS (`event["Records"]`) — `event` já é o payload da
    persona (ver docstring do módulo).
    """
    job_id = event["job_id"]
    indice = event["indice"]
    perfil = event["perfil"]
    grupo = event.get("grupo")
    grupo_id = event.get("grupo_id")
    user_id = event.get("user_id")
    contexto_produto = event.get("contexto_produto")
    instrucoes = event.get("instrucoes")

    redis_client = _get_redis_client()

    logger.info("Iniciando construção da persona %s do job %s", indice, job_id)
    redis_job_store.atualizar_progresso_persona(
        job_id, indice, status="em_andamento", redis_client=redis_client,
    )

    def _registrar_etapa(chave: str) -> None:
        """Grava a etapa concluída. Erro aqui é engolido pelo próprio worker."""
        redis_job_store.atualizar_progresso_persona(
            job_id,
            indice,
            status="em_andamento",
            sub_etapa=chave,
            nome=perfil.get("nome_completo") or "",
            redis_client=redis_client,
        )

    try:
        camada = _montar_camada()
        dados_completos = construir_persona(
            perfil, grupo, grupo_id, user_id, contexto_produto, camada=camada,
            instrucoes=instrucoes, on_etapa=_registrar_etapa,
        )
    except Exception as exc:  # noqa: BLE001 — isolamento por persona (ORCH-10)
        logger.exception("Falha ao construir a persona %s do job %s", indice, job_id)
        redis_job_store.atualizar_progresso_persona(
            job_id,
            indice,
            status="erro",
            # ROLL-17: o TIPO da exceção é o que distingue throttling do provider
            # (RateLimitError) de erro de parse — `str(exc)` sozinho não distingue.
            mensagem_erro=f"{type(exc).__name__}: {exc}",
            redis_client=redis_client,
        )
    else:
        redis_job_store.salvar_dados_persona(
            job_id, indice, dados_completos, redis_client=redis_client,
        )
    finally:
        # DECR atômico roda sempre — sucesso ou erro — para o job nunca
        # travar esperando esta persona (ver design.md::Error Handling Strategy).
        pendentes = redis_job_store.decrementar_pendentes(job_id, redis_client=redis_client)

    if pendentes == 0:
        logger.info("Última persona do job %s concluída — notificando api-personas", job_id)
        redis_job_store.marcar_job_concluido(job_id, redis_client=redis_client)
        _notificar_conclusao(job_id)
