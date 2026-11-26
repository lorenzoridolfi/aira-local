"""HTTP contract of the admin library CRUD (Pydantic, interfaces only).

Field names are those of the v3 contract of ``apps/api-ai-squad`` (``slug``, ``archetype``…),
so the sheet returned by ``GET`` is exactly what ``PUT`` accepts plus the
version metadata: ``GET → edit → PUT`` is the whole editing flow. ``group`` is accepted as
an alias of ``group_label`` and always serialized as ``group``.

Bodies forbid extra keys: ``model``, ``quality_gate_judge_model``, ``tenant_id``,
``created_by``, ``origin``, ``source_path`` and ``content_hash`` are stamped or inherited by
the server, and sending them is a 422. Library rules (slug format, blank names, repeated
items, phases convening unknown seats…) are checked once, in the domain (``validate_body``), and
come back as a 422 problem with the list of ``problems``.
"""

from datetime import datetime
from typing import Any, Self

from pydantic import AliasChoices, BaseModel, ConfigDict, Field

from app.modules.admin.application.ports.inbound.entities import EntitySheet
from app.modules.admin.application.ports.inbound.workflows import (
    WorkflowDetails,
    WorkflowVersionDetails,
)
from app.modules.admin.application.ports.integrations import (
    ExecutableMethod,
    ExecutableStep,
    ExecutableWorkflow,
)
from app.modules.admin.application.ports.library import WorkflowVersionInfo
from app.modules.admin.domain import acervo
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    Archetype,
    DossierBody,
    DossierSlice,
    HumanReview,
    HumanValidation,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadMember,
    SquadPhase,
    SquadRole,
    SquadSeat,
    ValidationDegree,
    VersionStatus,
)
from app.modules.admin.domain.errors import InvalidBodyError
from app.modules.admin.domain.results import SaveAction, SaveResult
from app.modules.admin.domain.rules import legacy_cast_problems
from app.modules.admin.domain.sheet import Summary

TS_EXAMPLE = "2026-10-05T14:00:00Z"
CURSOR_EXAMPLE = "eyJzbHVnIjoiYW5hbGlzdGEtZGUtY3JlZGl0byJ9"

_FORBID = ConfigDict(extra="forbid")


def _examples(example: dict[str, Any], *, forbid: bool = True) -> ConfigDict:
    if forbid:
        return ConfigDict(extra="forbid", json_schema_extra={"examples": [example]})
    return ConfigDict(json_schema_extra={"examples": [example]})


def _body_of[B](sheet: EntitySheet, kind: type[B]) -> B:
    body = sheet.sheet.body
    if not isinstance(body, kind):
        raise TypeError(f"expected a {kind.__name__} sheet, got {type(body).__name__}")
    return body


def _meta(sheet: EntitySheet) -> dict[str, Any]:
    s = sheet.sheet
    return {
        "version": s.version,
        "status": s.status,
        "updated_at": s.updated_at,
        "published_at": s.published_at,
    }


# ═══════════════════════════════ agent ═══════════════════════════════

AGENT_EXAMPLE: dict[str, Any] = {
    "slug": "analista-de-credito",
    "name": "Analista de Crédito",
    "archetype": "expert",
    "description": "Avalia risco de crédito de pequenas e médias empresas.",
    "persona": "Você é um analista de crédito sênior, cético e orientado a dados.",
    "tensions": ["crescimento versus inadimplência"],
    "uses_methods": True,
    "uses_dossiers": True,
    "uses_datasets": False,
    "default_knowledge": ["Basileia III"],
    "avatar_url": "https://cdn.example.com/avatars/analista.png",
    "group": "Risco",
    "traits": ["cético", "quantitativo"],
    "methods": [{"method_slug": "swot", "purpose": "Mapear riscos", "modes": [], "ordinal": 0}],
    "dossiers": [
        {
            "dossier_slug": "setor-financeiro",
            "slices": [{"filename": "credito.md", "purpose": "Contexto do crédito PME"}],
        }
    ],
    "max_tool_calls": 3,
}


class AgentMethodIn(BaseModel):
    model_config = _FORBID

    method_slug: str
    ordinal: int
    purpose: str | None = None
    modes: list[str] = Field(default_factory=list)


class AgentSliceIn(BaseModel):
    model_config = _FORBID

    filename: str
    purpose: str | None = None


class AgentDossierIn(BaseModel):
    model_config = _FORBID

    dossier_slug: str
    slices: list[AgentSliceIn] = Field(default_factory=list)


