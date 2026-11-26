"""Fixtures shared by the run use case tests: fake ports, a published workflow, principals."""

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal

import pytest

from app.modules.orchestration.application.use_cases.cancel_run import CancelRunUseCase
from app.modules.orchestration.application.use_cases.human_requests import (
    AnswerHumanRequestUseCase,
    ListHumanRequestsUseCase,
)
from app.modules.orchestration.application.use_cases.run_queries import (
    GetArtifactUseCase,
    GetRunUseCase,
    ListRunStepsUseCase,
    ListRunsUseCase,
)
from app.modules.orchestration.application.use_cases.start_run import StartRunUseCase
from app.modules.orchestration.domain.run import RunEngineKind, RunLimits
from app.modules.orchestration.domain.workflow import MethodRef, Workflow, WorkflowStep
from app.shared.application.principal import Principal
from tests.fakes.conformance import FakePorts, build_fake_ports

TENANT = "tenant-a"
OTHER_TENANT = "tenant-b"
ALL_SCOPES = frozenset({"runs:read", "runs:write"})
MAX_INPUT_BYTES = 1024
EVENT_STREAM_TTL = timedelta(hours=24)

DEFAULT_LIMITS = RunLimits(
    max_steps=50,
    max_total_tokens=500_000,
    max_cost_usd=Decimal("5.00"),
    max_repeated_delegations=2,
)


def principal(
    tenant_id: str = TENANT, sub: str = "user-1", scopes: frozenset[str] = ALL_SCOPES
) -> Principal:
    return Principal(sub=sub, tenant_id=tenant_id, scopes=scopes)


def step(ordinal: int, key: str, methods: frozenset[MethodRef] = frozenset()) -> WorkflowStep:
    return WorkflowStep(
        ordinal=ordinal,
        key=key,
        goal=f"goal {key}",
        allowed_methods=methods,
        completion_criteria=f"done {key}",
        max_delegations=3,
    )


ANALYST = frozenset({MethodRef("analyst", "analyze")})


def make_workflow(
    *,
    key: str = "squad-exemplo",
    workflow_id: int = 10,
    steps: tuple[WorkflowStep, ...] | None = None,
) -> Workflow:
    return Workflow(
        id=workflow_id,
        key=key,
        version=1,
        name="Squad exemplo",
        steps=steps or (step(0, "abertura"), step(1, "analise", ANALYST)),
        is_active=True,
    )


@dataclass
class UseCases:
    ports: FakePorts
    start: StartRunUseCase
    get: GetRunUseCase
    list_runs: ListRunsUseCase
    list_steps: ListRunStepsUseCase
    get_artifact: GetArtifactUseCase
    cancel: CancelRunUseCase
    list_humans: ListHumanRequestsUseCase
    answer: AnswerHumanRequestUseCase


def build_use_cases(ports: FakePorts) -> UseCases:
    return UseCases(
        ports=ports,
        start=StartRunUseCase(
            uow_factory=ports.uow_factory,
            workflows=ports.workflows,
            audience=ports.audience,
            dossiers=ports.dossiers,
            notifier=ports.notifier,
            idempotency=ports.idempotency,
            clock=ports.clock,
            ids=ports.ids,
            default_limits=DEFAULT_LIMITS,
            max_input_bytes=MAX_INPUT_BYTES,
            engine_default=RunEngineKind.LOOP,
        ),
        get=GetRunUseCase(uow_factory=ports.uow_factory, workflows=ports.workflows),
        list_runs=ListRunsUseCase(uow_factory=ports.uow_factory),
        list_steps=ListRunStepsUseCase(uow_factory=ports.uow_factory),
        get_artifact=GetArtifactUseCase(uow_factory=ports.uow_factory),
        cancel=CancelRunUseCase(
            uow_factory=ports.uow_factory,
            events=ports.events,
            notifier=ports.notifier,
            clock=ports.clock,
            event_stream_ttl=EVENT_STREAM_TTL,
        ),
        list_humans=ListHumanRequestsUseCase(uow_factory=ports.uow_factory),
        answer=AnswerHumanRequestUseCase(
            uow_factory=ports.uow_factory, notifier=ports.notifier, clock=ports.clock
        ),
    )


@pytest.fixture
def ports() -> FakePorts:
    fake = build_fake_ports()
    fake.workflows.add(make_workflow())
    fake.dossiers.add_dossier(1, "Mercado", ["texto um"])
    fake.dossiers.add_dossier(2, "Concorrência", ["texto dois"])
    fake.dossiers.add_dossier(3, "Privado do B", ["segredo"], tenant_id=OTHER_TENANT)
    return fake


@pytest.fixture
def uc(ports: FakePorts) -> UseCases:
    return build_use_cases(ports)
