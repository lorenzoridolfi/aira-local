"""Relatório de uso da LLM de uma pesquisa (entrevista), em Markdown (PRP-04..06).

Mesmo template e mesmos helpers do relatório do grupo (`llm_usage_report_common`):
cabeçalho, objetivo e roteiro, resumo pelas etapas da jornada da pesquisa, por tipo
de chamada, por persona entrevistada, índice com âncoras, linha do tempo com prompt
e resposta abertos e "Como ler". `for_client=True` (exportação HTTP): sem modelo e
com o erro reduzido à classe. Sem I/O.

Jornada:

| Etapa | Operação |
| --- | --- |
| 1. Objetivo e público | sem LLM (setup) |
| 2. Questionário | `quali_questionnaire` |
| 3. Entrevista com cada persona | `quali_interview_persona` |
| 4. Síntese por bloco | `quali_synthesis_block` |
| 5. Síntese por pergunta | `quali_synthesis_question` |
| 6. Síntese geral | `quali_synthesis_overall` |
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime

from personas_sinteticas_quali.application.llm_usage_context import (
    OP_QUALI_INTERVIEW_PERSONA,
    OP_QUALI_QUESTIONNAIRE,
    OP_QUALI_SYNTHESIS_BLOCK,
    OP_QUALI_SYNTHESIS_OVERALL,
    OP_QUALI_SYNTHESIS_QUESTION,
)
from personas_sinteticas_quali.application.llm_usage_report_common import (
    COMO_LER_HORARIOS,
    COMO_LER_INDICE,
    COMO_LER_ORIGEM,
    COMO_LER_TENTATIVAS,
    OPERATION_HEADER,
    PERSONA_HEADER,
    SUMMARY_HEADER,
    ReportCall,
    Totals,
    como_ler_status,
    como_ler_tempo,
    fmt_criado_em,
    fmt_local,
    index_section,
    no_llm_row,
    operation_rows,
    ordered,
    period_of,
    persona_rows,
    quote,
    requester,
    summary_sentence,
    timeline,
    totals_row,
)

STAGE_SETUP = "1. Objetivo e público"
STAGE_QUESTIONNAIRE = "2. Questionário"
STAGE_INTERVIEW = "3. Entrevista com cada persona"
STAGE_SYNTH_BLOCK = "4. Síntese por bloco"
STAGE_SYNTH_QUESTION = "5. Síntese por pergunta"
STAGE_SYNTH_OVERALL = "6. Síntese geral"
#: Chamada `quali_*` fora do catálogo (não deveria existir; não some do relatório).
STAGE_OTHER = "Outras chamadas"

_STAGE_BY_OPERATION = {
    OP_QUALI_QUESTIONNAIRE: STAGE_QUESTIONNAIRE,
    OP_QUALI_INTERVIEW_PERSONA: STAGE_INTERVIEW,
    OP_QUALI_SYNTHESIS_BLOCK: STAGE_SYNTH_BLOCK,
    OP_QUALI_SYNTHESIS_QUESTION: STAGE_SYNTH_QUESTION,
    OP_QUALI_SYNTHESIS_OVERALL: STAGE_SYNTH_OVERALL,
}
_STAGES_WITH_LLM = (
    STAGE_QUESTIONNAIRE,
    STAGE_INTERVIEW,
    STAGE_SYNTH_BLOCK,
    STAGE_SYNTH_QUESTION,
    STAGE_SYNTH_OVERALL,
)
_STAGE_SHORT = {
    STAGE_QUESTIONNAIRE: "Questionário",
    STAGE_INTERVIEW: "Entrevista",
    STAGE_SYNTH_BLOCK: "Síntese por bloco",
    STAGE_SYNTH_QUESTION: "Síntese por pergunta",
    STAGE_SYNTH_OVERALL: "Síntese geral",
    STAGE_OTHER: "Outras",
}


# ── Dados ───────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class ReportBloco:
    """Um bloco do roteiro: título e perguntas, na ordem."""

    titulo: str
    perguntas: Sequence[str]


@dataclass(frozen=True)
class ReportPesquisa:
    """A pesquisa (`personas.entrevistas`) do relatório."""

    entrevista_id: str
    tenant_id: str
    nome: str
    objetivo: str | None = None
    criado_em: str | None = None
    user_id: str | None = None
    grupo_id: str | None = None
    grupo_label: str | None = None
    lote_id: str | None = None
    roteiro: Sequence[ReportBloco] = ()


@dataclass(frozen=True)
class ReportPesquisaData:
    """Tudo o que o relatório de uma pesquisa precisa (lido de uma vez pelo leitor SQL)."""

    pesquisa: ReportPesquisa
    calls: Sequence[ReportCall]
    persona_names: Mapping[str, str] = field(default_factory=dict)


# ── Específicos da pesquisa ─────────────────────────────────────────────────────────────


def stage_of(operation: str) -> str:
    return _STAGE_BY_OPERATION.get(operation, STAGE_OTHER)


def _stage_short(call: ReportCall) -> str:
    return _STAGE_SHORT[stage_of(call.operation)]


def persona_label(persona_id: str, names: Mapping[str, str]) -> str:
    nome = names.get(persona_id)
    return nome if nome else f"persona removida (`{persona_id[:8]}`)"


def _summary_rows(calls: Sequence[ReportCall]) -> tuple[list[str], Totals]:
    per_stage: dict[str, Totals] = {s: Totals() for s in (*_STAGES_WITH_LLM, STAGE_OTHER)}
    total = Totals()
    for call in calls:
        per_stage[stage_of(call.operation)].add(call)
        total.add(call)
    rows = [no_llm_row(STAGE_SETUP)]
    for stage in _STAGES_WITH_LLM:
        if per_stage[stage].calls:
            rows.append(totals_row(stage, per_stage[stage]))
        else:
            rows.append(no_llm_row(stage, "não registrada"))
    if per_stage[STAGE_OTHER].calls:
        rows.append(totals_row(STAGE_OTHER, per_stage[STAGE_OTHER]))
    rows.append(totals_row("Total", total, bold=True))
    return rows, total


def _grupo_text(pesquisa: ReportPesquisa) -> str:
    if not pesquisa.grupo_id:
        return "grupo não registrado"
    if pesquisa.grupo_label:
        return f"grupo «{pesquisa.grupo_label}» (`{pesquisa.grupo_id}`)"
    return f"grupo `{pesquisa.grupo_id}`"


def _roteiro_lines(roteiro: Sequence[ReportBloco]) -> list[str]:
    lines: list[str] = []
    numero = 0
    for bloco in roteiro:
        lines += [f"**{bloco.titulo or 'Bloco sem título'}**", ""]
        for pergunta in bloco.perguntas:
            numero += 1
            lines.append(f"{numero}. {' '.join(pergunta.split())}")
        lines.append("")
    return lines[:-1] if lines else lines


def render_pesquisa_report(
    pesquisa: ReportPesquisa,
    calls: Sequence[ReportCall],
    generated_at: datetime,
    *,
    persona_names: Mapping[str, str] | None = None,
    for_client: bool = False,
) -> str:
    """O relatório Markdown da pesquisa, no mesmo template do relatório do grupo.

    `for_client` (exportação HTTP): sem coluna nem campo "Modelo" e chamada com erro
    mostra só a classe da exceção. O script do operador mantém tudo.
    """
    names = persona_names or {}

    def label(persona_id: str) -> str:
        return persona_label(persona_id, names)

    journey = ordered(calls)
    summary_rows, total = _summary_rows(journey)
    entrevistados = persona_rows(journey, label)
    lote = f" · lote `{pesquisa.lote_id}`" if pesquisa.lote_id else ""

    lines = [
        f"# Relatório de uso da LLM — pesquisa «{pesquisa.nome or pesquisa.entrevista_id[:8]}»",
        "",
        f"> Cliente `{pesquisa.tenant_id}` · pedido por "
        f"**{requester(journey, pesquisa.user_id)}** · {_grupo_text(pesquisa)}{lote} · "
        f"pesquisa criada em {fmt_criado_em(pesquisa.criado_em)}",
        f"> Chamadas de {period_of(journey)} (horário de Brasília) · gerado em "
        f"{fmt_local(generated_at)} a partir de `personas.llm_call` · "
        f"pesquisa `{pesquisa.entrevista_id}`",
        "",
        "## Objetivo da pesquisa",
        "",
        *(quote(pesquisa.objetivo) or ["Objetivo não registrado na pesquisa."]),
        "",
    ]
    if pesquisa.roteiro:
        lines += ["## Roteiro", "", *_roteiro_lines(pesquisa.roteiro), ""]
    lines += [
        "## Resumo",
        "",
        summary_sentence(total),
        "",
        *SUMMARY_HEADER,
        *summary_rows,
        "",
        "### Por tipo de chamada",
        "",
        *OPERATION_HEADER,
        *operation_rows(journey),
        "",
        "### Por persona entrevistada",
        "",
        *([*PERSONA_HEADER, *entrevistados] if entrevistados
          else ["Nenhuma chamada ligada a uma persona."]),
        "",
        "## Índice",
        "",
        *index_section(journey, _stage_short, for_client),
        "",
        "## Linha do tempo",
        "",
        *timeline(journey, stage=_stage_short, persona_label=label, for_client=for_client),
        "## Como ler",
        "",
        "- **Etapa sem LLM.** O objetivo e o público (grupo) são escolhidos no setup da "
        "pesquisa; nada ali chama a LLM. \"Não registrada\" numa etapa quer dizer que não "
        "houve chamada gravada para ela (ex.: questionário salvo reaproveitado, ou "
        "síntese ainda não feita).",
        "- **Quais chamadas entram.** As da pesquisa (`quali_*`) gravadas com esta pesquisa; "
        "as gravadas antes de o log guardar a pesquisa entram pelo identificador da "
        "geração, que nelas é o próprio id da pesquisa.",
        "- **Questionário.** Entra quando foi gerado dentro do setup desta pesquisa; um "
        "roteiro gerado fora dele (sem pesquisa) não tem como ser ligado a ela.",
        "- **Por persona entrevistada.** Uma linha por persona que respondeu; o nome vem "
        "do cadastro atual da persona (ou do registro da entrevista, se ela foi apagada).",
        COMO_LER_INDICE,
        COMO_LER_TENTATIVAS,
        "- **Numeração.** Os números seguem a ordem em que as respostas chegaram; personas "
        "entrevistadas em paralelo podem ter o mesmo horário.",
        COMO_LER_HORARIOS,
        como_ler_status(for_client),
        como_ler_tempo("da pesquisa"),
        COMO_LER_ORIGEM,
        "",
    ]
    return "\n".join(lines)