class AgentIn(BaseModel):
    model_config = _examples(AGENT_EXAMPLE)

    slug: str = Field(max_length=200)
    name: str = Field(max_length=500)
    archetype: Archetype
    description: str | None = None
    persona: str | None = Field(default=None, description="System prompt do agente")
    tensions: list[str] = Field(default_factory=list)
    uses_methods: bool = False
    uses_dossiers: bool = False
    uses_datasets: bool = False
    default_knowledge: list[str] = Field(default_factory=list)
    avatar_url: str | None = None
    group_label: str | None = Field(
        default=None,
        validation_alias=AliasChoices("group", "group_label"),
        serialization_alias="group",
    )
    traits: list[str] = Field(default_factory=list)
    methods: list[AgentMethodIn] = Field(default_factory=list)
    dossiers: list[AgentDossierIn] = Field(default_factory=list)
    max_tool_calls: int | None = Field(
        default=None, ge=0, description="Buscas no dossiê por tarefa; vazio = padrão do motor"
    )

    def to_domain(self) -> AgentBody:
        return AgentBody(
            slug=self.slug,
            name=self.name,
            archetype=self.archetype,
            description=self.description,
            persona=self.persona,
            tensions=tuple(self.tensions),
            uses_methods=self.uses_methods,
            uses_dossiers=self.uses_dossiers,
            uses_datasets=self.uses_datasets,
            default_knowledge=tuple(self.default_knowledge),
            avatar_url=self.avatar_url,
            group_label=self.group_label,
            traits=tuple(self.traits),
            methods=tuple(
                AgentMethodLink(
                    method_slug=m.method_slug,
                    ordinal=m.ordinal,
                    purpose=m.purpose,
                    modes=tuple(m.modes),
                )
                for m in self.methods
            ),
            dossiers=tuple(
                AgentDossierLink(
                    dossier_slug=d.dossier_slug,
                    slices=tuple(AgentSliceLink(s.filename, s.purpose) for s in d.slices),
                )
                for d in self.dossiers
            ),
            max_tool_calls=self.max_tool_calls,
        )

    @classmethod
    def fields_of(cls, body: AgentBody) -> dict[str, Any]:
        return {
            "slug": body.slug,
            "name": body.name,
            "archetype": body.archetype,
            "description": body.description,
            "persona": body.persona,
            "tensions": list(body.tensions),
            "uses_methods": body.uses_methods,
            "uses_dossiers": body.uses_dossiers,
            "uses_datasets": body.uses_datasets,
            "default_knowledge": list(body.default_knowledge),
            "avatar_url": body.avatar_url,
            "group_label": body.group_label,
            "traits": list(body.traits),
            "methods": [
                AgentMethodIn(
                    method_slug=m.method_slug,
                    ordinal=m.ordinal,
                    purpose=m.purpose,
                    modes=list(m.modes),
                )
                for m in body.methods
            ],
            "dossiers": [
                AgentDossierIn(
                    dossier_slug=d.dossier_slug,
                    slices=[AgentSliceIn(filename=s.filename, purpose=s.purpose) for s in d.slices],
                )
                for d in body.dossiers
            ],
            "max_tool_calls": body.max_tool_calls,
        }


class AgentSheetOut(AgentIn):
    model_config = _examples(
        {
            **AGENT_EXAMPLE,
            "version": 2,
            "status": "published",
            "updated_at": TS_EXAMPLE,
            "published_at": TS_EXAMPLE,
        }
    )

    version: int
    status: VersionStatus
    updated_at: datetime
    published_at: datetime | None = None

    @classmethod
    def from_sheet(cls, sheet: EntitySheet) -> Self:
        return cls(**AgentIn.fields_of(_body_of(sheet, AgentBody)), **_meta(sheet))


# ═══════════════════════════════ method ═══════════════════════════════

METHOD_EXAMPLE: dict[str, Any] = {
    "slug": "swot",
    "name": "Análise SWOT",
    "kind": "technique",
    "description": "Forças, fraquezas, oportunidades e ameaças.",
    "sources": ["Humphrey, 1960"],
    "modes": ["rapido"],
    "body": "Liste forças, fraquezas, oportunidades e ameaças, com evidências.",
    "generates": ["matriz-swot"],
    "human_validation": {"degree": "sugerida", "reason": "O cliente confirma as ameaças"},
    "output_schema": {
        "type": "object",
        "properties": {"forcas": {"type": "array", "items": {"type": "string"}}},
        "required": ["forcas"],
        "additionalProperties": False,
    },
}


class HumanValidationIn(BaseModel):
    model_config = _FORBID

    degree: ValidationDegree = Field(
        description="`sugerida`: a etapa costuma parar para o usuário; "
        "`obrigatoria`: sem ele o entregável não fecha"
    )
    reason: str


