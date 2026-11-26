"""Casos de uso de grupos de personas — CRUD + agregações."""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any, Optional

from personas_sinteticas_quali.domain import (
    GrupoNaoEncontrado,
    GrupoPersona,
    PersonaEmEntrevistaAtiva,
)
from personas_sinteticas_quali.application.questionario_prompts import DadosDoGrupo
from personas_sinteticas_quali.ports import UnitOfWork


class GrupoService:
    def __init__(self, uow: UnitOfWork, event_bus=None) -> None:
        self._uow = uow
        self._event_bus = event_bus  # opcional: publica mudança p/ o SSE de grupos

    async def _publicar(self, user_id: str) -> None:
        if self._event_bus is not None:
            await self._event_bus.publicar_mudanca(user_id)

    async def listar(self, tenant_id: str) -> list[dict]:
        async with self._uow as u:
            return await u.grupos.listar(tenant_id)

    async def dados_para_roteiro(
        self, grupo_id: str, tenant_id: str, *, nome: Optional[str] = None
    ) -> DadosDoGrupo:
        """O que o roteiro por foco lê do grupo: resumo, tipo, atributos e contexto.

        Grupo que não existe no tenant devolve só o nome que o front mandou: o
        roteiro sai com menos contexto, mas sai.
        """
        async with self._uow as u:
            g = await u.grupos.obter_do_tenant(grupo_id, tenant_id)
        if g is None:
            return DadosDoGrupo(nome=nome)
        briefing = g.briefing if isinstance(g.briefing, dict) else {}
        return DadosDoGrupo(
            nome=g.label or nome,
            resumo=g.description,
            atributos=_atributos_em_texto(g.attributes),
            contexto_produto=briefing.get("contexto"),
            tipo_perfil=g.tipo,
        )

    async def listar_personas_grupo(self, grupo_id: str) -> list[dict]:
        async with self._uow as u:
            return [p.detalhe() for p in await u.personas.por_grupo(grupo_id)]

    async def criar(
        self,
        *,
        label: str,
        tipo: str,
        user_id: str,
        tenant_id: str,
        description: str | None = None,
        tags: list | None = None,
        attributes: dict | None = None,
        participantes: int | None = None,
        briefing: dict | None = None,
    ) -> dict:
        grupo = GrupoPersona(
            id=str(uuid.uuid4()),
            label=label,
            tipo=tipo,
            user_id=user_id,
            criado_em=datetime.now().isoformat(),
            description=description,
            tags=tags,
            attributes=attributes,
            participantes=participantes,
            briefing=briefing,
            tenant_id=tenant_id,
        )
        async with self._uow as u:
            g = await u.grupos.criar(grupo)
            await u.commit()
        await self._publicar(user_id)
        return {
            "id": g.id,
            "label": g.label,
            "tipo": g.tipo,
            "description": g.description,
            "tags": g.tags or [],
            "participantes": g.participantes,
            "criado_em": g.criado_em,
        }

    async def atualizar(
        self,
        grupo_id: str,
        tenant_id: str,
        user_id: str,
        *,
        label: str | None = None,
        description: str | None = None,
        tags: list | None = None,
        attributes: dict | None = None,
    ) -> dict:
        # tenant_id escopa a escrita (grupo é do tenant); user_id só nomeia o
        # canal SSE do ator para refrescar a lista dele.
        async with self._uow as u:
            g = await u.grupos.atualizar(
                grupo_id,
                tenant_id,
                label=label,
                description=description,
                tags=tags,
                attributes=attributes,
            )
            if g is None:
                raise GrupoNaoEncontrado(grupo_id)
            await u.commit()
        await self._publicar(user_id)
        return {
            "id": g.id,
            "label": g.label,
            "tipo": g.tipo,
            "description": g.description,
            "tags": g.tags or [],
            "criado_em": g.criado_em,
            "atualizado_em": g.atualizado_em,
        }

    async def deletar(self, grupo_id: str, tenant_id: str, user_id: str) -> dict:
        # tenant_id escopa a exclusão (qualquer membro do tenant pode excluir);
        # user_id só nomeia o canal SSE do ator.
        async with self._uow as u:
            ativas = await u.grupos.entrevistas_ativas_do_grupo(grupo_id)
            if ativas:
                raise PersonaEmEntrevistaAtiva(
                    entrevistas_ativas=ativas,
                    message=(
                        "Não é possível excluir o grupo: há personas participando de "
                        "pesquisas em andamento."
                    ),
                )
            if not await u.grupos.deletar(grupo_id, tenant_id):
                raise GrupoNaoEncontrado(grupo_id)
            await u.commit()
        await self._publicar(user_id)
        return {"status": "ok"}


# Separador de tags no `value` do chip (BG-08). Com ele, uma tag pode ter vírgula
# ("R$ 3,4 mil a R$ 8,0 mil |" = tag única, marcada pelo "|" no fim). Valor sem
# "|" é do formato antigo, com as tags juntas por ", ".
_SEPARADOR_DE_TAGS = "|"


def _valor_do_chip(valor: Any) -> Any:
    """`value` do chip em texto para o prompt: "A | B" → "A, B"; "A, B |" → "A, B";
    sem "|" (legado ou não-texto) volta como veio."""
    if not isinstance(valor, str) or _SEPARADOR_DE_TAGS not in valor:
        return valor
    return ", ".join(t.strip() for t in valor.split(_SEPARADOR_DE_TAGS) if t.strip())


def _atributos_em_texto(attributes: Any) -> Optional[str]:
    """Os chips do briefing viram "rótulo: valor", um por linha.

    O front grava `attributes` como lista de chips ({label, value, ...}); grupo
    antigo pode ter um dict. O que não for nenhum dos dois vai como JSON.
    """
    if not attributes:
        return None
    if isinstance(attributes, list):
        linhas = []
        for a in attributes:
            if not isinstance(a, dict):
                continue
            rotulo, valor = str(a.get("label") or "").strip(), _valor_do_chip(a.get("value"))
            if rotulo and valor not in (None, "", []):
                linhas.append(f"{rotulo}: {valor}")
        return "\n".join(linhas) or None
    if isinstance(attributes, dict):
        return "\n".join(f"{k}: {v}" for k, v in attributes.items()) or None
    return json.dumps(attributes, ensure_ascii=False)
