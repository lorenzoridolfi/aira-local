"""Local-only seed: one published example squad (2 phases, 2 participants) in ``ai_crew``.

Usage: ``python -m scripts.seed_catalog`` (reads the same environment as the API).

It writes through the admin use cases — the same path as ``/api/v1/admin/*`` — so every
``ai_crew`` invariant (single draft, immutable published versions, version pointer) holds.
Everything goes to the **shared** library (``tenant_id IS NULL``); the squad has no customer
(squad audience D-2: Interno), which the local principal — an ``mjv-admin`` without a customer,
``Principal.unscoped`` — runs right away with ``POST /api/v1/runs``; the admin lists it
without ``x-customer-id``.

Idempotent: an existing slug is updated with the same body, which the admin reports as
``unchanged`` without writing; a changed body becomes a new published version.
"""

import asyncio
import logging
import sys
from collections.abc import Sequence
from dataclasses import dataclass

from app.bootstrap.settings import Settings
from app.modules.admin.application.ports.library import SliceChange
from app.modules.admin.application.use_cases.entities import SaveEntityUseCase
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentMethodLink,
    Archetype,
    EntityBody,
    EntityKind,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadPhase,
    SquadSeat,
    kind_of,
)
from app.modules.admin.domain.errors import SlugTakenError
from app.modules.admin.domain.json_types import JsonObject, JsonValue
from app.modules.admin.domain.results import SaveAction, SaveResult
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from app.modules.admin.infrastructure.schema_checker import JsonSchemaChecker
from app.shared.application.principal import Principal
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)

logger = logging.getLogger("seed_catalog")

LOCAL_ENV = "local"
WORKFLOW_KEY = "exemplo-comite"
MJV_ADMIN = "mjv-admin"
SHARED = LibraryScope.shared()


class SeedRefusedError(RuntimeError):
    """The seed only runs against a local environment."""


def _strict_object(properties: dict[str, JsonValue]) -> JsonObject:
    return {
        "type": "object",
        "properties": properties,
        "required": list[JsonValue](properties),
        "additionalProperties": False,
    }


_STRING_LIST: JsonObject = {"type": "array", "items": {"type": "string"}}

SWOT = MethodBody(
    slug="analise-swot",
    name="Análise SWOT",
    kind=MethodKind.TECHNIQUE,
    description="Matriz SWOT do tema do run.",
    body="Liste até 3 itens por quadrante, curtos e verificáveis.",
    output_schema=_strict_object(
        {
            "forcas": _STRING_LIST,
            "fraquezas": _STRING_LIST,
            "oportunidades": _STRING_LIST,
            "ameacas": _STRING_LIST,
        }
    ),
)

RISK_OPINION = MethodBody(
    slug="parecer-de-risco",
    name="Parecer de risco",
    kind=MethodKind.TECHNIQUE,
    description="Parecer final com nível de risco e justificativa.",
    body="Classifique o risco em baixo, medio ou alto e justifique.",
    output_schema=_strict_object(
        {
            "nivel": {"type": "string", "enum": ["baixo", "medio", "alto"]},
            "justificativa": {"type": "string"},
        }
    ),
)

ANALYST = AgentBody(
    slug="analista-de-mercado",
    name="Analista de mercado",
    archetype=Archetype.EXPERT,
    description="Levanta forças, fraquezas, oportunidades e ameaças do tema.",
    persona="Você é um analista de mercado objetivo. Responda em português.",
    uses_methods=True,
    uses_dossiers=True,
    methods=(AgentMethodLink(method_slug=SWOT.slug, ordinal=1),),
    max_tool_calls=2,
)

REVIEWER = AgentBody(
    slug="revisor-de-risco",
    name="Revisor de risco",
    archetype=Archetype.EVALUATOR,
    description="Revisa a análise e emite um parecer de risco.",
    persona="Você é um revisor de risco cético. Responda em português.",
    uses_methods=True,
    methods=(AgentMethodLink(method_slug=RISK_OPINION.slug, ordinal=1),),
    max_tool_calls=0,
)

