"""T10/T11: the ``graph`` engine end to end over Postgres (LG-01 to LG-04, LG-12), plus the
template deliverable node of wave 2 (W6: DLV-01, DLV-07, ST-01).

The squad is written by the admin write path (``admin_seed.opportunity_committee``: framing,
a parallel phase, a round-robin, an ``all`` phase and a synthesis). Containers come from
``build_container`` with ``LLM_PROVIDER=fake``, so the real ``SessionPhaseService``, the SQL
adapters and the LangGraph executor run as in production.
"""

import asyncio
import json
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.bootstrap.container import Container
from app.modules.orchestration.application.engine.run_engine import ExecutionEnd
from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.run import RunStatus
from tests.integration.catalog.admin_seed import (
    AdminSeeder,
    opportunity_committee,
    readout_squad,
)
from tests.integration.worker.conftest import (
    PRINCIPAL,
    ContainerFactory,
    eventually,
    start_runs,
)

SQUAD = "opportunity-committee"
PHASES = ["enquadrar", "divergir", "debate", "todos", "sintese"]
LAST_LENS = "Persona do usuário"  # the lens of ``voz-do-usuario`` in the ``todos`` phase


@pytest.fixture
async def committee(db: AsyncEngine) -> AsyncEngine:
    await opportunity_committee(AdminSeeder(db, async_sessionmaker(db, expire_on_commit=False)))
    return db


class GatedLlm:
    """The fake gateway that counts participant calls; ``hold`` blocks the matching lens."""

    def __init__(self, inner: LlmGateway, *, hold: str | None = None) -> None:
        self._inner = inner
        self._hold = hold
        self.participant_calls: list[str] = []
        self.held = asyncio.Event()

    async def complete(self, request: LlmRequest) -> LlmResult:
        system = request.messages[0].content if request.messages else ""
        if request.call_role is LlmCallRole.PARTICIPANT:
            self.participant_calls.append(system.split("\n", 1)[0])
            if self._hold is not None and system.startswith(self._hold):
                self.held.set()
                await asyncio.Event().wait()
        return await self._inner.complete(request)


def gate_llm(container: Container, *, hold: str | None = None) -> GatedLlm:
    service: Any = container.graph_engine._api
    gated = GatedLlm(service._llm, hold=hold)
    service._llm = gated
    return gated


async def start_graph_run(container: Container) -> UUID:
    result = await container.orchestration.start_run.execute(
        StartRunCommand(
            workflow_key=SQUAD, dossier_ids=(), input={"challenge": "Entrar em open finance?"}
        ),
        PRINCIPAL,
    )
    return result.run_id


async def graph_steps(db: AsyncEngine, run_id: UUID) -> list[tuple[str, str, str, int]]:
    """``(kind, phase, status, attempts)`` in sequence order."""
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT kind, workflow_step_key, status, attempts FROM ai_crew.orch_run_step"
                " WHERE run_id = :r ORDER BY sequence"
            ),
            {"r": run_id},
        )
        return [(str(k), str(p), str(s), int(a)) for k, p, s, a in rows]


async def run_row(db: AsyncEngine, run_id: UUID) -> tuple[str, str, int]:
    async with db.connect() as conn:
        row = (
            await conn.execute(
                text(
                    "SELECT status, engine, current_step_index FROM ai_crew.orch_run WHERE id = :r"
                ),
                {"r": run_id},
            )
        ).one()
    return str(row[0]), str(row[1]), int(row[2])


async def phase_artifacts(db: AsyncEngine, run_id: UUID) -> dict[str, dict[str, Any]]:
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT s.workflow_step_key, a.content FROM ai_crew.orch_run_step s"
                " JOIN ai_crew.orch_artifact a ON a.id = s.artifact_id"
                " WHERE s.run_id = :r AND s.kind = 'PHASE' ORDER BY s.sequence"
            ),
            {"r": run_id},
        )
        return {str(key): dict(content) for key, content in rows}


async def test_a_graph_run_completes_with_one_phase_artifact_per_phase(
    committee: AsyncEngine, make_container: ContainerFactory
) -> None:
    container = await make_container("graph-a", app_mode="api", run_engine_default="graph")
    run_id = await start_graph_run(container)

    result = await container.run_executor.execute(run_id, owner="graph-a")

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    assert await run_row(committee, run_id) == ("COMPLETED", "graph", len(PHASES))
    artifacts = await phase_artifacts(committee, run_id)
    assert list(artifacts) == PHASES
    assert artifacts["divergir"]["contributors"] == ["Estrategista", "Cético"]  # seat order
    assert artifacts["divergir"]["contributors_total"] == 2
    steps = await graph_steps(committee, run_id)
    assert {s[2:] for s in steps} == {("SUCCEEDED", 1)}
    kinds = [kind for kind, *_ in steps]
    assert kinds.count("LENS") == 2 + 4  # divergir + todos
    assert kinds.count("TURN") == 2 * 2  # debate: 2 rounds x 2 members
    assert kinds.count("PHASE") == len(PHASES)


