"""Grafo de documento e subgrafo recursivo de pergunta."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Mapping
from copy import deepcopy
from dataclasses import dataclass
from datetime import UTC, date, datetime
from time import monotonic
from typing import Any, Literal, Protocol, TypedDict
from uuid import uuid4

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.language_models import BaseChatModel
from langgraph.graph import END, START, StateGraph
from omegaconf import DictConfig
from pydantic import JsonValue

from .contracts import (
    CoverageItem,
    Evaluation,
    EvidenceRecord,
    Finding,
    PlannedQuery,
    Preparation,
    QuestionAnswer,
    QuestionNode,
    QuestionReturn,
    Requirement,
    ResearchPlan,
    SourceRecord,
)
from .evidence import normalize_url, query_fingerprint, quote_is_present, stable_hash
from .fixtures.research_query import build_integrated
from .fixtures.schemas import EvidenceItem, ResearchConfig, ResearchRun, Stage2Output
from .hierarchy import (
    apply_plan,
    children_by_parent,
    effective_dependencies,
    validate_structure,
)
from .nodes import invoke_structured
from .reporting import JsonlTrace
from .services.catalog import Agent


class SearchClient(Protocol):
    """Cliente de busca injetável usado pelo grafo."""

    async def search(self, planned_query: PlannedQuery) -> Mapping[str, object]:
        """Executa uma consulta já planejada."""
        ...


@dataclass(frozen=True)
class ResearchDependencies:
    """Dependências mantidas fora do estado serializável.

    Attributes:
        agents: Agentes Crew compilados, indexados pelo papel.
        models: Modelos dos agentes usados pela telemetria.
        search: Cliente de busca configurado.
        max_structured_output_repairs: Reparos após saída estruturada inválida.
        model_callbacks: Observadores das chamadas de pesquisa.
        trace: Trace opcional da execução do grafo.
    """

    agents: Mapping[str, Agent]
    models: Mapping[str, BaseChatModel]
    search: SearchClient
    max_structured_output_repairs: int = 0
    model_callbacks: tuple[BaseCallbackHandler, ...] = ()
    trace: JsonlTrace | None = None


class QuestionState(TypedDict):
    """Estado serializável compartilhado pelas invocações de pergunta."""

    request: Stage2Output
    question_id: str
    invocation_id: str
    caller_invocation_id: str | None
    questions: dict[str, QuestionNode]
    requirements: dict[str, Requirement]
    sources: dict[str, SourceRecord]
    evidence: dict[str, EvidenceRecord]
    findings: dict[str, Finding]
    coverage: dict[str, CoverageItem]
    answers: dict[str, QuestionAnswer]
    tree_revision: int
    pending_queries: dict[str, list[PlannedQuery]]
    raw_search_responses: list[dict[str, object]]
    metrics: dict[str, int | float]
    answer_history: dict[str, list[QuestionAnswer]]
    coverage_history: dict[str, list[CoverageItem]]
    plan_history: list[dict[str, object]]
    query_history: list[dict[str, object]]
    evaluation_history: list[dict[str, object]]
    operational_issues: list[dict[str, object]]
    executed_query_fingerprints: dict[str, str]
    merged_invocation_ids: list[str]
    started_at: float
    stop_reason: str | None


def _emit(dependencies: ResearchDependencies, event: str, **payload: object) -> None:
    """Emite um evento quando a execução possui trace.

    Args:
        dependencies: Dependências externas da execução.
        event: Nome estável do evento.
        **payload: Campos estruturados do evento.
    """
    if dependencies.trace is not None:
        dependencies.trace.emit(event, **payload)


def _initial_structures(
    stage2: Stage2Output, preparation
) -> tuple[list[str], dict[str, QuestionNode], dict[str, Requirement]]:
    """Congela perguntas-raiz e critérios antes da recuperação.

    Args:
        stage2: Adaptação estruturada do caso.
        preparation: Critérios estruturados produzidos pelo modelo.

    Returns:
        IDs-raiz, perguntas e critérios congelados.

    Raises:
        ValueError: Se a preparação omitir ou inventar uma pergunta-raiz.
    """
    questions: dict[str, QuestionNode] = {}
    requirements: dict[str, Requirement] = {}
    root_ids: list[str] = []
    external_to_root: dict[str, str] = {}
    for question in stage2.questions:
        root_id = f"q-{question.id}"
        external_to_root[question.id] = root_id
        root_ids.append(root_id)
        questions[root_id] = QuestionNode(
            id=root_id,
            external_id=question.id,
            root_id=root_id,
            text=question.text,
            origin_kind="original",
            origin_spans=[f"perguntas.{question.id}"],
            root_requirement_ids=[],
        )
    counters: dict[str, int] = {}
    for prepared in preparation.requirements:
        if prepared.question_external_id not in external_to_root:
            raise ValueError(
                "Preparação referencia pergunta inexistente: "
                f"{prepared.question_external_id}"
            )
        root_id = external_to_root[prepared.question_external_id]
        counters[root_id] = counters.get(root_id, 0) + 1
        requirement_id = f"req-{prepared.question_external_id}-{counters[root_id]}"
        requirement = Requirement(
            id=requirement_id,
            question_id=root_id,
            root_question_id=root_id,
            origin="original",
            root_requirement_ids=[requirement_id],
            description=prepared.description,
            acceptance_rule=prepared.acceptance_rule,
            source_policy=prepared.source_policy,
            required=prepared.required,
        )
        requirements[requirement_id] = requirement
        questions[root_id].criterion_ids.append(requirement_id)
        questions[root_id].root_requirement_ids.append(requirement_id)
    for root_id in root_ids:
        if not questions[root_id].criterion_ids:
            raise ValueError(f"Preparação omitiu critérios da raiz {root_id}.")
    validate_structure(questions, requirements)
    return root_ids, questions, requirements


def _merge_search_response(
    state: QuestionState,
    query_id: str,
    response: dict[str, object],
) -> None:
    """Normaliza uma resposta de busca e acumula fontes e evidências.

    Args:
        state: Estado mutável da execução.
        query_id: Consulta que originou a resposta.
        response: Resposta bruta do cliente de busca.

    Raises:
        ValueError: Se a resposta ou algum resultado forem inválidos.
    """
    results = response.get("results", [])
    if not isinstance(results, list):
        raise ValueError("Resposta de busca não contém lista results.")
    for index, item in enumerate(results):
        if not isinstance(item, dict) or not isinstance(item.get("url"), str):
            raise ValueError(f"Resultado de busca inválido no índice {index}.")
        original_url = item["url"]
        normalized = normalize_url(original_url)
        source_id = f"src-{stable_hash(normalized)[:16]}"
        content = item.get("content") if isinstance(item.get("content"), str) else ""
        raw_content = (
            item.get("raw_content")
            if isinstance(item.get("raw_content"), str)
            else None
        )
        fetch_status: Literal[
            "content_available", "snippet_only", "empty", "failed"
        ] = (
            "content_available"
            if raw_content
            else ("snippet_only" if content else "empty")
        )
        existing = state["sources"].get(source_id)
        query_ids = list(existing.originating_query_ids) if existing else []
        if query_id not in query_ids:
            query_ids.append(query_id)
        state["sources"][source_id] = SourceRecord(
            source_id=source_id,
            original_url=original_url,
            normalized_url=normalized,
            title=str(item.get("title", "")),
            retrieved_at=datetime.now(UTC),
            provider_date_raw=(
                str(item["published_date"]) if item.get("published_date") else None
            ),
            originating_query_ids=query_ids,
            fetch_status=fetch_status,
            content_variants=[
                field_name
                for field_name, value in (
                    ("content", content),
                    ("raw_content", raw_content),
                )
                if value
            ],
        )
        evidence_fields: tuple[
            tuple[Literal["content", "raw_content"], str | None], ...
        ] = (("content", content), ("raw_content", raw_content))
        for field_name, text in evidence_fields:
            if not text:
                continue
            content_hash = stable_hash(text)
            evidence_id = (
                f"ev-{stable_hash(f'{source_id}:{field_name}:{content_hash}')[:16]}"
            )
            state["evidence"][evidence_id] = EvidenceRecord(
                evidence_id=evidence_id,
                source_id=source_id,
                query_id=query_id,
                origin_field=field_name,
                text=text,
                content_hash=content_hash,
                truncated=field_name == "content",
            )


def _apply_evaluation(
    state: QuestionState, evaluation: Evaluation, *, question_id: str
) -> None:
    """Valida e promove uma avaliação com histórico de revisões.

    Args:
        state: Estado mutável da execução.
        evaluation: Retorno estruturado do avaliador.
        question_id: Pergunta cuja rodada está sendo avaliada.

    Raises:
        ValueError: Se referências, cobertura ou citações forem inválidas.
    """
    if evaluation.evaluated_question_ids != [question_id]:
        raise ValueError("Evaluation não preservou a pergunta avaliada.")
    expected_requirements = set(state["questions"][question_id].criterion_ids)
    if set(evaluation.evaluated_requirement_ids) != expected_requirements:
        raise ValueError("Evaluation não preservou os critérios da pergunta.")
    if {item.requirement_id for item in evaluation.coverage} != expected_requirements:
        raise ValueError("Evaluation omitiu ou duplicou critérios alvo.")
    local_findings: dict[str, str] = {}
    for finding_candidate in evaluation.findings:
        if set(finding_candidate.question_ids) - set(state["questions"]):
            raise ValueError("Achado referencia pergunta inexistente.")
        if set(finding_candidate.requirement_ids) - set(state["requirements"]):
            raise ValueError("Achado referencia critério inexistente.")
        for citation in [
            *finding_candidate.supporting_evidence,
            *finding_candidate.contradicting_evidence,
        ]:
            evidence = state["evidence"].get(citation.evidence_id)
            if evidence is None or not quote_is_present(citation.quote, evidence.text):
                raise ValueError(f"Citação inválida: {citation.evidence_id}")
        finding_id = (
            f"finding-{stable_hash(finding_candidate.model_dump_json())[:16]}"
        )
        local_findings[finding_candidate.local_ref] = finding_id
        source_ids = sorted(
            {
                state["evidence"][item.evidence_id].source_id
                for item in finding_candidate.supporting_evidence
            }
        )
        state["findings"][finding_id] = Finding(
            finding_id=finding_id,
            question_ids=finding_candidate.question_ids,
            requirement_ids=finding_candidate.requirement_ids,
            statement=finding_candidate.statement,
            kind=finding_candidate.kind,
            supporting_evidence=finding_candidate.supporting_evidence,
            contradicting_evidence=finding_candidate.contradicting_evidence,
            source_ids=source_ids,
            date_or_period_information=(
                finding_candidate.date_or_period_information
            ),
            caveats=finding_candidate.caveats,
        )
    for item in evaluation.coverage:
        previous_coverage = state["coverage"].get(item.requirement_id)
        if previous_coverage is not None:
            state["coverage_history"].setdefault(item.requirement_id, []).append(
                previous_coverage
            )
        state["coverage"][item.requirement_id] = CoverageItem(
            requirement_id=item.requirement_id,
            revision=1 if previous_coverage is None else previous_coverage.revision + 1,
            status=item.status,
            finding_ids=[local_findings[ref] for ref in item.finding_refs],
            evidence_ids=item.evidence_ids,
            gap=item.gap,
            further_search_useful=item.further_search_useful,
            explanation=item.explanation,
        )
    for answer_candidate in evaluation.direct_answers:
        if answer_candidate.question_id != question_id:
            raise ValueError("Resposta direta não corresponde à pergunta avaliada.")
        finding_ids = sorted(
            {
                local_findings.get(ref, ref)
                for block in answer_candidate.answer_blocks
                for ref in block.finding_ids
            }
        )
        evidence_ids = sorted(
            {
                item
                for block in answer_candidate.answer_blocks
                for item in block.evidence_ids
            }
        )
        for evidence_id in evidence_ids:
            if evidence_id not in state["evidence"]:
                raise ValueError(
                    f"Resposta referencia evidência inexistente: {evidence_id}"
                )
        source_ids = sorted(
            {state["evidence"][item].source_id for item in evidence_ids}
        )
        child_refs = {
            child_id: state["answers"][child_id].revision
            for child_id in children_by_parent(state["questions"]).get(
                answer_candidate.question_id, []
            )
            if child_id in state["answers"] and state["answers"][child_id].is_current
        }
        previous_answer = state["answers"].get(answer_candidate.question_id)
        if previous_answer is not None:
            state["answer_history"].setdefault(
                answer_candidate.question_id, []
            ).append(previous_answer.model_copy(update={"is_current": False}))
        dependency_refs = {
            dependency.question_id: state["answers"][dependency.question_id].revision
            for dependency in effective_dependencies(
                answer_candidate.question_id, state["questions"]
            )
            if dependency.question_id in state["answers"]
            and state["answers"][dependency.question_id].is_current
        }
        state["answers"][answer_candidate.question_id] = QuestionAnswer(
            question_id=answer_candidate.question_id,
            revision=1 if previous_answer is None else previous_answer.revision + 1,
            evidence_status=answer_candidate.evidence_status,
            answer_blocks=[
                block.model_copy(
                    update={
                        "finding_ids": [
                            local_findings.get(ref, ref) for ref in block.finding_ids
                        ]
                    }
                )
                for block in answer_candidate.answer_blocks
            ],
            finding_ids=finding_ids,
            evidence_ids=evidence_ids,
            source_ids=source_ids,
            gaps=answer_candidate.gaps,
            contradictions=answer_candidate.contradictions,
            limitations=answer_candidate.limitations,
            child_answer_refs=child_refs,
            dependency_answer_refs=dependency_refs,
            structure_revision_used=state["tree_revision"],
            produced_at=datetime.now(UTC),
        )


def _remaining_execution_seconds(
    state: QuestionState, config: DictConfig
) -> float:
    """Calcula o tempo restante do limite global.

    Args:
        state: Estado da execução.
        config: Configuração operacional do programa de pesquisa.

    Returns:
        Segundos restantes, possivelmente negativos.
    """
    elapsed = monotonic() - state["started_at"]
    return config.operations.max_elapsed_seconds - elapsed


def _evidence_for_question(
    state: QuestionState,
    question_id: str,
    *,
    character_budget: int,
) -> list[dict[str, object]]:
    """Seleciona evidência vinculada à pergunta dentro do orçamento.

    Args:
        state: Estado da execução.
        question_id: Pergunta avaliada.
        character_budget: Máximo agregado de caracteres de evidência.

    Returns:
        Evidências serializadas, relevantes e deterministicamente limitadas.
    """
    scoped_question_ids = {question_id}
    pending = [question_id]
    child_map = children_by_parent(state["questions"])
    while pending:
        child_ids = child_map.get(pending.pop(), [])
        scoped_question_ids.update(child_ids)
        pending.extend(child_ids)
    relevant_query_ids: set[str] = set()
    for item in state["query_history"]:
        question_refs = item.get("question_refs", [])
        if (
            isinstance(question_refs, list)
            and scoped_question_ids.intersection(question_refs)
            and item.get("status") in {"completed", "reused"}
        ):
            relevant_query_ids.add(str(item["query_id"]))
    selected: list[dict[str, object]] = []
    remaining = character_budget
    for evidence in state["evidence"].values():
        if evidence.query_id not in relevant_query_ids or remaining <= 0:
            continue
        serialized = evidence.model_dump(mode="json")
        text = evidence.text[:remaining]
        serialized["text"] = text
        serialized["context_truncated"] = len(text) < len(evidence.text)
        selected.append(serialized)
        remaining -= len(text)
    return selected


def _changed_records[RecordT](
    before: dict[str, RecordT], after: dict[str, RecordT]
) -> dict[str, RecordT]:
    """Seleciona registros novos ou alterados entre dois snapshots.

    Args:
        before: Registros observados antes da invocação filha.
        after: Registros retornados pela invocação filha.

    Returns:
        Registros completos cujo valor foi criado ou alterado.
    """
    return {key: value for key, value in after.items() if before.get(key) != value}


def _build_question_return(
    before: QuestionState, after: QuestionState, *, question_id: str
) -> QuestionReturn:
    """Converte o estado isolado de um filho em deltas tipados.

    Args:
        before: Snapshot profundo anterior à invocação filha.
        after: Estado integral retornado pelo subgrafo filho.
        question_id: Pergunta resolvida pela invocação.

    Returns:
        Retorno tipado contendo somente deltas completos.
    """
    metrics_delta = {
        key: value - before["metrics"].get(key, 0)
        for key, value in after["metrics"].items()
        if isinstance(value, (int, float))
        and value != before["metrics"].get(key, 0)
    }
    observed_answer_revisions = {
        key: value.revision for key, value in before["answers"].items()
    }
    return QuestionReturn(
        question_id=question_id,
        invocation_id=after["invocation_id"],
        based_on_tree_revision=before["tree_revision"],
        tree_revision=after["tree_revision"],
        questions=_changed_records(before["questions"], after["questions"]),
        requirements=_changed_records(
            before["requirements"], after["requirements"]
        ),
        sources=_changed_records(before["sources"], after["sources"]),
        evidence=_changed_records(before["evidence"], after["evidence"]),
        findings=_changed_records(before["findings"], after["findings"]),
        coverage=_changed_records(before["coverage"], after["coverage"]),
        answers=_changed_records(before["answers"], after["answers"]),
        answer_history={
            key: values[len(before["answer_history"].get(key, [])) :]
            for key, values in after["answer_history"].items()
            if len(values) > len(before["answer_history"].get(key, []))
        },
        coverage_history={
            key: values[len(before["coverage_history"].get(key, [])) :]
            for key, values in after["coverage_history"].items()
            if len(values) > len(before["coverage_history"].get(key, []))
        },
        plan_history=after["plan_history"][len(before["plan_history"]) :],
        query_history=after["query_history"][len(before["query_history"]) :],
        evaluation_history=after["evaluation_history"]
        [len(before["evaluation_history"]) :],
        operational_issues=after["operational_issues"]
        [len(before["operational_issues"]) :],
        raw_search_responses=after["raw_search_responses"]
        [len(before["raw_search_responses"]) :],
        executed_query_fingerprints={
            key: value
            for key, value in after["executed_query_fingerprints"].items()
            if key not in before["executed_query_fingerprints"]
        },
        metrics_delta=metrics_delta,
        observed_answer_revisions=observed_answer_revisions,
        stop_reason=after["stop_reason"],
    )


def _validate_return_revisions(
    current: Mapping[str, Finding | CoverageItem | QuestionAnswer],
    incoming: Mapping[str, Finding | CoverageItem | QuestionAnswer],
    name: str,
) -> None:
    """Valida as revisões dos registros efetivamente alterados.

    Args:
        current: Registros no estado pai.
        incoming: Registros devolvidos pelo filho.
        name: Nome da coleção usado no diagnóstico.

    Raises:
        ValueError: Se uma revisão alterada não for a próxima prevista.
    """
    for key, record in incoming.items():
        previous = current.get(key)
        if previous == record:
            continue
        expected_revision = 1 if previous is None else previous.revision + 1
        if record.revision != expected_revision:
            raise ValueError(f"Revisão inválida no retorno filho: {name}:{key}.")


def _validate_question_return(state: QuestionState, returned: QuestionReturn) -> None:
    """Valida o delta atual sem alterar o estado pai.

    Args:
        state: Estado pai atual.
        returned: Deltas da invocação filha ainda não mesclados.

    Raises:
        ValueError: Se IDs, revisões ou conteúdos estiverem em conflito.
    """
    if returned.tree_revision < returned.based_on_tree_revision:
        raise ValueError("Retorno filho reduziu a revisão estrutural.")

    keyed_records = (
        ("questions", "id"),
        ("requirements", "id"),
        ("sources", "source_id"),
        ("evidence", "evidence_id"),
        ("findings", "finding_id"),
        ("coverage", "requirement_id"),
        ("answers", "question_id"),
    )
    for name, id_field in keyed_records:
        for key, value in getattr(returned, name).items():
            if getattr(value, id_field) != key:
                raise ValueError(
                    f"Retorno filho contém chave inválida em {name}:{key}."
                )

    for key, value in returned.sources.items():
        if key in state["sources"] and state["sources"][key] != value:
            raise ValueError(f"Retorno filho conflita com sources:{key}.")
    for key, value in returned.evidence.items():
        if key in state["evidence"] and state["evidence"][key] != value:
            raise ValueError(f"Retorno filho conflita com evidence:{key}.")

    _validate_return_revisions(state["findings"], returned.findings, "findings")
    _validate_return_revisions(state["coverage"], returned.coverage, "coverage")
    _validate_return_revisions(state["answers"], returned.answers, "answers")

    for key, requirement in returned.requirements.items():
        current_requirement = state["requirements"].get(key)
        if current_requirement is not None and current_requirement != requirement:
            raise ValueError(f"Retorno filho conflita com requirements:{key}.")

    for key, question in returned.questions.items():
        current_question = state["questions"].get(key)
        if current_question is None or current_question == question:
            continue
        current_structure = current_question.model_dump(
            exclude={"workflow_status", "closure_reason"}
        )
        returned_structure = question.model_dump(
            exclude={"workflow_status", "closure_reason"}
        )
        if current_structure == returned_structure:
            continue
        if question.structure_revision != current_question.structure_revision + 1:
            raise ValueError(f"Revisão inválida no retorno filho: questions:{key}.")

    for fingerprint, query_id in returned.executed_query_fingerprints.items():
        current_query_id = state["executed_query_fingerprints"].get(fingerprint)
        if current_query_id is not None and current_query_id != query_id:
            raise ValueError("Fingerprint filho conflita com consulta existente.")


def _merge_question_return(state: QuestionState, returned: QuestionReturn) -> bool:
    """Mescla deltas filhos de forma idempotente e sem substituir o pai.

    Args:
        state: Estado pai atual.
        returned: Deltas completos retornados pela invocação filha.

    Returns:
        ``True`` quando o retorno foi mesclado; ``False`` quando deve ser refeito.

    Raises:
        ValueError: Se IDs, revisões ou conteúdos estiverem em conflito.
    """
    if returned.invocation_id in state["merged_invocation_ids"]:
        return True

    current_answer_revisions = {
        key: value.revision for key, value in state["answers"].items()
    }
    if (
        state["tree_revision"] != returned.based_on_tree_revision
        or current_answer_revisions != returned.observed_answer_revisions
    ):
        state["operational_issues"].append(
            {
                "code": "stale_question_return",
                "question_id": returned.question_id,
                "invocation_id": returned.invocation_id,
                "expected_tree_revision": state["tree_revision"],
                "observed_tree_revision": returned.based_on_tree_revision,
                "expected_answer_revisions": current_answer_revisions,
                "observed_answer_revisions": returned.observed_answer_revisions,
            }
        )
        return False

    _validate_question_return(state, returned)
    state["sources"].update(returned.sources)
    state["evidence"].update(returned.evidence)
    state["findings"].update(returned.findings)
    state["coverage"].update(returned.coverage)
    state["answers"].update(returned.answers)
    state["questions"].update(returned.questions)
    state["requirements"].update(returned.requirements)
    state["tree_revision"] = returned.tree_revision

    for key, answer_values in returned.answer_history.items():
        answer_history = state["answer_history"].setdefault(key, [])
        for historical_answer in answer_values:
            if historical_answer not in answer_history:
                answer_history.append(historical_answer)
    for key, coverage_values in returned.coverage_history.items():
        coverage_history = state["coverage_history"].setdefault(key, [])
        for historical_coverage in coverage_values:
            if historical_coverage not in coverage_history:
                coverage_history.append(historical_coverage)
    for field_name in (
        "plan_history",
        "query_history",
        "evaluation_history",
        "operational_issues",
        "raw_search_responses",
    ):
        destination = state[field_name]
        for item in getattr(returned, field_name):
            if item not in destination:
                destination.append(item)
    for fingerprint, query_id in returned.executed_query_fingerprints.items():
        state["executed_query_fingerprints"][fingerprint] = query_id
    for key, value in returned.metrics_delta.items():
        state["metrics"][key] = state["metrics"].get(key, 0) + value
    if returned.stop_reason is not None:
        state["stop_reason"] = returned.stop_reason
    state["merged_invocation_ids"].append(returned.invocation_id)
    return True


def build_question_graph(
    dependencies: ResearchDependencies, config: DictConfig
):
    """Compila uma vez o subgrafo que se invoca recursivamente para filhos."""
    compiled_holder: dict[str, Any] = {}

    async def resolve(state: QuestionState) -> QuestionState:
        """Executa rodadas limitadas para uma pergunta e seus descendentes.

        Args:
            state: Estado compartilhado da execução.

        Returns:
            Estado atualizado ou marcado como aguardando dependências.

        Raises:
            ValueError: Se plano, resposta de busca ou avaliação forem inválidos.
        """
        question_id = state["question_id"]
        question = state["questions"][question_id]
        state["metrics"]["question_invocations"] = (
            state["metrics"].get("question_invocations", 0) + 1
        )
        _emit(
            dependencies,
            "question_invocation_started",
            invocation_id=state["invocation_id"],
            caller_invocation_id=state["caller_invocation_id"],
            question_id=question_id,
            parent_id=question.parent_id,
        )
        for dependency in effective_dependencies(question_id, state["questions"]):
            if dependency.required_requirement_ids:
                ready = all(
                    state["coverage"].get(item)
                    and state["coverage"][item].status == "supported"
                    for item in dependency.required_requirement_ids
                )
            else:
                answer = state["answers"].get(dependency.question_id)
                ready = bool(
                    answer
                    and answer.is_current
                    and answer.evidence_status == "supported"
                )
            if not ready:
                state["questions"][question_id] = question.model_copy(
                    update={"workflow_status": "waiting"}
                )
                _emit(
                    dependencies,
                    "question_waiting",
                    question_id=question_id,
                    prerequisite_question_id=dependency.question_id,
                )
                return state
        state["questions"][question_id] = question.model_copy(
            update={"workflow_status": "active"}
        )
        no_progress_rounds = 0
        for round_index in range(1, config.operations.max_rounds + 1):
            if (
                _remaining_execution_seconds(state, config)
                <= config.operations.finalization_reserve_seconds
            ):
                state["stop_reason"] = "deadline_reserve_reached"
                break
            progress_before = (
                len(state["questions"]),
                len(state["evidence"]),
                len(state["findings"]),
                len(state["answers"]),
            )
            question = state["questions"][question_id]
            plan_payload: dict[str, object] = {
                "context": state["request"].context.model_dump(mode="json"),
                "as_of": state["request"].as_of.isoformat(),
                "question": question.model_dump(mode="json"),
                "requirements": [
                    state["requirements"][item].model_dump(mode="json")
                    for item in question.criterion_ids
                ],
                "tree_revision": state["tree_revision"],
                "round_index": round_index,
                "existing_children": children_by_parent(state["questions"]).get(
                    question_id, []
                ),
                "previous_coverage": [
                    state["coverage"][item].model_dump(mode="json")
                    for item in question.criterion_ids
                    if item in state["coverage"]
                ],
            }
            planning_timeout = (
                _remaining_execution_seconds(state, config)
                - config.operations.finalization_reserve_seconds
            )
            if planning_timeout <= 0:
                state["stop_reason"] = "deadline_reserve_reached"
                break
            plan = await asyncio.wait_for(
                invoke_structured(
                    dependencies.agents["plan"],
                    model=dependencies.models["plan"],
                    payload=plan_payload,
                    schema=ResearchPlan,
                    max_structured_output_repairs=(
                        dependencies.max_structured_output_repairs
                    ),
                    config=(
                        {"callbacks": list(dependencies.model_callbacks)}
                        if dependencies.model_callbacks
                        else None
                    ),
                ),
                timeout=planning_timeout,
            )
            plan_id = f"plan-{stable_hash(plan.model_dump_json())[:16]}"
            state["plan_history"].append(
                {
                    "plan_id": plan_id,
                    "question_id": question_id,
                    "round_index": round_index,
                    "plan": plan.model_dump(mode="json"),
                }
            )
            _emit(
                dependencies,
                "plan_proposed",
                question_id=question_id,
                plan_id=plan_id,
                round_index=round_index,
            )
            questions, requirements, queries = apply_plan(
                plan,
                state["questions"],
                state["requirements"],
                plan_id=plan_id,
                round_index=round_index,
                tree_revision=state["tree_revision"],
            )
            state["questions"] = questions
            state["requirements"] = requirements
            if plan.new_questions or plan.new_dependencies:
                state["tree_revision"] += 1
            _emit(
                dependencies,
                "plan_applied",
                question_id=question_id,
                plan_id=plan_id,
                round_index=round_index,
            )

            semaphore = asyncio.Semaphore(config.operations.search_concurrency)
            scheduled: list[tuple[str, str, PlannedQuery]] = []
            for query in queries:
                provider_parameters = query.model_dump(
                    mode="json",
                    exclude={
                        "query",
                        "concept_id",
                        "question_refs",
                        "requirement_refs",
                        "objective",
                    },
                )
                provider_fingerprint = query_fingerprint(
                    query.query, provider_parameters
                )
                query_id = f"query-{provider_fingerprint[:16]}"
                association_fingerprint = stable_hash(
                    f"{provider_fingerprint}:{query.concept_id or ''}"
                )
                if association_fingerprint in state["executed_query_fingerprints"]:
                    state["query_history"].append(
                        {
                            "query_id": query_id,
                            "question_id": question_id,
                            "question_refs": query.question_refs,
                            "round_index": round_index,
                            "status": "reused",
                            "concept_id": query.concept_id,
                            "fingerprint": association_fingerprint,
                        }
                    )
                    continue
                provider_known = query_id in state[
                    "executed_query_fingerprints"
                ].values()
                state["executed_query_fingerprints"][association_fingerprint] = (
                    query_id
                )
                if provider_known:
                    state["query_history"].append(
                        {
                            "query_id": query_id,
                            "question_id": question_id,
                            "question_refs": query.question_refs,
                            "round_index": round_index,
                            "status": "reused",
                            "concept_id": query.concept_id,
                            "fingerprint": association_fingerprint,
                        }
                    )
                    continue
                state["metrics"]["search_calls"] += 1
                scheduled.append((query_id, association_fingerprint, query))

            async def execute(
                query_id: str,
                query: PlannedQuery,
                active_semaphore: asyncio.Semaphore = semaphore,
            ) -> tuple[str, PlannedQuery, dict[str, object]]:
                """Executa uma consulta já contabilizada.

                Args:
                    query_id: Identificador estável da consulta.
                    query: Consulta validada e vinculada ao estado.
                    active_semaphore: Semáforo capturado para esta rodada.

                Returns:
                    Identificador, consulta e resposta materializada.
                """
                async with active_semaphore:
                    _emit(
                        dependencies,
                        "query_started",
                        question_id=question_id,
                        query_id=query_id,
                    )
                    search_timeout = (
                        _remaining_execution_seconds(state, config)
                        - config.operations.finalization_reserve_seconds
                    )
                    if search_timeout <= 0:
                        raise TimeoutError(
                            "Prazo de pesquisa esgotado antes da consulta."
                        )
                    response = await asyncio.wait_for(
                        dependencies.search.search(query), timeout=search_timeout
                    )
                    _emit(
                        dependencies,
                        "query_completed",
                        question_id=question_id,
                        query_id=query_id,
                    )
                    return query_id, query, dict(response)

            executed = await asyncio.gather(
                *(execute(query_id, query) for query_id, _, query in scheduled),
                return_exceptions=True,
            )
            for scheduled_item, outcome in zip(scheduled, executed, strict=True):
                query_id, fingerprint, query = scheduled_item
                history = {
                    "query_id": query_id,
                    "question_id": question_id,
                    "question_refs": query.question_refs,
                    "round_index": round_index,
                    "concept_id": query.concept_id,
                    "fingerprint": fingerprint,
                }
                if isinstance(outcome, Exception):
                    history["status"] = "failed"
                    history["error_type"] = type(outcome).__name__
                    history["message"] = str(outcome)
                    state["query_history"].append(history)
                    state["operational_issues"].append(dict(history))
                    _emit(
                        dependencies,
                        "query_failed",
                        question_id=question_id,
                        query_id=query_id,
                        error_type=type(outcome).__name__,
                        message=str(outcome),
                    )
                    continue
                if isinstance(outcome, BaseException):
                    raise outcome
                completed_id, completed_query, response = outcome
                history["status"] = "completed"
                state["query_history"].append(history)
                state["raw_search_responses"].append(
                    {
                        "query_id": completed_id,
                        "query": completed_query.model_dump(mode="json"),
                        "response": response,
                    }
                )
                _merge_search_response(state, completed_id, response)

            child_ids = children_by_parent(state["questions"]).get(question_id, [])
            for child_id in child_ids:
                child_answer = state["answers"].get(child_id)
                if (
                    child_answer is not None
                    and child_answer.evidence_status == "supported"
                ):
                    continue
                merged = False
                while not merged:
                    child_invocation_id = f"inv-{uuid4().hex[:12]}"
                    _emit(
                        dependencies,
                        "child_invocation_started",
                        invocation_id=child_invocation_id,
                        caller_invocation_id=state["invocation_id"],
                        question_id=child_id,
                        parent_id=question_id,
                    )
                    child_state = deepcopy(state)
                    child_state["question_id"] = child_id
                    child_state["invocation_id"] = child_invocation_id
                    child_state["caller_invocation_id"] = state["invocation_id"]
                    child_snapshot = deepcopy(child_state)
                    graph = compiled_holder["graph"]
                    returned = await graph.ainvoke(
                        child_state,
                        {"recursion_limit": config.operations.recursion_limit},
                    )
                    question_return = _build_question_return(
                        child_snapshot, returned, question_id=child_id
                    )
                    merged = _merge_question_return(state, question_return)
                    if merged:
                        _emit(
                            dependencies,
                            "child_invocation_returned",
                            invocation_id=child_invocation_id,
                            caller_invocation_id=state["invocation_id"],
                            question_id=child_id,
                        )

            evaluation_payload: dict[str, object] = {
                "context": state["request"].context.model_dump(mode="json"),
                "as_of": state["request"].as_of.isoformat(),
                "question": state["questions"][question_id].model_dump(mode="json"),
                "requirements": [
                    state["requirements"][item].model_dump(mode="json")
                    for item in state["questions"][question_id].criterion_ids
                ],
                "evidence": _evidence_for_question(
                    state,
                    question_id,
                    character_budget=config.operations.context_character_budget,
                ),
                "child_answers": [
                    state["answers"][item].model_dump(mode="json")
                    for item in children_by_parent(state["questions"]).get(
                        question_id, []
                    )
                    if item in state["answers"]
                ],
            }
            if evaluation_payload["child_answers"]:
                evaluation_timeout = (
                    _remaining_execution_seconds(state, config)
                    - config.operations.finalization_reserve_seconds
                )
                if evaluation_timeout <= 0:
                    state["stop_reason"] = "deadline_reserve_reached"
                    break
                evaluation = await asyncio.wait_for(
                    invoke_structured(
                        dependencies.agents["consolidate"],
                        model=dependencies.models["consolidate"],
                        payload=evaluation_payload,
                        schema=Evaluation,
                        max_structured_output_repairs=(
                            dependencies.max_structured_output_repairs
                        ),
                        config=(
                            {"callbacks": list(dependencies.model_callbacks)}
                            if dependencies.model_callbacks
                            else None
                        ),
                    ),
                    timeout=evaluation_timeout,
                )
                _emit(dependencies, "parent_consolidated", question_id=question_id)
            else:
                evaluation_timeout = (
                    _remaining_execution_seconds(state, config)
                    - config.operations.finalization_reserve_seconds
                )
                if evaluation_timeout <= 0:
                    state["stop_reason"] = "deadline_reserve_reached"
                    break
                evaluation = await asyncio.wait_for(
                    invoke_structured(
                        dependencies.agents["evaluate"],
                        model=dependencies.models["evaluate"],
                        payload=evaluation_payload,
                        schema=Evaluation,
                        max_structured_output_repairs=(
                            dependencies.max_structured_output_repairs
                        ),
                        config=(
                            {"callbacks": list(dependencies.model_callbacks)}
                            if dependencies.model_callbacks
                            else None
                        ),
                    ),
                    timeout=evaluation_timeout,
                )
            state["evaluation_history"].append(
                {
                    "question_id": question_id,
                    "round_index": round_index,
                    "evaluation": evaluation.model_dump(mode="json"),
                }
            )
            _apply_evaluation(state, evaluation, question_id=question_id)
            _emit(
                dependencies,
                "question_evaluated",
                question_id=question_id,
                round_index=round_index,
                recommendation=evaluation.recommendation,
            )
            if evaluation.recommendation == "finish":
                break
            progress_after = (
                len(state["questions"]),
                len(state["evidence"]),
                len(state["findings"]),
                len(state["answers"]),
            )
            no_progress_rounds = (
                no_progress_rounds + 1
                if progress_after == progress_before
                else 0
            )
            if no_progress_rounds >= config.operations.max_no_progress_rounds:
                state["stop_reason"] = "no_progress"
                break
        else:
            state["stop_reason"] = "max_rounds"
        answer = state["answers"].get(question_id)
        closure_reason = (
            "supported"
            if answer is not None and answer.evidence_status == "supported"
            else state["stop_reason"] or "evaluation_finished"
        )
        state["questions"][question_id] = state["questions"][question_id].model_copy(
            update={"workflow_status": "closed", "closure_reason": closure_reason}
        )
        _emit(dependencies, "question_answered", question_id=question_id)
        return state

    builder = StateGraph(QuestionState)
    builder.add_node("resolve_question", resolve)
    builder.add_edge(START, "resolve_question")
    builder.add_edge("resolve_question", END)
    graph = builder.compile()
    compiled_holder["graph"] = graph
    return graph


def _published_at(record: SourceRecord) -> date | None:
    """Extrai a data de publicação declarada pelo provedor.

    Args:
        record: Registro interno da fonte observada na busca.

    Returns:
        Data declarada quando interpretável como ISO, senão ausente.
    """
    raw = record.provider_date_raw
    if not raw:
        return None
    try:
        return date.fromisoformat(raw[:10])
    except ValueError:
        return None


def _spec_evidence(state: QuestionState) -> list[EvidenceItem]:
    """Projeta as evidências do estado no contrato SPEC da etapa 3.

    Args:
        state: Estado final do grafo com fontes e evidências.

    Returns:
        Evidências na ordem de descoberta com proveniência genérica.
    """
    evidence: list[EvidenceItem] = []
    for record in state["evidence"].values():
        source = state["sources"][record.source_id]
        metadata: dict[str, JsonValue] = {"url": source.original_url}
        published_at = _published_at(source)
        if published_at is not None:
            metadata["published_at"] = published_at.isoformat()
        if source.source_type:
            metadata["provider_type"] = source.source_type
        evidence.append(
            EvidenceItem(
                id=record.evidence_id,
                title=source.title or source.original_url,
                reference=source.original_url,
                content=record.text,
                provenance_ref="custom-agents-research",
                metadata=metadata,
            )
        )
    return evidence


async def research_web(
    stage2: Stage2Output,
    *,
    dependencies: ResearchDependencies,
    config: DictConfig,
) -> dict[str, object]:
    """Executa uma adaptação pelo grafo de documento e subgrafo recursivo.

    Args:
        stage2: Adaptação estruturada do caso (etapa 2).
        dependencies: Agentes, modelos, busca e trace injetados.
        config: Controles do programa de pesquisa hierárquica.

    Returns:
        Rascunho da etapa 3 com a chamada integrada e as evidências.

    Raises:
        ValueError: Se contratos de preparação, evidência ou saída forem inválidos.
        TimeoutError: Se uma chamada interna exceder o prazo configurado.
    """
    _emit(dependencies, "run_started")
    preparation = await invoke_structured(
        dependencies.agents["prepare"],
        model=dependencies.models["prepare"],
        payload=stage2.model_dump(mode="json", exclude={"quality_issues", "request_id"}),
        schema=Preparation,
        max_structured_output_repairs=dependencies.max_structured_output_repairs,
        config=(
            {"callbacks": list(dependencies.model_callbacks)}
            if dependencies.model_callbacks
            else None
        ),
    )
    root_ids, questions, requirements = _initial_structures(stage2, preparation)
    selected_roots = list(root_ids)
    _emit(dependencies, "root_questions_frozen", question_ids=root_ids)
    question_graph = build_question_graph(dependencies, config)
    state: QuestionState = {
        "request": stage2,
        "question_id": "",
        "invocation_id": "",
        "caller_invocation_id": None,
        "questions": questions,
        "requirements": requirements,
        "sources": {},
        "evidence": {},
        "findings": {},
        "coverage": {},
        "answers": {},
        "tree_revision": 1,
        "pending_queries": {},
        "raw_search_responses": [],
        "metrics": {"search_calls": 0, "question_invocations": 0},
        "answer_history": {},
        "coverage_history": {},
        "plan_history": [],
        "query_history": [],
        "evaluation_history": [],
        "operational_issues": [],
        "executed_query_fingerprints": {},
        "merged_invocation_ids": [],
        "started_at": monotonic(),
        "stop_reason": None,
    }
    waiting_roots = list(selected_roots)
    while waiting_roots:
        progress_before = (
            len(state["answers"]),
            len(state["coverage"]),
            len(state["evidence"]),
        )
        next_waiting: list[str] = []
        for root_id in waiting_roots:
            if (
                _remaining_execution_seconds(state, config)
                <= config.operations.finalization_reserve_seconds
            ):
                state["stop_reason"] = "deadline_reserve_reached"
                next_waiting.append(root_id)
                continue
            invocation_id = f"inv-{uuid4().hex[:12]}"
            state["question_id"] = root_id
            state["invocation_id"] = invocation_id
            state["caller_invocation_id"] = None
            try:
                state = await question_graph.ainvoke(
                    state, {"recursion_limit": config.operations.recursion_limit}
                )
            except TimeoutError as error:
                state["stop_reason"] = "deadline_reserve_reached"
                state["operational_issues"].append(
                    {
                        "question_id": root_id,
                        "status": "failed",
                        "error_type": type(error).__name__,
                        "message": str(error),
                    }
                )
            if state["questions"][root_id].workflow_status == "waiting":
                next_waiting.append(root_id)
        progress_after = (
            len(state["answers"]),
            len(state["coverage"]),
            len(state["evidence"]),
        )
        if not next_waiting or progress_after == progress_before:
            waiting_roots = next_waiting
            break
        waiting_roots = next_waiting

    for root_id in selected_roots:
        if root_id not in state["answers"]:
            state["answers"][root_id] = QuestionAnswer(
                question_id=root_id,
                evidence_status="blocked",
                limitations=["A execução terminou sem resposta atual."],
                structure_revision_used=state["tree_revision"],
                produced_at=datetime.now(UTC),
            )

    root_answers = [state["answers"][root_id] for root_id in selected_roots]
    all_supported = all(
        answer.evidence_status == "supported" for answer in root_answers
    )
    execution_status: Literal["completed", "partial", "failed"] = (
        "completed"
        if all_supported and not state["operational_issues"]
        else "partial"
    )
    stop_reason = state["stop_reason"] or (
        "requirements_satisfied" if all_supported else "incomplete_coverage"
    )
    query, instructions = build_integrated(stage2)
    evidence = _spec_evidence(state)
    research = ResearchRun(
        id="custom-agents-research",
        question_ids=[question.id for question in stage2.questions],
        query=query,
        instructions=instructions,
        config=ResearchConfig(
            engine="custom-agents",
            params={
                "retriever": config.search.provider,
                "max_results": config.search.max_results,
                "max_rounds": config.operations.max_rounds,
                "total_words": 0,
            },
        ),
        report=json.dumps(
            {
                "root_answers": [
                    state["answers"][root_id].model_dump(mode="json")
                    for root_id in selected_roots
                ],
                "findings": [
                    item.model_dump(mode="json")
                    for item in state["findings"].values()
                ],
                "evidence": [
                    item.model_dump(mode="json")
                    for item in state["evidence"].values()
                ],
            },
            ensure_ascii=False,
            default=str,
        ),
        evidence_ids=[item.id for item in evidence],
        search_calls=int(state["metrics"].get("search_calls", 0)),
    )
    _emit(
        dependencies,
        "run_completed",
        execution_status=execution_status,
        stop_reason=stop_reason,
    )
    return {
        "researches": [research.model_dump(mode="json")],
        "evidence": [item.model_dump(mode="json") for item in evidence],
    }
