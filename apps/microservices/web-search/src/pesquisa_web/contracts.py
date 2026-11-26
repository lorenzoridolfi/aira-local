"""Contratos JSON da solicitação, hierarquia, evidências e resultados."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Contract(BaseModel):
    """Base estrita para contratos públicos da pesquisa web."""

    model_config = ConfigDict(extra="forbid")


class Requirement(Contract):
    """Critério original congelado ou critério derivado."""

    id: str
    question_id: str
    root_question_id: str
    origin: Literal["original", "derived"]
    root_requirement_ids: list[str]
    description: str
    acceptance_rule: str
    source_policy: str | None = None
    required: bool = True


class Dependency(Contract):
    """Pré-requisito informacional distinto da hierarquia."""

    question_id: str
    required_requirement_ids: list[str] = Field(default_factory=list)
    reason: str


class QuestionNode(Contract):
    """Nó persistente da floresta de perguntas."""

    id: str
    external_id: str | None = None
    parent_id: str | None = None
    root_id: str
    text: str
    origin_kind: Literal["original", "decomposition"]
    origin_spans: list[str] = Field(default_factory=list)
    created_round: int = 0
    created_by_plan_id: str | None = None
    decomposition_reason: str | None = None
    required_for_parent: bool = True
    criterion_ids: list[str] = Field(default_factory=list)
    root_requirement_ids: list[str] = Field(default_factory=list)
    depends_on: list[Dependency] = Field(default_factory=list)
    workflow_status: Literal["pending", "ready", "waiting", "active", "closed"] = (
        "pending"
    )
    closure_reason: str | None = None
    structure_revision: int = 1


class LocalCriterionProposal(Contract):
    """Critério temporário proposto pela LLM."""

    local_ref: str
    description: str
    acceptance_rule: str
    root_requirement_ids: list[str]
    source_policy: str | None = None
    required: bool = True


class NewQuestionProposal(Contract):
    """Novo descendente proposto no escopo da invocação atual."""

    local_ref: str
    parent_ref: str
    text: str
    required_for_parent: bool = True
    root_requirement_ids: list[str]
    decomposition_reason: str
    context_specialization: str | None = None
    local_criteria: list[LocalCriterionProposal]


class DependencyProposal(Contract):
    """Nova dependência com referências existentes ou locais."""

    dependent_question_ref: str
    prerequisite_question_ref: str
    required_requirement_refs: list[str] = Field(default_factory=list)
    reason: str


class PlannedQuery(Contract):
    """Consulta de busca vinculada a perguntas e critérios."""

    query: str
    concept_id: str | None = None
    question_refs: list[str]
    requirement_refs: list[str]
    objective: str
    include_domains: list[str] = Field(default_factory=list)
    exclude_domains: list[str] = Field(default_factory=list)
    start_date: date | None = None
    end_date: date | None = None
    topic: Literal["general", "news"] = "general"


class ResearchPlan(Contract):
    """Plano estruturado produzido para uma pergunta."""

    based_on_tree_revision: int
    target_question_id: str
    new_questions: list[NewQuestionProposal] = Field(default_factory=list)
    new_dependencies: list[DependencyProposal] = Field(default_factory=list)
    queries: list[PlannedQuery] = Field(default_factory=list)
    no_action_reasons: dict[str, str] = Field(default_factory=dict)
    remaining_gaps: list[str] = Field(default_factory=list)
    stop_recommendation: bool = False
    explanation: str


class PreparedRequirement(Contract):
    """Critério extraído antes de qualquer recuperação."""

    local_id: str
    question_external_id: str
    description: str
    acceptance_rule: str
    source_policy: str | None = None
    required: bool = True


class Preparation(Contract):
    """Preparação congelável executada antes da recuperação."""

    requirements: list[PreparedRequirement]
    explanation: str


class SourceRecord(Contract):
    """Fonte deduplicada recebida de um provedor."""

    source_id: str
    source_type: Literal["web", "dossier"] = "web"
    original_url: str
    normalized_url: str | None = None
    title: str
    retrieved_at: datetime
    provider_date_raw: str | None = None
    date_interpretation: Literal["unknown", "published", "updated"] = "unknown"
    originating_query_ids: list[str] = Field(default_factory=list)
    fetch_status: Literal["content_available", "snippet_only", "empty", "failed"]
    content_variants: list[str] = Field(default_factory=list)


class EvidenceRecord(Contract):
    """Trecho verificável ligado a uma fonte real."""

    evidence_id: str
    source_id: str
    query_id: str | None = None
    origin_field: Literal["content", "raw_content", "dossier_excerpt"]
    text: str
    content_hash: str
    locator: str | None = None
    truncated: bool = False


class FindingEvidence(Contract):
    """Citação literal usada por um achado."""

    evidence_id: str
    quote: str


class Finding(Contract):
    """Achado factual ou inferência com proveniência."""

    finding_id: str
    revision: int = 1
    question_ids: list[str]
    requirement_ids: list[str]
    statement: str
    kind: Literal["fact", "inference"]
    supporting_evidence: list[FindingEvidence]
    contradicting_evidence: list[FindingEvidence] = Field(default_factory=list)
    source_ids: list[str]
    date_or_period_information: str | None = None
    caveats: list[str] = Field(default_factory=list)


class FindingCandidate(Contract):
    """Achado proposto pela LLM antes da atribuição de IDs."""

    local_ref: str
    question_ids: list[str]
    requirement_ids: list[str]
    statement: str
    kind: Literal["fact", "inference"]
    supporting_evidence: list[FindingEvidence]
    contradicting_evidence: list[FindingEvidence] = Field(default_factory=list)
    date_or_period_information: str | None = None
    caveats: list[str] = Field(default_factory=list)


class CoverageItem(Contract):
    """Estado de cobertura de um critério."""

    requirement_id: str
    revision: int = 1
    status: Literal[
        "supported", "partial", "conflicting", "not_found", "blocked", "not_checked"
    ]
    finding_ids: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    gap: str | None = None
    further_search_useful: bool = False
    explanation: str


class AnswerBlock(Contract):
    """Bloco de resposta rastreável."""

    kind: Literal["fact", "inference", "limitation"]
    label: str | None = None
    text: str
    finding_ids: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)


class QuestionAnswer(Contract):
    """Resposta atual de uma pergunta raiz ou intermediária."""

    question_id: str
    revision: int = 1
    is_current: bool = True
    evidence_status: Literal[
        "supported", "partial", "conflicting", "not_found", "blocked", "not_checked"
    ]
    answer_blocks: list[AnswerBlock] = Field(default_factory=list)
    finding_ids: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    source_ids: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    child_answer_refs: dict[str, int] = Field(default_factory=dict)
    dependency_answer_refs: dict[str, int] = Field(default_factory=dict)
    structure_revision_used: int = 1
    produced_at: datetime


class AnswerCandidate(Contract):
    """Resposta proposta antes da atribuição de revisão e timestamp."""

    question_id: str
    evidence_status: Literal[
        "supported", "partial", "conflicting", "not_found", "blocked", "not_checked"
    ]
    answer_blocks: list[AnswerBlock] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)


class CoverageCandidate(Contract):
    """Cobertura proposta antes da atribuição de revisão."""

    requirement_id: str
    status: Literal[
        "supported", "partial", "conflicting", "not_found", "blocked", "not_checked"
    ]
    finding_refs: list[str] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    gap: str | None = None
    further_search_useful: bool = False
    explanation: str


class Evaluation(Contract):
    """Retorno estruturado do evaluator."""

    evaluated_question_ids: list[str]
    evaluated_requirement_ids: list[str]
    findings: list[FindingCandidate] = Field(default_factory=list)
    coverage: list[CoverageCandidate]
    direct_answers: list[AnswerCandidate] = Field(default_factory=list)
    actionable_gaps: list[str] = Field(default_factory=list)
    recommendation: Literal["continue", "finish"]
    explanation: str


class QuestionReturn(Contract):
    """Deltas tipados retornados por uma invocação isolada de pergunta.

    Attributes:
        question_id: Pergunta resolvida pela invocação filha.
        invocation_id: Identificador da invocação filha.
        based_on_tree_revision: Revisão observada antes da execução filha.
        tree_revision: Revisão estrutural produzida pela execução filha.
        questions: Perguntas novas ou alteradas, completas e indexadas por ID.
        requirements: Critérios novos ou alterados, completos e indexados por ID.
        sources: Fontes novas produzidas pela execução filha.
        evidence: Evidências novas produzidas pela execução filha.
        findings: Achados novos ou revisados pela execução filha.
        coverage: Coberturas novas ou revisadas pela execução filha.
        answers: Respostas novas ou revisadas pela execução filha.
        answer_history: Entradas de histórico acrescentadas pela execução filha.
        coverage_history: Entradas de histórico acrescentadas pela execução filha.
        plan_history: Planos acrescentados pela execução filha.
        query_history: Consultas acrescentadas pela execução filha.
        evaluation_history: Avaliações acrescentadas pela execução filha.
        operational_issues: Problemas operacionais acrescentados pela execução filha.
        raw_search_responses: Respostas brutas acrescentadas pela execução filha.
        executed_query_fingerprints: Novos fingerprints de consultas executadas.
        metrics_delta: Incrementos numéricos observados durante a invocação.
        observed_answer_revisions: Revisões de respostas lidas pela invocação.
        stop_reason: Razão de parada observada pela execução filha.
    """

    question_id: str
    invocation_id: str
    based_on_tree_revision: int
    tree_revision: int
    questions: dict[str, QuestionNode] = Field(default_factory=dict)
    requirements: dict[str, Requirement] = Field(default_factory=dict)
    sources: dict[str, SourceRecord] = Field(default_factory=dict)
    evidence: dict[str, EvidenceRecord] = Field(default_factory=dict)
    findings: dict[str, Finding] = Field(default_factory=dict)
    coverage: dict[str, CoverageItem] = Field(default_factory=dict)
    answers: dict[str, QuestionAnswer] = Field(default_factory=dict)
    answer_history: dict[str, list[QuestionAnswer]] = Field(default_factory=dict)
    coverage_history: dict[str, list[CoverageItem]] = Field(default_factory=dict)
    plan_history: list[dict[str, object]] = Field(default_factory=list)
    query_history: list[dict[str, object]] = Field(default_factory=list)
    evaluation_history: list[dict[str, object]] = Field(default_factory=list)
    operational_issues: list[dict[str, object]] = Field(default_factory=list)
    raw_search_responses: list[dict[str, object]] = Field(default_factory=list)
    executed_query_fingerprints: dict[str, str] = Field(default_factory=dict)
    metrics_delta: dict[str, int | float] = Field(default_factory=dict)
    observed_answer_revisions: dict[str, int] = Field(default_factory=dict)
    stop_reason: str | None = None
