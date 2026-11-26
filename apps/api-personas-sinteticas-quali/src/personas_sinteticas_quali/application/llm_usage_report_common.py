"""Peças comuns dos relatórios de uso da LLM (grupo de personas e pesquisa), sem I/O.

Uma só implementação de formatação (PRP-05) para os dois relatórios:

- `ReportCall` (uma linha de `personas.llm_call`) e os helpers de formatação
  (`fence_for`, `fenced`, `fmt_*`, `cell`, `error_class`, `Totals`);
- as seções que não dependem da jornada: por tipo de chamada, tabela por persona,
  índice com âncoras, linha do tempo (campos, prompt e resposta abertos) e os
  itens genéricos do "Como ler".

Cada relatório (`llm_usage_report` do grupo, `llm_usage_report_pesquisa`) define só
as etapas da sua jornada, o cabeçalho e o que é próprio dele. `for_client=True`
(exportação HTTP) remove modelo/deployment de todo lugar e reduz o erro à classe da
exceção — regra "nunca expor a LLM ao cliente".
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from personas_sinteticas_quali.application.llm_usage_context import descricao_operacao
from personas_sinteticas_quali.ports.llm import render_prompt

LOCAL_TZ = ZoneInfo("America/Sao_Paulo")

# Espaço fino como separador de milhar (igual ao relatório do squad).
THOUSANDS = "\u2009"
DASH = "—"
NO_LLM = "sem chamada de LLM"

_BACKTICK_RUN = re.compile(r"`+")


# ── Dados ───────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class ReportCall:
    """Uma linha de `personas.llm_call` (D-2 da feature base; `entrevista_id` em PRP-01)."""

    id: str
    tenant_id: str
    correlation_id: str
    operation: str
    purpose: str
    model: str | None
    input: object
    output: object
    status: str
    error: str | None
    input_tokens: int | None
    output_tokens: int | None
    latency_ms: int | None
    user_id: str | None
    user_name: str | None
    grupo_id: str | None
    persona_id: str | None
    created_at: datetime
    request_meta: Mapping[str, object] = field(default_factory=dict)
    prompt: str = ""
    entrevista_id: str | None = None

    @property
    def failed(self) -> bool:
        return self.status != "ok"

    @property
    def messages(self) -> list[Mapping[str, object]]:
        """Os dicts de mensagem de `input` (o resto é ignorado)."""
        if not isinstance(self.input, list):
            return []
        return [m for m in self.input if isinstance(m, dict)]

    @property
    def prompt_text(self) -> str:
        """`prompt` como gravado, ou reconstruído de `input` pela mesma regra."""
        return self.prompt or render_prompt(self.messages)


# ── Helpers de formatação (puros) ───────────────────────────────────────────────────────


def fence_for(content: str) -> str:
    """Cerca de crases para `content`: no mínimo 4, maior que qualquer sequência interna."""
    longest = max((len(m) for m in _BACKTICK_RUN.findall(content)), default=0)
    return "`" * max(4, longest + 1)


def fenced(content: str, lang: str) -> str:
    fence = fence_for(content)
    body = content if content.endswith("\n") else content + "\n"
    return f"{fence}{lang}\n{body}{fence}"


def fmt_int(value: int | None) -> str:
    if value is None:
        return DASH
    return f"{value:,}".replace(",", THOUSANDS)


def fmt_seconds(ms: int | None) -> str:
    if ms is None:
        return DASH
    whole, _, decimal = f"{ms / 1000:,.1f}".partition(".")
    return f"{whole.replace(',', THOUSANDS)},{decimal} s"


def fmt_local(moment: datetime) -> str:
    return moment.astimezone(LOCAL_TZ).strftime("%d/%m/%Y %H:%M:%S")


def fmt_iso_utc(moment: datetime) -> str:
    utc = moment.astimezone(timezone.utc)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


def fmt_criado_em(value: str | None) -> str:
    """`criado_em` gravado pela app (texto ISO): com fuso → Brasília; sem fuso → como
    gravado; ilegível → o texto cru."""
    if not value:
        return DASH
    try:
        moment = datetime.fromisoformat(value)
    except ValueError:
        return value
    if moment.tzinfo is None:
        return moment.strftime("%d/%m/%Y %H:%M:%S")
    return fmt_local(moment)


def cell(value: str) -> str:
    """`value` seguro para célula de tabela Markdown (uma linha, pipes escapados)."""
    return " ".join(value.split()).replace("|", "\\|")


def pretty_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2, sort_keys=False, default=str)


def operation_label(operation: str) -> str:
    return descricao_operacao(operation)


def user_label(call: ReportCall) -> str:
    if call.user_name and call.user_id:
        return f"{call.user_name} (`{call.user_id}`)"
    if call.user_name:
        return call.user_name
    if call.user_id:
        return f"`{call.user_id}`"
    return "não informado"


def error_class(error: str | None) -> str:
    """Classe da exceção de um `error` gravado (``"<Classe>: <mensagem>"``): o texto antes
    do primeiro ``:``. A mensagem cai porque a do provedor pode nomear endpoint ou
    deployment (PRL-19)."""
    name = (error or "").split(":", 1)[0].strip()
    return name or "erro não informado"


def plural(count: int, singular: str, plural_: str) -> str:
    return f"{fmt_int(count)} {singular if count == 1 else plural_}"


def quote(text: str | None) -> list[str]:
    """`text` como citação Markdown (uma linha `>` por linha), ou `[]` se vazio."""
    if not text or not text.strip():
        return []
    return [f"> {line}" if line else ">" for line in text.strip().splitlines()]


def period_of(journey: Sequence[ReportCall]) -> str:
    if not journey:
        return DASH
    return f"{fmt_local(journey[0].created_at)} a {fmt_local(journey[-1].created_at)}"


def ordered(calls: Iterable[ReportCall]) -> list[ReportCall]:
    """Chamadas em ordem cronológica, estável por `(created_at, id)`, sem repetir id."""
    por_id: dict[str, ReportCall] = {}
    for call in calls:
        por_id.setdefault(call.id, call)
    return sorted(por_id.values(), key=lambda c: (c.created_at, c.id))


def requester(journey: Sequence[ReportCall], owner_id: str | None) -> str:
    """Quem pediu: o `user_name` da 1ª chamada do dono (ou de qualquer uma, sem dono)."""
    for call in journey:
        if call.user_name and (owner_id is None or call.user_id == owner_id):
            return call.user_name
    if owner_id:
        return f"`{owner_id}`"
    return "não identificado"


# ── Totais e tabelas ────────────────────────────────────────────────────────────────────


@dataclass
class Totals:
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: int = 0
    errors: int = 0

    def add(self, call: ReportCall) -> None:
        self.calls += 1
        self.input_tokens += call.input_tokens or 0
        self.output_tokens += call.output_tokens or 0
        self.latency_ms += call.latency_ms or 0
        self.errors += 1 if call.failed else 0


SUMMARY_HEADER = (
    "| Etapa da jornada | Chamadas | Tokens entrada | Tokens saída | Tempo de LLM | Erros |",
    "|---|--:|--:|--:|--:|--:|",
)
OPERATION_HEADER = (
    "| Motivo | Operação | Chamadas | Tokens entrada | Tokens saída | Erros |",
    "|---|---|--:|--:|--:|--:|",
)
PERSONA_HEADER = (
    "| Persona | Id | Chamadas | Tokens entrada | Tokens saída | Tempo de LLM | Erros |",
    "|---|---|--:|--:|--:|--:|--:|",
)


def totals_row(label: str, totals: Totals, *, bold: bool = False) -> str:
    def b(text: str) -> str:
        return f"**{text}**" if bold else text

    return (
        f"| {b(label)} | {b(fmt_int(totals.calls))} | {b(fmt_int(totals.input_tokens))} | "
        f"{b(fmt_int(totals.output_tokens))} | {b(fmt_seconds(totals.latency_ms))} | "
        f"{b(fmt_int(totals.errors))} |"
    )


def no_llm_row(stage: str, note: str = NO_LLM) -> str:
    return f"| {stage} | {DASH} | {DASH} | {DASH} | {note} | {DASH} |"


def summary_sentence(total: Totals) -> str:
    return (
        f"{plural(total.calls, 'chamada', 'chamadas')} à LLM, "
        f"{fmt_int(total.input_tokens)} tokens de entrada, "
        f"{fmt_int(total.output_tokens)} de saída, {fmt_seconds(total.latency_ms)} de LLM "
        f"somados e {plural(total.errors, 'erro', 'erros')}."
    )


def totals_by(
    calls: Iterable[ReportCall], key: Callable[[ReportCall], str | None]
) -> dict[str, Totals]:
    """Totais por `key(call)`, na ordem da 1ª ocorrência; `None` fica de fora."""
    out: dict[str, Totals] = {}
    for call in calls:
        k = key(call)
        if k is not None:
            out.setdefault(k, Totals()).add(call)
    return out


def operation_rows(calls: Sequence[ReportCall]) -> list[str]:
    return [
        f"| {cell(operation_label(op))} | `{op}` | {fmt_int(t.calls)} | "
        f"{fmt_int(t.input_tokens)} | {fmt_int(t.output_tokens)} | {fmt_int(t.errors)} |"
        for op, t in totals_by(calls, lambda c: c.operation).items()
    ]


def persona_rows(calls: Sequence[ReportCall], label: Callable[[str], str]) -> list[str]:
    return [
        f"| {cell(label(pid))} | `{pid}` | {fmt_int(t.calls)} | "
        f"{fmt_int(t.input_tokens)} | {fmt_int(t.output_tokens)} | "
        f"{fmt_seconds(t.latency_ms)} | {fmt_int(t.errors)} |"
        for pid, t in totals_by(calls, lambda c: c.persona_id).items()
    ]


def anchor(number: int) -> str:
    """Id HTML da âncora da chamada `number` (funciona no GitLab e no GitHub)."""
    return f"chamada-{number}"


INDEX_HEADER = (
    "| # | Quando | Etapa | Motivo | Modelo | Tokens (entrada / saída) | Latência | Status |",
    "|--:|---|---|---|---|--:|--:|---|",
)
# PRL-19: a exportação do cliente não tem a coluna "Modelo".
CLIENT_INDEX_HEADER = (
    "| # | Quando | Etapa | Motivo | Tokens (entrada / saída) | Latência | Status |",
    "|--:|---|---|---|--:|--:|---|",
)


def index_section(
    calls: Sequence[ReportCall], stage: Callable[[ReportCall], str], for_client: bool
) -> list[str]:
    """Cabeçalho + uma linha por chamada, com o número levando à âncora."""

    def model(call: ReportCall) -> str:
        if for_client:
            return ""
        return f"{cell(call.model) if call.model else DASH} | "

    return [
        *(CLIENT_INDEX_HEADER if for_client else INDEX_HEADER),
        *(
            f"| [{n}](#{anchor(n)}) | {fmt_local(c.created_at)} | "
            f"{stage(c)} | "
            f"{cell(c.purpose)} | {model(c)}"
            f"{fmt_int(c.input_tokens)} / {fmt_int(c.output_tokens)} | "
            f"{fmt_seconds(c.latency_ms)} | {'`ERRO`' if c.failed else '`OK`'} |"
            for n, c in enumerate(calls, start=1)
        ),
    ]


# ── Linha do tempo ──────────────────────────────────────────────────────────────────────


def _render_prompt(call: ReportCall) -> list[str]:
    """O prompt enviado, aberto, exatamente como gravado."""
    prompt = call.prompt_text
    caption = (
        f"{plural(len(call.messages), 'mensagem', 'mensagens')} · "
        f"{plural(len(prompt), 'caractere', 'caracteres')} · exatamente como enviado à LLM"
    )
    return ["#### Prompt enviado", "", caption, "", fenced(prompt, "text")]


def _render_output(call: ReportCall, for_client: bool) -> list[str]:
    """A resposta, aberta; em erro, o erro do provedor (só a classe `for_client`)."""
    heading = ["#### Resposta", ""]
    if call.failed:
        error = error_class(call.error) if for_client else call.error or "erro não informado"
        return [*heading, "**Erro** (sem saída)", "", fenced(error, "text")]
    output = call.output
    if output is None:
        return [*heading, "Sem saída registrada."]
    blocks: list[str] = []
    kinds: list[str] = []
    chars = 0
    if isinstance(output, dict) and output.keys() & {"text", "json"}:
        if isinstance(output.get("text"), str) and output["text"]:
            kinds.append("texto")
            chars += len(output["text"])
            blocks += [fenced(output["text"], "markdown"), ""]
        if output.get("json") is not None:
            kinds.append("JSON")
            body = pretty_json(output["json"])
            chars += len(body)
            blocks += [fenced(body, "json"), ""]
    else:
        kinds.append("JSON")
        body = pretty_json(output)
        chars = len(body)
        blocks += [fenced(body, "json"), ""]
    if not blocks:
        return [*heading, "Saída vazia."]
    caption = f"{' + '.join(kinds)} · {plural(chars, 'caractere', 'caracteres')}"
    return [*heading, caption, "", *blocks[:-1]]


def render_call(
    number: int,
    call: ReportCall,
    *,
    stage: str,
    persona_label: Callable[[str], str],
    for_client: bool,
) -> list[str]:
    """Uma chamada da linha do tempo: âncora, campos, prompt e resposta abertos."""
    status = "`ERRO`" if call.failed else "`OK`"
    mode = call.request_meta.get("mode")
    operacao = f"`{call.operation}`" + (f" · modo `{mode}`" if mode else "")
    rows = [
        ("Motivo", cell(call.purpose)),
        ("Usuário", cell(user_label(call))),
        ("Operação", operacao),
    ]
    if call.persona_id:
        rows.append(
            ("Persona", f"{cell(persona_label(call.persona_id))} · `{call.persona_id}`")
        )
    if not for_client:  # PRL-19: sem modelo/deployment na exportação do cliente
        rows.append(("Modelo", f"`{call.model}`" if call.model else DASH))
    rows += [
        (
            "Tokens (entrada / saída)",
            f"{fmt_int(call.input_tokens)} / {fmt_int(call.output_tokens)}",
        ),
        ("Latência", fmt_seconds(call.latency_ms)),
        ("Status", status),
    ]
    response_format = call.request_meta.get("response_format")
    if response_format:
        rows.append(("Formato pedido", f"`{response_format}`"))
    rows.append(("created_at", f"`{fmt_iso_utc(call.created_at)}`"))
    return [
        f'<a id="{anchor(number)}"></a>',
        "",
        f"### {number} · {stage} — {fmt_local(call.created_at)}",
        "",
        "| Campo | Valor |",
        "|---|---|",
        *(f"| {name} | {value} |" for name, value in rows),
        "",
        *_render_prompt(call),
        "",
        *_render_output(call, for_client),
        "",
    ]


def timeline(
    calls: Sequence[ReportCall],
    *,
    stage: Callable[[ReportCall], str],
    persona_label: Callable[[str], str],
    for_client: bool,
) -> list[str]:
    """Toda chamada, numerada, separada por régua."""
    lines: list[str] = []
    for number, call in enumerate(calls, start=1):
        lines += render_call(
            number, call, stage=stage(call), persona_label=persona_label, for_client=for_client
        )
        lines += ["---", ""]
    return lines


# ── "Como ler" (itens que valem para os dois relatórios) ────────────────────────────────

COMO_LER_INDICE = (
    "- **Índice e linha do tempo.** O índice resume cada chamada numa linha; o número "
    "leva à chamada na linha do tempo, que traz os campos, o **prompt enviado** (o texto "
    "exato que foi à LLM, todas as mensagens na ordem, cada uma com o cabeçalho do papel: "
    "`### system`, `### user`, `### assistant`) e a **resposta**."
)
COMO_LER_TENTATIVAS = (
    "- **Tentativas.** Cada ida à LLM é uma linha: uma nova tentativa ou o fallback JSON "
    "de uma resposta estruturada aparecem como chamadas próprias."
)
COMO_LER_HORARIOS = (
    "- **Horários.** Na leitura, horário de Brasília (America/Sao_Paulo); no campo "
    "`created_at`, UTC."
)
COMO_LER_ORIGEM = "- **Origem.** Tabela `personas.llm_call`, gravada a cada chamada da LLM."


def como_ler_status(for_client: bool) -> str:
    return (
        "- **Status.** `OK` é resposta recebida; `ERRO` mostra "
        f"{'o tipo do erro' if for_client else 'o erro do provedor'} no lugar da resposta."
    )


def como_ler_tempo(o_que: str) -> str:
    return (
        "- **Tempo de LLM.** Soma das latências; chamadas paralelas fazem a soma passar do "
        f"tempo de relógio {o_que}."
    )
