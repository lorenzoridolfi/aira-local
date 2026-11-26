"""``DeliverableCatalog`` and ``SourceCatalog`` over what the v4 admin writes (DLV-02, QG-04/05).

Origin of each ``ReadoutBundle`` field (``pesquisa.md`` §1):

- ``entry`` / ``templates``: ``squad_visual_artifact(link_kind='readout_template')`` →
  ``visual_artifact`` → published ``visual_artifact_version.html``, plus every
  ``visual_artifact`` with ``category='partial'`` and a published version, indexed as the
  legacy ``store_corpus.fetch_visual_bundle`` did (``index_templates``);
- ``context_example``: the readout's ``visual_artifact_version.context_schema`` (JSON text);
- ``recipe`` / ``gate``: ``squad_version.recipe_origin``, ``quality_gate_enabled`` and
  ``quality_gate_judge_model``;
- ``rubric``: ``squad_method(link_kind='quality_gate_rubric')`` → visible ``method`` →
  published ``method_version.body`` (raw, as the legacy ``fetch_rubric``).

The squad version uses the same visibility as ``SqlAlchemySessionCatalog.load_plan``. The
``ai_crew`` columns read here and not mapped by ``ai_crew_models`` are declared as read-only
lightweight tables, so the ORM mirror (and its inserts) is left untouched.

Each call opens its own short read-only session.
"""

import posixpath
from typing import cast

from sqlalchemy import column, select, table
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.readout_bundle import (
    AcervoSlice,
    GateConfig,
    ReadoutBundle,
    index_templates,
    parse_context_schema,
)
from app.shared.infrastructure.db.base import AI_CREW_SCHEMA

from .ai_crew_models import (
    DossierRow,
    DossierSliceRow,
    DossierSliceVersionRow,
    MethodRow,
    MethodVersionRow,
    SquadRow,
)
from .workflow_projection import squad_active, tenant_first, visible_to

READOUT_TEMPLATE = "readout_template"
QUALITY_GATE_RUBRIC = "quality_gate_rubric"
PARTIAL = "partial"

SQUAD_VERSION_GATE = table(
    "squad_version",
    column("id"),
    column("squad_id"),
    column("recipe_origin"),
    column("quality_gate_enabled"),
    column("quality_gate_judge_model"),
    schema=AI_CREW_SCHEMA,
)
SQUAD_VISUAL_ARTIFACT = table(
    "squad_visual_artifact",
    column("squad_version_id"),
    column("visual_artifact_id"),
    column("link_kind"),
    schema=AI_CREW_SCHEMA,
)
SQUAD_METHOD = table(
    "squad_method",
    column("squad_version_id"),
    column("method_id"),
    column("link_kind"),
    schema=AI_CREW_SCHEMA,
)
VISUAL_ARTIFACT = table(
    "visual_artifact",
    column("id"),
    column("path"),
    column("category"),
    column("published_version_id"),
    schema=AI_CREW_SCHEMA,
)
VISUAL_ARTIFACT_VERSION = table(
    "visual_artifact_version",
    column("id"),
    column("html"),
    column("context_schema"),
    schema=AI_CREW_SCHEMA,
)


