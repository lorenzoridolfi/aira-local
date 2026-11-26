"""Unit tests of the LLM usage report rendering (pure, no database): the operator's full
report and the client export (``for_client=True``, EX-04)."""

import hashlib
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from app.modules.orchestration.application.ports.outbound.llm_call_log import render_prompt
from app.modules.orchestration.application.reports.llm_usage_report import (
    NO_LLM,
    ReportCall,
    ReportRun,
    error_class,
    fence_for,
    fenced,
    fmt_int,
    fmt_seconds,
    render_report,
)
from app.shared.application.llm_call_context import challenge_digest

RUN_ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
USER_ID = "11111111-2222-3333-4444-555555555555"
T0 = datetime(2026, 10, 16, 17, 0, 0, tzinfo=UTC)  # 14:00:00 in São Paulo
GENERATED = datetime(2026, 10, 16, 20, 0, 0, tzinfo=UTC)

RUN = ReportRun(
    run_id=RUN_ID,
    tenant_id="tenant-a",
    squad_name="Comitê de Estratégia",
    squad_slug="comite",
    session_name=None,
    challenge="Como reduzir o churn\nno segmento PME?",
    created_at=T0,
    created_by=USER_ID,
    created_by_name="Fulana de Tal",
)


def _call(n: int, operation: str, role: str, **overrides: object) -> ReportCall:
    base = ReportCall(
        id=f"0000000{n}",
        tenant_id="tenant-a",
        correlation_id="corr",
        run_id=RUN_ID,
        operation=operation,
        call_role=role,
        purpose=f"motivo {n}",
        model="gpt-4.1",
        input=[
            {"role": "system", "content": "Você é um especialista."},
            {"role": "user", "content": f"pergunta {n}"},
        ],
        output={"text": f"resposta {n}"},
        status="ok",
        error=None,
        input_tokens=1000 * n,
        output_tokens=100 * n,
        latency_ms=1500 * n,
        user_id=USER_ID,
        user_name="Fulana de Tal",
        challenge_digest="d",
        created_at=T0 + timedelta(minutes=n),
    )
    return replace(base, **overrides)  # type: ignore[arg-type]


SUGGESTION = _call(
    1,
    "squad_triage",
    "triage",
    run_id=None,
    purpose="Sugerir squads para o desafio",
    created_at=T0 - timedelta(minutes=5),
    output={"json": {"squads": ["comite"]}},
    input_tokens=2310,
    prompt="### system\nVocê sugere squads.\n\n### user\nComo reduzir o churn?",
)
TOOL_CALL = _call(
    2,
    "squad_spawn",
    "participant",
    purpose="Contribuição de um especialista (lente) — fase diagnostico · lente · ana",
    output={"tool_calls": [{"name": "abrir_dossie", "arguments": {"id": 7}}]},
    request_meta={"tools": ["abrir_dossie"]},
    user_name=None,
)
JSON_CALL = _call(
    3,
    "squad_orchestration",
    "orchestrator",
    purpose="Orquestrar a sessão — passo 1 | decisão",
    output={"json": {"next": "debate"}},
    input=[
        {"role": "system", "content": "s"},
        {"role": "assistant", "content": None, "tool_calls": [{"id": "c1"}]},
        {"role": "tool", "tool_call_id": "c1", "content": "conteúdo do dossiê"},
    ],
)
ERROR_CALL = _call(
    4,
    "squad_synthesis",
    "synthesizer",
    status="error",
    error="RateLimitError: 429 too many requests",
    output=None,
    model=None,
    input_tokens=None,
    output_tokens=None,
)
BACKTICK_CALL = _call(
    5,
    "squad_quality_gate",
    "judge",
    output={"text": "Exemplo:\n`````python\nprint(1)\n`````\nfim"},
    prompt="### user\nResponda com ```json``` e ``````` sete crases",
)
CHAT_CALL = _call(6, "squad_chat", "chat", created_at=T0 + timedelta(hours=1))

# Deliberately out of order: the report sorts by (created_at, id).
SESSION_CALLS = [CHAT_CALL, BACKTICK_CALL, ERROR_CALL, JSON_CALL, TOOL_CALL]


@pytest.fixture
def rendered() -> str:
    return render_report(RUN, SUGGESTION, SESSION_CALLS, GENERATED)


