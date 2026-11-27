"""Primeiro agente LLM: interpretação do input de pesquisa."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date
from typing import cast

from langchain.agents.structured_output import StructuredOutputValidationError
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.language_models import BaseChatModel
from pydantic import Field, JsonValue, ValidationError

from .fixtures.schemas import (
    RESEARCH_QUERY_MAX_LENGTH,
    Context,
    Hypothesis,
    Issue,
    Method,
    OutputContract,
    ProvidedMaterial,
    Question,
    SectorContext,
    Stage2Output,
    Strict,
    _json_text_values,
)
from .nodes import invoke_structured
from .services.catalog import Agent

ADAPTER_ID = "llm-stage2"


class InputInterpretationError(ValueError):
    """A LLM não produziu uma interpretação válida após os reparos."""


class Stage2Draft(Strict):
    """Rascunho da interpretação do input pela LLM."""

    context: Context
    contexto_setor: SectorContext | None = None
    output_contract: OutputContract = Field(default_factory=OutputContract)
    methods: list[Method] = Field(default_factory=list)
    materials: list[ProvidedMaterial] = Field(default_factory=list)
    material_gaps: list[str] = Field(default_factory=list)
    task: str | None = None
    questions: list[Question] = Field(min_length=1)
    hypotheses: list[Hypothesis] = Field(default_factory=list)


def semantic_input(case: object) -> object:
    """Project the request for semantic interpretation, excluding search policy.

    Args:
        case: Original JSON request.

    Returns:
        The semantic contents without the deterministic web search options.
    """
    if isinstance(case, dict) and "busca_web" in case:
        return {key: value for key, value in case.items() if key != "busca_web"}
    return case


class Stage2InputAdapter:
    """Interpreta o conteúdo semântico e preserva o input no Stage2Output."""

    def __init__(
        self,
        agent: Agent,
        *,
        model: BaseChatModel,
        max_structured_output_repairs: int = 0,
        model_callbacks: Sequence[BaseCallbackHandler] = (),
    ) -> None:
        """Inicializa o agente de interpretação.

        Args:
            agent: Agente de interpretação compilado pelo catálogo Crew.
            model: Modelo do agente usado pela telemetria.
            max_structured_output_repairs: Reparos após resposta estruturada inválida.
            model_callbacks: Callbacks de observabilidade da chamada.

        Raises:
            ValueError: Se o limite de reparos for negativo.
        """
        if max_structured_output_repairs < 0:
            raise ValueError("Número de reparos não pode ser negativo.")
        self._model = model
        self._max_structured_output_repairs = max_structured_output_repairs
        self._model_callbacks = tuple(model_callbacks)
        self._agent = agent

    @property
    def model_name(self) -> str:
        """Nome do tipo do modelo de chat subjacente."""
        return type(self._model).__name__

    async def interpret(
        self, case: object, request_id: str, as_of: date
    ) -> Stage2Output:
        """Interpreta o conteúdo semântico pela LLM e monta o Stage2Output.

        Args:
            case: Valor JSON integral da solicitação.
            request_id: Identificador da execução.
            as_of: Data de corte para janelas relativas.

        Returns:
            Stage2Output com a interpretação e a metadata de execução.

        Raises:
            InputInterpretationError: Se a resposta estruturada for inutilizável.
        """
        semantic_case = semantic_input(case)
        try:
            draft = await invoke_structured(
                self._agent,
                model=self._model,
                payload={
                    "as_of": as_of.isoformat(),
                    "case": semantic_case,
                },
                schema=Stage2Draft,
                max_structured_output_repairs=self._max_structured_output_repairs,
                config=(
                    {"callbacks": list(self._model_callbacks)}
                    if self._model_callbacks
                    else None
                ),
            )
            issues: list[Issue] = []

            def warn(
                code: str,
                path: str,
                message: str,
                *,
                question_id: str | None = None,
                hypothesis_id: str | None = None,
            ) -> None:
                issues.append(
                    Issue(
                        severity="warning",
                        code=code,
                        path=path,
                        message=message,
                        question_id=question_id,
                        hypothesis_id=hypothesis_id,
                    )
                )

            questions: dict[str, Question] = {}
            for question in draft.questions:
                if question.id in questions:
                    warn(
                        "DUPLICATE_QUESTION",
                        "questions",
                        "Pergunta repetida removida.",
                        question_id=question.id,
                    )
                else:
                    questions[question.id] = question
            hypotheses: dict[str, Hypothesis] = {}
            for hypothesis in draft.hypotheses:
                if hypothesis.id in hypotheses:
                    warn(
                        "DUPLICATE_HYPOTHESIS",
                        "hypotheses",
                        "Hipótese repetida removida.",
                        hypothesis_id=hypothesis.id,
                    )
                else:
                    hypotheses[hypothesis.id] = hypothesis
            fields = list(dict.fromkeys(draft.output_contract.fields))
            if fields != draft.output_contract.fields:
                warn(
                    "DUPLICATE_FIELD",
                    "output_contract.fields",
                    "Blocos repetidos removidos.",
                )
            source_questions = (
                case.get("perguntas") if isinstance(case, Mapping) else None
            )
            source_hypotheses = (
                case.get("hipoteses") if isinstance(case, Mapping) else None
            )
            recognized_questions = isinstance(source_questions, Mapping) and all(
                isinstance(key, str) and isinstance(value, str)
                for key, value in source_questions.items()
            )
            recognized_hypotheses = isinstance(source_hypotheses, Mapping) and all(
                isinstance(key, str) and isinstance(value, str)
                for key, value in source_hypotheses.items()
            )
            original_questions: Mapping[str, str] | None = None
            original_hypotheses: Mapping[str, str] | None = None
            if recognized_questions:
                original_questions = cast(Mapping[str, str], source_questions)
            elif (
                isinstance(source_questions, list)
                and len(source_questions) == len(questions)
                and all(isinstance(item, str) for item in source_questions)
            ):
                original_questions = dict(
                    zip(questions, cast(list[str], source_questions), strict=True)
                )
            if recognized_hypotheses:
                original_hypotheses = cast(Mapping[str, str], source_hypotheses)
            elif (
                isinstance(source_hypotheses, list)
                and len(source_hypotheses) == len(hypotheses)
                and all(isinstance(item, str) for item in source_hypotheses)
            ):
                original_hypotheses = dict(
                    zip(hypotheses, cast(list[str], source_hypotheses), strict=True)
                )
            if original_questions is not None:
                if list(questions) != list(original_questions):
                    warn(
                        "QUESTION_ORDER",
                        "questions",
                        "Ordem e conjunto de perguntas corrigidos.",
                    )
                questions = {
                    qid: questions[qid]
                    if qid in questions
                    else Question(id=qid, raw_text=text, text=text)
                    for qid, text in original_questions.items()
                }
            if original_hypotheses is not None:
                if list(hypotheses) != list(original_hypotheses):
                    warn(
                        "HYPOTHESIS_ORDER",
                        "hypotheses",
                        "Ordem e conjunto de hipóteses corrigidos.",
                    )
                for hid, statement in original_hypotheses.items():
                    if hid not in hypotheses or hypotheses[hid].statement != statement:
                        warn(
                            "HYPOTHESIS_STATEMENT",
                            "hypotheses",
                            "Enunciado original restaurado.",
                            hypothesis_id=hid,
                        )
                hypotheses = {
                    hid: Hypothesis(id=hid, statement=statement)
                    for hid, statement in original_hypotheses.items()
                }
            textual_values = _json_text_values(cast(JsonValue, semantic_case))
            corrected: list[Question] = []
            for qid, question in questions.items():
                raw_text = (
                    original_questions[qid]
                    if original_questions is not None
                    else question.raw_text
                )
                if raw_text != question.raw_text or (
                    original_questions is None
                    and textual_values
                    and not any(raw_text in value for value in textual_values)
                ):
                    warn(
                        "QUESTION_RAW_TEXT",
                        "questions",
                        "Texto original divergente.",
                        question_id=qid,
                    )
                text = question.text
                if text not in raw_text:
                    text = raw_text
                    warn(
                        "QUESTION_TEXT",
                        "questions",
                        "Recorte literal restaurado.",
                        question_id=qid,
                    )
                window = question.time_window
                if window is not None and window.end > as_of:
                    window = window.model_copy(update={"end": as_of})
                    warn(
                        "QUESTION_WINDOW_END",
                        "questions",
                        "Fim da janela limitado a as_of.",
                        question_id=qid,
                    )
                if window is not None and window.start > window.end:
                    window = None
                    warn(
                        "QUESTION_WINDOW_EMPTY",
                        "questions",
                        "Janela vazia removida.",
                        question_id=qid,
                    )
                supports = [
                    field
                    for field in question.supports_fields
                    if not fields or field in fields
                ]
                links = [hid for hid in question.hypothesis_ids if hid in hypotheses]
                if supports != question.supports_fields:
                    warn(
                        "QUESTION_SUPPORTS_FIELDS",
                        "questions",
                        "Campos fora do contrato removidos.",
                        question_id=qid,
                    )
                if links != question.hypothesis_ids:
                    warn(
                        "QUESTION_HYPOTHESIS_IDS",
                        "questions",
                        "Hipóteses inexistentes removidas.",
                        question_id=qid,
                    )
                query = question.research_query
                if query is None:
                    query = text[:RESEARCH_QUERY_MAX_LENGTH]
                    warn(
                        "RESEARCH_QUERY_MISSING",
                        "questions",
                        "Consulta preenchida com o texto da pergunta.",
                        question_id=qid,
                    )
                corrected.append(
                    Question.model_validate(
                        {
                            **question.model_dump(),
                            "raw_text": raw_text,
                            "text": text,
                            "time_window": window,
                            "supports_fields": supports,
                            "hypothesis_ids": links,
                            "research_query": query,
                        }
                    )
                )
            return Stage2Output(
                request_id=request_id,
                as_of=as_of,
                adapter_id=ADAPTER_ID,
                original_input=cast(JsonValue, case),
                context=draft.context,
                contexto_setor=draft.contexto_setor,
                output_contract=draft.output_contract.model_copy(
                    update={"fields": fields}
                ),
                methods=draft.methods,
                materials=draft.materials,
                material_gaps=draft.material_gaps,
                task=draft.task,
                questions=corrected,
                hypotheses=list(hypotheses.values()),
                quality_issues=issues,
            )
        except (StructuredOutputValidationError, ValidationError) as error:
            raise InputInterpretationError(str(error)) from error


__all__ = [
    "ADAPTER_ID",
    "InputInterpretationError",
    "Stage2Draft",
    "Stage2InputAdapter",
    "semantic_input",
]
