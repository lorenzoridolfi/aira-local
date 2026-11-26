import math
from itertools import pairwise

import pytest

from app.modules.dossiers.domain.chunking import estimate_tokens, split_markdown
from app.shared.domain.errors import ValidationError


def _paragraph(words: int, word: str = "palavra") -> str:
    return " ".join(f"{word}{i}" for i in range(words))


def test_estimate_tokens_is_ceil_of_chars_over_four() -> None:
    assert estimate_tokens("") == 0
    assert estimate_tokens("abc") == 1
    assert estimate_tokens("abcd") == 1
    assert estimate_tokens("abcde") == 2
    text = "x" * 3201
    assert estimate_tokens(text) == math.ceil(3201 / 4)


def test_empty_or_blank_text_has_no_chunks() -> None:
    assert split_markdown("") == []
    assert split_markdown("   \n\n  ") == []


def test_plain_text_without_headings_is_one_chunk_with_empty_path() -> None:
    chunks = split_markdown("Um texto curto.\n\nOutro parágrafo.")
    assert len(chunks) == 1
    assert chunks[0].section_path == ()
    assert chunks[0].ordinal == 0
    assert "Um texto curto." in chunks[0].content
    assert "Outro parágrafo." in chunks[0].content
    assert chunks[0].token_count == estimate_tokens(chunks[0].content)


def test_splits_by_headings_and_tracks_section_path() -> None:
    text = (
        "# Banco\n\nIntro do banco.\n\n"
        "## Crédito\n\nTexto de crédito.\n\n"
        "### PJ\n\nTexto de PJ.\n\n"
        "## Câmbio\n\nTexto de câmbio.\n"
    )
    chunks = split_markdown(text)
    paths = [c.section_path for c in chunks]
    assert paths == [
        ("Banco",),
        ("Banco", "Crédito"),
        ("Banco", "Crédito", "PJ"),
        ("Banco", "Câmbio"),
    ]
    assert [c.ordinal for c in chunks] == [0, 1, 2, 3]
    assert "Texto de câmbio." in chunks[3].content
    assert "Texto de crédito." not in chunks[3].content


def test_heading_without_body_does_not_create_a_chunk() -> None:
    chunks = split_markdown("# Raiz\n\n## Filho\n\nConteúdo.\n")
    assert [c.section_path for c in chunks] == [("Raiz", "Filho")]


def test_headings_inside_fenced_code_are_ignored() -> None:
    text = "# Seção\n\n```\n# não é cabeçalho\n```\n\nFim.\n"
    chunks = split_markdown(text)
    assert len(chunks) == 1
    assert chunks[0].section_path == ("Seção",)
    assert "# não é cabeçalho" in chunks[0].content


def test_large_section_is_split_near_target_with_overlap() -> None:
    paragraphs = [_paragraph(60, word=f"p{n}w") for n in range(40)]
    text = "# Grande\n\n" + "\n\n".join(paragraphs)
    chunks = split_markdown(text, target_tokens=200, overlap_tokens=30)

    assert len(chunks) > 3
    assert all(c.section_path == ("Grande",) for c in chunks)
    # Each chunk stays near the target: target plus the overlap prefix (plus a word of slack).
    assert all(c.token_count <= 200 + 30 + 10 for c in chunks)
    # Consecutive chunks overlap: the start of a chunk repeats the end of the previous one.
    # Every chunk repeats its heading so the passage keeps its context when retrieved alone.
    assert all(c.content.startswith("# Grande\n\n") for c in chunks)
    for previous, current in pairwise(chunks):
        body = current.content.removeprefix("# Grande\n\n")
        first_words = body.split()[:3]
        assert all(word.startswith("p") and "w" in word for word in first_words)
        assert " ".join(first_words) in previous.content
    # Nothing is lost: every paragraph's last word appears somewhere.
    joined = " ".join(c.content for c in chunks)
    for n in range(40):
        assert f"p{n}w59" in joined


def test_paragraph_bigger_than_target_is_cut_at_whitespace() -> None:
    text = _paragraph(1000)
    chunks = split_markdown(text, target_tokens=100, overlap_tokens=10)
    assert len(chunks) > 5
    for chunk in chunks:
        for token in chunk.content.split():
            assert token.startswith("palavra")
            assert token[len("palavra") :].isdigit()


def test_no_overlap_when_zero() -> None:
    paragraphs = [_paragraph(50, word=f"q{n}w") for n in range(10)]
    chunks = split_markdown("\n\n".join(paragraphs), target_tokens=150, overlap_tokens=0)
    joined_len = sum(len(c.content.split()) for c in chunks)
    assert joined_len == 500


@pytest.mark.parametrize(("target", "overlap"), [(0, 0), (100, 100), (100, -1)])
def test_invalid_parameters_are_rejected(target: int, overlap: int) -> None:
    with pytest.raises(ValidationError):
        split_markdown("texto", target_tokens=target, overlap_tokens=overlap)
