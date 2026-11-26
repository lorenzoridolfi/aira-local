"""Casos de uso de preview de personas — geração (não-SSE) + CRUD."""

from __future__ import annotations

from personas_sinteticas_quali.application.geracao import GeradorPersonas, make_camada
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_PROFILES,
    llm_operation_scope,
)
from personas_sinteticas_quali.domain import PreviewNaoEncontrado
from personas_sinteticas_quali.ports import LLMClient, UnitOfWork


class PreviewService:
    def __init__(self, uow: UnitOfWork) -> None:
        self._uow = uow

    async def gerar_preview(
        self,
        quantidade: int,
        instrucoes: str,
        *,
        llm: LLMClient,
        grupo: str | None = None,
        atributos: dict | None = None,
        user_id: str | None = None,
        tenant_id: str | None = None,
    ) -> list[dict]:
        """Etapa 2 (perfis) sem construir identidades; persiste e devolve os perfis."""
        gerador = GeradorPersonas(make_camada(llm))
        with llm_operation_scope(OP_PERSONA_PROFILES):
            # Briefing carimbado já no preview (BG-04): o confirmar não refaz a Fase 2.
            perfis = await gerador._gerar_perfis_basicos(
                quantidade, atributos=atributos, perfil_grupo=instrucoes or None
            )
        async with self._uow as u:
            await u.previews.salvar(
                perfis,
                instrucoes=instrucoes,
                grupo=grupo,
                user_id=user_id,
                tenant_id=tenant_id,
            )
            await u.commit()
        return perfis

    async def listar(self, user_id: str) -> list[dict]:
        async with self._uow as u:
            previews = await u.previews.listar(user_id)
        return [
            {
                "id": p.id,
                "perfil": p.perfil,
                "criado_em": p.criado_em,
                "instrucoes": p.instrucoes,
                "grupo": p.grupo,
            }
            for p in previews
        ]

    async def atualizar(self, preview_id: str, perfil: dict, user_id: str) -> dict:
        async with self._uow as u:
            if not await u.previews.atualizar(preview_id, perfil, user_id):
                raise PreviewNaoEncontrado(preview_id)
            await u.commit()
        return {"status": "ok"}

    async def deletar(self, preview_id: str, user_id: str) -> dict:
        async with self._uow as u:
            if not await u.previews.deletar(preview_id, user_id):
                raise PreviewNaoEncontrado(preview_id)
            await u.commit()
        return {"status": "ok"}

    async def limpar(self, user_id: str) -> dict:
        async with self._uow as u:
            await u.previews.limpar(user_id)
            await u.commit()
        return {"status": "ok"}
