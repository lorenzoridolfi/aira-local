"""aira-persona-orchestration — entrypoint da Lambda de orquestração assíncrona de personas.

O evento agora é a invocação DIRETA de `aira-orchestration`
(`lambda_client.invoke(InvocationType="Event", Payload=...)`), não mais um
envelope SQS (ver design.md::Components e Tech Decisions #5): `event` já É
o payload de orquestração, publicado originalmente pela `api-personas`.

Fluxo (design.md::Error Handling Strategy):
1. `redis_job_store.criar_plano` persiste o plano do job (idempotente via
   `HSETNX` no `meta`). Se o plano já existir (`job_id` repetido — retry de
   invocação assíncrona), o fan-out é pulado para não duplicar invocações.
2. Gera os perfis básicos do lote em 1 única chamada LLM
   (`gerador_personas.gerar_perfis_basicos`). Se a contagem exata não for
   atingida (`PersonaCountError`), o job inteiro é marcado `erro` no Redis e
   nenhum fan-out ocorre.
3. Dispara 1 invocação assíncrona de `aira-persona-generate` por perfil
   (fan-out). Falha na SUBMISSÃO de 1 invoke (erro do `.invoke()`, ex.:
   throttling) marca só aquela persona como `erro` no Redis e decrementa o
   contador `pendentes` (a persona nunca vai rodar em `aira-persona-generate`
   para decrementá-lo sozinha) — as demais seguem normalmente.

Runtime alvo: Python 3.13.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any

from datetime import datetime

import boto3
import redis

import redis_job_store
from camada_psicografica import CamadaPsicografica
from gerador_personas import PersonaCountError, gerar_perfis_basicos
from llm_provider import get_llm_provider

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def _gerar_nome_grupo(instrucoes: str | None) -> str:
    """Nome de grupo derivado das instruções (ROLL-14).

    Cópia fiel de `persona_generation.py::_gerar_nome_grupo` da api-personas —
    mesma convenção de duplicação já adotada por este layer. Sem isto, um job
    disparado sem `grupo` gravava grupo VAZIO no plano e as personas nasciam
    sem agrupamento, enquanto o caminho síncrono derivava o nome. A divergência
    só aparecia depois, na listagem.
    """
    if not instrucoes:
        return f"Grupo {datetime.now().strftime('%d/%m/%Y %H:%M')}"
    palavras = [w for w in instrucoes.split() if len(w) > 3][:4]
    base = " ".join(palavras).strip().rstrip(".,;:")
    return base[:50] if base else f"Grupo {instrucoes[:30]}"


def _get_redis_client() -> redis.Redis:
    return redis.Redis(
        host=os.environ["REDIS_HOST"],
        port=int(os.environ.get("REDIS_PORT", 6379)),
    )


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """Processa a invocação direta de orquestração de personas.

    Payload esperado (mesmo schema publicado por `api-personas`, repassado
    por `aira-orchestration`):
        {"job_id": str, "quantidade": int, "instrucoes": str,
         "grupo": str | None, "grupo_id": str | None,
         "atributos": dict | None, "contexto_produto": str | None,
         "user_id": str,
         # BG-01 (opcionais; job publicado antes do deploy não os tem):
         "resumo_grupo": str | None, "nome_grupo": str | None,
         "resumo_contexto_produto": str | None}
    """
    job_id = event["job_id"]
    quantidade = event["quantidade"]
    instrucoes = event.get("instrucoes")
    # ROLL-14: grupo vazio vira nome derivado ANTES de `criar_plano`, para que o
    # plano e o fan-out carreguem exatamente o mesmo nome.
    grupo = (event.get("grupo") or "").strip() or _gerar_nome_grupo(instrucoes)
    grupo_id = event.get("grupo_id")
    atributos = event.get("atributos")
    contexto_produto = event.get("contexto_produto")
    user_id = event.get("user_id")
    # BG-02: briefing, resumo e contexto chegam à Fase 2 como no `gerar_direto_sse`
    # da api-personas — o contexto digitado vence; sem ele, o resumo da Fase 1.
    contexto_fase2 = contexto_produto or event.get("resumo_contexto_produto") or None

    logger.info("Orquestração recebida: job_id=%s quantidade=%s", job_id, quantidade)

    redis_client = _get_redis_client()

    plano_criado = redis_job_store.criar_plano(
        job_id,
        quantidade,
        grupo,
        grupo_id,
        user_id,
        contexto_produto,
        redis_client=redis_client,
    )
    if not plano_criado:
        logger.info("Job %s já possui plano — pulando fan-out (idempotência).", job_id)
        return {"job_id": job_id, "status": "ja_existia"}

    provider = get_llm_provider()
    camada = CamadaPsicografica(client=provider.client, model=provider.model)

    try:
        perfis = gerar_perfis_basicos(
            quantidade,
            atributos,
            contexto_fase2,
            camada=camada,
            perfil_grupo=instrucoes or None,
            resumo_grupo=event.get("resumo_grupo") or None,
            nome_grupo=event.get("nome_grupo") or grupo or None,
        )
    except PersonaCountError as exc:
        logger.error("Falha ao gerar perfis básicos do job %s: %s", job_id, exc)
        redis_job_store.marcar_job_erro(job_id, mensagem_erro=str(exc), redis_client=redis_client)
        return {"job_id": job_id, "status": "erro"}

    lambda_client = boto3.client("lambda")
    function_name = os.environ["PERSONA_GENERATE_FUNCTION_NAME"]

    for indice, perfil in enumerate(perfis):
        invoke_payload = {
            "job_id": job_id,
            "indice": indice,
            "perfil": perfil,
            "grupo": grupo,
            "grupo_id": grupo_id,
            "user_id": user_id,
            "contexto_produto": contexto_produto,
            "instrucoes": instrucoes,
        }
        try:
            lambda_client.invoke(
                FunctionName=function_name,
                InvocationType="Event",
                Payload=json.dumps(invoke_payload).encode("utf-8"),
            )
        except Exception as exc:  # noqa: BLE001 — falha de 1 invoke não trava o fan-out das demais
            logger.exception(
                "Falha ao invocar aira-persona-generate para job %s índice %d", job_id, indice
            )
            redis_job_store.atualizar_progresso_persona(
                job_id,
                indice,
                status="erro",
                mensagem_erro=str(exc),
                redis_client=redis_client,
            )
            redis_job_store.decrementar_pendentes(job_id, redis_client=redis_client)

    return {"job_id": job_id, "status": "fan_out_concluido", "total_personas": len(perfis)}
