"""Mirror models of the pre-existing ``ai_crew`` tables the catalog reads and writes.

They reproduce the real columns of ``tests/fixtures/ai_crew_schema.sql`` (decision D-2,
``docs/schema-mapping.md`` §2-3) and live on their OWN metadata, never on ``OwnBase``:
Alembic only sees ``OwnBase.metadata`` and can therefore never create, alter or drop them.
Only the tables the catalog touches are declared, and of each only the columns it uses —
columns left out keep their database defaults on insert (MAP-5). The session columns
(``squad_phase.primitive``…, ``squad_version.language``…, dossiers and slices) are the ones
the v4 admin already writes and the ``graph`` engine reads (LG-31); nothing is added to
``ai_crew`` (D-4 revised).

Identity and version ids are ``GENERATED ALWAYS AS IDENTITY``: inserts never send ``id``.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, Boolean, DateTime, Identity, Integer, MetaData, Text, func
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.shared.infrastructure.db.base import AI_CREW_SCHEMA


class AiCrewMirrorBase(DeclarativeBase):
    metadata = MetaData(schema=AI_CREW_SCHEMA)


def _identity_pk() -> Mapped[int]:
    return mapped_column(BigInteger, Identity(always=True), primary_key=True)


class _IdentityBase:
    """Columns shared by ``squad``, ``expert``, ``method`` and ``dossier``."""

    id: Mapped[int] = _identity_pk()
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    created_by: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class _Identity(_IdentityBase):
    """Identity of a library item: ``tenant_id`` is its library (NULL = shared)."""

    tenant_id: Mapped[str | None] = mapped_column(Text)


class _Version:
    """Header of every ``*_version`` table (``status`` is ``draft`` or ``published``)."""

    id: Mapped[int] = _identity_pk()
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SquadRow(_IdentityBase, AiCrewMirrorBase):
    """A squad has no library (``v4_0004_squad_audience``, D-1/D-8): its slug is global and
    who sees it is its audience — ``all_clients`` or a ``squad_tenant`` row (D-10)."""

    __tablename__ = "squad"

    all_clients: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    personalizar: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")


class SquadVersionRow(_Version, AiCrewMirrorBase):
    __tablename__ = "squad_version"

    squad_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    origin: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[str] = mapped_column(Text, nullable=False)
    orchestrator_title: Mapped[str | None] = mapped_column(Text)
    context: Mapped[str | None] = mapped_column(Text)
    posture: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    synthesizer_fallback_expert_id: Mapped[int | None] = mapped_column(BigInteger)
    # What only the orchestrator sees when it convenes a phase (CONV-01); read-only here.
    context_strategic: Mapped[str | None] = mapped_column(Text)
    objective_goal: Mapped[str | None] = mapped_column(Text)
    objective_decision: Mapped[str | None] = mapped_column(Text)
    objective_truth: Mapped[str | None] = mapped_column(Text)
    # The deliverable layout the author chose (v4_0013); the room draws it. Read-only here.
    deliverable_layout: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class SquadRoleRow(AiCrewMirrorBase):
    __tablename__ = "squad_role"

    squad_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    role_id: Mapped[str] = mapped_column(Text, primary_key=True)
    archetype: Mapped[str | None] = mapped_column(Text)
    hint: Mapped[str | None] = mapped_column(Text)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)


class SquadPhaseRow(AiCrewMirrorBase):
    __tablename__ = "squad_phase"

    squad_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    phase_id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str | None] = mapped_column(Text)
    participants: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    tasks: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    gate: Mapped[str | None] = mapped_column(Text)
    hitl: Mapped[str] = mapped_column(Text, nullable=False)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    task: Mapped[str | None] = mapped_column(Text)
    budget: Mapped[int | None] = mapped_column(Integer)
    primitive: Mapped[str | None] = mapped_column(Text)
    rounds: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    variant: Mapped[str | None] = mapped_column(Text)
    consolidate: Mapped[str | None] = mapped_column(Text)
    artifact: Mapped[str | None] = mapped_column(Text)
    # Derived by the Studio from ``consolidate`` + ``participants``; informative only (D-12).
    writer: Mapped[str | None] = mapped_column(Text)
    # v4_0012 (acervo conforme o vault): the two wildcards of ``participants``; who else sits
    # is ``squad_phase_seat``.
    participants_all: Mapped[bool] = mapped_column(Boolean, nullable=False)
    includes_synthesizer: Mapped[bool] = mapped_column(Boolean, nullable=False)


class SquadExpertRow(AiCrewMirrorBase):
    __tablename__ = "squad_expert"

    squad_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    expert_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    role_id: Mapped[str] = mapped_column(Text, nullable=False)
    dossier_id: Mapped[int | None] = mapped_column(BigInteger)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)


class ExpertRow(_Identity, AiCrewMirrorBase):
    __tablename__ = "expert"


class ExpertVersionRow(_Version, AiCrewMirrorBase):
    __tablename__ = "expert_version"

    expert_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    archetype: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(Text)
    uses_methods: Mapped[bool] = mapped_column(Boolean, nullable=False)
    uses_dossiers: Mapped[bool] = mapped_column(Boolean, nullable=False)
    persona: Mapped[str | None] = mapped_column(Text)


class ExpertMethodRow(AiCrewMirrorBase):
    __tablename__ = "expert_method"

    expert_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    method_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    purpose: Mapped[str | None] = mapped_column(Text)
    modes: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)


class MethodRow(_Identity, AiCrewMirrorBase):
    __tablename__ = "method"


class MethodVersionRow(_Version, AiCrewMirrorBase):
    __tablename__ = "method_version"

    method_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    modes: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False)
    body: Mapped[str | None] = mapped_column(Text)


class ExpertDossierRow(AiCrewMirrorBase):
    """A whole dossier attached to an expert version (every slice of it)."""

    __tablename__ = "expert_dossier"

    expert_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    dossier_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)


class ExpertDossierSliceRow(AiCrewMirrorBase):
    """One slice an expert version declares, with its "para que serve"."""

    __tablename__ = "expert_dossier_slice"

    expert_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    dossier_slice_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    purpose: Mapped[str | None] = mapped_column(Text)


class DossierRow(_Identity, AiCrewMirrorBase):
    __tablename__ = "dossier"


class DossierSliceRow(AiCrewMirrorBase):
    """A file of a dossier; its versions are always ``published`` (admin writer). A removed
    one (``removed_at``, v4_0015) is out of the library: never read."""

    __tablename__ = "dossier_slice"

    id: Mapped[int] = _identity_pk()
    dossier_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DossierSliceVersionRow(_Version, AiCrewMirrorBase):
    __tablename__ = "dossier_slice_version"

    dossier_slice_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    slice: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str | None] = mapped_column(Text)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
