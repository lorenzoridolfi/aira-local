"""Material helpers of the session engine: slice refs and the legacy cleaning (LG-13)."""

import pytest

from app.modules.orchestration.domain.session_material import (
    clean_method_body,
    clean_slice_body,
    slice_ref,
    split_slice_ref,
)


def test_slice_ref_is_the_legacy_dossier_slash_file_format() -> None:
    assert slice_ref("setor-financeiro", "estrutura.md") == "setor-financeiro/estrutura.md"
    assert split_slice_ref("setor-financeiro/estrutura.md") == ("setor-financeiro", "estrutura.md")
    assert split_slice_ref("  dos / a.md ") == ("dos", "a.md")


@pytest.mark.parametrize(
    "ref", ["", "estrutura.md", "/a.md", "dos/", "dos/sub/a.md", "../a.md", "dos/.env"]
)
def test_malformed_refs_are_rejected(ref: str) -> None:
    assert split_slice_ref(ref) is None


def test_slice_cleaning_matches_the_legacy_strip_noise() -> None:
    raw = (
        "---\n"
        "dossier: setor-financeiro\n"
        "slice: estrutura\n"
        "sources:\n"
        "  - BCB 2025\n"
        "---\n"
        "<!-- Binding agente↔slice vive em ## Seus dossiês -->\n"
        "# Estrutura\n\n\n\n"
        "Bancos dominam.<!-- nota -->\n"
    )

    assert clean_slice_body(raw) == (
        "---\nsources:\n  - BCB 2025\n---\n# Estrutura\n\nBancos dominam."
    )


def test_slice_frontmatter_with_only_authoring_keys_disappears() -> None:
    assert clean_slice_body("---\ndossier: d\nslice: s\n---\n# T\ncorpo") == "# T\ncorpo"
    assert clean_slice_body(None) == ""


def test_method_cleaning_drops_the_frontmatter_only() -> None:
    raw = "---\nname: SWOT\nmodes: [divergir]\n---\n# SWOT\n\n<!-- fica -->\nPasso 1\n"

    assert clean_method_body(raw) == "# SWOT\n\n<!-- fica -->\nPasso 1"
    assert clean_method_body("Sem frontmatter") == "Sem frontmatter"
    assert clean_method_body(None) == ""
