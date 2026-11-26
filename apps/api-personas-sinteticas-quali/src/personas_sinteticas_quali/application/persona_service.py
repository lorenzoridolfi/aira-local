"""Casos de uso de personas — CRUD + geração de atributos (não-SSE).

Orquestra a Unit of Work (domínio/persistência) e o motor de geração. A geração
por streaming (SSE) fica em persona_generation (T14b). Sem HTTP, sem SQL.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from personas_sinteticas_quali.application.geracao import GeradorPersonas, make_camada
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_ATTRIBUTES,
    llm_operation_scope,
)
from personas_sinteticas_quali.domain import (
    PayloadVazio,
    Persona,
    PersonaEmEntrevistaAtiva,
    PersonaNaoEncontrada,
)
from personas_sinteticas_quali.ports import LLMClient, UnitOfWork


class PersonaService:
    def __init__(self, uow: UnitOfWork) -> None:
        self._uow = uow

    async def listar(self, user_id: str) -> list[dict]:
        async with self._uow as u:
            return [p.resumo() for p in await u.personas.listar(user_id)]

    async def obter(self, persona_id: str, user_id: str) -> dict:
        async with self._uow as u:
            p = await u.personas.obter(persona_id, user_id)
        if p is None:
            raise PersonaNaoEncontrada(persona_id)
        return p.detalhe()

    async def salvar(
        self,
        nome: str,
        dados: dict,
        user_id: str | None = None,
        tenant_id: str | None = None,
    ) -> dict:
        persona = Persona(
            id=str(uuid.uuid4()),
            nome=nome,
            criado_em=datetime.now().isoformat(),
            dados=dados or {},
            user_id=user_id,
            tenant_id=tenant_id,
        )
        async with self._uow as u:
            await u.personas.criar(persona)
            await u.commit()
        return {"id": persona.id, "nome": nome, "criado_em": persona.criado_em}

    _MSG_BLOQUEIO = (
        "Não é possível excluir: há personas participando de pesquisas em andamento."
    )

    async def deletar(self, persona_id: str, user_id: str) -> dict:
        async with self._uow as u:
            bloqueios = await u.personas.bloqueios_em_pesquisa_ativa([persona_id])
            if bloqueios:
                raise PersonaEmEntrevistaAtiva(
                    personas_bloqueadas=list(bloqueios.keys()),
                    entrevistas_ativas=list({e for v in bloqueios.values() for e in v}),
                    message=self._MSG_BLOQUEIO,
                )
            if not await u.personas.deletar(persona_id, user_id):
                raise PersonaNaoEncontrada(persona_id)
            await u.commit()
        return {"status": "ok", "message": "Persona deletada com sucesso"}

    async def atualizar_grupo_persona(
        self, persona_id: str, grupo: str | None, user_id: str
    ) -> dict:
        async with self._uow as u:
            if not await u.personas.atualizar_grupo(persona_id, grupo, user_id):
                raise PersonaNaoEncontrada(persona_id)
            await u.commit()
        return {"status": "ok"}

    async def bulk_delete(self, ids: list[str], user_id: str) -> dict:
        if not ids:
            raise PayloadVazio("nenhum id fornecido")
        async with self._uow as u:
            bloqueios = await u.personas.bloqueios_em_pesquisa_ativa(ids)
            if bloqueios:
                raise PersonaEmEntrevistaAtiva(
                    personas_bloqueadas=list(bloqueios.keys()),
                    entrevistas_ativas=list({e for v in bloqueios.values() for e in v}),
                    message=self._MSG_BLOQUEIO,
                )
            n = await u.personas.bulk_delete(ids, user_id)
            await u.commit()
        return {"status": "ok", "deletadas": n}

    async def bulk_grupo(self, ids: list[str], grupo: str | None, user_id: str) -> dict:
        if not ids:
            raise PayloadVazio("nenhum id fornecido")
        async with self._uow as u:
            n = await u.personas.bulk_grupo(ids, grupo, user_id)
            await u.commit()
        return {"status": "ok", "atualizadas": n}

    async def por_ids(self, ids: list[str], user_id: str) -> list[Persona]:
        async with self._uow as u:
            return await u.personas.por_ids(ids, user_id)

    async def gerar_atributos(
        self,
        quantidade: int,
        instrucoes: str,
        *,
        llm: LLMClient,
        tipo_publico: str | None = None,
        nome_grupo: str | None = None,
        perfil_personas: str | None = None,
        contexto_produto: str | None = None,
    ) -> dict:
        """Etapa 1 (Briefing v3) — delega ao GeradorPersonas."""
        gerador = GeradorPersonas(make_camada(llm))
        with llm_operation_scope(OP_PERSONA_ATTRIBUTES):
            return await gerador._gerar_atributos(
                instrucoes,
                quantidade,
                tipo_publico=tipo_publico,
                nome_grupo=nome_grupo,
                perfil_personas=perfil_personas,
                contexto_produto=contexto_produto,
            )
