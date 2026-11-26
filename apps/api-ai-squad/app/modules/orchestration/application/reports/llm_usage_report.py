"""LLM usage report of a v4 session, in Markdown (spec RL-14..19, design D-6; EX-04, EX-06).

The data types the reader fills and the pure ``render_report``, shared by the operator script
(``scripts/llm_usage_report.py``: full report) and the HTTP export of the session card
(``for_client=True``: no model/deployment anywhere, errors reduced to the exception class —
the rule "never expose the LLM to the client"). No I/O here.
"""

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from app.modules.orchestration.application.ports.outbound.llm_call_log import render_prompt
from app.shared.application.llm_call_context import PURPOSE_BY_OPERATION
from app.shared.application.llm_usage import OP_CHAT, OP_TRIAGE

LOCAL_TZ = ZoneInfo("America/Sao_Paulo")
#: How far before the run the squad suggestion that preceded it is looked for (RL-16).
SUGGESTION_WINDOW = timedelta(hours=24)

# Thin space as the thousands separator (design D-6), used everywhere a number is printed.
THOUSANDS = "\u2009"
DASH = "—"
NO_LLM = "sem chamada de LLM"

STAGE_CHALLENGE = "1. Desafio"
STAGE_TRIAGE = "2. Triagem (narração)"
STAGE_SUGGESTION = "3. Sugestão de squads"
STAGE_SESSION = "4. Sessão de trabalho"
STAGE_APPROVAL = "4b. Aprovação (HITL)"
STAGE_CHAT = "5. Chat"

# Short stage name for the timeline and the call headings.
_STAGE_SHORT = {
    STAGE_SUGGESTION: "Sugestão de squads",
    STAGE_SESSION: "Sessão de trabalho",
    STAGE_CHAT: "Chat",
}

_BACKTICK_RUN = re.compile(r"`+")


# ── Data ────────────────────────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class ReportRun:
    """The session (``orch_run``) the report is about."""

    run_id: str
    tenant_id: str
    squad_name: str | None
    squad_slug: str | None
    session_name: str | None
    challenge: str | None
    created_at: datetime
    created_by: str
    created_by_name: str | None


@dataclass(frozen=True, slots=True)
class ReportCall:
    """One row of ``ai_crew.orch_llm_call`` (design D-2)."""

    id: str
    tenant_id: str
    correlation_id: str
    run_id: str | None
    operation: str
    call_role: str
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
    challenge_digest: str | None
    created_at: datetime
    request_meta: Mapping[str, object] = field(default_factory=dict)
    # Exact text sent to the LLM (RL-22); empty on a row older than v4_0006 (RL-25).
    prompt: str = ""

    @property
    def failed(self) -> bool:
        return self.status != "ok"

    @property
    def messages(self) -> list[Mapping[str, object]]:
        """The message dicts of ``input`` (anything else is ignored)."""
        if not isinstance(self.input, list):
            return []
        return [m for m in self.input if isinstance(m, dict)]

    @property
    def prompt_text(self) -> str:
        """``prompt`` as stored, or rebuilt from ``input`` by the same rule (RL-25)."""
        return self.prompt or render_prompt(self.messages)


@dataclass(frozen=True, slots=True)
class ReportData:
    run: ReportRun
    suggestion: ReportCall | None
    calls: Sequence[ReportCall]


# ── Formatting helpers (pure) ───────────────────────────────────────────────────────────


def fence_for(content: str) -> str:
    """The backtick fence for ``content``: at least 4, longer than any run inside (RL-17)."""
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
    utc = moment.astimezone(UTC)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


def cell(value: str) -> str:
    """``value`` safe for a Markdown table cell (one line, pipes escaped)."""
    return " ".join(value.split()).replace("|", "\\|")


def pretty_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2, sort_keys=False, default=str)


def stage_of(operation: str) -> str:
    if operation == OP_TRIAGE:
        return STAGE_SUGGESTION
    if operation == OP_CHAT:
        return STAGE_CHAT
    return STAGE_SESSION


def operation_label(operation: str) -> str:
    return PURPOSE_BY_OPERATION.get(operation, f"Chamada {operation}")