def _section(markdown: str, start: str, end: str) -> str:
    return markdown.split(start, 1)[1].split(end, 1)[0]


# ── helpers ─────────────────────────────────────────────────────────────────────────────


def test_fence_is_at_least_four_backticks() -> None:
    assert fence_for("sem crases") == "````"
    assert fence_for("um ``` dentro") == "````"


def test_fence_grows_past_the_longest_backtick_run() -> None:
    assert fence_for("a ````` b `` c") == "``````"


def test_fenced_wraps_content_with_language() -> None:
    assert fenced("x", "json") == "````json\nx\n````"


def test_numbers_use_thin_space_and_comma_decimal() -> None:
    assert fmt_int(1234567) == "1\u2009234\u2009567"
    assert fmt_int(None) == "—"
    assert fmt_seconds(3400) == "3,4 s"
    assert fmt_seconds(1_234_500) == "1\u2009234,5 s"


def test_digest_matches_the_call_context_rule() -> None:
    expected = hashlib.sha256(b"Como reduzir o churn no segmento PME?").hexdigest()
    assert challenge_digest("  Como reduzir o churn\n no   segmento PME? ") == expected
    assert challenge_digest("   ") is None


# ── render_report ───────────────────────────────────────────────────────────────────────


def test_header_and_challenge(rendered: str) -> None:
    assert rendered.startswith(
        "# Relatório de uso da LLM — sessão «Como reduzir o churn no segmento PME?»"
    )
    assert "Squad **Comitê de Estratégia**" in rendered
    assert "pedida por **Fulana de Tal**" in rendered
    assert "criada em 16/10/2026 14:00:00" in rendered
    assert "> Como reduzir o churn\n> no segmento PME?" in rendered


def test_summary_counts_per_stage_and_no_llm_rows(rendered: str) -> None:
    summary = _section(rendered, "## Resumo", "### Por tipo de chamada")
    assert f"| 1. Desafio | — | — | — | {NO_LLM} | — |" in summary
    assert f"| 2. Triagem (narração) | — | — | — | {NO_LLM} | — |" in summary
    assert f"| 4b. Aprovação (HITL) | — | — | — | {NO_LLM} | — |" in summary
    assert "| 3. Sugestão de squads | 1 | 2\u2009310 |" in summary
    # spawn, orchestration, synthesis (error), quality gate
    assert "| 4. Sessão de trabalho | 4 |" in summary
    assert "| 5. Chat | 1 |" in summary
    assert "| **Total** | **6** |" in summary
    assert "6 chamadas à LLM" in summary
    assert "e 1 erro." in summary


def test_operation_table_uses_human_description(rendered: str) -> None:
    table = _section(rendered, "### Por tipo de chamada", "## Linha do tempo")
    assert "| Sugerir squads para o desafio | `squad_triage` | 1 |" in table
    assert "| Estruturar o entregável | `squad_synthesis` | 1 | 0 | 0 | 1 |" in table


def test_index_is_chronological_numbered_and_linked(rendered: str) -> None:
    index = _section(rendered, "## Índice", "## Linha do tempo")
    rows = [line for line in index.splitlines() if line.startswith("| ") and "---" not in line]
    body = rows[1:]  # skip header
    assert [row.split(" | ")[0] for row in body] == [f"| [{n}](#chamada-{n})" for n in range(1, 7)]
    assert "Sugestão de squads" in body[0]
    assert "Chat" in body[-1]
    assert "`ERRO`" in body[3]
    assert "passo 1 \\| decisão" in body[2]  # pipes in a cell are escaped


def test_every_index_link_has_an_anchor_before_its_heading(rendered: str) -> None:
    timeline = _section(rendered, "## Linha do tempo", "## Como ler")
    for n in range(1, 7):
        assert f'<a id="chamada-{n}"></a>\n\n### {n} · ' in timeline


def test_call_sections_in_order_inside_the_timeline(rendered: str) -> None:
    timeline = _section(rendered, "## Linha do tempo", "## Como ler")
    headings = [line for line in timeline.splitlines() if line.startswith("### ") and "·" in line]
    assert headings == [
        "### 1 · Sugestão de squads — 16/10/2026 13:55:00",
        "### 2 · Sessão de trabalho — 16/10/2026 14:02:00",
        "### 3 · Sessão de trabalho — 16/10/2026 14:03:00",
        "### 4 · Sessão de trabalho — 16/10/2026 14:04:00",
        "### 5 · Sessão de trabalho — 16/10/2026 14:05:00",
        "### 6 · Chat — 16/10/2026 15:00:00",
    ]


