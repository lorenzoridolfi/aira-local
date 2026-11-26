"""Leitura do catálogo aira-squad (Experts, Squads e satélites) em PostgreSQL/RDS
(schema default `crew`), via SQLAlchemy async — mesma camada funcional do `store.py`.

Superfície SÓ de leitura nesta onda (a spec pede endpoints GET). Cada função devolve
**dicts já em camelCase**, no shape dos tipos do front (`apps/web/.../aira-squad/types.ts`),
para o router (`routes/catalog.py`) responder sem tradução extra — como `routes/squads.py`,
que já devolve dicts crus.

Campos JSON são desserializados aqui (`json.loads`); flags `Integer` 0/1 viram `bool`.
Campos opcionais ausentes (None) são **omitidos** do dict, espelhando a semântica de
"ausente" do mock (ex.: `avatarUrl` ausente ⇒ o front cai no DiceBear).

Blindagem contra cancelamento fica em `db.read` (`asyncio.shield`), como no `store.py`.
"""

from __future__ import annotations

import json
from typing import Optional

from sqlalchemy import select

import db
from models import (
    ExpertORM,
    ExpertSkillORM,
    SquadEditGrantORM,
    SquadMemberORM,
    SquadORM,
    SquadSuggestionORM,
    TriageScriptLineORM,
)


def _jarr(value: Optional[str]) -> list:
    """JSON list em Text → list Python ([] quando None/vazio)."""
    return json.loads(value) if value else []


# ── Experts ──────────────────────────────────────────────────────────────────


def _skill_dict(row: ExpertSkillORM) -> dict:
    d = {
        "id": row.id,
        "name": row.name,
        "description": row.description,
        "icon": row.icon,
        "files": _jarr(row.files),
        "folders": _jarr(row.folders),
    }
    if row.aira_native:                       # airaNative? — só quando verdadeiro
        d["airaNative"] = True
    return d


def _expert_dict(row: ExpertORM, skills: list[ExpertSkillORM]) -> dict:
    d = {
        "id": row.id,
        "name": row.name,
        "role": row.role,
        "description": row.description,
        "traits": _jarr(row.traits),
        "sexo": row.sexo,
        "idade": row.idade,
        "tone": row.tone,
        "skills": [_skill_dict(s) for s in skills],
    }
    # Opcionais: omitidos quando ausentes (semântica do mock).
    if row.kind is not None:
        d["kind"] = row.kind
    if row.group is not None:
        d["group"] = row.group
    if row.recipe_role is not None:
        d["recipeRole"] = row.recipe_role
    if row.archetype is not None:
        d["archetype"] = row.archetype
    if row.avatar_url is not None:
        d["avatarUrl"] = row.avatar_url
    kids = _jarr(row.knowledge_ids)
    if kids:
        d["knowledgeIds"] = kids
    return d


async def list_experts() -> list[dict]:
    """Todos os experts vivos (deleted=0), ordenados por `ordinal`, com suas skills
    (também ordenadas). Uma consulta por tabela, agrupamento em memória."""
    async def _op(s):
        experts = (
            await s.execute(
                select(ExpertORM).where(ExpertORM.deleted == 0).order_by(ExpertORM.ordinal)
            )
        ).scalars().all()
        skills = (
            await s.execute(select(ExpertSkillORM).order_by(ExpertSkillORM.ordinal))
        ).scalars().all()
        by_expert: dict[str, list[ExpertSkillORM]] = {}
        for sk in skills:
            by_expert.setdefault(sk.expert_id, []).append(sk)
        return [_expert_dict(e, by_expert.get(e.id, [])) for e in experts]

    return await db.read(_op)


async def get_expert(expert_id: str) -> Optional[dict]:
    async def _op(s):
        row = await s.get(ExpertORM, expert_id)
        if row is None or row.deleted:
            return None
        skills = (
            await s.execute(
                select(ExpertSkillORM)
                .where(ExpertSkillORM.expert_id == expert_id)
                .order_by(ExpertSkillORM.ordinal)
            )
        ).scalars().all()
        return _expert_dict(row, skills)

    return await db.read(_op)


