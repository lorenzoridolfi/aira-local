"""ORM models of the orchestration gap tables (``docs/schema-mapping.md`` §4).

They mirror the migrations exactly (baseline, ``v4_0002_graph_engine``,
``v4_0003_deliverable_chat``, ``v4_0004_squad_audience``, ``v4_0005_llm_call_log`` and
``v4_0014_client_layer``, ``v4_0012_acervo_aditivo``, ``v4_0016_fila_por_tenant``,
``v4_0019_run_paused``, ``v4_0020_run_context``, ``v4_0021_phase_version``).
Domain entities never are these models: the repositories convert through explicit mappers.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.infrastructure.db.base import AI_CREW_SCHEMA, OwnBase

RUN_STATUSES = (
    "'QUEUED', 'RUNNING', 'WAITING_HUMAN', 'PAUSED', 'REWINDING', 'COMPLETED', 'FAILED', "
    "'CANCELLED'"
)
RUN_ENGINES = "'loop', 'graph'"
STEP_KINDS = "'ORCHESTRATION', 'TASK', 'LENS', 'PHASE', 'TURN', 'DELIVERABLE'"
STEP_STATUSES = "'RUNNING', 'SUCCEEDED', 'FAILED'"
HUMAN_REQUEST_STATUSES = "'OPEN', 'ANSWERED', 'CANCELLED'"
CHAT_ROLES = "'user', 'assistant'"
RUN_CONTEXT_STATUSES = "'PROPOSED', 'ACCEPTED', 'EXPIRED'"
RUN_CONTEXT_CHOICES = "'AHEAD', 'REDO'"
LLM_CALL_STATUSES = "'ok', 'error'"


def _uuid_pk() -> Mapped[uuid.UUID]:
    # The application generates UUID v7 ids (IdGenerator); uuidv7() is only a safeguard.
    return mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("uuidv7()"))


def _created_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


def _ref(table: str, column: str = "id") -> str:
    return f"{AI_CREW_SCHEMA}.{table}.{column}"


class RunModel(OwnBase):
    __tablename__ = "orch_run"
    __table_args__ = (
        CheckConstraint(f"status IN ({RUN_STATUSES})", name="status"),
        CheckConstraint("current_step_index >= 0", name="current_step_index"),
        CheckConstraint(f"engine IN ({RUN_ENGINES})", name="engine"),
        CheckConstraint(
            "rewind_from_phase IS NULL OR rewind_from_phase >= 0", name="rewind_from_phase"
        ),
        UniqueConstraint("client_request_id"),
        Index(None, "status", "lease_expires_at"),
        Index(None, "tenant_id", "created_at"),
        Index(
            "ix_orch_run_queued_created_at",
            "created_at",
            postgresql_where=text("status = 'QUEUED'"),
        ),
        # FILA-04 (v4_0016_fila_por_tenant): at most one run in progress per tenant; a paused
        # run holds the slot too (PAU-06, v4_0019_run_paused), and so does one being rewound
        # (AD-18, v4_0020_run_context).
        Index(
            "uq_orch_run_tenant_em_andamento",
            "tenant_id",
            unique=True,
            postgresql_where=text("status IN ('RUNNING', 'WAITING_HUMAN', 'PAUSED', 'REWINDING')"),
        ),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    squad_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("squad"), ondelete="RESTRICT"), nullable=False
    )
    squad_version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("squad_version"), ondelete="RESTRICT"), nullable=False
    )
    workflow_key: Mapped[str] = mapped_column(Text, nullable=False)
    workflow_version: Mapped[int] = mapped_column(Integer, nullable=False)
    tenant_id: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    current_step_index: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    dossier_ids: Mapped[list[int]] = mapped_column(
        ARRAY(BigInteger), nullable=False, server_default=text("'{}'")
    )
    input: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    limits: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    usage: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    lease_owner: Mapped[str | None] = mapped_column(Text)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    created_by: Mapped[str] = mapped_column(Text, nullable=False)
    # RL-10: display name of who started the session (v4_0005_llm_call_log).
    created_by_name: Mapped[str | None] = mapped_column(Text)
    client_request_id: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = _created_at()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # D-7: the engine that executes the run, fixed at creation.
    engine: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'loop'"))
    # AD-18: 0-based phase to redo from, pending until the worker removes the steps.
    rewind_from_phase: Mapped[int | None] = mapped_column(Integer)

    # Optimistic concurrency (FONTE §8): a stale ``version`` raises StaleDataError.
    __mapper_args__ = {"version_id_col": version}  # noqa: RUF012


class RunStepModel(OwnBase):
    __tablename__ = "orch_run_step"
    __table_args__ = (
        CheckConstraint(f"kind IN ({STEP_KINDS})", name="kind"),
        CheckConstraint(f"status IN ({STEP_STATUSES})", name="status"),
        UniqueConstraint("run_id", "sequence"),
        UniqueConstraint("idempotency_key"),
        # orch_run_step <-> orch_artifact is a cycle; this side is added with ALTER TABLE.
        ForeignKeyConstraint(
            ["artifact_id"], [_ref("orch_artifact")], ondelete="SET NULL", use_alter=True
        ),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run"), ondelete="CASCADE"), nullable=False
    )
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    workflow_step_key: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(Text, nullable=False)
    decision: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    participant_key: Mapped[str | None] = mapped_column(Text)
    participant_version: Mapped[int | None] = mapped_column(Integer)
    method_key: Mapped[str | None] = mapped_column(Text)
    result_summary: Mapped[str | None] = mapped_column(Text)
    citations: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb")
    )
    artifact_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    usage: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))
    error: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    prompt_version: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = _created_at()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ArtifactModel(OwnBase):
    __tablename__ = "orch_artifact"
    __table_args__ = (Index(None, "run_id"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run"), ondelete="CASCADE"), nullable=False
    )
    step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run_step"), ondelete="CASCADE"), nullable=False
    )
    content_type: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[Any] = mapped_column(JSONB, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = _created_at()


class HumanRequestModel(OwnBase):
    __tablename__ = "orch_human_request"
    __table_args__ = (
        CheckConstraint(f"status IN ({HUMAN_REQUEST_STATUSES})", name="status"),
        Index(None, "run_id", "status"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run"), ondelete="CASCADE"), nullable=False
    )
    step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run_step"), ondelete="CASCADE"), nullable=False
    )
    question: Mapped[str] = mapped_column(Text, nullable=False)
    answer: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    answered_by: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = _created_at()
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ChatModel(OwnBase):
    """RT-01: the follow-up chat of a session, one row per message, in ``ordinal`` order."""

    __tablename__ = "orch_chat"
    __table_args__ = (
        CheckConstraint(f"role IN ({CHAT_ROLES})", name="role"),
        UniqueConstraint("run_id", "ordinal"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run"), ondelete="CASCADE"), nullable=False
    )
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = _created_at()
    # AD-14 (v4_0020_run_context): the message's destination and the effect of the answer.
    intent: Mapped[str | None] = mapped_column(Text)
    effect: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class RunContextModel(OwnBase):
    """AD-13: new context brought to a session in course: the card (``PROPOSED``) and the
    user's choice (``ACCEPTED``). Migration ``v4_0020_run_context``."""

    __tablename__ = "orch_run_context"
    __table_args__ = (
        CheckConstraint(f"status IN ({RUN_CONTEXT_STATUSES})", name="status"),
        CheckConstraint(f"choice IS NULL OR choice IN ({RUN_CONTEXT_CHOICES})", name="choice"),
        CheckConstraint("since_phase IS NULL OR since_phase >= 0", name="since_phase"),
        Index(None, "run_id", "status"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run"), ondelete="CASCADE"), nullable=False
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_phase_key: Mapped[str | None] = mapped_column(Text)
    reason: Mapped[str | None] = mapped_column(Text)
    phase_index_at_proposal: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    choice: Mapped[str | None] = mapped_column(Text)
    since_phase: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = _created_at()
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accepted_by: Mapped[str | None] = mapped_column(Text)


class PhaseVersionModel(OwnBase):
    """Superseded document of a redone phase (spec versao-da-fase-refeita, VER-01). Migration
    ``v4_0021_phase_version``."""

    __tablename__ = "orch_phase_version"
    __table_args__ = (
        CheckConstraint("version >= 1", name="version"),
        UniqueConstraint("run_id", "phase_key", "version"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run"), ondelete="CASCADE"), nullable=False
    )
    phase_key: Mapped[str] = mapped_column(Text, nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    superseded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class ExpertSettingsModel(OwnBase):
    """C-3: per-version participant settings with no column in ``expert_version``."""

    __tablename__ = "orch_expert_settings"
    __table_args__ = (
        CheckConstraint("max_tool_calls IS NULL OR max_tool_calls >= 0", name="max_tool_calls"),
    )

    expert_version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("expert_version"), ondelete="RESTRICT"), primary_key=True
    )
    system_prompt: Mapped[str | None] = mapped_column(Text)
    max_tool_calls: Mapped[int | None] = mapped_column(Integer)


class MethodSettingsModel(OwnBase):
    """C-4: per-version method settings with no column in ``method_version``."""

    __tablename__ = "orch_method_settings"

    method_version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("method_version"), ondelete="RESTRICT"), primary_key=True
    )
    output_schema: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    instructions: Mapped[str | None] = mapped_column(Text)


