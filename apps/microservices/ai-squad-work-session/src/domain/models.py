"""Domain contracts for configured Crew squads and sessions."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, model_validator

type JSONValue = JsonValue
type JSONObject = dict[str, JSONValue]

Role = Literal["specialist", "facilitator"]
ResponseType = Literal["alternative", "evaluation", "facilitation", "revision"]
ArtifactType = Literal["alternative", "assessment", "facilitator_movement"]
FacilitatorAction = Literal["advance", "review", "end"]
AssessmentPosition = Literal[
    "agreement",
    "conditional_agreement",
    "objection",
    "insufficient_information",
]
type LossScore = Annotated[int, Field(strict=True)]
ViolationStatus = Literal["alleged", "contested"]
AssessmentRound = Literal["initial", "final"]
SelectionStatus = Literal["selected", "tie", "blocked"]
SessionStatus = Literal[
    "created",
    "running",
    "completed",
    "completed_with_divergence",
    "inconclusive",
    "interrupted",
    "failed",
]


class ParticipantDefinition(BaseModel):
    """Validated configuration for one fixed workflow participant.

    Attributes:
        id: Stable participant identifier.
        version: Version of the participant definition.
        name: Human-readable participant name.
        description: Participant purpose and perspective used in its system prompt.
        role: Fixed workflow role.
        deployment: Azure OpenAI deployment name.
        memory: Versioned memory resources authorized for the participant.
        skills: Versioned SKILL.md resources authorized for the participant.
        tools: Allowed tool names.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    version: str = Field(min_length=1)
    name: str = Field(min_length=1)
    description: str = Field(min_length=1)
    role: Role
    deployment: str = Field(min_length=1)
    memory: tuple["ResourceReference", ...]
    skills: tuple["ResourceReference", ...]
    tools: tuple[str, ...]


class ResourceReference(BaseModel):
    """Stable identity, version, and location of one authored resource.

    Attributes:
        id: Stable authored-resource identifier.
        version: Authored-resource version.
        path: Project-relative resource path.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    version: str = Field(min_length=1)
    path: str = Field(min_length=1)


class PhaseDefinition(BaseModel):
    """Authored instruction for an operation reusable in configured processes.

    Attributes:
        instruction: Prompt instruction for the operation.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    instruction: str = Field(min_length=1)


class MethodDefinition(BaseModel):
    """Versioned minimax method executed by the proof-of-concept workflow.

    Attributes:
        id: Stable method identifier.
        version: Authored method version.
        loss_scale: Valid authored loss values; numeric magnitude defines loss order.
        loss_rubric: Meaning of every loss value.
        alternatives: Independent specialist alternative phase.
        evaluation: Independent assessment phase.
        facilitation: Facilitator movement phase.
        revision: Specialist revision phase.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: Literal["minimax"]
    version: str = Field(min_length=1)
    loss_scale: tuple[LossScore, ...]
    loss_rubric: dict[str, str]
    alternatives: PhaseDefinition
    evaluation: PhaseDefinition
    facilitation: PhaseDefinition
    revision: PhaseDefinition

    @model_validator(mode="after")
    def validate_method(self) -> "MethodDefinition":
        """Require a discrete scale and its complete authored rubric.

        Returns:
            The validated workflow definition.

        Raises:
            ValueError: If the scale or rubric is incomplete or ambiguous.
        """
        if not self.loss_scale:
            raise ValueError("The minimax loss scale cannot be empty.")
        if len(self.loss_scale) != len(set(self.loss_scale)):
            raise ValueError("The minimax loss scale must contain unique values.")
        if set(self.loss_rubric) != {str(value) for value in self.loss_scale}:
            raise ValueError("The minimax rubric must define every loss value.")
        if any(not description.strip() for description in self.loss_rubric.values()):
            raise ValueError("Every minimax rubric description must be non-empty.")
        return self


class ParticipantCatalogDefinition(BaseModel):
    """Validated global catalog of reusable participant definitions.

    Attributes:
        id: Stable participant-catalog identifier.
        version: Version of the participant catalog.
        participants: Fixed participant definitions.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    version: str = Field(min_length=1)
    participants: tuple[ParticipantDefinition, ...]