class MethodIn(BaseModel):
    model_config = _examples(METHOD_EXAMPLE)

    slug: str = Field(max_length=200)
    name: str = Field(max_length=500)
    kind: MethodKind
    description: str | None = None
    sources: list[str] = Field(default_factory=list)
    modes: list[str] = Field(default_factory=list)
    body: str | None = Field(default=None, description="Instruções do método")
    visual_artifact_path: str | None = None
    generates: list[str] = Field(
        default_factory=list, description="Módulos do entregável que o método sabe preencher"
    )
    human_validation: HumanValidationIn | None = Field(
        default=None, description="O método não fecha sem o usuário; vazio = não declara"
    )
    output_schema: dict[str, Any] | None = Field(
        default=None, description="JSON Schema (objeto) do resultado; vazio = padrão do motor"
    )

    def to_domain(self) -> MethodBody:
        return MethodBody(
            slug=self.slug,
            name=self.name,
            kind=self.kind,
            description=self.description,
            sources=tuple(self.sources),
            modes=tuple(self.modes),
            body=self.body,
            visual_artifact_path=self.visual_artifact_path,
            generates=tuple(self.generates),
            human_validation=(
                HumanValidation(self.human_validation.degree, self.human_validation.reason)
                if self.human_validation is not None
                else None
            ),
            output_schema=self.output_schema,
        )

    @classmethod
    def fields_of(cls, body: MethodBody) -> dict[str, Any]:
        return {
            "slug": body.slug,
            "name": body.name,
            "kind": body.kind,
            "description": body.description,
            "sources": list(body.sources),
            "modes": list(body.modes),
            "body": body.body,
            "visual_artifact_path": body.visual_artifact_path,
            "generates": list(body.generates),
            "human_validation": (
                HumanValidationIn(
                    degree=body.human_validation.degree, reason=body.human_validation.reason
                )
                if body.human_validation is not None
                else None
            ),
            "output_schema": dict(body.output_schema) if body.output_schema is not None else None,
        }


class MethodSheetOut(MethodIn):
    model_config = _examples(
        {
            **METHOD_EXAMPLE,
            "version": 1,
            "status": "published",
            "updated_at": TS_EXAMPLE,
            "published_at": TS_EXAMPLE,
        }
    )

    version: int
    status: VersionStatus
    updated_at: datetime
    published_at: datetime | None = None

    @classmethod
    def from_sheet(cls, sheet: EntitySheet) -> Self:
        return cls(**MethodIn.fields_of(_body_of(sheet, MethodBody)), **_meta(sheet))


# ═══════════════════════════════ dossier ═══════════════════════════════

DOSSIER_EXAMPLE: dict[str, Any] = {
    "slug": "setor-financeiro",
    "name": "Setor financeiro",
    "description": "Panorama regulatório e de mercado.",
    "sources": ["BCB, Relatório de Estabilidade Financeira 2026"],
    "index_body": "# Setor financeiro\n\nÍndice das fatias.",
    "slices": [
        {
            "filename": "credito.md",
            "slice": "Crédito PME",
            "sources": [],
            "body": "## Crédito PME\n\nA inadimplência das PMEs subiu 0,4 p.p. em 2026.",
            "description": "Inadimplência e oferta de crédito para PMEs.",
            "ordinal": 0,
        }
    ],
}


class DossierSliceIn(BaseModel):
    model_config = _FORBID

    filename: str
    slice: str
    ordinal: int
    sources: list[str] = Field(default_factory=list)
    body: str | None = None
    description: str | None = None


class DossierIn(BaseModel):
    model_config = _examples(DOSSIER_EXAMPLE)

    slug: str = Field(max_length=200)
    name: str = Field(max_length=500)
    description: str | None = None
    sources: list[str] = Field(default_factory=list)
    index_body: str | None = None
    slices: list[DossierSliceIn] = Field(
        default_factory=list,
        description="Na atualização, toda fatia existente precisa estar presente",
    )

    def to_domain(self) -> DossierBody:
        return DossierBody(
            slug=self.slug,
            name=self.name,
            description=self.description,
            sources=tuple(self.sources),
            index_body=self.index_body,
            slices=tuple(
                DossierSlice(
                    filename=s.filename,
                    slice=s.slice,
                    ordinal=s.ordinal,
                    sources=tuple(s.sources),
                    body=s.body,
                    description=s.description,
                )
                for s in self.slices
            ),
        )

    @classmethod
    def fields_of(cls, body: DossierBody) -> dict[str, Any]:
        return {
            "slug": body.slug,
            "name": body.name,
            "description": body.description,
            "sources": list(body.sources),
            "index_body": body.index_body,
            "slices": [
                DossierSliceIn(
                    filename=s.filename,
                    slice=s.slice,
                    ordinal=s.ordinal,
                    sources=list(s.sources),
                    body=s.body,
                    description=s.description,
                )
                for s in body.slices
            ],
        }


class DossierSheetOut(DossierIn):
    model_config = _examples(
        {
            **DOSSIER_EXAMPLE,
            "id": 12,
            "ingestion_status": "READY",
            "version": 1,
            "status": "published",
            "updated_at": TS_EXAMPLE,
            "published_at": TS_EXAMPLE,
        }
    )

    id: int = Field(description="Id numérico, usado nas rotas de RAG `/api/v1/dossiers/{id}`")
    ingestion_status: str | None = Field(
        default=None, description="READY | INGESTING | FAILED no RAG; vazio se desconhecido"
    )
    version: int
    status: VersionStatus
    updated_at: datetime
    published_at: datetime | None = None

    @classmethod
    def from_sheet(cls, sheet: EntitySheet) -> Self:
        return cls(
            **DossierIn.fields_of(_body_of(sheet, DossierBody)),
            id=sheet.sheet.identity_id,
            ingestion_status=sheet.ingestion_status,
            **_meta(sheet),
        )