class PhaseSettingsModel(OwnBase):
    """C-5: per-phase settings with no column in ``squad_phase``."""

    __tablename__ = "orch_phase_settings"
    __table_args__ = (
        CheckConstraint("max_delegations IS NULL OR max_delegations >= 0", name="max_delegations"),
        CheckConstraint("inject_methods IS NULL OR inject_methods >= 0", name="inject_methods"),
        ForeignKeyConstraint(
            ["squad_version_id", "phase_id"],
            [_ref("squad_phase", "squad_version_id"), _ref("squad_phase", "phase_id")],
            ondelete="RESTRICT",
        ),
    )

    squad_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    phase_id: Mapped[str] = mapped_column(Text, primary_key=True)
    completion_criteria: Mapped[str | None] = mapped_column(Text)
    max_delegations: Mapped[int | None] = mapped_column(Integer)
    # MET-08: methods of the lens injected in the phase (NULL = no cut). Migration v4_0009.
    inject_methods: Mapped[int | None] = mapped_column(Integer)


class SquadTenantModel(OwnBase):
    """Squad audience (AUD-01, D-1): which customers see and run a squad (N:N).

    A squad with no row and ``squad.all_clients = false`` is "Interno" (MJV only, D-2). With
    ``all_clients`` the rows are kept but never consulted (D-6). Migration
    ``v4_0004_squad_audience``.
    """

    __tablename__ = "squad_tenant"
    __table_args__ = (Index(None, "tenant_id"),)

    squad_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("squad"), ondelete="CASCADE"), primary_key=True
    )
    tenant_id: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = mapped_column(Text)


