"""Relatório de uso da LLM de um grupo de personas, em Markdown (PRL-11..21, D-5).

Tipos que o leitor SQL preenche e o `render_report` puro, compartilhados pelo script
do operador (`scripts/llm_usage_report.py`: relatório completo) e pela exportação
HTTP do card do grupo (`for_client=True`: sem modelo/deployment em lugar nenhum e
erro reduzido à classe da exceção — regra "nunca expor a LLM ao cliente"). Sem I/O.

Espelha o relatório da sessão da api-ai-squad (mesmos helpers de formatação e a
mesma estrutura: resumo, por tipo, índice com âncoras, linha do tempo com prompt e
resposta abertos e "Como ler"), adaptado à jornada de geração de um grupo. Os
helpers e as seções comuns ficam em `llm_usage_report_common` (compartilhados com o
relatório da pesquisa, PRP-05); aqui ficam só as etapas e o cabeçalho do grupo.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_ATTRIBUTES,
    OP_PERSONA_PROFILES,
)
from personas_sinteticas_quali.application.llm_usage_report_common import (  # noqa: F401 - reexportados
    COMO_LER_HORARIOS,
    COMO_LER_INDICE,
    COMO_LER_ORIGEM,
    COMO_LER_TENTATIVAS,
    DASH,
    LOCAL_TZ,
    NO_LLM,
    OPERATION_HEADER,
    PERSONA_HEADER,
    SUMMARY_HEADER,
    THOUSANDS,
    ReportCall,
    Totals,
    anchor,
    cell,
    como_ler_status,
    como_ler_tempo,
    error_class,
    fence_for,
    fenced,
    fmt_criado_em,
    fmt_int,
    fmt_iso_utc,
    fmt_local,
    fmt_seconds,
    index_section,
    no_llm_row,
    operation_label,
    operation_rows,
    ordered,
    period_of,
    persona_rows,
    plural,
    pretty_json,
    quote,
    requester,
    summary_sentence,
    timeline,
    totals_row,
    user_label,
)

#: Até quanto antes da 1ª chamada do grupo os atributos sugeridos são procurados (PRL-12).
JANELA_ATRIBUTOS = timedelta(hours=24)

STAGE_BRIEFING = "1. Briefing do grupo"
STAGE_ATTRIBUTES = "2. Atributos sugeridos"
STAGE_CREATION = "3. Criação do grupo"
STAGE_PROFILES = "4. Perfis"
STAGE_PERSONAS = "5. Construção das personas"

# Nome curto da etapa na linha do tempo e nos títulos das chamadas.
_STAGE_SHORT = {
    STAGE_ATTRIBUTES: "Atributos sugeridos",
    STAGE_PROFILES: "Perfis",
    STAGE_PERSONAS: "Construção das personas",
}


# ── Dados ───────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class ReportGrupo:
    """O grupo de personas (`personas.grupos_persona`) do relatório."""

    grupo_id: str
    tenant_id: str
    label: str
    description: str | None
    tipo: str | None
    criado_em: str | None
    user_id: str | None = None


@dataclass(frozen=True)
class ReportData:
    """Tudo o que o relatório de um grupo precisa (lido de uma vez pelo leitor SQL)."""

    grupo: ReportGrupo
    attributes: ReportCall | None
    calls: Sequence[ReportCall]
    persona_names: Mapping[str, str] = field(default_factory=dict)


# ── Específicos do grupo ────────────────────────────────────────────────────────────────


def stage_of(operation: str) -> str:
    if operation == OP_PERSONA_ATTRIBUTES:
        return STAGE_ATTRIBUTES
    if operation == OP_PERSONA_PROFILES:
        return STAGE_PROFILES
    return STAGE_PERSONAS


def _stage_short(call: ReportCall) -> str:
    return _STAGE_SHORT[stage_of(call.operation)]


def persona_label(persona_id: str, names: Mapping[str, str]) -> str:
    nome = names.get(persona_id)
    return nome if nome else f"persona removida ou fora do grupo (`{persona_id[:8]}`)"


def _summary_rows(calls: Sequence[ReportCall]) -> tuple[list[str], Totals]:
    per_stage: dict[str, Totals] = {
        STAGE_ATTRIBUTES: Totals(),
        STAGE_PROFILES: Totals(),
        STAGE_PERSONAS: Totals(),
    }
    total = Totals()
    for call in calls:
        per_stage[stage_of(call.operation)].add(call)
        total.add(call)

    rows = [no_llm_row(STAGE_BRIEFING)]
    rows.append(
        totals_row(STAGE_ATTRIBUTES, per_stage[STAGE_ATTRIBUTES])
        if per_stage[STAGE_ATTRIBUTES].calls
        else no_llm_row(STAGE_ATTRIBUTES, "não registrada")
    )
    rows += [
        no_llm_row(STAGE_CREATION),
        totals_row(STAGE_PROFILES, per_stage[STAGE_PROFILES]),
        totals_row(STAGE_PERSONAS, per_stage[STAGE_PERSONAS]),
        totals_row("Total", total, bold=True),
    ]
    return rows, total


def ordered_calls(attributes: ReportCall | None, calls: Sequence[ReportCall]) -> list[ReportCall]:
    """Toda chamada da jornada em ordem cronológica, estável por `(created_at, id)`,
    sem repetir a chamada de atributos se ela já veio entre as do grupo."""
    return ordered([*calls, *([attributes] if attributes is not None else [])])


def render_report(
    grupo: ReportGrupo,
    attributes: ReportCall | None,
    calls: Sequence[ReportCall],
    generated_at: datetime,
    *,
    persona_names: Mapping[str, str] | None = None,
    for_client: bool = False,
) -> str:
    """O relatório Markdown: resumo, índice e a linha do tempo com cada chamada inteira.

    `for_client` (exportação HTTP, PRL-19): sem coluna nem campo "Modelo" e chamada com
    erro mostra só a classe da exceção. O script do operador mantém tudo."""
    names = persona_names or {}

    def label(persona_id: str) -> str:
        return persona_label(persona_id, names)

    journey = ordered_calls(attributes, calls)
    summary_rows, total = _summary_rows(journey)
    por_persona = persona_rows(journey, label)
    tipo = f" · tipo {grupo.tipo}" if grupo.tipo else ""

    lines = [
        f"# Relatório de uso da LLM — grupo «{grupo.label or grupo.grupo_id[:8]}»",
        "",
        f"> Cliente `{grupo.tenant_id}` · pedido por **{requester(journey, grupo.user_id)}**"
        f"{tipo} · grupo criado em {fmt_criado_em(grupo.criado_em)}",
        f"> Chamadas de {period_of(journey)} (horário de Brasília) · gerado em "
        f"{fmt_local(generated_at)} a partir de `personas.llm_call` · grupo `{grupo.grupo_id}`",
        "",
        "## Briefing do grupo",
        "",
        *(quote(grupo.description) or ["Descrição não registrada no grupo."]),
        "",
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
        "### Por persona",
        "",
        *([*PERSONA_HEADER, *por_persona] if por_persona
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
        "- **Etapas sem LLM.** O briefing é o texto que o usuário escreveu ao criar o grupo; "
        "a criação do grupo só grava o que foi pedido. Nenhuma delas chama a LLM.",
        "- **Atributos sugeridos.** Acontecem antes de o grupo existir: é a chamada "
        "`persona_attributes` do mesmo cliente e do mesmo usuário feita até 24 h antes da "
        'primeira chamada do grupo (a mais recente). "Não registrada" quer dizer que não '
        "houve chamada que batesse.",
        "- **Quais chamadas entram.** As da geração (`persona_*`) gravadas com este grupo, "
        "mais as de personas que hoje estão no grupo (preview confirmado, personas movidas). "
        "Chamadas de uma persona apagada só continuam aqui se tinham o grupo gravado.",
        COMO_LER_INDICE,
        COMO_LER_TENTATIVAS,
        "- **Numeração.** Os números seguem a ordem em que as respostas chegaram; personas "
        "geradas em paralelo podem ter o mesmo horário.",
        COMO_LER_HORARIOS,
        como_ler_status(for_client),
        como_ler_tempo("da geração"),
        COMO_LER_ORIGEM,
        "",
    ]
    return "\n".join(lines)
