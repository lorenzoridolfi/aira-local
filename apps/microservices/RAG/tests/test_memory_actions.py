"""Exercise pure memory graph state helpers."""

import pytest

from domain.agent_memory import InvalidArgument
from services.agent_memory import (
    merge_memory_results,
    select_memory_inputs,
)


def test_memory_result_and_input_conflicts_are_rejected() -> None:
    """Reject conflicting branch results, missing selectors and overlapping fields."""
    with pytest.raises(InvalidArgument, match="Conflicting memory results"):
        merge_memory_results({"phase": "left"}, {"phase": "right"})
    with pytest.raises(InvalidArgument, match="input is unavailable"):
        select_memory_inputs({}, {"query": "missing.value"})
    with pytest.raises(InvalidArgument, match="fields overlap"):
        select_memory_inputs(
            {"first": "value", "second": "other"},
            {"request": "first", "request.child": "second"},
        )
    with pytest.raises(InvalidArgument, match="fields overlap"):
        select_memory_inputs(
            {"first": "value", "second": "other"},
            {"request.child": "first", "request": "second"},
        )


def test_memory_message_selector_creates_stable_reference() -> None:
    """Convert selected graph material into one stable user reference message."""
    first = select_memory_inputs(
        {"artifacts": [{"id": "artifact-1"}]},
        {"messages": "artifacts"},
    )
    second = select_memory_inputs(
        {"artifacts": [{"id": "artifact-1"}]},
        {"messages": "artifacts"},
    )
    assert first == second
    assert first["messages"][0]["role"] == "user"
