"""Orquestração assíncrona de geração de personas (SQS + Redis).

Porta request_persona_orchestration + persona_job_store(leitura) +
persistir_personas_geradas. O disparo publica na fila; o status lê do JobStore;
o callback interno (lambda) persiste as personas concluídas idempotentemente.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Optional

from personas_sinteticas_quali.domain import Persona
from personas_sinteticas_quali.ports import UnitOfWork
from personas_sinteticas_quali.ports.messaging import JobStore, OrchestrationQueue


def _ou_nulo(valor: Optional[str]) -> Optional[str]:
    """`""` -> `None`. O hash do Redis não tem NULL.

    `redis_job_store.criar_plano` (lado das lambdas) grava `grupo_id or ""`, `grupo or ""` e
    `user_id or ""` — em Redis não existe nulo. Repassar essa string vazia para o INSERT
    viola a FK de `grupo_id`:

        ForeignKeyViolationError: Key (grupo_id)=() is not present in table "grupos_persona"

    e o job inteiro fica preso em `concluido`, com as personas prontas no Redis e nenhuma
    linha no Postgres. O caminho síncrono nunca viu isso porque lá o valor é `None` de fato.
    """
    return valor or None


class OrquestracaoService:
    def __init__(
        self,
        queue: OrchestrationQueue,
        job_store: JobStore,
        uow_factory: Callable[[], UnitOfWork],
        event_bus=None,
    ) -> None:
        self._queue = queue
        self._job_store = job_store
        self._uow_factory = uow_factory
        # Opcional: avisa o SSE de grupos depois de persistir. O grupo é criado
        # antes do job, então sem o aviso o front fica com 0 personas nele.
        self._event_bus = event_bus

    async def solicitar(
        self,
        *,
        quantidade: int,
        instrucoes: str,
        grupo: Optional[str],
        grupo_id: Optional[str],
        atributos: Optional[dict],
        contexto_produto: Optional[str],
        user_id: str,
        resumo_grupo: Optional[str] = None,
        nome_grupo: Optional[str] = None,
        resumo_contexto_produto: Optional[str] = None,
    ) -> str:
        """Publica o job. Os três últimos (BG-01) seguem para a lambda de
        orquestração, que os repassa à Fase 2 da layer."""
        job_id = str(uuid.uuid4())
        await self._queue.enviar(
            {
                "job_id": job_id,
                "quantidade": quantidade,
                "instrucoes": instrucoes,
                "grupo": grupo,
                "grupo_id": grupo_id,
                "atributos": atributos,
                "contexto_produto": contexto_produto,
                "user_id": user_id,
                "resumo_grupo": resumo_grupo,
                "nome_grupo": nome_grupo,
                "resumo_contexto_produto": resumo_contexto_produto,
            }
        )
        return job_id

    async def status(self, job_id: str) -> Optional[dict]:
        return await self._job_store.buscar_status(job_id)

    async def persistir(self, job_id: str) -> int:
        """Persiste no Postgres as personas 'concluido' do job. Idempotente."""
        status = await self._job_store.buscar_status(job_id)
        if status is not None and status.get("status") == "persistido":
            return 0

        grupo = _ou_nulo(status.get("grupo")) if status else None
        grupo_id = _ou_nulo(status.get("grupo_id")) if status else None
        user_id = _ou_nulo(status.get("user_id")) if status else None

        concluidas = await self._job_store.personas_concluidas(job_id)
        total = 0
        if concluidas:
            async with self._uow_factory() as u:
                for dados_completos in concluidas:
                    perfil_basico = dados_completos.get("perfil_basico") or {}
                    nome = perfil_basico.get("nome_completo") or "Persona sem nome"
                    await u.personas.inserir(
                        Persona(
                            id=str(uuid.uuid4()),
                            nome=nome,
                            criado_em=datetime.now().isoformat(),
                            dados=dados_completos,
                            grupo=grupo,
                            grupo_id=grupo_id,
                            user_id=user_id,
                        )
                    )
                    total += 1
                await u.commit()

        await self._job_store.marcar_persistido(job_id)
        if total and user_id and self._event_bus is not None:
            await self._event_bus.publicar_mudanca(user_id)
        return total