def user_label(call: ReportCall) -> str:
    if call.user_name and call.user_id:
        return f"{call.user_name} (`{call.user_id}`)"
    if call.user_name:
        return call.user_name
    if call.user_id:
        return f"`{call.user_id}`"
    return "não informado"


def short_text(value: str, limit: int = 80) -> str:
    flat = " ".join(value.split())
    return flat if len(flat) <= limit else flat[: limit - 1].rstrip() + "…"


def error_class(error: str | None) -> str:
    """The exception class of a stored ``error`` (``"<Class>: <message>"``, D-3): the text
    before the first ``:``. The message is dropped because the provider's may name the
    endpoint or the deployment (EX-04)."""
    name = (error or "").split(":", 1)[0].strip()
    return name or "erro não informado"


def _plural(count: int, singular: str, plural: str) -> str:
    return f"{fmt_int(count)} {singular if count == 1 else plural}"


# ── Rendering (pure) ────────────────────────────────────────────────────────────────────


@dataclass(slots=True)
class _Totals:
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


def _render_prompt(call: ReportCall) -> list[str]:
    """The prompt sent to the LLM, open, exactly as stored (RL-24)."""
    prompt = call.prompt_text
    caption = (
        f"{_plural(len(call.messages), 'mensagem', 'mensagens')} · "
        f"{_plural(len(prompt), 'caractere', 'caracteres')} · exatamente como enviado à LLM"
    )
    return ["#### Prompt enviado", "", caption, "", fenced(prompt, "text")]


def _render_output(call: ReportCall, for_client: bool) -> list[str]:
    """The response, open (RL-24); an error shows the provider error instead (only its
    exception class ``for_client``, EX-04)."""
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
    if isinstance(output, dict) and output.keys() & {"text", "json", "tool_calls"}:
        if isinstance(output.get("text"), str) and output["text"]:
            kinds.append("texto")
            chars += len(output["text"])
            blocks += [fenced(output["text"], "markdown"), ""]
        if output.get("json") is not None:
            kinds.append("JSON")
            body = pretty_json(output["json"])
            chars += len(body)
            blocks += [fenced(body, "json"), ""]
        if output.get("tool_calls"):
            kinds.append("chamadas de ferramenta")
            body = pretty_json(output["tool_calls"])
            chars += len(body)
            blocks += ["Chamadas de ferramenta pedidas:", "", fenced(body, "json"), ""]
    else:
        kinds.append("JSON")
        body = pretty_json(output)
        chars = len(body)
        blocks += [fenced(body, "json"), ""]
    if not blocks:
        return [*heading, "Saída vazia."]
    caption = f"{' + '.join(kinds)} · {_plural(chars, 'caractere', 'caracteres')}"
    return [*heading, caption, "", *blocks[:-1]]


def _render_call(number: int, call: ReportCall, for_client: bool) -> list[str]:
    stage = _STAGE_SHORT[stage_of(call.operation)]
    status = "`ERRO`" if call.failed else "`OK`"
    rows = [
        ("Motivo", cell(call.purpose)),
        ("Usuário", cell(user_label(call))),
        ("Operação", f"`{call.operation}` · papel `{call.call_role}`"),
    ]
    if not for_client:  # EX-04: no model/deployment in the client export
        rows.append(("Modelo", f"`{call.model}`" if call.model else DASH))
        model_id = call.request_meta.get("model_id")
        if model_id:
            rows.append(("Modelo pedido (`model_id`)", f"`{cell(str(model_id))}`"))
    rows += [
        (
            "Tokens (entrada / saída)",
            f"{fmt_int(call.input_tokens)} / {fmt_int(call.output_tokens)}",
        ),
        ("Latência", fmt_seconds(call.latency_ms)),
        ("Status", status),
    ]
    tools = call.request_meta.get("tools")
    if isinstance(tools, list) and tools:
        rows.append(("Ferramentas oferecidas", ", ".join(f"`{t}`" for t in tools)))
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