# ── Squads ───────────────────────────────────────────────────────────────────


def _squad_dict(row: SquadORM, members: list[SquadMemberORM]) -> dict:
    d = {
        "id": row.id,
        "name": row.name,
        "mission": row.mission,
        "status": row.status or "live",
        "leadId": row.lead_id,
        "leadTitle": row.lead_title,
        "keywords": _jarr(row.keywords),
        "members": [
            {"expertId": m.expert_id, "skillIds": _jarr(m.skill_ids)} for m in members
        ],
    }
    if row.category is not None:
        d["category"] = row.category
    kids = _jarr(row.knowledge_ids)
    if kids:
        d["knowledgeIds"] = kids
    if row.engine_slug is not None:
        d["engineSlug"] = row.engine_slug          # extra ao tipo do front (mapa hub→motor)
    return d


async def list_squads(status: str = "live") -> list[dict]:
    """Squads vivos (deleted=0) por `status` ('live'|'preview'|'all'), ordenados por
    `ordinal`, cada um com seus membros (na ordem)."""
    async def _op(s):
        stmt = select(SquadORM).where(SquadORM.deleted == 0)
        if status != "all":
            stmt = stmt.where(SquadORM.status == status)
        squads = (await s.execute(stmt.order_by(SquadORM.ordinal))).scalars().all()
        members = (
            await s.execute(select(SquadMemberORM).order_by(SquadMemberORM.ordinal))
        ).scalars().all()
        by_squad: dict[str, list[SquadMemberORM]] = {}
        for m in members:
            by_squad.setdefault(m.squad_id, []).append(m)
        return [_squad_dict(q, by_squad.get(q.id, [])) for q in squads]

    return await db.read(_op)


async def get_squad(squad_id: str) -> Optional[dict]:
    async def _op(s):
        row = await s.get(SquadORM, squad_id)
        if row is None or row.deleted:
            return None
        members = (
            await s.execute(
                select(SquadMemberORM)
                .where(SquadMemberORM.squad_id == squad_id)
                .order_by(SquadMemberORM.ordinal)
            )
        ).scalars().all()
        return _squad_dict(row, members)

    return await db.read(_op)


# ── Satélites: sugestão, script de triagem, permissão ────────────────────────


async def get_active_suggestion() -> Optional[dict]:
    """A primeira sugestão proativa ativa (HubSuggestion: {squadId, message}) ou None."""
    async def _op(s):
        row = (
            await s.execute(
                select(SquadSuggestionORM)
                .where(SquadSuggestionORM.active == 1)
                .order_by(SquadSuggestionORM.id)
                .limit(1)
            )
        ).scalars().first()
        if row is None:
            return None
        return {"squadId": row.squad_id, "message": row.message}

    return await db.read(_op)


async def get_triage_script() -> dict:
    """Templates de narração da triagem, agrupados por fase. `checkpoint` é string
    única (primeira linha da fase); as demais são listas ordenadas."""
    async def _op(s):
        rows = (
            await s.execute(
                select(TriageScriptLineORM).order_by(
                    TriageScriptLineORM.phase, TriageScriptLineORM.ordinal
                )
            )
        ).scalars().all()
        analysis: list[str] = []
        match: list[str] = []
        finalize: list[str] = []
        checkpoint = ""
        for r in rows:
            if r.phase == "analysis":
                analysis.append(r.template)
            elif r.phase == "match":
                match.append(r.template)
            elif r.phase == "finalize":
                finalize.append(r.template)
            elif r.phase == "checkpoint" and not checkpoint:
                checkpoint = r.template or ""
        return {
            "analysis": analysis,
            "match": match,
            "finalize": finalize,
            "checkpoint": checkpoint,
        }

    return await db.read(_op)


async def get_edit_grant(user_sub: str) -> bool:
    """Capability de editar squad do dono. Sem linha ⇒ False (seed vazio nesta onda;
    a ligação real com `can_edit_squad` do JWT é onda futura)."""
    async def _op(s):
        row = await s.get(SquadEditGrantORM, user_sub)
        return bool(row.granted) if row is not None else False

    return await db.read(_op)
