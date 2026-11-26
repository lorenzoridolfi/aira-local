"""The question of an open gate reaches the canvas: in the detail's ``paused_gate`` and in the
``gate`` frame of the stream, the same for a client that arrives mid-session."""

from app.modules.orchestration.application.use_cases.session_stream import (
    GetSessionDetailUseCase,
    SessionStreamUseCase,
)
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.domain.session_stream import StreamGrant
from app.modules.orchestration.domain.step import GATE_QUESTION_KEY_PART, RunStep, StepKind
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts

from .conftest import TENANT, principal
from .test_session_gate import detail, paused_run, stream

__all__ = ["detail", "stream"]

QUESTION: JsonObject = {
    "prompt": "Qual recorte seguimos?",
    "multi": False,
    "options": [
        {"id": "a", "label": "Foco em PJ", "description": "O painel lê só PJ."},
        {"id": "b", "label": "Foco em PF", "description": ""},
    ],
}


async def store_question(ports: FakePorts, run_id: EntityId, question: JsonValue) -> None:
    """What the engine writes before closing a phase that pauses: the question step."""
    now = ports.clock.now()
    step = RunStep.begin_phase_scoped(
        step_id=ports.ids.new_id(),
        run_id=run_id,
        sequence=9_998,
        kind=StepKind.ORCHESTRATION,
        phase_key="abertura",
        now=now,
        key_parts=(GATE_QUESTION_KEY_PART,),
    )
    artifact = Artifact.create(
        artifact_id=ports.ids.new_id(),
        run_id=run_id,
        step_id=step.id,
        content={"kind": "pergunta_do_gate", "question": question},
        now=now,
    )
    async with ports.uow_factory() as uow:
        await uow.steps.add(step)
        await uow.artifacts.put(artifact)
        step.succeed_with_artifact(
            summary="pergunta", artifact_id=artifact.id, usage=Usage.zero(), now=now
        )
        await uow.steps.save(step)
        await uow.commit()


async def gate_frame(stream: SessionStreamUseCase, run_id: EntityId) -> JsonObject:
    async for frame in stream.frames(StreamGrant(run_id, TENANT)):
        if frame.event == "gate":
            return frame.data
    raise AssertionError("the stream sent no gate")


async def test_the_gate_carries_the_stored_question(
    ports: FakePorts, detail: GetSessionDetailUseCase, stream: SessionStreamUseCase
) -> None:
    run_id = await paused_run(ports)
    await store_question(ports, run_id, QUESTION)

    found = await detail.execute(run_id, principal())

    assert found.paused_gate is not None
    assert found.paused_gate.to_json() == {
        "kind": "review",
        "phase_id": "abertura",
        "question": QUESTION,
    }
    assert await gate_frame(stream, run_id) == found.paused_gate.to_json()


async def test_a_degraded_question_leaves_the_gate_without_one(
    ports: FakePorts, detail: GetSessionDetailUseCase, stream: SessionStreamUseCase
) -> None:
    run_id = await paused_run(ports)
    await store_question(ports, run_id, None)

    found = await detail.execute(run_id, principal())

    assert found.paused_gate is not None and found.paused_gate.question is None
    assert await gate_frame(stream, run_id) == {"kind": "review", "phase_id": "abertura"}


async def test_an_unreadable_question_is_ignored(
    ports: FakePorts, detail: GetSessionDetailUseCase
) -> None:
    run_id = await paused_run(ports)
    await store_question(ports, run_id, {"prompt": "?", "multi": False, "options": []})

    found = await detail.execute(run_id, principal())

    assert found.paused_gate is not None and found.paused_gate.question is None
