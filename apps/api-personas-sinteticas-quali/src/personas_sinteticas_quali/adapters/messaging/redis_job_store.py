"""Adapter JobStore — leitura das chaves Redis da orquestração (async).

Porta `services/persona_job_store.py`. Só lê o meta/personas do job e marca
`persistido`; a escrita do plano/progresso é das lambdas.
"""

from __future__ import annotations

import json
from typing import Optional


def _key_meta(job_id: str) -> str:
    return f"persona_job:{job_id}:meta"


def _key_persona(job_id: str, indice: int) -> str:
    return f"persona_job:{job_id}:persona:{indice}"


def _decode(value):
    return value.decode("utf-8") if isinstance(value, bytes) else value


def _decode_hash(raw: dict) -> dict:
    return {_decode(k): _decode(v) for k, v in raw.items()}


class RedisJobStore:
    def __init__(self, redis_client) -> None:
        self._r = redis_client

    async def buscar_status(self, job_id: str) -> Optional[dict]:
        meta_key = _key_meta(job_id)
        if not await self._r.exists(meta_key):
            return None
        meta = _decode_hash(await self._r.hgetall(meta_key))
        total_personas = int(meta.get("total_personas", 0))
        personas = []
        for indice in range(total_personas):
            persona = _decode_hash(await self._r.hgetall(_key_persona(job_id, indice)))
            persona["indice"] = indice
            personas.append(persona)
        return {**meta, "job_id": job_id, "personas": personas}

    async def personas_concluidas(self, job_id: str) -> list[dict]:
        status = await self.buscar_status(job_id)
        if status is None:
            return []
        concluidas = []
        for persona in status["personas"]:
            if persona.get("status") != "concluido":
                continue
            dados_completos = persona.get("dados_completos")
            if dados_completos:
                concluidas.append(json.loads(dados_completos))
        return concluidas

    async def marcar_persistido(self, job_id: str) -> None:
        await self._r.hset(_key_meta(job_id), "status", "persistido")
