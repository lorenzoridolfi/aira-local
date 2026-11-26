"""Squad audience domain rules (D-10, AUD-05)."""

import pytest

from app.modules.admin.domain.audience import (
    SquadAudience,
    normalize_tenant_ids,
    squad_visible,
)
from app.shared.domain.errors import ValidationError


def test_normalize_trims_and_dedupes() -> None:
    assert normalize_tenant_ids([" a", "b", "a "]) == frozenset({"a", "b"})
    assert normalize_tenant_ids([]) == frozenset()


def test_normalize_rejects_blank_ids() -> None:
    with pytest.raises(ValidationError):
        normalize_tenant_ids(["a", " "])


@pytest.mark.parametrize(
    ("all_clients", "tenant_ids", "unscoped", "visible"),
    [
        (False, (), False, False),  # Interno
        (False, (), True, True),  # MJV sem cliente sees the internal ones
        (True, (), False, True),  # Geral
        (False, ("t",), False, True),  # associated
        (False, ("u",), False, False),  # another customer's
    ],
)
def test_squad_visible(
    all_clients: bool, tenant_ids: tuple[str, ...], unscoped: bool, visible: bool
) -> None:
    assert (
        squad_visible(
            all_clients=all_clients, tenant_ids=tenant_ids, tenant_id="t", unscoped=unscoped
        )
        is visible
    )


def test_internal_audience() -> None:
    assert SquadAudience().is_internal
    assert not SquadAudience(all_clients=True).is_internal
    assert SquadAudience(frozenset({"b", "a"})).sorted_tenant_ids == ["a", "b"]
