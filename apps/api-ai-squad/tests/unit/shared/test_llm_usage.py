"""The usage scope of the cost ledger (spec LU-05, LU-06; design D-2, D-3)."""

import asyncio
import logging

import pytest

from app.shared.application.llm_usage import (
    KNOWN_OPERATIONS,
    OP_GROUNDING,
    OP_ROUND_ROBIN,
    current_usage_scope,
    usage_operation,
    usage_scope,
    user_id_from_sub,
)

TENANT = "11111111-1111-1111-1111-111111111111"
USER = "22222222-2222-2222-2222-222222222222"


def test_operations_keep_the_legacy_strings() -> None:
    """They feed ``llm_usage_events.operation``, already written by the legacy service."""
    assert KNOWN_OPERATIONS == (
        "squad_spawn",
        "squad_round_robin",
        "squad_orchestration",
        "squad_synthesis",
        "squad_quality_gate",
        "squad_grounding",
        "squad_chat",
        "squad_triage",
        "squad_studio_experts",
        "squad_attachment_summary",
    )


def test_scope_is_bound_only_inside_the_block() -> None:
    assert current_usage_scope() is None
    with usage_scope(tenant_id=TENANT, correlation_id="run-1", user_id=USER) as scope:
        assert current_usage_scope() == scope
        assert scope.operation is None
    assert current_usage_scope() is None


def test_scope_without_correlation_gets_its_own() -> None:
    with usage_scope(tenant_id=TENANT) as first:
        pass
    with usage_scope(tenant_id=TENANT) as second:
        pass
    assert first.correlation_id
    assert first.correlation_id != second.correlation_id


def test_operation_override_keeps_the_identity_and_is_undone() -> None:
    with usage_scope(tenant_id=TENANT, correlation_id="run-1", user_id=USER):
        with usage_operation(OP_ROUND_ROBIN):
            scope = current_usage_scope()
            assert scope is not None
            assert (scope.tenant_id, scope.correlation_id, scope.user_id) == (TENANT, "run-1", USER)
            assert scope.operation == OP_ROUND_ROBIN
            with usage_operation(OP_GROUNDING):
                assert current_usage_scope().operation == OP_GROUNDING  # type: ignore[union-attr]
            assert current_usage_scope().operation == OP_ROUND_ROBIN  # type: ignore[union-attr]
        assert current_usage_scope().operation is None  # type: ignore[union-attr]


def test_operation_override_without_scope_is_a_no_op() -> None:
    with usage_operation(OP_GROUNDING):
        assert current_usage_scope() is None


async def test_scope_reaches_tasks_created_inside_it() -> None:
    """The LangGraph lenses run as tasks: the scope opened around the run must reach them,
    each with its own operation override."""

    async def lens(operation: str | None) -> tuple[str | None, str | None]:
        await asyncio.sleep(0)
        if operation is None:
            scope = current_usage_scope()
            return (scope.correlation_id if scope else None, scope.operation if scope else None)
        with usage_operation(operation):
            await asyncio.sleep(0)
            scope = current_usage_scope()
            return (scope.correlation_id if scope else None, scope.operation if scope else None)

    with usage_scope(tenant_id=TENANT, correlation_id="run-1"):
        task = asyncio.create_task(lens(None))
        results = await asyncio.gather(lens(OP_ROUND_ROBIN), lens(None), task)

    assert list(results) == [("run-1", OP_ROUND_ROBIN), ("run-1", None), ("run-1", None)]


@pytest.mark.parametrize("sub", [USER, USER.upper(), f"  {USER}  "])
def test_uuid_sub_is_the_user_id(sub: str) -> None:
    assert user_id_from_sub(sub) == sub.strip()


@pytest.mark.parametrize("sub", [None, "", "   ", "108234987234", "google-oauth2|abc"])
def test_non_uuid_sub_is_no_user(sub: str | None, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING):
        assert user_id_from_sub(sub) is None
