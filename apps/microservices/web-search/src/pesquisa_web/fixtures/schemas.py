"""Contratos padronizados do pipeline de pesquisa (etapas 1-4).

Princípios:
1. extra="forbid" em todos os modelos: campo não previsto = erro de validação.
2. Genérico: nada aqui conhece um caso, uma lente ou um formato de texto.
   Blocos de saída, janelas, hipóteses e política de fonte são PARÂMETROS
   interpretados do input por LLM, e todos podem faltar.
3. A interpretação do conteúdo textual é feita por LLM, nunca por parse
   determinístico.
4. Não guarde o que código calcula (contagem de palavras, claims por pergunta).
5. IDs são rótulos opacos: vêm do input (perguntas, hipóteses) ou do pipeline
   (fontes, execuções, claims). Nenhum ID carrega significado.
"""

from __future__ import annotations

import warnings
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    model_validator,
)


def _nonblank(value: str) -> str:
    if not value.strip():
        raise ValueError("não pode ser vazio nem conter só espaços")
    return value


NonBlankStr = Annotated[str, AfterValidator(_nonblank)]
SectorContext = Annotated[NonBlankStr, Field(max_length=300)]
RESEARCH_QUERY_MAX_LENGTH = 360


class Strict(BaseModel):
    """Modelo com campos fechados e imutáveis."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    @model_validator(mode="before")
    @classmethod
    def _legacy_identity(cls, value: object) -> object:
        """Aceita exclusivamente os campos de identidade dos artefatos antigos.

        Args:
            value: Dados recebidos para validação.

        Returns:
            Dados sem o campo legado no envelope correspondente.
        """
        if not isinstance(value, dict):
            return value
        if cls in (Stage3Output, Stage4Output):
            field = "input_sha256"
        elif cls is FileRef:
            field = "sha256"
        else:
            return value
        if field not in value:
            return value
        warnings.warn(
            f"{cls.__name__}: campo legado {field} ignorado.",
            UserWarning,
            stacklevel=2,
        )
        return {key: item for key, item in value.items() if key != field}


# ───────────────────────── Etapa 1: validação ─────────────────────────


class AvaliacaoValidacao(Strict):
    """Avaliação semântica produzida integralmente pelo LLM."""

    estado: Literal[
        "SATISFEITO",
        "NAO_SATISFEITO",
        "NAO_APLICAVEL",
        "INCERTO",
    ]
    justificativa: NonBlankStr


class AchadoValidacao(Strict):
    """Achado diagnóstico opcional informado pelo próprio LLM."""

    resumo: NonBlankStr
    evidencia: str | None = None
    localizacao: str | None = None


class DecisaoValidacao(Strict):
    """Decisão estruturada e explícita do LLM sobre a entrada completa."""

    veredito: Literal["APROVAR", "REJEITAR"]
    contexto: AvaliacaoValidacao
    perguntas: AvaliacaoValidacao
    hipoteses: AvaliacaoValidacao
    materiais_externos: AvaliacaoValidacao
    consistencia_e_suficiencia: AvaliacaoValidacao
    incertezas: list[str] = Field(default_factory=list)
    achados: list[AchadoValidacao] = Field(default_factory=list)
    diagnostico: NonBlankStr


# ───────────────────────── Etapa 2: pré-processamento ─────────────────────────


class OutputContract(Strict):
    """Contrato de saída do caso, com orientação editorial opcional."""

    fields: list[str] = Field(default_factory=list)  # blocos exigidos, em ordem
    max_words: int | None = Field(default=None, gt=0)


class Context(Strict):
    """Contexto sem diretivas de budget, origem das instructions."""

    name: str | None = None
    phase: str | None = None
    text: NonBlankStr
    brief: str | None = None  # recorte literal, se a spec extrair


class Method(Strict):
    """Método declarado no input, com instrução literal."""

    id: NonBlankStr
    instruction: NonBlankStr


class ProvidedMaterial(Strict):
    """Material fornecido pela solicitação, sem classificação semântica fixa."""

    reference: NonBlankStr | None = None
    content: NonBlankStr
    description: str | None = None
    metadata: dict[str, JsonValue] = Field(default_factory=dict)


class TimeWindow(Strict):
    """Janela temporal normalizada, nunca terminando depois de as_of."""

    start: date
    end: date
    original: NonBlankStr


class Question(Strict):
    """Pergunta do caso com seus parâmetros, na forma usada pela query."""

    id: NonBlankStr
    raw_text: NonBlankStr  # valor original, integral
    text: NonBlankStr  # recorte literal da pergunta (= raw_text se a spec não recortar)
    research_query: NonBlankStr | None = Field(
        default=None,
        max_length=RESEARCH_QUERY_MAX_LENGTH,
    )  # None mantém leitura de artefatos históricos
    time_window: TimeWindow | None = None
    source_types: list[str] = Field(default_factory=list)  # vazio = qualquer fonte
    supports_fields: list[str] = Field(default_factory=list)
    hypothesis_ids: list[str] = Field(default_factory=list)
    already_covered: str | None = None


class Hypothesis(Strict):
    """Hipótese declarada no input; enunciado opcional."""

    id: NonBlankStr
    statement: str | None = None  # None = não veio no input


class Stage2Output(Strict):
    """Resultado da adaptação: o que alimenta a montagem da query."""

    request_id: NonBlankStr
    as_of: date
    adapter_id: NonBlankStr  # adaptador LLM que produziu este arquivo
    original_input: JsonValue
    context: Context
    contexto_setor: SectorContext | None = None
    output_contract: OutputContract
    methods: list[Method] = Field(default_factory=list)
    materials: list[ProvidedMaterial] = Field(default_factory=list)
    material_gaps: list[str] = Field(default_factory=list)
    task: str | None = None
    source_urls: list[str] = Field(default_factory=list)
    complement_source_urls: bool = False
    source_domains: list[str] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    source_domains_mode: Literal["restrict", "prefer"] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    questions: list[Question] = Field(min_length=1)
    hypotheses: list[Hypothesis] = Field(default_factory=list)
    quality_issues: list[Issue] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )

    @model_validator(mode="after")
    def _validate_source_domains_mode(self) -> Self:
        """Exige modo exatamente quando há domínios.

        Returns:
            A saída validada.

        Raises:
            ValueError: Se a lista e o modo estiverem inconsistentes.
        """
        if bool(self.source_domains) != (self.source_domains_mode is not None):
            raise ValueError("source_domains_mode exige source_domains e vice-versa.")
        return self


def _json_text_values(value: JsonValue) -> list[str]:
    """Coleta recursivamente os valores textuais de qualquer raiz JSON.

    Args:
        value: Valor JSON opaco recebido pela etapa 2.

    Returns:
        Valores textuais na ordem em que aparecem na estrutura.
    """
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [text for item in value for text in _json_text_values(item)]
    if isinstance(value, dict):
        return [text for item in value.values() for text in _json_text_values(item)]
    return []


# ───────────────────────── Etapa 3: pesquisa ─────────────────────────


class ResearchConfig(Strict):
    """Configuração efetivamente usada pelo mecanismo de pesquisa."""

    engine: NonBlankStr
    params: dict[str, str | int | float | bool | list[str] | None]


class ResearchRun(Strict):
    """Uma execução observada do mecanismo de pesquisa."""

    id: NonBlankStr
    question_ids: list[str] = Field(min_length=1)
    query: NonBlankStr  # exatamente o que foi enviado ao motor
    instructions: NonBlankStr  # exatamente o que foi enviado ao motor
    config: ResearchConfig
    report: NonBlankStr | None = None  # relatório integral de agentes customizados
    research_context: list[NonBlankStr] = Field(default_factory=list)
    evidence_ids: list[str]
    search_calls: int = Field(ge=0)  # uso observado; não é orçamento
    quality_issues: list[Issue] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )


class EvidenceItem(Strict):
    """Evidência citável sem ontologia fechada de origem ou tipo."""

    id: NonBlankStr
    title: NonBlankStr
    reference: NonBlankStr | None = None
    content: NonBlankStr
    provenance_ref: NonBlankStr
    metadata: dict[str, JsonValue] = Field(default_factory=dict)


class Stage3Output(Strict):
    """Resultado integral das pesquisas, preservando a ordem das perguntas."""

    request: Stage2Output  # autoridade para as etapas seguintes
    researches: list[ResearchRun] = Field(min_length=1)
    evidence: list[EvidenceItem] = Field(min_length=1)

    @property
    def combined_report(self) -> str:
        """Combina relatórios ou contextos sem alterar o texto de cada execução."""
        contents = [
            run.report
            if run.report is not None
            else "\n\n".join(run.research_context)
            for run in self.researches
        ]
        if len(self.researches) == 1:
            return contents[0]
        return "\n\n".join(
            f"## {run.question_ids[0]}\n\n{content}"
            for run, content in zip(self.researches, contents, strict=True)
        )

    @property
    def search_calls(self) -> int:
        """Soma as chamadas reais observadas em todas as execuções."""
        return sum(run.search_calls for run in self.researches)


# ───────────────────────── Etapa 4: pós-processamento ─────────────────────────

# fact       — afirmado por um relatório de pesquisa; exige research_id
# inference  — conclusão a partir de outras claims; exige based_on e rationale
# premise    — suposição de base; exige based_on, research_id ou rationale
ClaimKind = Literal["fact", "inference", "premise"]


class Reference(Strict):
    """Entrada bibliográfica opcional do relatório final."""

    title: NonBlankStr
    url: NonBlankStr


class _ClaimFields(Strict):
    """Campos e regras comuns às afirmações da Etapa 4.

    Attributes:
        id: Identificador único da afirmação.
        field: Campo do contrato de saída, se houver.
        kind: Fato, inferência ou premissa.
        text: Enunciado da afirmação.
        question_ids: Perguntas relacionadas.
        research_ids: Relatórios de pesquisa que fundamentam a afirmação.
        based_on: Outras afirmações usadas como base.
        rationale: Justificativa quando aplicável.
    """

    id: NonBlankStr
    field: str | None = None  # bloco do contrato; None se o contrato não tem blocos
    kind: ClaimKind
    text: NonBlankStr
    question_ids: list[str] = Field(
        default_factory=list
    )  # vazio = achado fora das perguntas
    research_ids: list[str] = Field(default_factory=list)
    based_on: list[str] = Field(default_factory=list)
    rationale: str | None = None


class Claim(_ClaimFields):
    """Afirmação do formato legado.

    Attributes:
        event_date: Data completa do evento, quando disponível.
    """

    event_date: date | None = None

    @model_validator(mode="after")
    def _por_tipo(self) -> Self:
        """Confere os vínculos exigidos pelo tipo da afirmação.

        Returns:
            A afirmação validada.

        Raises:
            ValueError: Se a base obrigatória faltar ou apontar para si mesma.
        """
        if self.kind == "fact" and not self.research_ids:
            raise ValueError(f"{self.id}: fact exige research_id")
        if self.kind == "inference" and not (self.based_on and self.rationale):
            raise ValueError(f"{self.id}: inference exige based_on e rationale")
        if self.kind == "premise" and not (
            self.based_on or self.research_ids or self.rationale
        ):
            raise ValueError(
                f"{self.id}: premise exige based_on, research_id ou rationale"
            )
        if self.id in self.based_on:
            raise ValueError(f"{self.id}: based_on aponta para si mesma")
        return self


class StructuredClaim(_ClaimFields):
    """Afirmação GPT enriquecida com fontes e escopo.

    Attributes:
        source_urls: URLs das evidências das pesquisas vinculadas.
        evidence_grade: Grau em que a evidência responde à pergunta.
        scope_note: Diferença relevante entre evidência e recorte da pergunta.
        event_date: Data completa, mês, ano, ``unknown`` ou ausência aplicável.
    """

    source_urls: list[NonBlankStr]
    evidence_grade: Literal["direct", "indirect", "context"]
    scope_note: NonBlankStr | None
    event_date: Annotated[
        str, Field(pattern=r"^(?:[0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?|unknown)$")
    ] | None


class QuestionCoverage(Strict):
    """Status de resposta de uma pergunta."""

    question_id: NonBlankStr
    status: Literal["answered", "partial", "not_found"]
    gap: str | None = None

class HypothesisVerdict(Strict):
    """Veredito de uma hipótese, ligado a claims."""

    hypothesis_id: NonBlankStr
    verdict: Literal["supports", "refutes", "inconclusive", "undefined"]
    claim_ids: list[str] = Field(default_factory=list)
    rationale: NonBlankStr


# Motivos genéricos, ligados a parâmetros que qualquer Question pode ter.
DiscardReason = Literal[
    "already_covered",  # Question.already_covered
    "outside_window",  # Question.time_window
    "outside_source_policy",  # Question.source_types
    "unsupported",  # sem base verificável
    "out_of_scope",  # não serve à tarefa
]


class Discard(Strict):
    """Evidência não usada, com motivo."""

    evidence_id: NonBlankStr
    excerpt: NonBlankStr
    reason: DiscardReason


class DroppedClaim(Strict):
    """Citação ou claim descartada pela degradação da etapa 4.

    Registrada em ``stage-4-drops.json`` fora de ``PostprocessDraft``;
    arquivo ausente significa zero descartes.
    """

    claim_id: NonBlankStr
    motivo: Literal[
        "citation_invalid", "claim_citationless", "DUPLICATE_CLAIM",
        "CLAIM_FIELD_UNKNOWN", "UNKNOWN_QUESTION", "UNKNOWN_RESEARCH",
        "UNKNOWN_CLAIM_REF", "CLAIM_SOURCE_URL", "BASED_ON_CYCLE",
        "CLAIM_TYPE_BASIS",
    ]
    detalhe: NonBlankStr
    original_claim: StructuredClaim | Claim | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class RenderOptions(Strict):
    """Parâmetros do renderizador.

    Ficam no output para a renderização ser reproduzível pelo validador.
    """

    heading_level: int = Field(default=3, ge=1, le=6)
    labels: dict[str, str] = Field(default_factory=dict)  # sobrescreve rótulos padrão


class Stage4StructureDraft(Strict):
    """Resposta da estruturação GPT, sem bibliografia ou texto editorial.

    Attributes:
        claims: Afirmações ligadas às evidências e perguntas.
        question_coverage: Cobertura na ordem das perguntas.
        hypothesis_verdicts: Vereditos na ordem das hipóteses.
        discards: Lista obrigatoriamente vazia na estruturação GPT.
        render: Opções para montagem do Markdown.
    """

    claims: list[StructuredClaim]
    question_coverage: list[QuestionCoverage]
    hypothesis_verdicts: list[HypothesisVerdict]
    discards: list[Discard] = Field(max_length=0)
    render: RenderOptions


class RedactedSection(Strict):
    """Seção editorial de um campo do relatório GPT.

    Attributes:
        field: Campo do contrato, ou nulo para o corpo sem campos.
        text: Prosa aprovada para a seção.
    """

    field: str | None
    text: NonBlankStr


class RedactedHypothesis(Strict):
    """Apresentação editorial do veredito de uma hipótese.

    Attributes:
        hypothesis_id: Chave que liga a apresentação ao veredito.
        label: Rótulo em português correspondente ao veredito.
        justification: Prosa que explica o veredito sem alterá-lo.
    """

    hypothesis_id: NonBlankStr
    label: Literal["sustentada", "não sustentada", "inconclusiva", "sem enunciado"]
    justification: NonBlankStr


class Stage4Redaction(Strict):
    """Resposta editorial GPT, sem novos dados estruturados de pesquisa.

    Attributes:
        sections: Prosa ordenada conforme os campos do contrato.
        hypotheses: Apresentações na ordem das hipóteses do pedido.
    """

    sections: list[RedactedSection]
    hypotheses: list[RedactedHypothesis]


class Stage4Response(Stage4StructureDraft):
    """Agregado persistido antes da montagem do relatório GPT.

    Attributes:
        references: Bibliografia calculada a partir da pesquisa.
        redaction: Resposta editorial aprovada.
    """

    references: list[Reference]
    redaction: Stage4Redaction
    quality_issues: list[Issue] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )


class Stage4Output(Strict):
    """Resultado do pós-processamento e Markdown final.

    Attributes:
        claims: Afirmações do formato legado ou da estruturação GPT.
        question_coverage: Cobertura na ordem das perguntas.
        hypothesis_verdicts: Vereditos na ordem das hipóteses.
        discards: Evidências descartadas; vazia no fluxo GPT.
        references: Bibliografia apresentada ao final do relatório.
        render: Opções para a reprodução do Markdown.
        rendered_markdown: Relatório final renderizado.
        redaction: Prosa aceita no fluxo GPT, ausente no formato legado.
    """

    claims: list[Claim] | list[StructuredClaim]
    question_coverage: list[QuestionCoverage]  # mesma ordem das perguntas
    hypothesis_verdicts: list[HypothesisVerdict] = Field(default_factory=list)
    discards: list[Discard] = Field(default_factory=list)
    references: list[Reference] = Field(default_factory=list)
    render: RenderOptions = Field(default_factory=RenderOptions)
    # Saída final: gerada por render.py a partir dos campos acima, nunca escrita
    # à mão. O validador re-renderiza e exige igualdade byte a byte.
    rendered_markdown: NonBlankStr
    redaction: Stage4Redaction | None = Field(
        default=None, exclude_if=lambda value: value is None
    )

# ───────────────────────── Metadados e validação ─────────────────────────


class FileRef(Strict):
    """Referência a um arquivo: caminho e tamanho informativo."""

    path: NonBlankStr
    size_bytes: int = Field(ge=0)


StageNumber = Literal[1, 2, 3, 4]
StageName = Literal["validation", "preprocess", "research", "postprocess"]
Origin = Literal["example", "live"]

NAMES: dict[StageNumber, StageName] = {
    1: "validation",
    2: "preprocess",
    3: "research",
    4: "postprocess",
}


class StageMetadata(Strict):
    """Escrito por quem EXECUTA o estágio. O validador nunca escreve aqui.

    Attributes:
        run_id: Identificador da execução, igual nas etapas executadas.
        stage: Número da etapa (1, 2, 3 ou 4).
        stage_name: Nome canônico do estágio, par fixo com stage.
        origin: Origem dos dados, example ou live.
        inputs: FileRef do input externo nas etapas 1 e 2; nas demais, do
            predecessor imediato.
        output: FileRef do output do estágio.
        started_at: Início opcional da execução.
        finished_at: Fim opcional da execução.
    """

    run_id: NonBlankStr
    stage: StageNumber
    stage_name: StageName
    origin: Origin
    inputs: list[FileRef] = Field(min_length=1, max_length=1)
    output: FileRef
    started_at: datetime | None = None
    finished_at: datetime | None = None

    @model_validator(mode="after")
    def _stage_pair(self) -> Self:
        if self.stage_name != NAMES[self.stage]:
            raise ValueError(
                f"estágio {self.stage} exige stage_name {NAMES[self.stage]!r}"
            )
        return self


class Issue(Strict):
    """Diagnóstico localizável produzido pelo validador."""

    severity: Literal["error", "warning"]
    code: NonBlankStr
    path: NonBlankStr
    message: NonBlankStr
    claim_id: str | None = Field(default=None, exclude_if=lambda value: value is None)
    question_id: str | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    hypothesis_id: str | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    url: str | None = Field(default=None, exclude_if=lambda value: value is None)
    evidence_ids: list[str] | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class StageValidation(Strict):
    """Resultado da validação de um estágio."""

    stage: StageNumber
    output: FileRef | None
    status: Literal["passed", "passed_with_warnings", "failed", "skipped"]
    issues: list[Issue] = Field(default_factory=list)


class ValidationReport(Strict):
    """Consolidação da checagem das etapas executadas, na ordem."""

    run_id: NonBlankStr
    validated_at: datetime
    stages: list[StageValidation]

    @model_validator(mode="after")
    def _all_stages(self) -> Self:
        stage_numbers = [s.stage for s in self.stages]
        if stage_numbers not in ([1, 2, 3, 4], [2, 3, 4]):
            raise ValueError(
                "stages deve ser exatamente 1-4 ou 2-4, nessa ordem"
            )
        return self