# ═══════════════════════════════ squad ═══════════════════════════════

SQUAD_EXAMPLE: dict[str, Any] = {
    "slug": "comite-de-credito",
    "name": "Comitê de crédito",
    "description": "Analisa e revisa uma proposta de crédito.",
    "language": "pt-BR",
    "orchestrator_title": "Coordenador do comitê",
    "context": "Carteira PME da região Sul.",
    "posture": ["cético"],
    "quality_gate_enabled": False,
    "objective_goal": "Recomendar aprovar ou recusar",
    "seats": [
        {
            "ordinal": 0,
            "agent_slug": "analista-de-credito",
            "archetype": "expert",
            "focus": "Analisa a proposta",
            "dossier_slug": "setor-financeiro",
        }
    ],
    "phases": [
        {
            "phase_id": "analise",
            "name": "Análise",
            "seat_ordinals": [0],
            "participants_all": False,
            "includes_synthesizer": False,
            "tasks": {"analista": "Aplique a SWOT"},
            "rounds": [],
            "slots": {},
            "hitl": "nunca",
            "ordinal": 0,
            "task": "Analisar a proposta",
            "budget": 2,
            "completion_criteria": "Riscos principais mapeados",
            "inject_methods": None,
        }
    ],
}


class SquadSeatIn(BaseModel):
    model_config = _FORBID

    ordinal: int
    agent_slug: str | None = Field(
        default=None, description="Agente sentado; vazio = vaga (só em rascunho)"
    )
    archetype: Archetype | None = None
    focus: str | None = Field(default=None, description="O que se espera deste assento")
    dossier_slug: str | None = None
    legacy_role_id: str | None = Field(
        default=None,
        description="Papel da v3 de onde o assento veio; devolva como recebeu (até a Onda C)",
    )

    def to_domain(self) -> SquadSeat:
        return SquadSeat(
            ordinal=self.ordinal,
            agent_slug=self.agent_slug or None,
            archetype=self.archetype,
            focus=self.focus,
            dossier_slug=self.dossier_slug,
            legacy_role_id=self.legacy_role_id,
        )

    @classmethod
    def of(cls, seat: SquadSeat) -> Self:
        return cls(
            ordinal=seat.ordinal,
            agent_slug=seat.agent_slug,
            archetype=seat.archetype,
            focus=seat.focus,
            dossier_slug=seat.dossier_slug,
            legacy_role_id=seat.legacy_role_id,
        )


class SquadRoleIn(BaseModel):
    """v3 cast, read and accepted for one more version: ``seats`` replaces it."""

    model_config = _FORBID

    role_id: str
    ordinal: int
    archetype: Archetype | None = None
    hint: str | None = None
    # no longer stored: accepted so an old client's echo is not a 422
    min_count: int | None = None
    max_count: int | None = None

    def to_domain(self) -> SquadRole:
        return SquadRole(
            role_id=self.role_id, ordinal=self.ordinal, archetype=self.archetype, hint=self.hint
        )