ProcessOperation = Literal[
    "alternatives",
    "evaluation",
    "facilitation",
    "revision",
    "reevaluation",
    "selection",
    "end",
]
ProcessInput = Literal[
    "initial_alternatives",
    "initial_assessments",
    "facilitator_movement",
    "frozen_alternatives",
    "final_assessments",
]


class ProcessPhase(BaseModel):
    """One configured operation, its authorized inputs, and transitions.

    Attributes:
        id: Stable phase identifier.
        operation: Workflow operation executed by the phase.
        participant_ids: Participants authorized for the phase.
        inputs: State inputs visible to the phase.
        next: Unconditional successor phase, when configured.
        on: Facilitator-action routes, when configured.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=r"^[a-z][a-z0-9-]*$")
    operation: ProcessOperation
    participant_ids: tuple[str, ...]
    inputs: tuple[ProcessInput, ...]
    next: str | None = None
    on: dict[FacilitatorAction, str] = Field(default_factory=dict)


class ProcessDefinition(BaseModel):
    """Define an explicit finite phase graph.

    Attributes:
        entry: Identifier of the first phase.
        phases: Declared process phases.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    entry: str = Field(min_length=1)
    phases: tuple[ProcessPhase, ...]


class SquadDefinition(BaseModel):
    """Versioned fixed composition used by multiple sessions.

    Attributes:
        id: Stable squad identifier.
        version: Version of this squad definition.
        name: Human-readable squad name.
        participant_ids: Selected global participant identifiers.
        dossiers: Versioned material selected for each participant.
        method: Versioned minimax method reference.
        max_revision_rounds: Maximum facilitator-authorized revisions.
        process: Declared phase graph and authorized phase inputs.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    version: str = Field(min_length=1)
    name: str = Field(min_length=1)
    participant_ids: tuple[str, ...]
    dossiers: dict[str, ResourceReference]
    method: ResourceReference
    max_revision_rounds: int = Field(ge=0)
    process: ProcessDefinition

    @model_validator(mode="after")
    def validate_squad(self) -> "SquadDefinition":
        """Require unique participants and one material for each participant.

        Returns:
            The validated squad definition.

        Raises:
            ValueError: If participant or dossier references are inconsistent.
        """
        if not self.participant_ids:
            raise ValueError("A squad requires at least one participant.")
        if len(self.participant_ids) != len(set(self.participant_ids)):
            raise ValueError("Squad participant IDs must be unique.")
        if set(self.dossiers) != set(self.participant_ids):
            raise ValueError(
                "Squad dossiers must exactly match selected participant IDs."
            )
        return self


class AlternativeDraft(BaseModel):
    """Specialist-authored technical alternative before persistence.

    Attributes:
        title: Concise alternative title.
        content: Proposed technical action or analysis.
        benefits: Expected benefits.
        costs: Expected costs and trade-offs.
        requirements: Preconditions for adoption.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    title: str = Field(min_length=1)
    content: str = Field(min_length=1)
    benefits: tuple[str, ...]
    costs: tuple[str, ...]
    requirements: tuple[str, ...]


class MandatoryViolation(BaseModel):
    """Explain a claimed violation of a mandatory requirement.

    Attributes:
        requirement: Mandatory requirement being evaluated.
        status: Current allegation status.
        evidence: Evidence supporting the allegation.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    requirement: str = Field(min_length=1)
    status: ViolationStatus
    evidence: str = Field(min_length=1)


class AssessmentDraft(BaseModel):
    """Explain one specialist assessment before persistence.

    Attributes:
        alternative_author_id: Author of the assessed alternative.
        position: Specialist position on the alternative.
        loss_score: Authored loss value, or ``None`` when evidence is insufficient.
        rationale: Explanation of the position and score.
        conditions: Conditions attached to the position.
        evidence: Evidence used by the specialist.
        mandatory_violations: Alleged or contested mandatory violations.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    alternative_author_id: str = Field(min_length=1)
    position: AssessmentPosition
    loss_score: LossScore | None
    rationale: str = Field(min_length=1)
    conditions: tuple[str, ...]
    evidence: tuple[str, ...]
    mandatory_violations: tuple[MandatoryViolation, ...]

    @model_validator(mode="after")
    def validate_loss_score(self) -> "AssessmentDraft":
        """Keep missing information unscored and completed assessments scored.

        Returns:
            Validated assessment.

        Raises:
            ValueError: If score presence contradicts the explained position.
        """
        if self.position == "insufficient_information" and self.loss_score is not None:
            raise ValueError("Insufficient information cannot have a loss score.")
        if self.position != "insufficient_information" and self.loss_score is None:
            raise ValueError("A completed assessment requires a loss score.")
        return self


