"""RAG-04: the Markdown a finished session leaves in the client corpus."""

from app.modules.orchestration.domain.session_knowledge import (
    html_to_text,
    session_knowledge_text,
    session_knowledge_title,
)


def test_html_to_text_keeps_blocks_and_drops_scripts() -> None:
    html = (
        "<html><head><style>p{}</style><title>x</title></head><body>"
        "<h1>Recomendação</h1><p>Lançar   o produto&nbsp;em Q3.</p>"
        "<script>alert(1)</script><table><tr><td>Receita</td><td>10</td></tr></table>"
        "</body></html>"
    )
    assert html_to_text(html) == "Recomendação\nLançar o produto em Q3.\n| Receita | 10"


def test_text_has_one_section_per_phase_and_the_deliverable() -> None:
    text = session_knowledge_text(
        squad_name="Comitê de oportunidades",
        challenge="Vale lançar o produto?",
        phases=[("Enquadramento", "O problema é margem."), ("Vazia", "  ")],
        deliverable_html="<p>Sim, em Q3.</p>",
    )
    assert text == (
        "# Comitê de oportunidades\n\n**Desafio:** Vale lançar o produto?\n\n"
        "## Enquadramento\n\nO problema é margem.\n\n## Entregável\n\nSim, em Q3."
    )


def test_nothing_concluded_is_an_empty_text() -> None:
    assert (
        session_knowledge_text(squad_name="S", challenge="c", phases=[], deliverable_html=None)
        == ""
    )


def test_title_clips_the_challenge() -> None:
    title = session_knowledge_title("Squad", "palavra " * 40)
    assert title.startswith("Entregável · Squad · palavra")
    assert title.endswith("…") and len(title) < 120
    assert session_knowledge_title("Squad", "") == "Entregável · Squad"
