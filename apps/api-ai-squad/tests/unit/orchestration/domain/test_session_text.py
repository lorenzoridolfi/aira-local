"""Ports of the legacy v2 text helpers.

Cases marked "legacy" mirror ``apps/api-ai-squad/tests/test_sanitize.py``,
``test_v2_runner_regex.py`` and ``test_v2_runner_execucao.py``. Output parity with the legacy
functions was also checked offline over 20k random inputs (T3 report).
"""

import pytest

from app.modules.orchestration.domain.session_text import (
    ADJUSTMENT_HEADING,
    RECORD_HEADING,
    LensContribution,
    cap,
    clean_dash,
    compile_record,
    compose_prior,
    direct_for,
    header_of,
    join_contribs,
    phase_units,
    phase_word_cap,
    prior_blocks_for,
    record_of,
    sanitize,
    slice_lens,
    strip_declarations,
    strip_doc_fence,
    summary_of,
    with_adjustment,
)

# ── sanitize (legacy test_sanitize.py) ───────────────────────────────────────


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (
            "A operação trava a diversificação — e a confiança não está dada.",
            "A operação trava a diversificação, e a confiança não está dada.",
        ),
        ("Negócios entre empresas — clientes B2B.", "Negócios entre empresas, clientes B2B."),
        ("palavra—colada", "palavra, colada"),
        ("horizontal bar ― aqui", "horizontal bar, aqui"),
    ],
)
def test_clean_dash(raw: str, expected: str) -> None:
    assert clean_dash(raw) == expected


def test_clean_dash_keeps_en_dash_and_hyphen() -> None:
    assert clean_dash("30\u201369 anos, pt-BR") == "30\u201369 anos, pt-BR"
    assert clean_dash("") == ""


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("```markdown\n# Priorização\n\n- item\n```", "# Priorização\n\n- item"),
        ("```\n# Doc\n```\n", "# Doc"),
        ("# Doc\n\n```js\ncode\n```\n\nfim", "# Doc\n\n```js\ncode\n```\n\nfim"),
        ("```markdown\n# Doc\n\n```js\ncode\n```\n```", "# Doc\n\n```js\ncode\n```"),
        ("# Título normal\n\ntexto", "# Título normal\n\ntexto"),
        ("", ""),
    ],
)
def test_strip_doc_fence(raw: str, expected: str) -> None:
    assert strip_doc_fence(raw) == expected


def test_sanitize_strips_doc_fence() -> None:
    out = sanitize("<think>plano</think>```markdown\n# Fase\n\ntexto — final.\n```")
    assert out == "# Fase\n\ntexto, final."


def test_sanitize_strips_think_and_dash() -> None:
    out = sanitize("<think>raciocínio interno</think>Resposta final — direto ao ponto.")
    assert out == "Resposta final, direto ao ponto."


def test_sanitize_multiline_think_case_insensitive() -> None:
    assert sanitize("<THINK>a\nb</THINK>\n  ok  ") == "ok"


# ── summary / header / record (legacy test_v2_runner_regex + execucao) ───────


def test_summary_stops_at_next_section() -> None:
    artefato = "## Contexto\nirrelevante\n\n## Resumo\nA conclusão.\n\n## Anexos\nlixo\n"
    assert summary_of(artefato) == "A conclusão."


def test_summary_any_heading_level_and_case() -> None:
    assert summary_of("### RESUMO\ncorpo\n#### Depois\nx\n") == "corpo"


def test_summary_crosses_blank_lines() -> None:
    assert summary_of("## Resumo\na\n\n\nb\n## Fim\n") == "a\n\n\nb"


def test_summary_prefers_record_header() -> None:
    texto = f"A conclusão é X.\n\n{RECORD_HEADING}\n\nlente A disse...\n"
    assert summary_of(texto).startswith("A conclusão é X.")
    assert "lente A disse" not in summary_of(texto)


def test_summary_falls_back_to_resumo_block() -> None:
    assert summary_of("## Resumo\nO essencial.\n\n## Detalhes\nlongo\n") == "O essencial."


def test_summary_without_marker_returns_text() -> None:
    assert summary_of("texto solto") == "texto solto"
    assert summary_of("") == ""


def test_summary_is_capped() -> None:
    assert summary_of("x" * 50, max_chars=10) == "x" * 10 + "\n\n[…]"


def test_header_and_record_split() -> None:
    texto = f"Cabeça.\n\n{RECORD_HEADING}\n\n### Ana (market)\nfala"
    assert header_of(texto) == "Cabeça."
    assert record_of(texto) == "### Ana (market)\nfala"
    # Empty header (orchestrator failed) or no record: the whole text.
    vazio = f"\n{RECORD_HEADING}\ncorpo"
    assert header_of(vazio) == vazio
    assert record_of("sem registro") == "sem registro"


def test_cap() -> None:
    assert cap("abc", 3) == "abc"
    assert cap("abc   def", 6) == "abc\n\n[…]"


# ── prior (LG-10, D-10) ──────────────────────────────────────────────────────


def test_direct_for() -> None:
    assert direct_for("synthesis") == 3
    assert direct_for("synthesis", synthesis_direct=5) == 5
    assert direct_for("parallel-inquiry") == 1
    assert direct_for("frame-challenge") == 1


def test_prior_blocks_for_takes_all_in_order() -> None:
    blocks = [("f1", "Enquadramento", "a"), ("f2", "Ideias", "b")]
    assert prior_blocks_for(blocks) == [("Enquadramento", "a"), ("Ideias", "b")]
    assert prior_blocks_for([]) == []


def test_compose_prior_empty() -> None:
    assert compose_prior([]) == ""