async def test_a_killed_graph_run_resumes_without_recalling_the_finished_lenses(
    committee: AsyncEngine, make_container: ContainerFactory
) -> None:
    first = await make_container("graph-killed", app_mode="api", run_engine_default="graph")
    held = gate_llm(first, hold=LAST_LENS)
    run_id = await start_graph_run(first)

    execution = asyncio.create_task(first.run_executor.execute(run_id, owner="graph-killed"))

    async def three_lenses_of_todos_done() -> bool:
        steps = await graph_steps(committee, run_id)
        done = [s for s in steps if s[:3] == ("LENS", "todos", "SUCCEEDED")]
        return held.held.is_set() and len(done) == 3

    await eventually(three_lenses_of_todos_done, within=60)
    execution.cancel()  # the worker goes down mid fan-out
    with pytest.raises(asyncio.CancelledError):
        await execution
    assert (await run_row(committee, run_id))[0] == "QUEUED"  # lease released, requeued
    before = await graph_steps(committee, run_id)
    assert ("LENS", "todos", "RUNNING", 1) in before

    second = await make_container("graph-resumer", app_mode="api", run_engine_default="graph")
    counted = gate_llm(second)
    result = await second.run_executor.execute(run_id, owner="graph-resumer")

    assert result.status is RunStatus.COMPLETED
    # Only the interrupted lens is called again; the framing, the parallel phase, the debate
    # and the three finished lenses of ``todos`` are read back from ``orch_run_step``.
    assert counted.participant_calls == [LAST_LENS]
    after = await graph_steps(committee, run_id)
    todos = [s for s in after if s[:2] == ("LENS", "todos")]
    assert sorted(s[3] for s in todos) == [1, 1, 1, 2]
    assert {s[2] for s in after} == {"SUCCEEDED"}
    assert list(await phase_artifacts(committee, run_id)) == PHASES


async def test_the_worker_runs_loop_and_graph_runs_side_by_side(
    committee: AsyncEngine, make_container: ContainerFactory
) -> None:
    creator = await make_container("graph-api", app_mode="api", run_engine_default="graph")
    worker = await make_container("mixed-worker")  # RUN_ENGINE_DEFAULT=loop
    graph_run = await start_graph_run(creator)
    (loop_run,) = await start_runs(worker, 1)
    await worker.start()

    async def both_completed() -> bool:
        statuses = [(await run_row(committee, r))[0] for r in (graph_run, loop_run)]
        return statuses == ["COMPLETED", "COMPLETED"]

    await eventually(both_completed, within=90)

    assert (await run_row(committee, graph_run))[1] == "graph"
    assert (await run_row(committee, loop_run))[1] == "loop"
    assert list(await phase_artifacts(committee, graph_run)) == PHASES
    loop_kinds = {kind for kind, *_ in await graph_steps(committee, loop_run)}
    assert loop_kinds == {"ORCHESTRATION", "TASK"}


# ── wave 2 (W6): the deliverable node between the last phase and finish ───────

READOUT_SQUAD = "squad-com-readout"
READOUT_PATH = "readouts/readout-integracao.html"
READOUT_EXAMPLE = {
    "titulo": "Título curto do entregável",
    "recomendacao": {"principal": "o que recomendar", "racional": "por quê"},
}


async def deliverable_artifact(db: AsyncEngine, run_id: UUID) -> dict[str, Any]:
    async with db.connect() as conn:
        (content,) = (
            await conn.execute(
                text(
                    "SELECT a.content FROM ai_crew.orch_run_step s"
                    " JOIN ai_crew.orch_artifact a ON a.id = s.artifact_id"
                    " WHERE s.run_id = :r AND s.kind = 'DELIVERABLE'"
                    " AND s.workflow_step_key = '__deliverable__' AND s.status = 'SUCCEEDED'"
                ),
                {"r": run_id},
            )
        ).one()
    return dict(content)


async def test_a_graph_run_with_a_readout_template_completes_with_the_deliverable(
    db: AsyncEngine, make_container: ContainerFactory
) -> None:
    seeder = AdminSeeder(db, async_sessionmaker(db, expire_on_commit=False))
    await seeder.visual_artifact(
        READOUT_PATH,
        "<h1>{{ titulo }}</h1><p>{{ meta.recipe }}</p>",
        category="readout",
        context_schema=json.dumps(READOUT_EXAMPLE, ensure_ascii=False),
    )
    await readout_squad(
        seeder,
        READOUT_SQUAD,
        readout_template=READOUT_PATH,
        recipe_origin="opportunity-committee",
        agent_method=("metodo-readout", "# Método\n\nPasso 1."),
    )
    container = await make_container("graph-readout", app_mode="api", run_engine_default="graph")
    run_id = (
        await container.orchestration.start_run.execute(
            StartRunCommand(
                workflow_key=READOUT_SQUAD, dossier_ids=(), input={"challenge": "Vale a pena?"}
            ),
            PRINCIPAL,
        )
    ).run_id

    result = await container.run_executor.execute(run_id, owner="graph-readout")

    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    # The last close_phase left the run at index == len(phases); finish completed it.
    assert await run_row(db, run_id) == ("COMPLETED", "graph", 1)
    content = DeliverableArtifactContent.from_json(await deliverable_artifact(db, run_id))
    assert content.rendered
    assert content.html == "<h1>Título curto do entregável</h1><p>opportunity-committee</p>"
    data: dict[str, Any] = dict(content.data or {})
    assert data["meta"]["recipe"] == "opportunity-committee"
    kinds = [kind for kind, *_ in await graph_steps(db, run_id)]
    assert kinds[-1] == "DELIVERABLE"

    detail = await container.orchestration.get_session_detail.execute(run_id, PRINCIPAL)
    assert detail.readout_format == "html" and detail.readout == content.html
    assert detail.deliverable == content
