"""The method's ``gera`` and ``validacao-humana`` travel in the contract (wave B), so the
Studio's "GET → edit → PUT" keeps them."""

import pytest
from pydantic import ValidationError

from app.modules.admin.domain.entities import (
    HumanValidation,
    MethodBody,
    MethodKind,
    ValidationDegree,
)
from app.modules.admin.interfaces.http.schemas import MethodIn

BODY = MethodBody(
    slug="guiding-criteria",
    name="Critérios",
    kind=MethodKind.FRAMEWORK,
    generates=("matriz-de-decisao",),
    human_validation=HumanValidation(ValidationDegree.SUGGESTED, "o cliente valida"),
)


def test_the_sheet_carries_them_and_its_echo_is_the_same_method() -> None:
    sheet = MethodIn(**MethodIn.fields_of(BODY)).model_dump(mode="json")

    assert sheet["generates"] == ["matriz-de-decisao"]
    assert sheet["human_validation"] == {"degree": "sugerida", "reason": "o cliente valida"}
    assert MethodIn.model_validate(sheet).to_domain() == BODY


def test_absent_is_none_and_an_unknown_degree_is_422() -> None:
    plain = MethodIn(slug="swot", name="SWOT", kind=MethodKind.TECHNIQUE).to_domain()
    assert (plain.generates, plain.human_validation) == ((), None)

    with pytest.raises(ValidationError):
        MethodIn.model_validate(
            {
                "slug": "x",
                "name": "X",
                "kind": "technique",
                "human_validation": {"degree": "talvez", "reason": "r"},
            }
        )