def _summary_rows(calls: Sequence[ReportCall], suggestion_found: bool) -> tuple[list[str], _Totals]:
    per_stage: dict[str, _Totals] = {
        STAGE_SUGGESTION: _Totals(),
        STAGE_SESSION: _Totals(),
        STAGE_CHAT: _Totals(),
    }
    total = _Totals()
    for call in calls:
        per_stage[stage_of(call.operation)].add(call)
        total.add(call)

    def row(stage: str, totals: _Totals) -> str:
        return (
            f"| {stage} | {fmt_int(totals.calls)} | {fmt_int(totals.input_tokens)} | "
            f"{fmt_int(totals.output_tokens)} | {fmt_seconds(totals.latency_ms)} | "
            f"{fmt_int(totals.errors)} |"
        )

    def no_llm(stage: str, note: str = NO_LLM) -> str:
        return f"| {stage} | {DASH} | {DASH} | {DASH} | {note} | {DASH} |"

    rows = [no_llm(STAGE_CHALLENGE), no_llm(STAGE_TRIAGE)]
    rows.append(
        row(STAGE_SUGGESTION, per_stage[STAGE_SUGGESTION])
        if suggestion_found
        else no_llm(STAGE_SUGGESTION, "não registrada")
    )
    rows += [
        row(STAGE_SESSION, per_stage[STAGE_SESSION]),
        no_llm(STAGE_APPROVAL),
        row(STAGE_CHAT, per_stage[STAGE_CHAT]),
        f"| **Total** | **{fmt_int(total.calls)}** | **{fmt_int(total.input_tokens)}** | "
        f"**{fmt_int(total.output_tokens)}** | **{fmt_seconds(total.latency_ms)}** | "
        f"**{fmt_int(total.errors)}** |",
    ]
    return rows, total


def _operation_rows(calls: Sequence[ReportCall]) -> list[str]:
    per_op: dict[str, _Totals] = {}
    for call in calls:
        per_op.setdefault(call.operation, _Totals()).add(call)
    return [
        f"| {cell(operation_label(op))} | `{op}` | {fmt_int(t.calls)} | "
        f"{fmt_int(t.input_tokens)} | {fmt_int(t.output_tokens)} | {fmt_int(t.errors)} |"
        for op, t in per_op.items()
    ]


def anchor(number: int) -> str:
    """HTML anchor id of call ``number`` (works on GitLab and GitHub)."""
    return f"chamada-{number}"


_INDEX_HEADER = (
    "| # | Quando | Etapa | Motivo | Modelo | Tokens (entrada / saída) | Latência | Status |",
    "|--:|---|---|---|---|--:|--:|---|",
)
# EX-04: the client export has no "Modelo" column.
_CLIENT_INDEX_HEADER = (
    "| # | Quando | Etapa | Motivo | Tokens (entrada / saída) | Latência | Status |",
    "|--:|---|---|---|--:|--:|---|",
)


def _index_rows(calls: Sequence[ReportCall], for_client: bool) -> list[str]:
    def model(call: ReportCall) -> str:
        if for_client:
            return ""
        return f"{cell(call.model) if call.model else DASH} | "

    return [
        f"| [{n}](#{anchor(n)}) | {fmt_local(c.created_at)} | "
        f"{_STAGE_SHORT[stage_of(c.operation)]} | "
        f"{cell(c.purpose)} | {model(c)}"
        f"{fmt_int(c.input_tokens)} / {fmt_int(c.output_tokens)} | "
        f"{fmt_seconds(c.latency_ms)} | {'`ERRO`' if c.failed else '`OK`'} |"
        for n, c in enumerate(calls, start=1)
    ]


def ordered_calls(suggestion: ReportCall | None, calls: Sequence[ReportCall]) -> list[ReportCall]:
    """Every call of the journey in chronological order, stable by ``(created_at, id)``."""
    journey = [*([suggestion] if suggestion else []), *calls]
    return sorted(journey, key=lambda c: (c.created_at, c.id))