SQUAD = SquadBody(
    slug=WORKFLOW_KEY,
    name="Comitê de exemplo",
    description="Squad de exemplo do ambiente local: análise seguida de revisão de risco.",
    seats=(
        SquadSeat(0, ANALYST.slug, Archetype.EXPERT, legacy_role_id="analista"),
        SquadSeat(1, REVIEWER.slug, Archetype.EVALUATOR, legacy_role_id="revisor"),
    ),
    phases=(
        SquadPhase(
            phase_id="analise",
            ordinal=1,
            name="Análise",
            seat_ordinals=(0,),
            task="Produzir a matriz SWOT do tema informado na entrada do run.",
            completion_criteria="Existe uma análise SWOT concluída.",
            budget=2,
        ),
        SquadPhase(
            phase_id="revisao",
            ordinal=2,
            name="Revisão de risco",
            seat_ordinals=(1,),
            task="Emitir o parecer de risco sobre a análise da etapa anterior.",
            completion_criteria="Existe um parecer de risco concluído.",
            budget=2,
        ),
    ),
)

BODIES: tuple[EntityBody, ...] = (SWOT, RISK_OPINION, ANALYST, REVIEWER, SQUAD)
"""In dependency order: methods, then the agents that use them, then the squad."""


class _NoCatalogCache:
    """The seed runs in its own process: the API's catalog cache expires by its TTL."""

    async def changed(self, kind: EntityKind, slug: str, scope: LibraryScope) -> None:
        return None


class _NoDossiers:
    """The example squad has no dossier, so there are no slices to ingest."""

    async def slices_changed(
        self, dossier_id: int, scope: LibraryScope, changes: Sequence[SliceChange]
    ) -> None:
        return None

    async def slices_removed(self, dossier_id: int, filenames: Sequence[str]) -> None:
        return None

    async def ingestion_status(self, dossier_id: int) -> str | None:
        return None


@dataclass(frozen=True, slots=True)
class SeedResult:
    workflow_key: str
    workflow_version: int
    created_workflow: bool


async def _save(save: SaveEntityUseCase, body: EntityBody, principal: Principal) -> SaveResult:
    try:
        return await save.create(body, principal, SHARED)
    except SlugTakenError:
        return await save.update(kind_of(body), body.slug, body, principal, SHARED)


async def seed(settings: Settings) -> SeedResult:
    if settings.env != LOCAL_ENV:
        raise SeedRefusedError(f"seed_catalog only runs with ENV={LOCAL_ENV}")
    if settings.database_url is None:
        raise SeedRefusedError("DATABASE_URL is required")

    engine = create_engine(DatabaseConfig(url=settings.database_url.get_secret_value()))
    try:
        save = SaveEntityUseCase(
            uow_factory=SqlAlchemyLibraryUnitOfWorkFactory(create_session_factory(engine)),
            schema_checker=JsonSchemaChecker(),
            listener=_NoCatalogCache(),
            slice_sync=_NoDossiers(),
        )
        principal = Principal(
            sub="seed-catalog",
            tenant_id=settings.local_auth_tenant_id,
            roles=frozenset({MJV_ADMIN}),
        )
        for body in BODIES[:-1]:
            await _save(save, body, principal)
        squad = await _save(save, SQUAD, principal)
        return SeedResult(WORKFLOW_KEY, squad.version, squad.action is SaveAction.CREATED)
    finally:
        await engine.dispose()


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        result = asyncio.run(seed(Settings()))
    except (SeedRefusedError, ValueError) as error:
        logger.error("seed refused: %s", error)
        return 2
    state = "created" if result.created_workflow else "already present"
    logger.info(
        "workflow %s v%d %s in the shared library",
        result.workflow_key,
        result.workflow_version,
        state,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
