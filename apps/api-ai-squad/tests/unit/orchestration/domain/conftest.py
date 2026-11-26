from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

import pytest

from app.modules.orchestration.domain.run import Run, RunLimits

T0 = datetime(2026, 10, 5, 12, 0, tzinfo=UTC)
RUN_ID = UUID("01920000-0000-7000-8000-000000000001")
OWNER = "host:1:abc"


def make_limits(**overrides: object) -> RunLimits:
    values: dict[str, object] = {
        "max_steps": 50,
        "max_total_tokens": 500_000,
        "max_cost_usd": Decimal("5.00"),
        "max_repeated_delegations": 2,
    }
    values.update(overrides)
    return RunLimits(**values)  # type: ignore[arg-type]


def make_run(**overrides: object) -> Run:
    values: dict[str, object] = {
        "run_id": RUN_ID,
        "workflow_id": 10,
        "workflow_key": "squad-exemplo",
        "workflow_version": 1,
        "tenant_id": "tenant-a",
        "dossier_ids": (1, 2),
        "input": {"briefing": "x"},
        "limits": make_limits(),
        "created_by": "user-1",
        "client_request_id": None,
        "now": T0,
    }
    values.update(overrides)
    return Run.create(**values)  # type: ignore[arg-type]


def running_run() -> Run:
    run = make_run()
    run.start(owner=OWNER, lease_expires_at=T0 + timedelta(seconds=120), now=T0)
    return run


@pytest.fixture
def run() -> Run:
    return make_run()