class SquadPhaseIn(BaseModel):
    model_config = _FORBID

    phase_id: str
    ordinal: int
    name: str | None = None
    primitive: str | None = None
    seat_ordinals: list[int] = Field(
        default_factory=list, description="Assentos que a etapa convoca"
    )
    participants_all: bool = Field(default=False, description="Convoca todos os assentos")
    includes_synthesizer: bool = False
    participants: list[str] = Field(
        default_factory=list,
        description=(
            "v3: convoca por papel ou slug de agente. Enviado, vale no lugar de "
            "`seat_ordinals` (lido por mais uma versão)"
        ),
    )
    tasks: dict[str, Any] = Field(default_factory=dict)
    rounds: list[str] = Field(default_factory=list)
    slots: dict[str, Any] = Field(default_factory=dict)
    artifact: str | None = None
    variant: str | None = None
    gate: str | None = None
    hitl: HumanReview = HumanReview.NEVER
    task: str | None = None
    budget: int | None = Field(default=None, description="Máximo de delegações na etapa")
    consolidate: str | None = None
    writer: str | None = None
    completion_criteria: str | None = Field(
        default=None, description="Critério de conclusão da etapa; vazio = `gate`"
    )
    inject_methods: int | None = Field(
        default=None,
        ge=0,
        description=(
            "Quantos métodos do repertório de cada agente entram na etapa: "
            "null = todos; 0 = nenhum; N = até N"
        ),
    )

    def to_domain(self, seats: tuple[SquadSeat, ...], *, legacy: bool = False) -> SquadPhase:
        phase = SquadPhase(
            phase_id=self.phase_id,
            ordinal=self.ordinal,
            name=self.name,
            primitive=self.primitive,
            seat_ordinals=tuple(self.seat_ordinals),
            participants_all=self.participants_all,
            includes_synthesizer=self.includes_synthesizer,
            tasks=dict(self.tasks),
            rounds=tuple(self.rounds),
            slots=dict(self.slots),
            artifact=self.artifact,
            variant=self.variant,
            gate=self.gate,
            hitl=self.hitl,
            task=self.task,
            budget=self.budget,
            consolidate=self.consolidate,
            writer=self.writer,
            completion_criteria=self.completion_criteria,
            inject_methods=self.inject_methods,
        )
        # Same rule as the cast: ``participants`` wins when the cast is v3, or when it says
        # something the seat fields do not.
        if "participants" in self.model_fields_set and (
            legacy
            or set(acervo.legacy_participants(phase, seats))
            != {p.strip() for p in self.participants}
        ):
            return acervo.convene(phase, self.participants, seats)
        return phase

    @classmethod
    def of(cls, phase: SquadPhase, seats: tuple[SquadSeat, ...]) -> Self:
        return cls(
            phase_id=phase.phase_id,
            ordinal=phase.ordinal,
            name=phase.name,
            primitive=phase.primitive,
            seat_ordinals=list(phase.seat_ordinals),
            participants_all=phase.participants_all,
            includes_synthesizer=phase.includes_synthesizer,
            participants=list(acervo.legacy_participants(phase, seats)),
            tasks=dict(phase.tasks),
            rounds=list(phase.rounds),
            slots=dict(phase.slots),
            artifact=phase.artifact,
            variant=phase.variant,
            gate=phase.gate,
            hitl=phase.hitl,
            task=phase.task,
            budget=phase.budget,
            consolidate=phase.consolidate,
            writer=phase.writer,
            completion_criteria=phase.completion_criteria,
            inject_methods=phase.inject_methods,
        )


class SquadMemberIn(BaseModel):
    """v3 cast, read and accepted for one more version: ``seats`` replaces it."""

    model_config = _FORBID

    agent_slug: str
    role_id: str
    ordinal: int
    dossier_slug: str | None = None

    def to_domain(self) -> SquadMember:
        return SquadMember(
            agent_slug=self.agent_slug,
            role_id=self.role_id,
            ordinal=self.ordinal,
            dossier_slug=self.dossier_slug,
        )


class DeliverableTabIn(BaseModel):
    """A tab of the deliverable layout: an item of ``modulos`` is a module slug or a group."""

    model_config = _FORBID

    value: str = Field(min_length=1, max_length=200)
    label: str = Field(max_length=500)
    modulos: list[str | list[str]] = Field(default_factory=list)


class DeliverableLayoutIn(BaseModel):
    """The deliverable layout the author chose — what the room draws (``ReadoutComposto``)."""

    model_config = _FORBID

    cabecalho: str = Field(min_length=1, max_length=200)
    abas: list[DeliverableTabIn] = Field(default_factory=list)