class ClientLayerDocModel(OwnBase):
    """Client layer: guidelines and context documents per customer (``squad_slug IS NULL``) or
    per squad for a customer. At most one ``diretrizes`` per layer. Written by the admin
    (``SqlAlchemyClientLayerRepository``); declared here so Alembic sees it. Migration
    ``v4_0014_client_layer``.
    """

    __tablename__ = "client_layer_doc"
    __table_args__ = (
        CheckConstraint("kind IN ('diretrizes', 'documento')", name="kind"),
        CheckConstraint("origem IN ('texto', 'link', 'arquivo')", name="origem"),
        CheckConstraint("origem <> 'link' OR fonte IS NOT NULL", name="link_fonte"),
        Index("ix_client_layer_doc_tenant_squad", "tenant_id", "squad_slug"),
        Index(
            "uq_client_layer_doc_diretrizes",
            "tenant_id",
            text("(COALESCE(squad_slug, ''))"),
            unique=True,
            postgresql_where=text("kind = 'diretrizes'"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(Text, nullable=False)
    squad_slug: Mapped[str | None] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    nome: Mapped[str] = mapped_column(Text, nullable=False)
    descricao: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("''"))
    corpo_md: Mapped[str] = mapped_column(Text, nullable=False)
    origem: Mapped[str] = mapped_column(Text, nullable=False)
    fonte: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = _created_at()
    created_by: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = _created_at()
    updated_by: Mapped[str | None] = mapped_column(Text)


class LlmCallModel(OwnBase):
    """D-2: one row per LLM call (success or error), the source of the usage report.

    ``run_id`` has NO foreign key: the log outlives the session and the hot-path insert never
    locks ``orch_run``. Migration ``v4_0005_llm_call_log``; ``prompt`` (the text sent, RL-22)
    from ``v4_0006_llm_call_prompt``.
    """

    __tablename__ = "orch_llm_call"
    __table_args__ = (
        CheckConstraint(f"status IN ({LLM_CALL_STATUSES})", name="status"),
        Index(None, "run_id", "created_at"),
        Index(None, "tenant_id", "user_id", "challenge_digest", "created_at"),
    )

    id: Mapped[uuid.UUID] = _uuid_pk()
    tenant_id: Mapped[str] = mapped_column(Text, nullable=False)
    correlation_id: Mapped[str] = mapped_column(Text, nullable=False)
    run_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    operation: Mapped[str] = mapped_column(Text, nullable=False)
    call_role: Mapped[str] = mapped_column(Text, nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    model: Mapped[str | None] = mapped_column(Text)
    input: Mapped[Any] = mapped_column(JSONB, nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    request_meta: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    output: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    user_id: Mapped[str | None] = mapped_column(Text)
    user_name: Mapped[str | None] = mapped_column(Text)
    challenge_digest: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = _created_at()


# ── acervo conforme o vault, onda A (migration ``v4_0012_acervo_aditivo``) ─────────────────

SEAT_ARCHETYPES = "'expert', 'thinking-lens', 'stakeholder', 'evaluator', 'synthesizer'"
SEAT_SUSTAIN = "'low', 'medium', 'high'"
RUN_PIN_KINDS = "'expert', 'method', 'dossier', 'dossier_slice'"


class SquadSeatModel(OwnBase):
    """The seat ``(squad_version_id, ordinal)`` (D-9): it absorbs the role.

    ``expert_id`` is ``NULL`` only in a draft (the vacancy the cast suggestion fills);
    ``archetype``/``focus`` are what the seat looks for (the former role's archetype/hint);
    ``legacy_role_id`` bridges the old ``squad_role`` until wave C.
    """

    __tablename__ = "squad_seat"
    __table_args__ = (
        CheckConstraint("ordinal >= 0", name="ordinal"),
        CheckConstraint(f"archetype IS NULL OR archetype IN ({SEAT_ARCHETYPES})", name="archetype"),
        CheckConstraint(f"sustain IS NULL OR sustain IN ({SEAT_SUSTAIN})", name="sustain"),
        Index(None, "expert_id"),
    )

    squad_version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("squad_version"), ondelete="CASCADE"), primary_key=True
    )
    ordinal: Mapped[int] = mapped_column(Integer, primary_key=True)
    expert_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(_ref("expert"), ondelete="RESTRICT")
    )
    archetype: Mapped[str | None] = mapped_column(Text)
    focus: Mapped[str | None] = mapped_column(Text)
    dossier_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey(_ref("dossier"), ondelete="RESTRICT")
    )
    sustain: Mapped[str | None] = mapped_column(Text)
    legacy_role_id: Mapped[str | None] = mapped_column(Text)


