"""A ``DeliverableService`` (wrapped by a ``SessionPhaseService``) over the in-memory fakes.

The run is seeded as the ``graph`` engine leaves it after the last phase: ``RUNNING``, one
``PHASE`` step per closed phase and the ``LENS`` steps of each phase, with their artifacts. The
LLM is a :class:`RoutedLlm`: each request is answered by the first rule of its role whose needle
is in the user message (the structuring waves run in parallel, so a queue would be racy).
"""

import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, cast

from app.modules.orchestration.application.engine.deliverable.inputs import PriorSettings
from app.modules.orchestration.application.engine.deliverable.prompt_builder import (
    build_deliverable_prompts,
)
from app.modules.orchestration.application.engine.deliverable.service import (
    DeliverableService,
    DeliverableSettings,
)
from app.modules.orchestration.application.engine.phases.prompts import (
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.service import (
    PhaseServiceSettings,
    SessionPhaseService,
)
from app.modules.orchestration.application.engine.phases.steps import (
    PhaseSteps,
    StepsSettings,
    lens_sequence,
    phase_sequence,
)
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    PhaseExecutionApi,
    seat_key,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.readout_bundle import GateConfig
from app.modules.orchestration.domain.run import Run, RunStatus, Usage
from app.modules.orchestration.domain.session_plan import PhaseSpec, Seat, SessionPlan
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.shared.domain.ids import EntityId
from tests.fakes.clock import FakeClock, SequentialIdGenerator
from tests.fakes.deliverable_catalog import (
    InMemoryDeliverableCatalog,
    InMemorySourceCatalog,
    RecordingTemplateRenderer,
)
from tests.fakes.lease import InMemoryLeaseManager
from tests.fakes.llm import fake_usage
from tests.fakes.messaging import InMemoryRunEventStream
from tests.fakes.orchestration_store import InMemoryUnitOfWorkFactory
from tests.fakes.session_catalog import InMemorySessionCatalog, InMemorySessionMaterial
from tests.unit.orchestration.application.engine.helpers import make_run
from tests.unit.orchestration.application.engine.phases.phase_harness import CountingLimiter

OWNER = "worker-1"
WORKFLOW_ID = 10
TENANT = "tenant-a"
CHALLENGE = "Como um banco médio pode monetizar o Open Finance com crédito para PMEs?"
NOW = datetime(2026, 10, 9, 15, 30, tzinfo=UTC)
READOUT_PATH = "readouts/readout-teste.html"
RUBRIC_METHOD = "readout-workshop"

type Answer = LlmResult | BaseException | Callable[[LlmRequest], LlmResult]


def answer(content: str | dict[str, Any]) -> LlmResult:
    """A text answer (a JSON object is serialized), or a structured one for the judge."""
    body = content if isinstance(content, str) else json.dumps(content, ensure_ascii=False)
    return LlmResult(deployment="fake", usage=fake_usage(), latency_ms=1, text=body)


def structured_answer(output: dict[str, Any]) -> LlmResult:
    return LlmResult(deployment="fake", usage=fake_usage(), latency_ms=1, output=output)


def data_of(content: DeliverableArtifactContent | None) -> dict[str, Any]:
    """The ``data`` of a rendered deliverable, as the free-form dict the template got."""
    assert content is not None and content.data is not None
    return cast(dict[str, Any], content.data)


def user_of(request: LlmRequest) -> str:
    return request.messages[-1].content


def system_of(request: LlmRequest) -> str:
    return request.messages[0].content


@dataclass
class _Rule:
    role: LlmCallRole
    needle: str
    answers: list[Answer]
    repeat: bool


class RoutedLlm:
    """Answers each request by the first matching rule of its role; records every request."""

    def __init__(self) -> None:
        self.rules: list[_Rule] = []
        self.requests: list[LlmRequest] = []

    def route(self, role: LlmCallRole, needle: str, *answers: Answer) -> None:
        """Answer in order; the last answer repeats once the others are used."""
        self.rules.append(_Rule(role, needle, list(answers), repeat=True))

    def once(self, role: LlmCallRole, needle: str, *answers: Answer) -> None:
        """Answer in order, then the rule is exhausted (the next rule matches)."""
        self.rules.append(_Rule(role, needle, list(answers), repeat=False))

    def requests_for(self, role: LlmCallRole, needle: str = "") -> list[LlmRequest]:
        return [r for r in self.requests if r.call_role is role and needle in user_of(r)]

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.requests.append(request)
        user = user_of(request)
        for rule in self.rules:
            if rule.role is not request.call_role or rule.needle not in user or not rule.answers:
                continue
            response = rule.answers[0] if rule.repeat and len(rule.answers) == 1 else None
            if response is None:
                response = rule.answers.pop(0)
            if isinstance(response, BaseException):
                raise response
            if isinstance(response, LlmResult):
                return response
            return response(request)
        raise AssertionError(f"RoutedLlm: no rule for {request.call_role}: {user[:300]!r}")


@dataclass(frozen=True, slots=True)
class SeedLens:
    name: str
    role: str
    text: str
    ok: bool = True
    citations: tuple[str, ...] = ()

    @property
    def key(self) -> str:
        return self.name.lower().replace(" ", "-")


@dataclass(frozen=True, slots=True)
class SeedPhase:
    key: str
    name: str
    primitive: str
    text: str
    artifact: str | None = None
    contributors_ok: int = 0
    contributors_total: int = 0
    phase_ok: bool = True
    lenses: tuple[SeedLens, ...] = ()


def seat_of(lens: SeedLens) -> Seat:
    return Seat(expert_key=lens.key, version=1, name=lens.name, role_id=lens.role, persona="")


def plan_of(
    phases: Sequence[SeedPhase],
    *,
    squad_name: str = "Comitê de Oportunidades",
    orchestrator_title: str = "Facilitadora",
) -> SessionPlan:
    return SessionPlan(
        squad_name=squad_name,
        orchestrator_title=orchestrator_title,
        language="pt-BR",
        phases=tuple(
            PhaseSpec(
                key=p.key,
                name=p.name,
                ordinal=index,
                primitive=p.primitive,
                members=tuple(seat_of(lens) for lens in p.lenses),
                artifact=p.artifact,
            )
            for index, p in enumerate(phases)
        ),
    )


@dataclass
class DeliverableHarness:
    phases: Sequence[SeedPhase]
    example: dict[str, Any] | None
    gate: GateConfig = field(default_factory=GateConfig)
    rubric: str | None = None
    recipe: str | None = "opportunity-committee"
    renderer: RecordingTemplateRenderer = field(default_factory=RecordingTemplateRenderer)
    settings: DeliverableSettings = field(default_factory=DeliverableSettings)
    acervo: Sequence[tuple[str, str, str]] = ()
    squad_name: str = "Comitê de Oportunidades"
    orchestrator_title: str = "Facilitadora"
    challenge: str = CHALLENGE
    challenge_context: str | None = None
    """The attachments' context the run input carries (ANX-07); ``None`` = no attachment."""
    now: datetime = NOW

    llm: Any = None
    """Any ``LlmGateway``; ``None`` = a fresh :class:`RoutedLlm`."""

    def __post_init__(self) -> None:
        self.plan = plan_of(
            self.phases, squad_name=self.squad_name, orchestrator_title=self.orchestrator_title
        )
        self.clock = FakeClock(self.now)
        self.ids = SequentialIdGenerator()
        self.uow_factory = InMemoryUnitOfWorkFactory()
        self.lease = InMemoryLeaseManager(self.uow_factory.state, self.clock)
        self.catalog = InMemorySessionCatalog()
        self.catalog.add(WORKFLOW_ID, self.plan)
        self.deliverables = InMemoryDeliverableCatalog()
        if self.example is not None:
            self.deliverables.add_artifact(
                READOUT_PATH,
                "<html>{{ titulo }}</html>",
                category="readout",
                context_schema=json.dumps(self.example, ensure_ascii=False),
            )
        if self.rubric is not None:
            self.deliverables.add_method(RUBRIC_METHOD, self.rubric)
        self.deliverables.add_squad(
            WORKFLOW_ID,
            readout_path=READOUT_PATH if self.example is not None else None,
            recipe=self.recipe,
            gate=self.gate,
            rubric_method=RUBRIC_METHOD if self.rubric is not None else None,
        )
        self.sources = InMemorySourceCatalog()
        for slug, filename, body in self.acervo:
            self.sources.add_slice(slug, filename, body)
        self.llm = self.llm if self.llm is not None else RoutedLlm()
        self.limiter = CountingLimiter()
        self.events = InMemoryRunEventStream()
        steps_settings = StepsSettings(max_step_attempts=3, event_stream_ttl=timedelta(hours=1))
        self.service = DeliverableService(
            steps=PhaseSteps(
                uow_factory=self.uow_factory,
                events=self.events,
                clock=self.clock,
                ids=self.ids,
                settings=steps_settings,
            ),
            catalog=self.catalog,
            deliverables=self.deliverables,
            sources=self.sources,
            renderer=self.renderer,
            llm=self.llm,
            rate_limiter=self.limiter,
            prompts=build_deliverable_prompts(),
            clock=self.clock,
            settings=self.settings,
        )
        self.phase_service = SessionPhaseService(
            uow_factory=self.uow_factory,
            catalog=self.catalog,
            material=InMemorySessionMaterial(),
            llm=self.llm,
            rate_limiter=self.limiter,
            prompts=build_session_prompt_builder(SessionPromptConfig()),
            events=self.events,
            clock=self.clock,
            ids=self.ids,
            settings=PhaseServiceSettings(),
            deliverable=self.service,
        )
        self.api: PhaseExecutionApi = self.phase_service

    async def start_run(self) -> EntityId:
        run_input: dict[str, Any] = {"challenge": self.challenge}
        if self.challenge_context is not None:
            run_input["challenge_context"] = self.challenge_context
        run = make_run(
            workflow_id=WORKFLOW_ID,
            tenant_id=TENANT,
            input=run_input,
            now=self.clock.now(),
        )
        async with self.uow_factory() as uow:
            await uow.runs.add(run)
            await uow.commit()
        assert await self.lease.acquire(run.id, owner=OWNER, ttl=timedelta(seconds=60))
        await self._seed(run.id)
        self.uow_factory.state.runs[run.id].current_step_index = len(self.phases)
        return run.id

    async def _seed(self, run_id: EntityId) -> None:
        async with self.uow_factory() as uow:
            for index, phase in enumerate(self.phases):
                for member, lens in enumerate(phase.lenses):
                    seat = seat_of(lens)
                    content: JsonObject = {
                        "text": lens.text,
                        "ok": lens.ok,
                        "agent_name": lens.name,
                        "role": lens.role,
                        "seat_key": seat_key(seat),
                    }
                    step = RunStep.begin_phase_scoped(
                        step_id=self.ids.new_id(),
                        run_id=run_id,
                        sequence=lens_sequence(index, member),
                        kind=StepKind.LENS,
                        phase_key=phase.key,
                        now=self.clock.now(),
                        key_parts=(seat.role_id, seat.expert_key),
                        participant_key=seat.expert_key,
                        participant_version=seat.version,
                    )
                    await self._finish(uow, step, content, lens.citations)
                step = RunStep.begin_phase_scoped(
                    step_id=self.ids.new_id(),
                    run_id=run_id,
                    sequence=phase_sequence(index),
                    kind=StepKind.PHASE,
                    phase_key=phase.key,
                    now=self.clock.now(),
                )
                artifact = PhaseArtifactContent(
                    text=phase.text,
                    primitive=phase.primitive,
                    contributors=tuple(lens.name for lens in phase.lenses),
                    contributors_ok=phase.contributors_ok,
                    contributors_total=phase.contributors_total,
                    phase_ok=phase.phase_ok,
                )
                await self._finish(uow, step, artifact.to_json(), ())
            await uow.commit()

    async def _finish(
        self, uow: Any, step: RunStep, content: JsonObject, citations: tuple[str, ...]
    ) -> None:
        artifact = Artifact.create(
            artifact_id=self.ids.new_id(),
            run_id=step.run_id,
            step_id=step.id,
            content=content,
            now=self.clock.now(),
        )
        await uow.artifacts.put(artifact)
        step.succeed_with_artifact(
            summary="ok",
            artifact_id=artifact.id,
            usage=Usage.zero(),
            now=self.clock.now(),
            citations=citations,
        )
        await uow.steps.add(step)

    async def build(self, run_id: EntityId) -> DeliverableArtifactContent | None:
        return await self.api.build_deliverable(run_id, owner=OWNER)

    def cancel(self, run_id: EntityId) -> None:
        run = self.uow_factory.state.runs[run_id]
        run.cancel(now=self.clock.now())
        run.version += 1

    # --- inspection -----------------------------------------------------------------

    def run(self, run_id: EntityId) -> Run:
        return self.uow_factory.state.runs[run_id]

    def status(self, run_id: EntityId) -> RunStatus:
        return self.run(run_id).status

    def deliverable_steps(self, run_id: EntityId) -> list[RunStep]:
        return [
            s
            for s in self.uow_factory.state.steps.values()
            if s.run_id == run_id and s.kind is StepKind.DELIVERABLE
        ]

    def stored(self, step: RunStep) -> JsonObject:
        assert step.artifact_id is not None
        return self.uow_factory.state.artifacts[step.artifact_id].content


__all__ = [
    "CHALLENGE",
    "NOW",
    "OWNER",
    "DeliverableHarness",
    "PriorSettings",
    "RoutedLlm",
    "SeedLens",
    "SeedPhase",
    "answer",
    "data_of",
    "plan_of",
    "structured_answer",
    "system_of",
    "user_of",
]
