import pytest

from app.shared.application.principal import Principal
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ConflictError,
    DomainError,
    ForbiddenError,
    InvalidTransitionError,
    LeaseLostError,
)


def test_principal_scopes() -> None:
    principal = Principal(sub="u1", tenant_id="t1", scopes=frozenset({"runs:read"}))

    assert principal.has_scope("runs:read")
    assert not principal.has_scope("catalog:admin")
    principal.require_scope("runs:read")
    with pytest.raises(ForbiddenError, match="catalog:admin"):
        principal.require_scope("catalog:admin")


@pytest.mark.parametrize(
    "error", [InvalidTransitionError, ConcurrentModificationError, LeaseLostError]
)
def test_conflict_family(error: type[DomainError]) -> None:
    instance = error("boom")

    assert isinstance(instance, ConflictError)
    assert instance.message == "boom"
    assert instance.code != ConflictError.code