def test_compose_prior_last_direct_older_summarized() -> None:
    blocks = [
        ("F1", "## Resumo\nresumo um\n## Resto\nlongo um"),
        ("F2", "## Resumo\nresumo dois\n## Resto\nlongo dois"),
    ]
    out = compose_prior(blocks, direct=1)
    assert out == ("## F1\nresumo um\n\n## F2\n## Resumo\nresumo dois\n## Resto\nlongo dois")
    # direct covering everything: all whole; direct=0 behaves like 1.
    assert "longo um" in compose_prior(blocks, direct=3)
    assert compose_prior(blocks, direct=0) == out


def test_compose_prior_record_flag_and_caps() -> None:
    art = f"Cabeça.\n\n{RECORD_HEADING}\n\nregistro verbatim"
    assert compose_prior([("F", art)]) == "## F\nCabeça."
    assert compose_prior([("F", art)], record=True) == "## F\nregistro verbatim"
    capped = compose_prior([("F", "y" * 20)], direct_max_chars=5)
    assert capped == "## F\n" + "y" * 5 + "\n\n[…]"
    older = compose_prior([("A", "z" * 20), ("B", "b")], summary_max_chars=4)
    assert older.startswith("## A\nzzzz\n\n[…]")


def test_compose_prior_keeps_the_gate_adjustment_of_a_summarized_phase() -> None:
    # HITL-05/DD-3: the adjustment of an OLD phase survives its summary, right after it.
    blocks = [
        ("Enquadrar", "## Resumo\nproblema X\n## Resto\nlongo"),
        ("Ideias", "## Resumo\nideias\n## Resto\nmais"),
    ]
    out = compose_prior(blocks, direct=1, adjustments={0: "O problema é Y."})
    assert out.startswith(f"## Enquadrar\nproblema X\n\n{ADJUSTMENT_HEADING}\nO problema é Y.\n\n")
    assert "longo" not in out
    # Without adjustments the bytes are the same as before (goldens untouched).
    assert compose_prior(blocks, direct=1, adjustments={}) == compose_prior(blocks, direct=1)


def test_with_adjustment() -> None:
    assert with_adjustment("texto", None) == "texto"
    assert with_adjustment("texto", "novo") == f"texto\n\n{ADJUSTMENT_HEADING}\nnovo"


# ── slice_lens ───────────────────────────────────────────────────────────────


def test_slice_lens_drops_other_known_roles_only() -> None:
    texto = (
        "## Fase\nintro\n"
        "### Ana (market)\nfala da ana\n"
        "### Caio (ops)\nfala do caio\n"
        "### G1, Conceito\nconceito\n"
        "### Zé (externo)\nfala do zé"
    )
    out = slice_lens(texto, "market", {"market", "ops"})
    assert "fala da ana" in out
    assert "fala do caio" not in out
    assert "conceito" in out  # unit heading reopens the flow
    assert "fala do zé" in out  # unknown role is kept


def test_slice_lens_noop_without_roles_or_text() -> None:
    assert slice_lens("### Ana (ops)\nx", "market", set()) == "### Ana (ops)\nx"
    assert slice_lens("", "market", {"ops"}) == ""


# ── strip_declarations (legacy test_v2_runner_regex) ─────────────────────────


def test_strip_declarations_keeps_prose_drops_table() -> None:
    persona = (
        "Você é o avaliador.\n\n"
        "## Seus dossiês\n"
        "| dossiê | fatia |\n"
        "| bnpl | 2.1 |\n"
        "Sua âncora é X.\n\n"
        "## Postura\nCética.\n"
    )
    limpa = strip_declarations(persona)
    assert "| dossiê | fatia |" not in limpa
    assert "## Seus dossiês" not in limpa
    assert "Sua âncora é X." in limpa
    assert "## Postura" in limpa


def test_strip_declarations_instruments_until_end() -> None:
    assert strip_declarations("Corpo.\n\n## Seus instrumentos\n| x |\n") == "Corpo."


def test_strip_declarations_ignores_other_heading_level() -> None:
    assert strip_declarations("### Seus dossiês\n| x |") == "### Seus dossiês\n| x |"


def test_strip_declarations_removes_authoring_comment() -> None:
    out = strip_declarations("Corpo.\n<!-- nota do designer -->\nMais corpo.\n")
    assert "nota do designer" not in out
    assert out == "Corpo.\nMais corpo."


# ── contributions ────────────────────────────────────────────────────────────


def test_compile_record_verbatim_with_authorship() -> None:
    contribs = [
        LensContribution("Ana", "market", "  fala um \n"),
        LensContribution("Caio", "ops", "fala dois", ok=False),
    ]
    assert compile_record(contribs) == "### Ana (market)\nfala um\n\n### Caio (ops)\nfala dois"
    assert compile_record([]) == ""


def test_join_contribs_share_and_total_cap() -> None:
    assert join_contribs([]) == ""
    contribs = [LensContribution("A", "r", "a" * 30), LensContribution("B", "r", "b" * 30)]
    # Share = max(section, context // n) = max(10, 50 // 2) = 25.
    out = join_contribs(contribs, section_max_chars=10, context_max_chars=50)
    assert out.startswith("### A (r)\n" + "a" * 25 + "\n\n[…]")
    assert out.endswith("\n\n[…]")
    assert len(out) <= 50 + len("\n\n[…]")
    # Fits: untouched.
    small = join_contribs([LensContribution("A", "r", "ok")])
    assert small == "### A (r)\nok"


# ── word cap and units (D-9, D-10) ───────────────────────────────────────────


def test_phase_word_cap_is_the_spawn_setting() -> None:
    assert phase_word_cap(0) == 0
    assert phase_word_cap(400) == 400


def test_phase_units_is_one() -> None:
    assert phase_units() == 1
