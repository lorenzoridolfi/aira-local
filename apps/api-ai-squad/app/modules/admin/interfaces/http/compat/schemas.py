"""Bodies and responses of the api-ai-squad contract that the v4 models do not already cover.

The v3 lists and sheets of agents, methods and squads reuse the admin models (same field
names: the admin was built on the v3 contract); the v4 execution settings
(``max_tool_calls``, ``output_schema``, ``completion_criteria``) travel along, so the Studio's
``GET → edit → PUT`` keeps them. The dossier sheet drops ``id``/``ingestion_status``, which
the body does not accept. The method list item carries what the Studio's shelf showed
(``src/routes/studio_methods.py``, merged into ``/squad/v1/methods`` — AD-17), and the
dossier list item what its dossier library showed (``src/routes/studio_dossiers.py``, merged
into ``/squad/v1/dossiers`` — AD-18, in snake_case). The ``/squad/studio/*`` shape is that of
``src/routes/studio.py`` (``SquadDoPainel``).
"""

from dataclasses import replace
from datetime import datetime
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.admin.application.ports.inbound.cast import CastProposal
from app.modules.admin.application.ports.inbound.entities import EntitySheet
from app.modules.admin.domain import acervo
from app.modules.admin.domain.entities import (
    Archetype,
    DossierBody,
    DossierSlice,
    HumanReview,
    MethodBody,
    SquadBody,
    SquadMember,
    SquadPhase,
    SquadRole,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.errors import InvalidBodyError
from app.modules.admin.domain.results import SaveResult
from app.modules.admin.domain.rules import legacy_cast_problems
from app.modules.admin.interfaces.http.compat.translate import ACAO, PANEL_ACAO
from app.modules.admin.interfaces.http.schemas import DossierIn, SquadSeatIn

_FORBID = ConfigDict(extra="forbid")


def size_of(text: str | None) -> int:
    """Bytes of a body (``octet_length`` in v3), not characters."""
    return len(text.encode()) if text else 0


def _body[B](sheet: EntitySheet, kind: type[B]) -> B:
    body = sheet.sheet.body
    if not isinstance(body, kind):
        raise TypeError(f"expected a {kind.__name__} sheet, got {type(body).__name__}")
    return body


class SaveOutV3(BaseModel):
    """``{slug, version, status, acao}`` of every create/update."""

    slug: str
    version: int
    status: VersionStatus
    acao: str

    @classmethod
    def from_result(cls, result: SaveResult) -> Self:
        return cls(
            slug=result.slug,
            version=result.version,
            status=result.status,
            acao=ACAO[result.action],
        )


class DossierSheetV3(DossierIn):
    """The v3 dossier sheet: exactly the body the ``PUT`` accepts plus version metadata."""

    version: int
    status: VersionStatus
    updated_at: datetime
    published_at: datetime | None = None

    @classmethod
    def from_sheet(cls, sheet: EntitySheet) -> Self:
        s = sheet.sheet
        return cls(
            **DossierIn.fields_of(_body(sheet, DossierBody)),
            version=s.version,
            status=s.status,
            updated_at=s.updated_at,
            published_at=s.published_at,
        )


# ═══════════════════════════════ v1 methods ═══════════════════════════════


class MethodListItemV3(BaseModel):
    """An item of ``GET /squad/v1/methods`` (AD-17): the v1 summary fields plus what the
    Studio's shelf showed (``sources``, ``modes``, ``visual_artifact_path``,
    ``published_at``, ``size`` instead of ``body``, and ``shared``)."""

    slug: str
    name: str
    kind: str
    description: str | None
    sources: list[str]
    modes: list[str]
    visual_artifact_path: str | None
    version: int
    status: VersionStatus
    updated_at: datetime
    published_at: datetime | None
    size: int
    shared: bool

    @classmethod
    def from_sheet(cls, sheet: EntitySheet, *, shared: bool) -> Self:
        body = _body(sheet, MethodBody)
        s = sheet.sheet
        return cls(
            slug=body.slug,
            name=body.name,
            kind=body.kind.value,
            description=body.description,
            sources=list(body.sources),
            modes=list(body.modes),
            visual_artifact_path=body.visual_artifact_path,
            version=s.version,
            status=s.status,
            updated_at=s.updated_at,
            published_at=s.published_at,
            size=size_of(body.body),
            shared=shared,
        )


# ═══════════════════════════════ v1 dossiers ═══════════════════════════════


class DossierSliceItemV3(BaseModel):
    """A slice of a ``GET /squad/v1/dossiers`` item (AD-18): metadata only, ``size`` (bytes)
    instead of ``body``."""

    filename: str
    slice: str
    ordinal: int
    sources: list[str]
    description: str | None = None
    size: int
    updated_at: datetime | None

    @classmethod
    def from_slice(cls, piece: DossierSlice) -> Self:
        # The v4 sheet has no per-slice timestamp: ``updated_at`` stays null.
        return cls(
            filename=piece.filename,
            slice=piece.slice,
            ordinal=piece.ordinal,
            sources=list(piece.sources),
            description=piece.description,
            size=size_of(piece.body),
            updated_at=None,
        )


# Every dossier the v4 shows is editable through the admin; ``files`` (read-only on the
# screen) was the v3 mark of a dossier written by the ingestor, which the v4 does not track.
PANEL_ORIGIN = "panel"


class DossierListItemV3(BaseModel):
    """An item of ``GET /squad/v1/dossiers`` (AD-18): the v1 summary fields plus what the
    Studio's dossier library showed (``sources``, ``origin`` and the slices' metadata)."""

    slug: str
    name: str
    description: str | None
    version: int
    status: VersionStatus
    updated_at: datetime
    slices_count: int
    sources: list[str]
    origin: str
    slices: list[DossierSliceItemV3]

    @classmethod
    def from_sheet(cls, sheet: EntitySheet) -> Self:
        body = _body(sheet, DossierBody)
        s = sheet.sheet
        return cls(
            slug=body.slug,
            name=body.name,
            description=body.description,
            version=s.version,
            status=s.status,
            updated_at=s.updated_at,
            slices_count=len(body.slices),
            sources=list(body.sources),
            origin=PANEL_ORIGIN,
            slices=[
                DossierSliceItemV3.from_slice(p)
                for p in sorted(body.slices, key=lambda p: (p.ordinal, p.filename))
            ],
        )


class SliceContentOut(BaseModel):
    """``GET /squad/v1/dossiers/{slug}/slices/{filename}``."""

    dossier: str
    filename: str
    slice: str
    body: str
    description: str | None = None


class SliceMoveIn(BaseModel):
    """``POST …/slices/{filename}/move``: the slug of the target dossier."""

    model_config = _FORBID

    para: str = Field(min_length=1, max_length=200)


class SliceIn(BaseModel):
    """``PUT …/slices/{filename}``. No ``ordinal``: the server assigns it (sending it is 422)."""

    model_config = _FORBID

    slice: str
    body: str
    sources: list[str] = Field(default_factory=list)
    # Left out keeps the slice's current one (an upload or a rename does not erase it);
    # sent blank, it clears it.
    description: str | None = None

    @field_validator("description")
    @classmethod
    def _blank_is_none(cls, value: str | None) -> str | None:
        return value if value and value.strip() else None

    @field_validator("body")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("the document needs content")
        return value


# ═══════════════════════════════ studio squads ═══════════════════════════════
#
# ``PUT /squad/studio/squads/{slug}``: the ``SquadDoPainel`` of ``src/routes/studio.py``, field
# for field (names, defaults, ``extra="forbid"``). ``tenant_id``/``created_by``/``origin``/
# ``source_path``/``content_hash`` are not accepted: the server stamps them.

_ARCHETYPES = frozenset(a.value for a in Archetype)


class PanelRoleIn(BaseModel):
    """``PapelDoPainel``. ``archetype`` is free text in the panel; here it must be empty or
    one of the ``ai_crew`` archetypes (``squad_role.archetype``)."""

    model_config = _FORBID

    role_id: str
    archetype: str = ""
    hint: str = ""
    min_count: int | None = None
    max_count: int | None = None
    ordinal: int

    @field_validator("archetype")
    @classmethod
    def _known_archetype(cls, value: str) -> str:
        if value and value not in _ARCHETYPES:
            raise ValueError(f"unknown archetype; use one of {sorted(_ARCHETYPES)} or ''")
        return value

    def to_domain(self) -> SquadRole:
        return SquadRole(
            role_id=self.role_id,
            ordinal=self.ordinal,
            archetype=Archetype(self.archetype) if self.archetype else None,
            hint=self.hint or None,
        )


class PanelPhaseIn(BaseModel):
    """``FaseDoPainel``: ``hitl`` is a boolean (``pausa_do_hitl``: true → ``manual``, false →
    ``nunca``) and ``gate_required`` (the corpus ``pausa_obrigatoria``) makes it ``sempre``,
    the validation the user cannot skip; the v4-only phase fields are not here and survive from
    the current version. ``inject_methods`` (MET-10) is optional: omitted keeps the current
    value, an explicit ``null`` goes back to "all methods"."""

    model_config = _FORBID

    phase_id: str
    name: str = ""
    primitive: str = ""
    participants: list[str] = Field(default_factory=list)
    tasks: dict[str, str] = Field(default_factory=dict)
    rounds: list[str] = Field(default_factory=list)
    slots: dict[str, str] = Field(default_factory=dict)
    artifact: str | None = None
    variant: str | None = None
    gate: str | None = None
    hitl: bool = False
    gate_required: bool = False
    ordinal: int
    inject_methods: int | None = Field(None, ge=0)
    # The squad in seats (wave B): sent, they replace ``participants``.
    seat_ordinals: list[int] | None = None
    participants_all: bool = False
    includes_synthesizer: bool = False

    def merged_into(self, current: SquadPhase | None, seats: tuple[SquadSeat, ...]) -> SquadPhase:
        """This phase over the current one with the same ``phase_id``: ``task``, ``budget``,
        ``consolidate``, ``writer`` and ``completion_criteria`` (absent from the panel) are
        kept; a new phase starts without them. ``inject_methods`` is replaced only when sent."""
        base = current if current is not None else SquadPhase(self.phase_id, self.ordinal)
        inject_methods = (
            self.inject_methods
            if "inject_methods" in self.model_fields_set
            else base.inject_methods
        )
        phase = replace(
            base,
            phase_id=self.phase_id,
            ordinal=self.ordinal,
            name=self.name or None,
            primitive=self.primitive or None,
            seat_ordinals=tuple(self.seat_ordinals or ()),
            participants_all=self.participants_all,
            includes_synthesizer=self.includes_synthesizer,
            tasks=dict(self.tasks),
            rounds=tuple(self.rounds),
            slots=dict(self.slots),
            artifact=self.artifact,
            variant=self.variant,
            gate=self.gate,
            hitl=self._human_review(),
            inject_methods=inject_methods,
        )
        if self.seat_ordinals is None:
            return acervo.convene(phase, self.participants, seats)
        return phase

    def _human_review(self) -> HumanReview:
        if self.gate_required:
            return HumanReview.ALWAYS
        return HumanReview.MANUAL if self.hitl else HumanReview.NEVER


class PanelMemberIn(BaseModel):
    """``MembroDoPainel``: ``role``/``agent``/``dossier`` are the v4 ``role_id``/
    ``agent_slug``/``dossier_slug`` (``dossier: null`` sits without a dossier)."""

    model_config = _FORBID

    role: str
    agent: str
    dossier: str | None = None
    ordinal: int

    def to_domain(self) -> SquadMember:
        return SquadMember(
            agent_slug=self.agent,
            role_id=self.role,
            ordinal=self.ordinal,
            dossier_slug=self.dossier,
        )


class PanelSquadIn(BaseModel):
    """``SquadDoPainel``: the squad as the Studio sends it (the slug comes from the path).

    Translated by :meth:`merged_into` over the current body (decision AD-16): what the panel
    carries replaces, what it does not carry (``readout_template`` and the v4-only phase
    fields) is kept. Empty strings become ``None``, as in the other Studio bodies.
    """

    model_config = _FORBID

    name: str = Field(max_length=500)
    recipe_slug: str
    description: str = ""
    language: str = "pt-BR"
    orchestrator_title: str = "Facilitador"
    synthesizer_agent: str | None = None
    quality_gate_enabled: bool = False
    quality_gate_rubric: str | None = None
    context: str = ""
    posture: list[str] = Field(default_factory=list)
    backbone: str = ""
    recipe_origin: str | None = None
    objective_goal: str | None = None
    objective_decision: str | None = None
    objective_truth: str | None = None
    context_strategic: str | None = None
    roles: list[PanelRoleIn] = Field(default_factory=list)
    phases: list[PanelPhaseIn] = Field(default_factory=list)
    members: list[PanelMemberIn] = Field(default_factory=list)
    # The squad in seats (wave B): sent, they replace ``roles`` + ``members``.
    seats: list[SquadSeatIn] | None = None

    @field_validator("name")
    @classmethod
    def _named(cls, value: str) -> str:
        # The Studio's blank squad starts with ``name: ""``; no list could show it.
        if not value.strip():
            raise ValueError("the squad needs a name")
        return value.strip()

    def _seats(self) -> tuple[SquadSeat, ...]:
        if self.seats is not None:
            return tuple(seat.to_domain() for seat in self.seats)
        roles = tuple(r.to_domain() for r in self.roles)
        members = tuple(m.to_domain() for m in self.members)
        problems = legacy_cast_problems(roles, members)
        if problems:
            raise InvalidBodyError(problems)
        return acervo.seats_from_roles(roles, members)

    def merged_into(self, slug: str, current: SquadBody | None) -> SquadBody:
        seats = self._seats()
        base = current if current is not None else SquadBody(slug=slug, name=self.name)
        phases = {p.phase_id: p for p in base.phases} if current is not None else {}
        return replace(
            base,
            slug=slug,
            name=self.name,
            description=self.description or None,
            language=self.language,
            orchestrator_title=self.orchestrator_title or None,
            context=self.context or None,
            posture=tuple(self.posture),
            backbone=self.backbone or None,
            recipe_origin=self.recipe_origin or self.recipe_slug,
            quality_gate_enabled=self.quality_gate_enabled,
            quality_gate_rubric=self.quality_gate_rubric,
            objective_goal=self.objective_goal,
            objective_decision=self.objective_decision,
            objective_truth=self.objective_truth,
            context_strategic=self.context_strategic,
            synthesizer_fallback_agent_slug=self.synthesizer_agent,
            seats=seats,
            phases=tuple(p.merged_into(phases.get(p.phase_id), seats) for p in self.phases),
        )


class PanelSaveOut(BaseModel):
    """``RespostaDaGravacao``: ``acao`` in ``criar_identidade`` | ``criar_rascunho`` |
    ``atualizar_rascunho`` | ``inalterado``."""

    slug: str
    version: int
    status: VersionStatus
    acao: str

    @classmethod
    def from_result(cls, result: SaveResult) -> Self:
        return cls(
            slug=result.slug,
            version=result.version,
            status=result.status,
            acao=PANEL_ACAO[result.action],
        )


class PanelPublishOut(BaseModel):
    """The Studio's publish/unpublish answer: the version published (and active), or, after
    unpublishing, the draft left to republish."""

    slug: str
    version: int
    status: VersionStatus


class SuggestedExpertOut(BaseModel):
    """``ExpertSugerido``: one proposed seat. Only ``motivo`` is the model's text; ``slug`` and
    ``name`` come from the library. ``ordinal`` names the seat; ``roleId`` is its v3 role, kept
    for one more version of the Studio."""

    ordinal: int
    roleId: str  # noqa: N815 — the Studio's contract
    slug: str
    name: str
    motivo: str


class SuggestedGapOut(BaseModel):
    """``LacunaSugerida``: a seat no library agent covers, with the lens that is missing."""

    ordinal: int
    roleId: str  # noqa: N815 — the Studio's contract
    nome: str
    descricao: str
    motivo: str


class CastSuggestionOut(BaseModel):
    """``RespostaDaSugestao``. ⚠ Never add a field naming the provider, model or deployment:
    which LLM runs is an operational detail (it lives in the log). ``extra="forbid"`` makes
    that a written decision, not a library default."""

    model_config = _FORBID

    suggestions: list[SuggestedExpertOut]
    gaps: list[SuggestedGapOut]

    @classmethod
    def from_proposal(cls, proposal: CastProposal) -> Self:
        return cls(
            suggestions=[
                SuggestedExpertOut(
                    ordinal=s.seat.ordinal,
                    roleId=s.seat.role_id,
                    slug=s.agent.slug,
                    name=s.agent.name,
                    motivo=s.reason,
                )
                for s in proposal.suggestions
            ],
            gaps=[
                SuggestedGapOut(
                    ordinal=g.seat.ordinal,
                    roleId=g.seat.role_id,
                    nome=g.name,
                    descricao=g.description,
                    motivo=g.reason,
                )
                for g in proposal.gaps
            ],
        )