class SquadPhaseSeatModel(OwnBase):
    """Who of the cast sits in a phase (D-2). With ``squad_phase.participants_all`` and
    ``includes_synthesizer``; no seat and neither flag = the orchestrator's phase."""

    __tablename__ = "squad_phase_seat"
    __table_args__ = (
        ForeignKeyConstraint(
            ["squad_version_id", "phase_id"],
            [_ref("squad_phase", "squad_version_id"), _ref("squad_phase", "phase_id")],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["squad_version_id", "seat_ordinal"],
            [_ref("squad_seat", "squad_version_id"), _ref("squad_seat", "ordinal")],
            ondelete="CASCADE",
        ),
    )

    squad_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    phase_id: Mapped[str] = mapped_column(Text, primary_key=True)
    seat_ordinal: Mapped[int] = mapped_column(Integer, primary_key=True)


class ExpertDossierLineModel(OwnBase):
    """A line of the agent's ``## Seus dossiês`` (D-7): dossier + purpose, identity
    ``(expert_version_id, ordinal)``. ``leitura.dossie: N`` cuts by the first N lines."""

    __tablename__ = "expert_dossier_line"
    __table_args__ = (CheckConstraint("ordinal >= 0", name="ordinal"),)

    expert_version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("expert_version"), ondelete="CASCADE"), primary_key=True
    )
    ordinal: Mapped[int] = mapped_column(Integer, primary_key=True)
    dossier_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("dossier"), ondelete="RESTRICT"), nullable=False
    )
    purpose: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("''"))


class ExpertDossierLineSliceModel(OwnBase):
    """The files of a dossier line; no row = the whole dossier."""

    __tablename__ = "expert_dossier_line_slice"
    __table_args__ = (
        CheckConstraint("ordinal >= 0", name="ordinal"),
        ForeignKeyConstraint(
            ["expert_version_id", "line_ordinal"],
            [
                _ref("expert_dossier_line", "expert_version_id"),
                _ref("expert_dossier_line", "ordinal"),
            ],
            ondelete="CASCADE",
        ),
    )

    expert_version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    line_ordinal: Mapped[int] = mapped_column(Integer, primary_key=True)
    dossier_slice_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("dossier_slice"), ondelete="RESTRICT"), primary_key=True
    )
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)


class ExpertTensionModel(OwnBase):
    """``tensions:`` of the agent card as an N:N edge. Metadata only: never reaches a prompt."""

    __tablename__ = "expert_tension"

    expert_version_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("expert_version"), ondelete="CASCADE"), primary_key=True
    )
    other_expert_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey(_ref("expert"), ondelete="RESTRICT"), primary_key=True
    )


class RunPinModel(OwnBase):
    """D-1: the versions a run used, pinned at START and read back on resume/rerun.

    ``kind`` names the ``*_version`` table of ``version_id`` (no polymorphic foreign key).
    """

    __tablename__ = "orch_run_pin"
    __table_args__ = (CheckConstraint(f"kind IN ({RUN_PIN_KINDS})", name="kind"),)

    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(_ref("orch_run"), ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(Text, primary_key=True)
    version_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