class SquadIn(BaseModel):
    model_config = _examples(SQUAD_EXAMPLE)

    slug: str = Field(max_length=200)
    name: str = Field(max_length=500)
    description: str | None = None
    language: str = "pt-BR"
    orchestrator_title: str | None = None
    context: str | None = None
    posture: list[str] = Field(default_factory=list)
    backbone: str | None = None
    recipe_origin: str | None = None
    quality_gate_enabled: bool = False
    objective_goal: str | None = None
    objective_decision: str | None = None
    objective_truth: str | None = None
    context_strategic: str | None = None
    seats: list[SquadSeatIn] = Field(default_factory=list)
    phases: list[SquadPhaseIn] = Field(default_factory=list)
    roles: list[SquadRoleIn] = Field(
        default_factory=list,
        description="v3: enviado (com `members`), vale no lugar de `seats` (por mais uma versão)",
    )
    members: list[SquadMemberIn] = Field(default_factory=list)
    quality_gate_rubric: str | None = None
    readout_template: str | None = None
    synthesizer_fallback_agent_slug: str | None = None
    deliverable_layout: DeliverableLayoutIn | None = Field(
        default=None, description="Abas e componentes do entregável; vazio = o do template"
    )

    def to_domain(self) -> SquadBody:
        seats, legacy = self._seats()
        return SquadBody(
            slug=self.slug,
            name=self.name,
            description=self.description,
            language=self.language,
            orchestrator_title=self.orchestrator_title,
            context=self.context,
            posture=tuple(self.posture),
            backbone=self.backbone,
            recipe_origin=self.recipe_origin,
            quality_gate_enabled=self.quality_gate_enabled,
            objective_goal=self.objective_goal,
            objective_decision=self.objective_decision,
            objective_truth=self.objective_truth,
            context_strategic=self.context_strategic,
            seats=seats,
            phases=tuple(p.to_domain(seats, legacy=legacy) for p in self.phases),
            quality_gate_rubric=self.quality_gate_rubric,
            readout_template=self.readout_template,
            synthesizer_fallback_agent_slug=self.synthesizer_fallback_agent_slug,
            deliverable_layout=(
                self.deliverable_layout.model_dump() if self.deliverable_layout else None
            ),
        )

    def _seats(self) -> tuple[tuple[SquadSeat, ...], bool]:
        """The cast, and whether it came from the v3 ``roles``/``members``: they win only when
        sent AND different from what the sent ``seats`` already say — an old client edited them
        (its echo of ``seats`` is stale); an untouched echo changes nothing either way."""
        seats = tuple(seat.to_domain() for seat in self.seats)
        if not {"roles", "members"} & self.model_fields_set:
            return seats, False
        roles = tuple(r.to_domain() for r in self.roles)
        members = tuple(m.to_domain() for m in self.members)
        if _same_cast(roles, members, seats):
            return seats, False
        problems = legacy_cast_problems(roles, members)
        if problems:
            raise InvalidBodyError(problems)
        return acervo.seats_from_roles(roles, members), True

    @classmethod
    def fields_of(cls, body: SquadBody) -> dict[str, Any]:
        return {
            "slug": body.slug,
            "name": body.name,
            "description": body.description,
            "language": body.language,
            "orchestrator_title": body.orchestrator_title,
            "context": body.context,
            "posture": list(body.posture),
            "backbone": body.backbone,
            "recipe_origin": body.recipe_origin,
            "quality_gate_enabled": body.quality_gate_enabled,
            "objective_goal": body.objective_goal,
            "objective_decision": body.objective_decision,
            "objective_truth": body.objective_truth,
            "context_strategic": body.context_strategic,
            "seats": [SquadSeatIn.of(seat) for seat in body.seats],
            "phases": [SquadPhaseIn.of(p, body.seats) for p in body.phases],
            "roles": [
                SquadRoleIn(
                    role_id=r.role_id, ordinal=r.ordinal, archetype=r.archetype, hint=r.hint
                )
                for r in acervo.legacy_roles(body.seats)
            ],
            "members": [
                SquadMemberIn(
                    agent_slug=m.agent_slug,
                    role_id=m.role_id,
                    ordinal=m.ordinal,
                    dossier_slug=m.dossier_slug,
                )
                for m in acervo.legacy_members(body.seats)
            ],
            "quality_gate_rubric": body.quality_gate_rubric,
            "readout_template": body.readout_template,
            "synthesizer_fallback_agent_slug": body.synthesizer_fallback_agent_slug,
            "deliverable_layout": body.deliverable_layout,
        }


def _same_cast(
    roles: tuple[SquadRole, ...], members: tuple[SquadMember, ...], seats: tuple[SquadSeat, ...]
) -> bool:
    def role(r: SquadRole) -> tuple[object, ...]:
        return (r.role_id, r.archetype, r.hint or None)

    def member(m: SquadMember) -> tuple[object, ...]:
        return (m.agent_slug, m.role_id, m.dossier_slug)

    by_ordinal = sorted(roles, key=lambda r: (r.ordinal, r.role_id))
    return [role(r) for r in by_ordinal] == [
        role(r) for r in acervo.legacy_roles(seats)
    ] and sorted(map(member, members), key=str) == sorted(
        map(member, acervo.legacy_members(seats)), key=str
    )


class SquadSheetOut(SquadIn):
    model_config = _examples(
        {**SQUAD_EXAMPLE, "version": 3, "status": "draft", "updated_at": TS_EXAMPLE}
    )

    version: int
    status: VersionStatus
    updated_at: datetime
    published_at: datetime | None = None

    @classmethod
    def from_sheet(cls, sheet: EntitySheet) -> Self:
        return cls(**SquadIn.fields_of(_body_of(sheet, SquadBody)), **_meta(sheet))


# ═══════════════════════════════ summaries ═══════════════════════════════

SUMMARY_BASE: dict[str, Any] = {
    "version": 2,
    "status": "published",
    "updated_at": TS_EXAMPLE,
}


class _SummaryOut(BaseModel):
    slug: str
    name: str
    description: str | None = None
    version: int
    status: VersionStatus
    updated_at: datetime

    @staticmethod
    def common(summary: Summary) -> dict[str, Any]:
        return {
            "slug": summary.slug,
            "name": summary.name,
            "description": summary.description,
            "version": summary.version,
            "status": summary.status,
            "updated_at": summary.updated_at,
        }


ARCHIVED_SUMMARY_EXAMPLE = {
    **SUMMARY_BASE,
    "slug": "comite-de-credito",
    "name": "Comitê de crédito",
    "archived_at": TS_EXAMPLE,
    "archived_by": "ana@mjv.com.br",
}