class ReviewQuestion(BaseModel):
    """Represent a facilitator-routed question without a technical answer.

    Attributes:
        issue: Question or issue requiring review.
        source_participant_id: Participant that raised the issue.
        target_participant_ids: Participants required to answer.
        alternative_ids: Alternatives affected by the issue.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    issue: str = Field(min_length=1)
    source_participant_id: str = Field(min_length=1)
    target_participant_ids: tuple[str, ...]
    alternative_ids: tuple[str, ...]


class AgentResponse(BaseModel):
    """Single structured output contract used by every Deep Agent call.

    Attributes:
        type: Stage-specific response type.
        rationale: Explicit rationale for the response.
        alternative: Specialist-authored alternative or corrected alternative.
        assessments: Independent assessments produced by one specialist.
        action: Facilitator movement when conducting the process.
        questions: Questions routed by the facilitator for review.
    """

    model_config = ConfigDict(extra="forbid")

    type: ResponseType
    rationale: str = Field(min_length=1)
    # Model validators do not appear in tool JSON Schema; expose the same rules
    # to the model while retaining the strict runtime payload validation below.
    alternative: AlternativeDraft | None = Field(
        default=None,
        description=(
            "Required for alternative/revision; null for evaluation/facilitation."
        ),
    )
    assessments: tuple[AssessmentDraft, ...] = Field(
        default=(),
        description="Nonempty for evaluation only; [] for every other response type.",
    )
    action: FacilitatorAction | None = Field(
        default=None,
        description=(
            "Facilitator movement only: advance, review or end when type is "
            "facilitation. "
            "Must be null for alternative, revision and evaluation. "
            "Never use this field to indicate that a specialist has finished answering."
        ),
    )
    questions: tuple[ReviewQuestion, ...] = Field(
        default=(),
        description="Nonempty only for facilitation with action review; [] otherwise.",
    )

    @model_validator(mode="after")
    def validate_payload(self) -> "AgentResponse":
        """Require exactly the payload used by the declared response type.

        Returns:
            The validated response.

        Raises:
            ValueError: If payload fields do not match the response type.
        """
        has_alternative = self.alternative is not None
        has_assessments = bool(self.assessments)
        has_action = self.action is not None
        has_questions = bool(self.questions)
        expected = {
            "alternative": (True, False, False),
            "evaluation": (False, True, False),
            "facilitation": (False, False, True),
            "revision": (True, False, False),
        }[self.type]
        if (has_alternative, has_assessments, has_action) != expected:
            raise ValueError(f"Invalid payload for response type {self.type}.")
        if self.type != "facilitation" and has_questions:
            raise ValueError(f"Questions are invalid for response type {self.type}.")
        if self.type == "facilitation":
            if self.action == "review" and not has_questions:
                raise ValueError("A review movement requires questions.")
            if self.action != "review" and has_questions:
                raise ValueError("Only a review movement may route questions.")
        return self


class InvocationRecord(BaseModel):
    """Immutable context authorization for one participant invocation.

    Attributes:
        id: Stable invocation identifier.
        session_id: Owning session identifier.
        participant_id: Receiving participant identifier.
        stage: Workflow stage being executed.
        instruction: Stage-specific instruction.
        challenge: User challenge.
        information: User-provided session facts.
        constraints: User-provided session constraints.
        material_references: Exact method and material versions used by the call.
        prior_artifact_ids: Artifacts authorized for this invocation.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    session_id: str
    participant_id: str
    stage_execution_id: str
    stage: str
    instruction: str
    challenge: str
    information: tuple[str, ...]
    constraints: tuple[str, ...]
    material_references: tuple[ResourceReference, ...]
    prior_artifact_ids: tuple[str, ...]


