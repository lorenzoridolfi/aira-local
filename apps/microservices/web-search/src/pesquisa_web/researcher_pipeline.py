"""Pipeline tipado do GPT Researcher sem interpretação por regex."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Callable, Sequence
from time import perf_counter
from typing import Any, Literal, Protocol

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from omegaconf import DictConfig
from pydantic import BaseModel, ConfigDict, Field

from .fixtures.finalize import finalize_stage3, finalize_stage4
from .fixtures.schemas import (
    DroppedClaim,
    Issue,
    Stage2Output,
    Stage3Output,
    Stage4Output,
    Stage4Redaction,
    Stage4Response,
    Stage4StructureDraft,
)
from .fixtures.validate import (
    check_stage2,
    check_stage3,
    check_stage4,
    correct_stage4_redaction,
    correct_stage4_structure,
    research_source_urls,
    stage4_references,
)
from .gpt_researcher_adapter import _source_value_text
from .nodes import PostprocessDraft, invoke_structured
from .prompts import (
    GPT_POSTPROCESS_REQUIREMENTS,
    NON_GPT_POSTPROCESS_REQUIREMENTS,
    PARTICIPANT_SYSTEM_PROMPT,
    POSTPROCESS_PROMPT,
    POSTPROCESS_REDACTION_PROMPT,
    POSTPROCESS_STRUCTURING_PROMPT,
)
from .reporting import JsonlTrace, ResearchStageRecorder, payload_manifest
from .services.catalog import Agent

LOGGER = logging.getLogger(__name__)

class ResearcherPipelineResult(BaseModel):
    """Resultado com a cadeia integral do GPT Researcher persistível.

    Attributes:
        run_id: Identificador opcional da execução.
        program: Programa produtor do resultado.
        mode: Tipo de relatório solicitado.
        stage3: Execuções, relatórios e evidências produzidos na etapa 3.
        stage4: Pós-processamento finalizado com Markdown determinístico.
        search_calls: Buscas efetivamente consumidas.
        quality_status: Estado completo ou parcial da qualidade.
        validation_issues: Violações mecânicas apuradas na cadeia.
        duration_seconds: Duração total da pipeline.
        artifact_locations: Artefatos materializados da execução.
    """

    model_config = ConfigDict(extra="forbid")

    run_id: str | None = None
    program: Literal["eval_gpt_researcher", "eval_custom_agents"] = (
        "eval_gpt_researcher"
    )
    mode: str = Field(min_length=1)
    stage3: Stage3Output
    stage4: Stage4Output
    search_calls: int = Field(ge=0)
    quality_status: Literal["completed", "partial"]
    validation_issues: list[str] = Field(default_factory=list)
    duration_seconds: float = Field(ge=0)
    artifact_locations: dict[str, str] = Field(default_factory=dict)


class ResearchRunner(Protocol):
    """Define a fronteira mínima do executor GPT Researcher."""

    async def research(
        self,
        stage2: Stage2Output,
        *,
        report_type: str | None = None,
    ) -> dict[str, Any]:
        """Executa a pesquisa prevista para a adaptação do caso.

        Args:
            stage2: Adaptação estruturada consumida pela pesquisa.
            report_type: Tipo opcional de relatório.

        Returns:
            Rascunho com as execuções observadas e as evidências integrais.
        """


class ResearchPostprocessor(Protocol):
    """Define a fronteira mínima do pós-processamento estruturado."""

    async def process(
        self, stage3: Stage3Output
    ) -> tuple[PostprocessDraft | Stage4Response, list[DroppedClaim]]:
        """Transforma o resultado da pesquisa em rascunho estruturado.

        Args:
            stage3: Resultado integral da etapa de pesquisa.

        Returns:
            Rascunho tipado para validação mecânica e a lista de citações
            ou claims descartadas pela degradação prévia à validação.
        """


class ResearchReportPostprocessor:
    """Produz a resposta integral com instruções adicionais no perfil GPT."""

    def __init__(
        self,
        agent: Agent,
        *,
        model: BaseChatModel,
        max_structured_output_repairs: int = 0,
        input_token_limit: int | None = None,
        model_callbacks: Sequence[BaseCallbackHandler] = (),
        gpt_mode: bool = False,
    ) -> None:
        """Inicializa o pós-processador com reparos estruturados limitados.

        Args:
            agent: Agente de pós-processamento compilado pelo catálogo Crew.
            model: LLM usada após a pesquisa.
            max_structured_output_repairs: Novas tentativas por chamada após
                resposta estruturada inválida, no mesmo padrão da etapa 2.
            input_token_limit: Máximo de tokens estimados nas mensagens de
                entrada. ``None`` desativa o limite.
            model_callbacks: Callbacks autorizados para prompts e respostas.
            gpt_mode: Inclui instruções, períodos e vínculos exclusivos do GPT.

        Raises:
            ValueError: Se o limite de reparos for negativo ou o limite de
                entrada não for positivo.
        """
        if max_structured_output_repairs < 0:
            raise ValueError("Número de reparos não pode ser negativo.")
        if input_token_limit is not None and input_token_limit <= 0:
            raise ValueError("Limite de tokens de entrada deve ser positivo.")
        self._model = model
        self._max_structured_output_repairs = max_structured_output_repairs
        self._input_token_limit = input_token_limit
        self._model_callbacks = tuple(model_callbacks)
        self._gpt_mode = gpt_mode
        self._prompt = PARTICIPANT_SYSTEM_PROMPT.format(
            description=(
                f"{POSTPROCESS_PROMPT}\n{GPT_POSTPROCESS_REQUIREMENTS}"
                if gpt_mode
                else f"{POSTPROCESS_PROMPT}\n{NON_GPT_POSTPROCESS_REQUIREMENTS}"
            ),
            specialist_ids="postprocess",
        )
        self._agent = agent

    async def process(
        self, stage3: Stage3Output
    ) -> tuple[PostprocessDraft, list[DroppedClaim]]:
        """Compõe em uma chamada, incluindo a projeção de instruções no GPT.

        Args:
            stage3: Execuções por pergunta, relatórios e evidências da etapa 3.

        Returns:
            Rascunho tipado do pós-processamento e uma lista vazia de drops.

        Raises:
            ValueError: Se a entrada estimada exceder o limite configurado.
            StructuredOutputValidationError: Se a tool call final for inválida.
            ValidationError: Se a resposta final não atender ao schema.
            RuntimeError: Se um laço terminar sem resultado.
        """
        draft = await _invoke_postprocess(
            self._agent,
            model=self._model,
            payload=_postprocess_payload(stage3, gpt_mode=self._gpt_mode),
            schema=PostprocessDraft,
            system_prompt=self._prompt,
            input_token_limit=self._input_token_limit,
            max_structured_output_repairs=self._max_structured_output_repairs,
            callbacks=self._model_callbacks,
        )
        return draft, []


def _postprocess_payload(
    stage3: Stage3Output, *, gpt_mode: bool, link_sources: bool = False
) -> dict[str, object]:
    """Projeta o contrato legado compartilhado com a primeira chamada GPT.

    Args:
        stage3: Pesquisa e pedido interpretado.
        gpt_mode: Inclui os vínculos, datas e o contexto por pesquisa do GPT.
        link_sources: Acrescenta as URLs por pesquisa para o novo carrier.

    Returns:
        Entrada serializável para o perfil selecionado.
    """
    payload: dict[str, object] = {
        "question_count": len(stage3.request.questions),
        "questions": [
            question.model_dump(
                mode="json",
                include={
                    "id",
                    "text",
                    "time_window",
                    "supports_fields",
                    "hypothesis_ids",
                },
            )
            if gpt_mode
            else {"id": question.id, "text": question.text}
            for question in stage3.request.questions
        ],
        "hypotheses": [
            {"id": hypothesis.id, "statement": hypothesis.statement}
            for hypothesis in stage3.request.hypotheses
        ],
        "output_contract": stage3.request.output_contract.model_dump(mode="json"),
        "sources": [
            {"title": item.title, "url": item.reference}
            for item in stage3.evidence
            if item.reference is not None
        ],
    }
    if gpt_mode:
        urls = research_source_urls(stage3) if link_sources else {}
        provided_context = {}
        for item in stage3.evidence:
            if item.provenance_ref != stage3.request.request_id:
                continue
            material = {
                "evidence_id": item.id,
                "reference": item.reference,
                "content": item.content,
                "metadata": item.metadata,
            }
            provided_context[_source_value_text({
                **material, "provenance_ref": item.provenance_ref,
            })] = _source_value_text(material)
        research_payloads: list[dict[str, object]] = [
            {
                "research_id": research.id,
                "question_ids": research.question_ids,
                "query": research.query,
                "research_context": [
                    provided_context.get(item, item) for item in research.research_context
                ],
                **({"source_urls": urls[research.id]} if link_sources else {}),
            }
            for research in stage3.researches
        ]
        payload.update(
            {
                "as_of": stage3.request.as_of.isoformat(),
                "task": stage3.request.task,
                "methods": [
                    {"id": method.id, "instruction": method.instruction}
                    for method in stage3.request.methods
                ],
                "context": stage3.request.context.model_dump(mode="json"),
                "contexto_setor": stage3.request.contexto_setor,
                "material_gaps": stage3.request.material_gaps,
                "materials": [
                    {
                        "reference": material.reference,
                        "description": material.description,
                        "metadata": material.metadata,
                    }
                    for material in stage3.request.materials
                ],
                "researches": research_payloads,
            }
        )
    else:
        payload["reports"] = [
            {
                "research_id": research.id,
                "question_ids": research.question_ids,
                "report": research.report,
            }
            for research in stage3.researches
        ]
    return payload


async def _invoke_postprocess[Carrier: BaseModel](
    agent: Agent,
    *,
    model: BaseChatModel,
    payload: object,
    schema: type[Carrier],
    system_prompt: str,
    input_token_limit: int | None,
    max_structured_output_repairs: int,
    callbacks: Sequence[BaseCallbackHandler],
) -> Carrier:
    """Aplica as regras de orçamento e invocação de um agente da Etapa 4.

    Args:
        agent: Especialista criado pelo catálogo.
        model: Modelo nativo usado pelo especialista.
        payload: Mensagem humana serializável.
        schema: Tipo da resposta estruturada.
        system_prompt: Mensagem de sistema efetivamente composta pelo catálogo.
        input_token_limit: Limite estimado por invocação, se configurado.
        max_structured_output_repairs: Orçamento de reparos do schema.
        callbacks: Observadores das tentativas de modelo.

    Returns:
        Carrier interpretado pelo agente.

    Raises:
        ValueError: Se a entrada exceder o orçamento.
    """
    if input_token_limit is not None:
        serialized = json.dumps(payload, ensure_ascii=False, default=str)
        estimated = model.get_num_tokens_from_messages(
            [SystemMessage(content=system_prompt), HumanMessage(content=serialized)]
        )
        if estimated > input_token_limit:
            raise ValueError(
                "Entrada da etapa 4 excede o limite configurado: "
                f"{estimated} > {input_token_limit} tokens."
            )
    config: RunnableConfig | None = (
        {"callbacks": list(callbacks)} if callbacks else None
    )
    return await invoke_structured(
        agent,
        model=model,
        payload=payload,
        schema=schema,
        max_structured_output_repairs=max_structured_output_repairs,
        config=config,
    )


class GPTReportPostprocessor:
    """Coordena os dois especialistas da Etapa 4.

    A redação só recebe afirmações, cobertura e vereditos validados.
    """

    def __init__(
        self,
        structuring_agent: Agent,
        editorial_agent: Agent,
        *,
        specialist_ids: str,
        model: BaseChatModel,
        max_structured_output_repairs: int,
        input_token_limit: int | None,
        model_callbacks: Sequence[BaseCallbackHandler],
        corrections: DictConfig,
        editorial_model: BaseChatModel | None = None,
    ) -> None:
        """Recebe os especialistas e a configuração compartilhada.

        Args:
            structuring_agent: Especialista que analisa as evidências.
            editorial_agent: Especialista que redige o relatório.
            specialist_ids: Lista de IDs usada pelo envelope do catálogo.
            model: Modelo nativo da estruturação e, por padrão, da redação.
            max_structured_output_repairs: Orçamento de reparos por chamada.
            input_token_limit: Limite de entrada por chamada, se configurado.
            model_callbacks: Observadores de cada tentativa de modelo.
            corrections: Textos de correção definidos no Hydra.
            editorial_model: Modelo da redação quando observado separadamente.

        Raises:
            ValueError: Se a configuração de reparo ou limite for inválida.
        """
        if max_structured_output_repairs < 0:
            raise ValueError("Número de reparos não pode ser negativo.")
        if input_token_limit is not None and input_token_limit <= 0:
            raise ValueError("Limite de tokens de entrada deve ser positivo.")
        self._structure = structuring_agent
        self._editorial = editorial_agent
        self._model = model
        self._editorial_model = (
            editorial_model if editorial_model is not None else model
        )
        self._repairs = max_structured_output_repairs
        self._limit = input_token_limit
        self._callbacks = tuple(model_callbacks)
        self._corrections = corrections
        self._structure_prompt = PARTICIPANT_SYSTEM_PROMPT.format(
            description=POSTPROCESS_STRUCTURING_PROMPT, specialist_ids=specialist_ids
        )
        self._editorial_prompt = PARTICIPANT_SYSTEM_PROMPT.format(
            description=POSTPROCESS_REDACTION_PROMPT, specialist_ids=specialist_ids
        )

    def _budgeted_structure(
        self,
        stage3: Stage3Output,
    ) -> tuple[Stage3Output, dict[str, object], list[Issue]]:
        """Project the existing evidence groups within the structuring budget.

        Args:
            stage3: Integral research, preserved for publication.

        Returns:
            Local projection, exact payload and trimming warnings.

        Raises:
            ValueError: If the minimum projection exceeds the budget.
        """
        projection = stage3
        payload = _postprocess_payload(projection, gpt_mode=True, link_sources=True)
        if self._limit is None:
            return projection, payload, []
        groups = [list(run.evidence_ids) for run in stage3.researches]
        removed: list[list[str]] = [[] for run in stage3.researches]
        evidence = {item.id: item for item in stage3.evidence}
        position = 0
        while (
            estimated := self._model.get_num_tokens_from_messages(
                [
                    SystemMessage(content=self._structure_prompt),
                    HumanMessage(
                        content=json.dumps(payload, ensure_ascii=False, default=str)
                    ),
                ]
            )
        ) > self._limit:
            if not any(len(group) > 1 for group in groups):
                raise ValueError(
                    "Entrada da etapa 4 excede o limite configurado: "
                    f"{estimated} > {self._limit} tokens (evidência mínima)."
                )
            while len(groups[position]) <= 1:
                position = (position + 1) % len(groups)
            removed[position].append(groups[position].pop())
            position = (position + 1) % len(groups)
            researches = []
            for run, ids, removed_ids in zip(
                stage3.researches, groups, removed, strict=True
            ):
                removed_urls = {evidence[eid].reference for eid in removed_ids}
                kept_urls = {evidence[eid].reference for eid in ids}
                context = []
                for item in run.research_context:
                    try:
                        parsed = json.loads(item)
                    except json.JSONDecodeError:
                        parsed = None
                    if isinstance(parsed, dict) and (
                        parsed.get("evidence_id") in removed_ids
                        or (
                            isinstance(parsed.get("url"), str)
                            and parsed["url"] in removed_urls - kept_urls
                        )
                    ):
                        continue
                    context.append(item)
                researches.append(
                    run.model_copy(
                        update={
                            "evidence_ids": ids.copy(),
                            "research_context": context,
                        }
                    )
                )
            retained = {eid for group in groups for eid in group}
            projection = stage3.model_copy(
                update={
                    "researches": researches,
                    "evidence": [
                        item for item in stage3.evidence if item.id in retained
                    ],
                }
            )
            payload = _postprocess_payload(projection, gpt_mode=True, link_sources=True)
        issues = [
            Issue(
                severity="warning",
                code="STAGE4_EVIDENCE_TRIMMED",
                path=f"researches[{run.id}]",
                message="Evidências retiradas pelo limite de tokens.",
                question_id=qid,
                evidence_ids=ids,
            )
            for run, ids in zip(stage3.researches, removed, strict=True)
            if ids
            for qid in run.question_ids
        ]
        return projection, payload, issues

    async def process(
        self, stage3: Stage3Output
    ) -> tuple[Stage4Response, list[DroppedClaim]]:
        """Estrutura a pesquisa e só envia os achados aprovados para redação.

        Args:
            stage3: Resultado da pesquisa com pedido e evidências vinculadas.

        Returns:
            Agregado corrigido das duas respostas e descartes registrados.

        Raises:
            ValueError: Se o orçamento ou as verificações mecânicas falharem.
        """
        projection, payload, issues = self._budgeted_structure(stage3)
        structure = await _invoke_postprocess(
            self._structure,
            model=self._model,
            payload=payload,
            schema=Stage4StructureDraft,
            system_prompt=self._structure_prompt,
            input_token_limit=None,
            max_structured_output_repairs=self._repairs,
            callbacks=self._callbacks,
        )
        structure, corrections, drops = correct_stage4_structure(
            projection,
            structure,
            self._corrections,
        )
        issues.extend(corrections)
        references = stage4_references(stage3, structure.claims)
        editorial_payload = {
            key: payload[key]
            for key in ("questions", "hypotheses", "output_contract", "as_of")
        }
        editorial_payload.update(
            {
                "claims": [
                    claim.model_dump(
                        mode="json", exclude={"source_urls", "research_ids"}
                    )
                    for claim in structure.claims
                ],
                "question_coverage": [
                    item.model_dump(mode="json") for item in structure.question_coverage
                ],
                "hypothesis_verdicts": [
                    item.model_dump(mode="json")
                    for item in structure.hypothesis_verdicts
                ],
            }
        )
        redaction = await _invoke_postprocess(
            self._editorial,
            model=self._editorial_model,
            payload=editorial_payload,
            schema=Stage4Redaction,
            system_prompt=self._editorial_prompt,
            input_token_limit=self._limit,
            max_structured_output_repairs=self._repairs,
            callbacks=self._callbacks,
        )
        redaction, editorial_issues = correct_stage4_redaction(
            stage3,
            structure.hypothesis_verdicts,
            redaction,
        )
        issues.extend(editorial_issues)
        return Stage4Response(
            claims=structure.claims,
            question_coverage=structure.question_coverage,
            hypothesis_verdicts=structure.hypothesis_verdicts,
            discards=structure.discards,
            render=structure.render,
            references=references,
            redaction=redaction,
            quality_issues=issues,
        ), drops


def close_stage3(
    stage2: Stage2Output,
    research_draft: dict[str, Any],
    *,
    synthetic: bool = False,
    recorder: ResearchStageRecorder | None = None,
) -> tuple[Stage3Output, list[Issue]]:
    """Fecha a pesquisa e apura os diagnósticos do contrato de Stage3.

    Args:
        stage2: Adaptação estruturada que precede a pesquisa.
        research_draft: Runs e evidências produzidos pela pesquisa.
        synthetic: Indica os casos de fixture aceitos pela validação.
        recorder: Fronteira opcional para gravar a pesquisa antes de validá-la.

    Returns:
        Stage3 fechado e diagnósticos mecânicos.
    """
    stage3 = finalize_stage3(stage2, research_draft)
    if recorder is not None:
        recorder.record_research_result(stage3)
    return stage3, check_stage2(stage2) + check_stage3(stage2, stage3, synthetic)


async def postprocess_stage4(
    stage3: Stage3Output,
    postprocessor: ResearchPostprocessor,
    stage3_issues: Sequence[Issue],
    *,
    recorder: ResearchStageRecorder | None = None,
    publish: Callable[[Stage3Output, Stage4Output], None] | None = None,
) -> tuple[
    Stage4Output, list[Issue], Literal["partial", "completed"], list[DroppedClaim]
]:
    """Pós-processa a pesquisa fechada e calcula a qualidade da cadeia.

    Args:
        stage3: Pesquisa já fechada pelo motor.
        postprocessor: Especialistas e modelos da etapa 4.
        stage3_issues: Diagnósticos da etapa 3, sem recalcular a validação.
        recorder: Fronteira opcional para rascunho e descartes.
        publish: Publicação opcional do resultado final da CLI.

    Returns:
        Stage4, diagnósticos da cadeia, estado de qualidade e descartes.

    Raises:
        ValueError: Se o resultado não puder ser composto.
    """
    issues = list(stage3_issues)
    draft, drops = await postprocessor.process(stage3)
    if isinstance(draft, Stage4Response):
        issues.extend(draft.quality_issues)
    issues.extend(
        Issue(
            severity="warning",
            code="CITATION_DROPPED"
            if drop.motivo == "citation_invalid"
            else "CLAIM_DROPPED",
            path=f"claims[{drop.claim_id}]",
            message=drop.detalhe,
            claim_id=drop.claim_id,
        )
        for drop in drops
    )
    if recorder is not None:
        recorder.record_postprocess_response(draft)
        recorder.record_stage4_drops(drops)
    stage4 = finalize_stage4(
        stage3, draft.model_dump(mode="json", exclude={"quality_issues"})
    )
    if publish is not None:
        publish(stage3, stage4)
    elif recorder is not None:
        recorder.record_structured_report(stage4, stage4.rendered_markdown)
    if isinstance(draft, PostprocessDraft):
        issues += check_stage4(stage3, stage4)
    degraded = bool(drops) or (
        bool(issues)
        if isinstance(draft, Stage4Response)
        else any(issue.severity == "error" for issue in issues)
    )
    return stage4, issues, "partial" if degraded else "completed", drops


class ResearcherPipeline:
    """Executa pesquisa, persistência intermediária e pós-processamento.

    Attributes:
        _researcher: Executor de pesquisa injetado.
        _postprocessor: Pós-processador estruturado injetado.
        _recorder: Persistência intermediária append-only.
        _publish_stage4: Publicação opcional da cadeia, antes dos eventos terminais.
        _default_report_type: Tipo padrão de relatório.
        _trace: Trace sanitizado da execução.
        _stage_delay_seconds: Espera entre pesquisa e pós-processamento.
        _program: Programa produtor do resultado.
    """

    def __init__(
        self,
        *,
        researcher: ResearchRunner,
        postprocessor: ResearchPostprocessor,
        recorder: ResearchStageRecorder,
        default_report_type: str,
        trace: JsonlTrace,
        artifact_filenames: DictConfig | None = None,
        stage_delay_seconds: float = 0.0,
        publish_stage4: Callable[[Stage3Output, Stage4Output], None] | None = None,
        program: Literal["eval_gpt_researcher", "eval_custom_agents"] = (
            "eval_gpt_researcher"
        ),
    ) -> None:
        """Inicializa dependências explícitas da execução.

        Args:
            researcher: Executor real ou fake manual injetado.
            postprocessor: Pós-processador estruturado.
            recorder: Persistência append-only por estágio.
            default_report_type: Tipo padrão de relatório.
            trace: Trace sanitizado da execução.
            artifact_filenames: Nomes de artefatos compostos pelo Hydra.
            stage_delay_seconds: Espera entre as etapas 3 e 4.
            publish_stage4: Publicação opcional com o predecessor e resultado final.
            program: Programa produtor do resultado da pipeline.
        """
        self._researcher = researcher
        self._postprocessor = postprocessor
        self._recorder = recorder
        self._default_report_type = default_report_type
        self._trace = trace
        self._artifact_filenames = artifact_filenames
        self._stage_delay_seconds = stage_delay_seconds
        self._publish_stage4 = publish_stage4
        self._program = program

    async def run(
        self,
        stage2: Stage2Output,
        *,
        report_type: str | None = None,
        synthetic: bool = False,
    ) -> ResearcherPipelineResult:
        """Executa uma etapa de pesquisa e um pós-processamento.

        Args:
            stage2: Adaptação já persistida pelo entrypoint.
            report_type: Sobrescrita opcional do tipo de relatório.
            synthetic: Marca execução sintética com URLs de fixture.

        Returns:
            Cadeia fechada das etapas 3 e 4.

        Raises:
            ValueError: Se pesquisa, evidências ou relatório forem inválidos.
        """
        result = await self._run(stage2, report_type=report_type, synthetic=synthetic)
        assert isinstance(result, ResearcherPipelineResult)
        return result

    async def _run(
        self,
        stage2: Stage2Output,
        *,
        report_type: str | None = None,
        synthetic: bool = False,
        research_complete: (
            Callable[[Stage3Output, Sequence[Issue]], bool] | None
        ) = None,
    ) -> ResearcherPipelineResult | Stage3Output:
        """Execute a mesma cadeia, parando se o consumidor pedir após a pesquisa.

        Args:
            stage2: Adaptação estruturada.
            report_type: Sobrescrita do modo de relatório.
            synthetic: Indicador de execução sintética.
            research_complete: Ponto opcional de parada que recebe a pesquisa
                persistida e seus diagnósticos.

        Returns:
            Pesquisa isolada se houve parada, ou cadeia completa.

        Raises:
            ValueError: Se pesquisa, relatório ou publicação violarem o contrato.
        """
        started_at = perf_counter()
        mode = report_type or self._default_report_type
        stage = "research"
        stage_started = perf_counter()
        terminal_emitted = False
        self._trace.emit(
            "research_started",
            stage=stage,
            stage_number=3,
            request_id=stage2.request_id,
            input_ref=f"request:{stage2.request_id}",
            input_size=payload_manifest(stage2.model_dump(mode="json")),
            provider=type(self._researcher).__name__,
        )
        try:
            research_draft = await self._researcher.research(
                stage2,
                report_type=mode,
            )
            stage3, issues = close_stage3(
                stage2, research_draft, synthetic=synthetic, recorder=self._recorder,
            )
            research_payload = {
                "researches": [
                    {
                        "research_id": research.id,
                        "question_ids": research.question_ids,
                        **(
                            {"report": research.report}
                            if research.report is not None
                            else {"research_context": research.research_context}
                        ),
                        "evidence_ids": research.evidence_ids,
                    }
                    for research in stage3.researches
                ],
                "evidence": [
                    item.model_dump(mode="json") for item in stage3.evidence
                ],
            }
            self._trace.emit(
                "research_completed",
                search_calls=stage3.search_calls,
                stage=stage,
                stage_number=3,
                request_id=stage2.request_id,
                duration_ms=(perf_counter() - stage_started) * 1000,
                output_ref=(
                    self._artifact_filenames.raw_report
                    if self._artifact_filenames is not None
                    else "research_response"
                ),
                output_size=payload_manifest(research_payload),
                validation_status="valid",
                validation_issues=[issue.model_dump(mode="json") for issue in issues],
            )
            terminal_emitted = True
            if research_complete is not None and research_complete(stage3, issues):
                return stage3
            if self._stage_delay_seconds > 0:
                LOGGER.info(
                    "Stage delay started: from_stage=3 to_stage=4 "
                    "delay_seconds=%s",
                    self._stage_delay_seconds,
                )
                await asyncio.sleep(self._stage_delay_seconds)
                LOGGER.info(
                    "Stage delay completed: from_stage=3 to_stage=4 "
                    "delay_seconds=%s",
                    self._stage_delay_seconds,
                )
            stage = "postprocess"
            stage_started = perf_counter()
            terminal_emitted = False
            self._trace.emit(
                "postprocess_started",
                stage=stage,
                stage_number=4,
                request_id=stage2.request_id,
                input_ref=(
                    [
                        self._artifact_filenames.raw_report,
                        self._artifact_filenames.sources,
                    ]
                    if self._artifact_filenames is not None
                    else ["research_response"]
                ),
                input_size=payload_manifest(research_payload),
            )
            stage4, issues, quality_status, _drops = await postprocess_stage4(
                stage3, self._postprocessor, issues,
                recorder=self._recorder, publish=self._publish_stage4,
            )
            validation_issues = [
                f"{issue.code} ({issue.path}): {issue.message}" for issue in issues
            ]
            self._trace.emit(
                "postprocess_completed",
                issue_count=len(issues),
                stage=stage,
                stage_number=4,
                request_id=stage2.request_id,
                duration_ms=(perf_counter() - stage_started) * 1000,
                output_ref=(
                    self._artifact_filenames.structured_report
                    if self._artifact_filenames is not None
                    else "postprocess_response"
                ),
                output_size=payload_manifest(stage4.model_dump(mode="json")),
                validation_status=quality_status,
                validation_issues=validation_issues,
            )
            terminal_emitted = True
            result = ResearcherPipelineResult(
                program=self._program,
                mode=mode,
                stage3=stage3,
                stage4=stage4,
                search_calls=stage3.search_calls,
                quality_status=quality_status,
                validation_issues=validation_issues,
                duration_seconds=perf_counter() - started_at,
            )
            self._trace.emit(
                "pipeline_completed",
                quality_status=result.quality_status,
                issue_count=len(issues),
                stage="pipeline",
                request_id=stage2.request_id,
                duration_ms=(perf_counter() - started_at) * 1000,
                validation_status=result.quality_status,
                validation_issues=validation_issues,
            )
            return result
        except (Exception, asyncio.CancelledError) as error:
            if not terminal_emitted:
                self._trace.emit(
                    f"{stage}_failed",
                    stage=stage,
                    stage_number=3 if stage == "research" else 4,
                    request_id=stage2.request_id,
                    duration_ms=(perf_counter() - stage_started) * 1000,
                    exception_type=type(error).__name__,
                    error_stage=stage,
                    validation_status="failed",
                )
            self._trace.emit(
                "pipeline_failed",
                error_type=type(error).__name__,
                exception_type=type(error).__name__,
                stage="pipeline",
                error_stage=stage,
                request_id=stage2.request_id,
                duration_ms=(perf_counter() - started_at) * 1000,
            )
            raise