class ArchivedSummaryOut(_SummaryOut):
    """One archived item (PFS-04): the summary of its current version plus when and by whom
    it was archived. Same shape for every kind (the v3 ``ResumoArquivado``)."""

    model_config = _examples(ARCHIVED_SUMMARY_EXAMPLE, forbid=False)

    archived_at: datetime
    archived_by: str | None = None

    @classmethod
    def from_summary(cls, summary: Summary) -> Self:
        if summary.archived_at is None:
            raise ValueError(f"'{summary.slug}' is not archived")
        return cls(
            **cls.common(summary),
            archived_at=summary.archived_at,
            archived_by=summary.archived_by,
        )


class ArchivedList(BaseModel):
    """Every archived item of the library, ordered by slug (not paginated)."""

    model_config = _examples({"items": [ARCHIVED_SUMMARY_EXAMPLE]}, forbid=False)

    items: list[ArchivedSummaryOut]


AGENT_SUMMARY_EXAMPLE = {
    **SUMMARY_BASE,
    "slug": "analista-de-credito",
    "name": "Analista de Crédito",
    "archetype": "expert",
    "group": "Risco",
    "traits": ["cético"],
}


class AgentSummaryOut(_SummaryOut):
    """Never carries the persona (it is the system prompt; only the sheet shows it)."""

    model_config = _examples(AGENT_SUMMARY_EXAMPLE, forbid=False)

    archetype: str
    avatar_url: str | None = None
    group_label: str | None = Field(default=None, serialization_alias="group")
    traits: list[str] = Field(default_factory=list)

    @classmethod
    def from_summary(cls, summary: Summary) -> Self:
        return cls(
            **cls.common(summary),
            archetype=summary.archetype or "",
            avatar_url=summary.avatar_url,
            group_label=summary.group_label,
            traits=list(summary.traits),
        )


class MethodSummaryOut(_SummaryOut):
    model_config = _examples(
        {**SUMMARY_BASE, "slug": "swot", "name": "Análise SWOT", "kind": "technique"},
        forbid=False,
    )

    kind: str

    @classmethod
    def from_summary(cls, summary: Summary) -> Self:
        return cls(**cls.common(summary), kind=summary.method_kind or "")


class DossierSummaryOut(_SummaryOut):
    model_config = _examples(
        {**SUMMARY_BASE, "slug": "setor-financeiro", "name": "Setor financeiro", "slices_count": 4},
        forbid=False,
    )

    slices_count: int

    @classmethod
    def from_summary(cls, summary: Summary) -> Self:
        return cls(**cls.common(summary), slices_count=summary.slices_count or 0)


class SquadSummaryOut(_SummaryOut):
    model_config = _examples(
        {
            **SUMMARY_BASE,
            "slug": "comite-de-credito",
            "name": "Comitê de crédito",
            "origin": "panel",
            "members_count": 2,
        },
        forbid=False,
    )

    origin: str
    members_count: int

    @classmethod
    def from_summary(cls, summary: Summary) -> Self:
        return cls(
            **cls.common(summary),
            origin=summary.origin or "",
            members_count=summary.members_count or 0,
        )


class AgentPage(BaseModel):
    model_config = _examples(
        {"items": [AGENT_SUMMARY_EXAMPLE], "next_cursor": CURSOR_EXAMPLE}, forbid=False
    )

    items: list[AgentSummaryOut]
    next_cursor: str | None = None


class MethodPage(BaseModel):
    model_config = _examples(
        {
            "items": [
                {**SUMMARY_BASE, "slug": "swot", "name": "Análise SWOT", "kind": "technique"}
            ],
            "next_cursor": CURSOR_EXAMPLE,
        },
        forbid=False,
    )

    items: list[MethodSummaryOut]
    next_cursor: str | None = None


class DossierPage(BaseModel):
    model_config = _examples(
        {
            "items": [
                {
                    **SUMMARY_BASE,
                    "slug": "setor-financeiro",
                    "name": "Setor financeiro",
                    "slices_count": 4,
                }
            ],
            "next_cursor": CURSOR_EXAMPLE,
        },
        forbid=False,
    )

    items: list[DossierSummaryOut]
    next_cursor: str | None = None


class SquadPage(BaseModel):
    model_config = _examples(
        {
            "items": [
                {
                    **SUMMARY_BASE,
                    "slug": "comite-de-credito",
                    "name": "Comitê de crédito",
                    "origin": "panel",
                    "members_count": 2,
                }
            ],
            "next_cursor": CURSOR_EXAMPLE,
        },
        forbid=False,
    )

    items: list[SquadSummaryOut]
    next_cursor: str | None = None


# ═══════════════════════════════ writes ═══════════════════════════════


