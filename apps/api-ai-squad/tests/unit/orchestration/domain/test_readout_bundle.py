"""Pure helpers of the readout bundle (DLV-02): template indexing and the context example."""

import pytest

from app.modules.orchestration.domain.readout_bundle import (
    AmbiguousTemplateError,
    index_templates,
    parse_context_schema,
)
from app.shared.domain.errors import ValidationError


def test_templates_are_indexed_by_path_and_basename() -> None:
    assert index_templates(
        [("library/va/readout-x.html", "R"), ("library/va/_readout.html", "P")]
    ) == {
        "library/va/readout-x.html": "R",
        "readout-x.html": "R",
        "library/va/_readout.html": "P",
        "_readout.html": "P",
    }


def test_same_basename_with_the_same_body_is_not_ambiguous() -> None:
    assert index_templates([("a/_p.html", "P"), ("b/_p.html", "P")])["_p.html"] == "P"


def test_same_basename_with_different_bodies_is_refused() -> None:
    with pytest.raises(AmbiguousTemplateError, match=r"_p\.html"):
        index_templates([("a/_p.html", "P"), ("b/_p.html", "Q")])


def test_context_schema_parsing() -> None:
    assert parse_context_schema(None) == {}
    assert parse_context_schema("") == {}
    assert parse_context_schema('{"titulo": "x", "_opcionais": []}') == {
        "titulo": "x",
        "_opcionais": [],
    }
    with pytest.raises(ValidationError):
        parse_context_schema("{nope")
    with pytest.raises(ValidationError):
        parse_context_schema("[1]")