def render_report(
    run: ReportRun,
    suggestion: ReportCall | None,
    calls: Sequence[ReportCall],
    generated_at: datetime,
    *,
    for_client: bool = False,
) -> str:
    """The Markdown report: summary, index, then the timeline with each call in full.

    ``for_client`` (the HTTP export, EX-04): no "Modelo" column nor field, no ``model_id``,
    and a failed call shows only its exception class. The operator script keeps it all."""
    journey = ordered_calls(suggestion, calls)
    title = run.session_name or (short_text(run.challenge) if run.challenge else None)
    requester = run.created_by_name or f"`{run.created_by}`"
    squad = run.squad_name or run.squad_slug or "não identificada"
    period = (
        f"{fmt_local(journey[0].created_at)} a {fmt_local(journey[-1].created_at)}"
        if journey
        else DASH
    )
    summary_rows, total = _summary_rows(journey, suggestion is not None)

    lines = [
        f"# Relatório de uso da LLM — sessão «{title or run.run_id[:8]}»",
        "",
        f"> Squad **{squad}** · cliente `{run.tenant_id}` · pedida por **{requester}** · "
        f"criada em {fmt_local(run.created_at)} (horário de Brasília)",
        f"> Chamadas de {period} · gerado em {fmt_local(generated_at)} a partir de "
        f"`ai_crew.orch_llm_call` · sessão `{run.run_id}`",
        "",
        "## Desafio",
        "",
    ]
    if run.challenge and run.challenge.strip():
        lines += [f"> {line}" if line else ">" for line in run.challenge.strip().splitlines()]
    else:
        lines.append("Desafio não registrado na sessão.")
    lines += [
        "",
        "## Resumo",
        "",
        f"{_plural(total.calls, 'chamada', 'chamadas')} à LLM, "
        f"{fmt_int(total.input_tokens)} tokens de entrada, "
        f"{fmt_int(total.output_tokens)} de saída, {fmt_seconds(total.latency_ms)} de LLM "
        f"somados e {_plural(total.errors, 'erro', 'erros')}.",
        "",
        "| Etapa da jornada | Chamadas | Tokens entrada | Tokens saída | Tempo de LLM | Erros |",
        "|---|--:|--:|--:|--:|--:|",
        *summary_rows,
        "",
        "### Por tipo de chamada",
        "",
        "| Motivo | Operação | Chamadas | Tokens entrada | Tokens saída | Erros |",
        "|---|---|--:|--:|--:|--:|",
        *_operation_rows(journey),
        "",
        "## Índice",
        "",
        *(_CLIENT_INDEX_HEADER if for_client else _INDEX_HEADER),
        *_index_rows(journey, for_client),
        "",
        "## Linha do tempo",
        "",
    ]
    for number, call in enumerate(journey, start=1):
        lines += _render_call(number, call, for_client)
        lines += ["---", ""]
    lines += [
        "## Como ler",
        "",
        "- **Etapas sem LLM.** O desafio é o texto que o usuário escreveu; a triagem (narração) "
        "é um roteiro fixo; a aprovação é a resposta do usuário, que entra no contexto das "
        "fases seguintes. Nenhuma delas chama a LLM.",
        "- **Sugestão de squads.** É a chamada `squad_triage` do mesmo cliente, do mesmo "
        "usuário e do mesmo desafio feita até 24 h antes da sessão (a mais recente). "
        '"Não registrada" quer dizer que não houve chamada que batesse.',
        "- **Índice e linha do tempo.** O índice resume cada chamada numa linha; o número "
        "leva à chamada na linha do tempo, que traz os campos, o **prompt enviado** (o texto "
        "exato que foi à LLM, todas as mensagens na ordem, cada uma com o cabeçalho do papel: "
        "`### system`, `### user`, `### assistant`, `### tool <nome> (<id>)`; as ferramentas "
        "pedidas pelo assistente aparecem como `→ nome(argumentos)`) e a **resposta**.",
        "- **Numeração.** Os números seguem a ordem em que as respostas chegaram; lentes "
        "paralelas podem ter o mesmo horário.",
        "- **Horários.** Na leitura, horário de Brasília (America/Sao_Paulo); no campo "
        "`created_at`, UTC.",
        "- **Status.** `OK` é resposta recebida; `ERRO` mostra "
        f"{'o tipo do erro' if for_client else 'o erro do provedor'} no lugar da resposta.",
        "- **Tempo de LLM.** Soma das latências; chamadas paralelas fazem a soma passar do "
        "tempo de relógio da sessão.",
        "- **Origem.** Tabela `ai_crew.orch_llm_call`, gravada a cada chamada da LLM, a cada "
        "ferramenta que ela pede (`squad_tool`) e a cada embedding/rerank da busca "
        "(`squad_embedding`, `squad_rerank`).",
        "",
    ]
    return "\n".join(lines)