def test_call_fields(rendered: str) -> None:
    first = _section(rendered, "### 1 · ", "### 2 · ")
    assert "| Motivo | Sugerir squads para o desafio |" in first
    assert f"| Usuário | Fulana de Tal (`{USER_ID}`) |" in first
    assert "| Operação | `squad_triage` · papel `triage` |" in first
    assert "| Modelo | `gpt-4.1` |" in first
    assert "| Status | `OK` |" in first
    assert "| created_at | `2026-10-16T16:55:00.000Z` |" in first
    assert "#### Prompt enviado" in first
    assert "#### Resposta\n\nJSON · " in first
    assert '"squads": [' in first


def test_user_falls_back_to_user_id(rendered: str) -> None:
    second = _section(rendered, "### 2 · ", "### 3 · ")
    assert f"| Usuário | `{USER_ID}` |" in second


def test_tool_calls_in_output_and_input(rendered: str) -> None:
    second = _section(rendered, "### 2 · ", "### 3 · ")
    assert "| Ferramentas oferecidas | `abrir_dossie` |" in second
    assert "#### Resposta\n\nchamadas de ferramenta · " in second
    assert "Chamadas de ferramenta pedidas:" in second
    assert '"name": "abrir_dossie"' in second
    third = _section(rendered, "### 3 · ", "### 4 · ")
    assert "#### Resposta\n\nJSON · " in third
    assert "````json" in third


def test_error_row_shows_error_instead_of_output(rendered: str) -> None:
    fourth = _section(rendered, "### 4 · ", "### 5 · ")
    assert "| Status | `ERRO` |" in fourth
    assert "| Modelo | — |" in fourth
    assert "**Erro** (sem saída)" in fourth
    assert "RateLimitError: 429 too many requests" in fourth
    assert "#### Resposta\n\n**Erro** (sem saída)" in fourth
    assert "#### Prompt enviado" in fourth  # the prompt is shown even when the call failed


def test_backticks_inside_content_lengthen_the_fence(rendered: str) -> None:
    fifth = _section(rendered, "### 5 · ", "### 6 · ")
    assert "``````markdown\nExemplo:\n`````python" in fifth
    assert "fim\n``````" in fifth


def test_no_details_and_no_separate_calls_section(rendered: str) -> None:
    assert "<details>" not in rendered
    assert "<summary>" not in rendered
    assert "## Chamadas" not in rendered


def test_every_call_has_its_prompt_open_and_a_response(rendered: str) -> None:
    timeline = _section(rendered, "## Linha do tempo", "## Como ler")
    assert timeline.count("#### Prompt enviado") == 6
    assert timeline.count("#### Resposta") == 6
    assert timeline.count("exatamente como enviado à LLM") == 6


def test_stored_prompt_is_shown_verbatim_with_caption(rendered: str) -> None:
    first = _section(rendered, "### 1 · ", "### 2 · ")
    prompt = SUGGESTION.prompt
    assert (
        "#### Prompt enviado\n\n"
        f"2 mensagens · {len(prompt)} caracteres · exatamente como enviado à LLM\n\n"
        f"````text\n{prompt}\n````"
    ) in first


def test_empty_prompt_falls_back_to_input(rendered: str) -> None:
    assert CHAT_CALL.prompt == ""
    expected = render_prompt(CHAT_CALL.messages)
    assert expected
    sixth = rendered.split("### 6 · ", 1)[1]
    assert f"{fenced(expected, 'text')}" in sixth
    assert CHAT_CALL.prompt_text == expected


def test_prompt_with_backticks_lengthens_its_fence(rendered: str) -> None:
    fifth = _section(rendered, "### 5 · ", "### 6 · ")
    assert f"````````text\n{BACKTICK_CALL.prompt}\n````````" in fifth


def test_missing_suggestion_is_marked_not_registered() -> None:
    markdown = render_report(RUN, None, SESSION_CALLS, GENERATED)
    assert "| 3. Sugestão de squads | — | — | — | não registrada | — |" in markdown
    assert "| **Total** | **5** |" in markdown
    assert "### 1 · Sessão de trabalho" in markdown