class SqlAlchemyDeliverableCatalog:
    """``DeliverableCatalog`` over ``squad_visual_artifact`` / ``visual_artifact*`` /
    ``squad_method``."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def load(self, workflow_id: int, *, tenant_id: str) -> ReadoutBundle | None:
        async with self._sessions() as session:
            gate = (
                await session.execute(
                    select(
                        SQUAD_VERSION_GATE.c.recipe_origin,
                        SQUAD_VERSION_GATE.c.quality_gate_enabled,
                        SQUAD_VERSION_GATE.c.quality_gate_judge_model,
                    )
                    .select_from(SQUAD_VERSION_GATE)
                    .join(SquadRow, SquadRow.id == SQUAD_VERSION_GATE.c.squad_id)
                    # the run already exists: only "active" (AUD-11, no audience re-check)
                    .where(SQUAD_VERSION_GATE.c.id == workflow_id, squad_active())
                )
            ).one_or_none()
            if gate is None:
                return None
            readout = await _readout(session, workflow_id)
            if readout is None:
                return None
            path, html, context_schema = readout
            partials = await _partials(session)
            rubric = await _rubric(session, workflow_id, tenant_id)
        recipe, enabled, judge_model = gate
        return ReadoutBundle(
            entry=posixpath.basename(path),
            templates=index_templates([(path, html), *partials]),
            context_example=parse_context_schema(context_schema),
            recipe=recipe,
            rubric=rubric,
            gate=GateConfig(enabled=bool(enabled), judge_model=judge_model or None),
        )


class SqlAlchemySourceCatalog:
    """``SourceCatalog`` over ``dossier`` / ``dossier_slice`` / ``dossier_slice_version``."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def acervo(self, *, tenant_id: str) -> tuple[AcervoSlice, ...]:
        async with self._sessions() as session:
            dossiers = (
                await session.execute(
                    select(DossierRow.id, DossierRow.slug)
                    .where(visible_to(DossierRow, tenant_id))
                    .order_by(DossierRow.slug, tenant_first(DossierRow))
                )
            ).all()
            # The tenant's dossier wins as a whole over the shared one with the same slug.
            chosen: dict[str, int] = {}
            for dossier_id, slug in dossiers:
                chosen.setdefault(slug, dossier_id)
            if not chosen:
                return ()
            slug_of = {dossier_id: slug for slug, dossier_id in chosen.items()}
            rows = (
                await session.execute(
                    select(
                        DossierSliceRow.dossier_id,
                        DossierSliceRow.filename,
                        DossierSliceVersionRow.body,
                    )
                    .join(
                        DossierSliceVersionRow,
                        DossierSliceVersionRow.id == DossierSliceRow.published_version_id,
                    )
                    .where(
                        DossierSliceRow.dossier_id.in_(list(slug_of)),
                        DossierSliceRow.removed_at.is_(None),
                    )
                )
            ).all()
        return tuple(
            sorted(
                (
                    AcervoSlice(
                        dossier_slug=slug_of[dossier_id], filename=filename, body=body or ""
                    )
                    for dossier_id, filename, body in rows
                ),
                key=lambda s: (s.dossier_slug, s.filename),
            )
        )


# ── helpers ──────────────────────────────────────────────────────────────────


async def _readout(session: AsyncSession, workflow_id: int) -> tuple[str, str, str | None] | None:
    """``(path, html, context_schema)`` of the published readout template linked to the
    version, or ``None``."""
    va, vav, sva = VISUAL_ARTIFACT, VISUAL_ARTIFACT_VERSION, SQUAD_VISUAL_ARTIFACT
    row = (
        await session.execute(
            select(va.c.path, vav.c.html, vav.c.context_schema)
            .select_from(sva)
            .join(va, va.c.id == sva.c.visual_artifact_id)
            .join(vav, vav.c.id == va.c.published_version_id)
            .where(sva.c.squad_version_id == workflow_id, sva.c.link_kind == READOUT_TEMPLATE)
            .order_by(va.c.path)
            .limit(1)
        )
    ).one_or_none()
    if row is None:
        return None
    path, html, context_schema = row
    return str(path), str(html), cast(str | None, context_schema)


async def _partials(session: AsyncSession) -> list[tuple[str, str]]:
    """Every published partial ``(path, html)``, by path (legacy ``fetch_visual_bundle``)."""
    va, vav = VISUAL_ARTIFACT, VISUAL_ARTIFACT_VERSION
    rows = await session.execute(
        select(va.c.path, vav.c.html)
        .select_from(va)
        .join(vav, vav.c.id == va.c.published_version_id)
        .where(va.c.category == PARTIAL)
        .order_by(va.c.path)
    )
    return [(str(path), str(html)) for path, html in rows]


async def _rubric(session: AsyncSession, workflow_id: int, tenant_id: str) -> str | None:
    """Published body of the visible ``quality_gate_rubric`` method, or ``None``."""
    sm = SQUAD_METHOD
    body = (
        await session.execute(
            select(MethodVersionRow.body)
            .select_from(sm)
            .join(MethodRow, MethodRow.id == sm.c.method_id)
            .join(MethodVersionRow, MethodVersionRow.id == MethodRow.published_version_id)
            .where(
                sm.c.squad_version_id == workflow_id,
                sm.c.link_kind == QUALITY_GATE_RUBRIC,
                visible_to(MethodRow, tenant_id),
            )
            .order_by(tenant_first(MethodRow))
            .limit(1)
        )
    ).scalar_one_or_none()
    return body or None


__all__ = [
    "SqlAlchemyDeliverableCatalog",
    "SqlAlchemySourceCatalog",
]