class Alternative(BaseModel):
    """Represent a versioned specialist-authored technical alternative.

    Attributes:
        id: Stable alternative identifier.
        session_id: Owning session identifier.
        version: Monotonic alternative version.
        author_ids: Specialist authors.
        invocation_id: Invocation that produced this version.
        title: Concise alternative title.
        content: Proposed technical action or analysis.
        benefits: Expected benefits.
        costs: Expected costs and trade-offs.
        requirements: Preconditions for adoption.
        rationale: Model rationale captured with the alternative.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    session_id: str
    version: int = Field(ge=1)
    author_ids: tuple[str, ...]
    invocation_id: str
    title: str
    content: str
    benefits: tuple[str, ...]
    costs: tuple[str, ...]
    requirements: tuple[str, ...]
    rationale: str


class AlternativeAssessment(BaseModel):
    """Represent a persisted assessment from one specialist.

    Attributes:
        id: Stable assessment identifier.
        session_id: Owning session identifier.
        participant_id: Evaluating specialist identifier.
        alternative_id: Assessed alternative identifier.
        alternative_version: Assessed alternative version.
        round: Initial or final assessment round.
        invocation_id: Invocation that produced the assessment.
        position: Specialist position.
        loss_score: Authored loss value, or ``None`` when evidence is insufficient.
        rationale: Explanation of the position and score.
        conditions: Conditions attached to the position.
        evidence: Evidence used by the specialist.
        mandatory_violations: Alleged or contested mandatory violations.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    session_id: str
    participant_id: str
    alternative_id: str
    alternative_version: int = Field(ge=1)
    round: AssessmentRound
    invocation_id: str
    position: AssessmentPosition
    loss_score: LossScore | None
    rationale: str
    conditions: tuple[str, ...]
    evidence: tuple[str, ...]
    mandatory_violations: tuple[MandatoryViolation, ...]


class FacilitatorMovement(BaseModel):
    """Represent a validated facilitator action without technical authorship.

    Attributes:
        id: Stable movement identifier.
        session_id: Owning session identifier.
        invocation_id: Invocation that produced the movement.
        action: Bounded process action.
        questions: Questions routed when review is requested.
        rationale: Process rationale for the action.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    session_id: str
    invocation_id: str
    action: FacilitatorAction
    questions: tuple[ReviewQuestion, ...]
    rationale: str


class AlternativeScore(BaseModel):
    """Represent deterministic minimax metrics for one viable alternative.

    Attributes:
        alternative_id: Scored alternative identifier.
        worst_loss: Highest loss assigned by any specialist.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    alternative_id: str
    worst_loss: LossScore


class SelectionResult(BaseModel):
    """Represent the deterministic result of the configured selection rule.

    Attributes:
        id: Stable selection artifact identifier.
        session_id: Owning session identifier.
        status: Selected, tied, or blocked outcome.
        selected_alternative_ids: Winning alternatives, including ties.
        pending_alternative_ids: Alternatives preventing a complete decision.
        scores: Minimax scores for viable alternatives.
        explanation: Human-readable calculation summary.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    session_id: str
    status: SelectionStatus
    selected_alternative_ids: tuple[str, ...]
    pending_alternative_ids: tuple[str, ...]
    scores: tuple[AlternativeScore, ...]
    explanation: str = Field(min_length=1)


class Session(BaseModel):
    """Persisted session summary exposed by the application.

    Attributes:
        id: Stable session identifier.
        thread_id: LangGraph checkpoint thread identifier.
        challenge: User-provided session challenge.
        information: User-provided session facts.
        constraints: User-provided session constraints.
        participants: Immutable selected-participant snapshot.
        composition: Immutable selected-composition snapshot.
        status: Current observable session status.
        result: Optional rendered selection result.
        created_at: UTC creation timestamp.
        updated_at: UTC last-update timestamp.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    thread_id: str
    challenge: str
    information: tuple[str, ...]
    constraints: tuple[str, ...]
    participants: JSONObject
    composition: JSONObject
    status: SessionStatus
    result: str | None
    created_at: str
    updated_at: str


class Artifact(BaseModel):
    """Persisted business record associated with a session.

    Attributes:
        id: Stable artifact identifier.
        session_id: Owning session identifier.
        type: Business artifact type.
        author_id: Optional author identifier.
        data: JSON artifact payload.
        created_at: UTC persistence timestamp.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    session_id: str
    type: str
    author_id: str | None
    data: JSONObject
    created_at: str