def test_ends_with_reading_legend(rendered: str) -> None:
    assert "## Como ler" in rendered
    assert "gravada a cada chamada da LLM" in rendered.split("## Como ler", 1)[1]


# ── model_id (operator) and the client export (EX-04) ──────────────────────────────────

DEPLOYMENT = "gpt-5.4"
JUDGE_CALL = _call(
    7,
    "squad_quality_gate",
    "judge",
    model=DEPLOYMENT,
    request_meta={"response_format": "verdict", "model_id": f"{DEPLOYMENT}-mini"},
    created_at=T0 + timedelta(minutes=30),
)
LEAKY_ERROR_CALL = replace(
    ERROR_CALL,
    error=(
        f"NotFoundError: Error code: 404 - deployment '{DEPLOYMENT}' not found at "
        "https://aira.openai.azure.com/openai/deployments"
    ),
)
CLIENT_CALLS = [
    replace(c, model=DEPLOYMENT) for c in (TOOL_CALL, JSON_CALL, BACKTICK_CALL, CHAT_CALL)
] + [LEAKY_ERROR_CALL, JUDGE_CALL]


@pytest.fixture
def client_rendered() -> str:
    suggestion = replace(SUGGESTION, model=DEPLOYMENT)
    return render_report(RUN, suggestion, CLIENT_CALLS, GENERATED, for_client=True)


def test_operator_report_shows_the_requested_model_id() -> None:
    markdown = render_report(RUN, None, [JUDGE_CALL], GENERATED)
    assert f"| Modelo | `{DEPLOYMENT}` |" in markdown
    assert f"| Modelo pedido (`model_id`) | `{DEPLOYMENT}-mini` |" in markdown


def test_operator_report_keeps_the_provider_error_message() -> None:
    markdown = render_report(RUN, None, [LEAKY_ERROR_CALL], GENERATED)
    assert f"deployment '{DEPLOYMENT}' not found" in markdown


def test_client_report_never_names_the_model_or_deployment(client_rendered: str) -> None:
    assert DEPLOYMENT not in client_rendered
    assert "gpt-" not in client_rendered
    assert "azure" not in client_rendered.lower()
    assert "Modelo" not in client_rendered
    assert "model_id" not in client_rendered


def test_client_index_has_no_model_column(client_rendered: str) -> None:
    index = _section(client_rendered, "## Índice", "## Linha do tempo")
    header, separator, first = [line for line in index.splitlines() if line.startswith("|")][:3]
    assert header == (
        "| # | Quando | Etapa | Motivo | Tokens (entrada / saída) | Latência | Status |"
    )
    assert separator == "|--:|---|---|---|--:|--:|---|"
    assert first.count(" | ") == header.count(" | ")


def test_client_call_has_no_model_field_but_keeps_the_rest(client_rendered: str) -> None:
    first = _section(client_rendered, "### 1 · ", "### 2 · ")
    assert "| Modelo" not in first
    assert "| Operação | `squad_triage` · papel `triage` |" in first
    assert "| Tokens (entrada / saída) | 2\u2009310 / 100 |" in first
    assert "#### Prompt enviado" in first
    judge = _section(client_rendered, "### 6 · ", "### 7 · ")
    assert "| Formato pedido | `verdict` |" in judge


def test_client_error_shows_only_the_exception_class(client_rendered: str) -> None:
    timeline = _section(client_rendered, "## Linha do tempo", "## Como ler")
    assert "**Erro** (sem saída)\n\n````text\nNotFoundError\n````" in timeline
    assert "Error code" not in client_rendered
    assert "o tipo do erro" in client_rendered.split("## Como ler", 1)[1]


def test_error_class_is_the_text_before_the_first_colon() -> None:
    assert error_class("RateLimitError: 429: too many") == "RateLimitError"
    assert error_class("SemDoisPontos") == "SemDoisPontos"
    assert error_class(None) == "erro não informado"
    assert error_class(": só mensagem") == "erro não informado"


def test_operator_render_is_the_default() -> None:
    assert render_report(RUN, SUGGESTION, SESSION_CALLS, GENERATED) == render_report(
        RUN, SUGGESTION, SESSION_CALLS, GENERATED, for_client=False
    )