class SaveOut(BaseModel):
    """What a create/update did: ``created``, ``new_version``, ``draft_saved`` or
    ``unchanged`` (v3: ``criar_identidade``, ``nova_versao``, ``salvar_rascunho``,
    ``inalterado``)."""

    model_config = _examples(
        {
            "slug": "analista-de-credito",
            "version": 3,
            "status": "published",
            "action": "new_version",
        },
        forbid=False,
    )

    slug: str
    version: int
    status: VersionStatus
    action: SaveAction

    @classmethod
    def from_result(cls, result: SaveResult) -> Self:
        return cls(
            slug=result.slug, version=result.version, status=result.status, action=result.action
        )


# ═══════════════════════════════ workflows ═══════════════════════════════

VERSION_EXAMPLE: dict[str, Any] = {
    "version_id": 418,
    "version": 3,
    "status": "published",
    "created_at": TS_EXAMPLE,
    "published_at": TS_EXAMPLE,
    "is_active": True,
}


class WorkflowVersionOut(BaseModel):
    model_config = _examples(VERSION_EXAMPLE, forbid=False)

    version_id: int = Field(description="Id da versão (`workflow_id` dos runs)")
    version: int
    status: VersionStatus
    created_at: datetime
    published_at: datetime | None = None
    is_active: bool

    @classmethod
    def from_info(cls, info: WorkflowVersionInfo) -> Self:
        return cls(
            version_id=info.version_id,
            version=info.version,
            status=info.status,
            created_at=info.created_at,
            published_at=info.published_at,
            is_active=info.is_active,
        )


class WorkflowDetailsOut(BaseModel):
    model_config = _examples(
        {
            "key": "comite-de-credito",
            "active": VERSION_EXAMPLE,
            "versions": [
                VERSION_EXAMPLE,
                {
                    "version_id": 420,
                    "version": 4,
                    "status": "draft",
                    "created_at": TS_EXAMPLE,
                    "is_active": False,
                },
            ],
        },
        forbid=False,
    )

    key: str
    active: WorkflowVersionOut | None = None
    versions: list[WorkflowVersionOut]

    @classmethod
    def from_details(cls, details: WorkflowDetails) -> Self:
        return cls(
            key=details.key,
            active=WorkflowVersionOut.from_info(details.active) if details.active else None,
            versions=[WorkflowVersionOut.from_info(v) for v in details.versions],
        )


class ExecutableMethodOut(BaseModel):
    participant_key: str
    method_key: str
    method_name: str
    output_schema: dict[str, Any]

    @classmethod
    def from_method(cls, method: ExecutableMethod) -> Self:
        return cls(
            participant_key=method.participant_key,
            method_key=method.method_key,
            method_name=method.method_name,
            output_schema=dict(method.output_schema),
        )


class ExecutableStepOut(BaseModel):
    key: str
    name: str
    goal: str
    completion_criteria: str
    max_delegations: int
    methods: list[ExecutableMethodOut]

    @classmethod
    def from_step(cls, step: ExecutableStep) -> Self:
        return cls(
            key=step.key,
            name=step.name,
            goal=step.goal,
            completion_criteria=step.completion_criteria,
            max_delegations=step.max_delegations,
            methods=[ExecutableMethodOut.from_method(m) for m in step.methods],
        )


class ExecutableWorkflowOut(BaseModel):
    workflow_id: int
    key: str
    version: int
    name: str
    steps: list[ExecutableStepOut]

    @classmethod
    def from_workflow(cls, workflow: ExecutableWorkflow) -> Self:
        return cls(
            workflow_id=workflow.workflow_id,
            key=workflow.key,
            version=workflow.version,
            name=workflow.name,
            steps=[ExecutableStepOut.from_step(s) for s in workflow.steps],
        )


class WorkflowVersionDetailsOut(BaseModel):
    """A version and how the engine will run it; ``executable`` is absent when the engine
    cannot project it (e.g. no phase with a participant it can run)."""

    model_config = _examples(
        {
            "key": "comite-de-credito",
            "info": VERSION_EXAMPLE,
            "executable": {
                "workflow_id": 418,
                "key": "comite-de-credito",
                "version": 3,
                "name": "Comitê de crédito",
                "steps": [
                    {
                        "key": "analise",
                        "name": "Análise",
                        "goal": "Analisar a proposta",
                        "completion_criteria": "Riscos principais mapeados",
                        "max_delegations": 2,
                        "methods": [
                            {
                                "participant_key": "analista-de-credito",
                                "method_key": "swot",
                                "method_name": "Análise SWOT",
                                "output_schema": METHOD_EXAMPLE["output_schema"],
                            }
                        ],
                    }
                ],
            },
        },
        forbid=False,
    )

    key: str
    info: WorkflowVersionOut
    executable: ExecutableWorkflowOut | None = None

    @classmethod
    def from_details(cls, details: WorkflowVersionDetails) -> Self:
        return cls(
            key=details.key,
            info=WorkflowVersionOut.from_info(details.info),
            executable=(
                ExecutableWorkflowOut.from_workflow(details.executable)
                if details.executable is not None
                else None
            ),
        )
