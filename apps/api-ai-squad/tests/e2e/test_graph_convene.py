"""T14: the phase convocation end to end (spec ``api-ai-squad-v4-convocacao-da-fase``,
CONV-03, 05, 09, 11, 13, 15, 18).

Same committee and app as ``test_graph_session`` (admin-seeded squad, ``APP_MODE=all``,
``RUN_ENGINE_DEFAULT=graph``, ``LLM_PROVIDER=fake``). The container's fake gateway is wrapped
so the convocation of ``divergir`` answers what each test needs; every other call goes to the
fake. Nothing here creates or alters a table: the convocation is an ``ORCHESTRATION`` step
(kind accepted since ``v4_0001``) with its choice in ``orch_artifact``.
"""

import asyncio
import copy
import json
from collections.abc import Callable
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine
from testcontainers.community.redis import RedisContainer

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.domain.convocation import CONVENE_SCHEMA_NAME
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Usage
from tests.e2e.conftest import Api, ApiFactory, api_settings
from tests.e2e.test_graph_session import (
    COMMITTEE,
    PERSONAS,
    create,
    follow,
    gate_llm,
    pause_until_stopped,
    run_status,
    seed_committee,
    unpause,
)
from tests.e2e.test_human_and_events import parse_sse
from tests.fakes.tokens import TokenIssuer
from tests.integration.redis.conftest import redis_url

STRATEGIST = "estrategia/estrategista"
SKEPTIC = "critica/cetico"

type Answer = Callable[[str], JsonObject | None]


class ConveningLlm:
    """The container's fake, except the convocations ``answer`` returns a JSON for (the user
    prompt is the argument). Records every request."""

    def __init__(self, inner: LlmGateway, answer: Answer) -> None:
        self._inner = inner
        self._answer = answer
        self.requests: list[LlmRequest] = []

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.requests.append(request)
        fmt = request.response_format
        if fmt is not None and fmt.name == CONVENE_SCHEMA_NAME:
            # The convocation prompt is the first user message (a retry appends the rejected
            # answer and the correction after it).
            output = self._answer(request.messages[1].content)
            if output is not None:
                return LlmResult(
                    deployment="fake",
                    usage=Usage(input_tokens=10, output_tokens=5, llm_calls=1),
                    latency_ms=1,
                    output=output,
                )
        return await self._inner.complete(request)

    def convocations(self) -> list[LlmRequest]:
        return [
            r
            for r in self.requests
            if r.response_format is not None and r.response_format.name == CONVENE_SCHEMA_NAME
        ]

    def lens_prompts_of(self, persona: str) -> list[str]:
        return [
            "\n".join(m.content for m in r.messages)
            for r in self.requests
            if r.call_role is LlmCallRole.PARTICIPANT and r.messages[0].content.startswith(persona)
        ]


def wrap(api: Api, answer: Answer) -> ConveningLlm:
    service: Any = api.app.state.container.graph_engine._api
    wrapped = ConveningLlm(service._llm, answer)
    service._llm = wrapped
    return wrapped


def only_the_strategist_in_divergir(user: str) -> JsonObject | None:
    if "Fase a convocar: Divergir" not in user:
        return None  # the fake convenes ``todos`` (every seat, first method)
    return {
        "convocados": [
            {
                "assento": STRATEGIST,
                "metodos": [{"slug": "pre-mortem", "para_que": "Achar a falha da tese."}],
            }
        ],
        "dispensados": [{"assento": SKEPTIC, "motivo": "segredo: mirar PMEs"}],
        "justificativa": "segredo: mirar PMEs",
    }


def invalid_in_divergir(user: str) -> JsonObject | None:
    if "Fase a convocar: Divergir" not in user:
        return None
    return {"convocados": [{"assento": "fantasma/x", "metodos": []}], "dispensados": []}


async def api_with(
    start_api: ApiFactory,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
    **overrides: Any,
) -> Api:
    return await start_api(
        api_settings(
            migrated_database,
            issuer,
            redis=redis_url(redis_container),
            run_engine_default="graph",
            **overrides,
        )
    )


async def steps_of(db: AsyncEngine, run_id: UUID) -> list[tuple[str, str, int, str | None]]:
    """``(kind, phase, sequence, participant)`` of every step, in sequence order."""
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT kind, workflow_step_key, sequence, participant_key"
                " FROM ai_crew.orch_run_step WHERE run_id = :r ORDER BY sequence"
            ),
            {"r": run_id},
        )
        return [(str(k), str(w), int(s), p) for k, w, s, p in rows]


async def convocation_of(db: AsyncEngine, run_id: UUID, phase: str) -> dict[str, Any]:
    async with db.connect() as conn:
        content = (
            await conn.execute(
                text(
                    "SELECT a.content FROM ai_crew.orch_run_step s"
                    " JOIN ai_crew.orch_artifact a ON a.id = s.artifact_id"
                    " WHERE s.run_id = :r AND s.kind = 'ORCHESTRATION'"
                    " AND s.workflow_step_key = :p"
                ),
                {"r": run_id, "p": phase},
            )
        ).scalar_one()
    return dict(content)


async def test_the_orchestrator_convenes_divergir_and_the_lens_keeps_its_repertoire(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> None:
    api = await api_with(start_api, migrated_database, redis_container, issuer)
    await seed_committee(api)
    llm = wrap(api, only_the_strategist_in_divergir)

    session_id = await create(api)
    frames = await follow(api, session_id)
    run_id = UUID(session_id)

    assert await run_status(db, run_id) == ("COMPLETED", "graph")
    steps = await steps_of(db, run_id)
    # One convocation per lens phase, in slot 0 of its block, before its lenses (CONV-05).
    convenes = [(phase, seq) for kind, phase, seq, _ in steps if kind == "ORCHESTRATION"]
    assert convenes == [("divergir", 10_000), ("todos", 30_000)]
    lenses = [(phase, who) for kind, phase, _, who in steps if kind == "LENS"]
    assert [who for phase, who in lenses if phase == "divergir"] == ["estrategista"]
    assert len([1 for phase, _ in lenses if phase == "todos"]) == 4

    # The convened lens got its whole repertoire, whatever the answer said of methods
    # (MET-02, MET-03), and never the strategy (CONV-10).
    (prompt,) = [p for p in llm.lens_prompts_of(PERSONAS[0]) if "fase (Divergir)" in p]
    assert "`matriz-swot`" in prompt and "`pre-mortem`" in prompt
    assert "Achar a falha da tese." not in prompt
    assert "designou" not in prompt
    assert "segredo" not in prompt

    # No rationale leaves the artifact; the fake lens opens no method (MET-17).
    phases = {d["phase_id"]: d for name, d in frames if name == "phase"}
    assert phases["divergir"]["contributors"] == ["Estrategista"]
    assert "used_methods" not in phases["divergir"]
    assert "segredo" not in json.dumps(frames, ensure_ascii=False)
    stored = await convocation_of(db, run_id, "divergir")
    assert stored["rationale"] == "segredo: mirar PMEs"
    assert not stored["degraded"]


async def test_invalid_convocations_degrade_to_every_seat(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> None:
    api = await api_with(start_api, migrated_database, redis_container, issuer)
    await seed_committee(api)
    llm = wrap(api, invalid_in_divergir)

    session_id = await create(api)
    await follow(api, session_id)
    run_id = UUID(session_id)

    assert await run_status(db, run_id) == ("COMPLETED", "graph")
    divergir = [
        r for r in llm.convocations() if "Fase a convocar: Divergir" in r.messages[1].content
    ]
    assert len(divergir) == 3  # 1 + 2 retries (SESSION_CONVENE_MAX_ATTEMPTS)
    stored = await convocation_of(db, run_id, "divergir")
    assert (stored["degraded"], stored["reason"]) == (True, "invalid_output")
    lenses = [who for kind, phase, _, who in await steps_of(db, run_id) if kind == "LENS"]
    assert {"estrategista", "cetico"} <= set(lenses)


async def test_with_the_feature_off_no_phase_is_convened(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> None:
    api = await api_with(
        start_api, migrated_database, redis_container, issuer, session_convene=False
    )
    await seed_committee(api)

    session_id = await create(api)
    frames = await follow(api, session_id)
    run_id = UUID(session_id)

    assert await run_status(db, run_id) == ("COMPLETED", "graph")
    assert [s for s in await steps_of(db, run_id) if s[0] == "ORCHESTRATION"] == []
    assert all("used_methods" not in d for name, d in frames if name == "phase")


async def test_the_feature_adds_no_migration(db: AsyncEngine) -> None:
    """CONV-15: the schema head is still ``v4_0003``."""
    async with db.connect() as conn:
        head = (
            await conn.execute(text("SELECT version_num FROM ai_crew.alembic_version_v4"))
        ).scalar_one()
    assert head.startswith("v4_0003")


# ── spec ``api-ai-squad-v4-metodos-escolha-da-lente`` (T13) ──────────────────

RUNS = "/api/v1/runs"


def committee_with_cuts() -> dict[str, Any]:
    """The committee with the authored cut on three participant phases (MET-08..15):
    ``divergir`` keeps every method (null), ``todos`` opens at most one, and an extra lens
    phase ``explorar`` gets no method at all."""
    squad: dict[str, Any] = copy.deepcopy(COMMITTEE)
    phases: dict[str, dict[str, Any]] = {p["phase_id"]: p for p in squad["phases"]}
    phases["todos"]["inject_methods"] = 1
    phases["sintese"]["ordinal"] = 5
    squad["phases"].insert(
        4,
        {
            "phase_id": "explorar",
            "ordinal": 4,
            "name": "Explorar",
            "primitive": "diverge",
            "participants": ["estrategia"],
            "inject_methods": 0,
        },
    )
    return squad


def lens_prompt(llm: ConveningLlm, phase_name: str) -> str:
    (prompt,) = [p for p in llm.lens_prompts_of(PERSONAS[0]) if f"fase ({phase_name})" in p]
    return prompt


async def run_events(api: Api, run_id: UUID) -> list[tuple[str, dict[str, Any]]]:
    response = await api.client.get(f"{RUNS}/{run_id}/events", headers=api.headers())
    assert response.status_code == 200, response.text
    return [(str(e["event"]), json.loads(e["data"])) for e in parse_sse(response.text)]


async def test_the_authored_cut_reaches_each_lens_and_the_convocation_names_no_method(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> None:
    api = await api_with(start_api, migrated_database, redis_container, issuer)
    await seed_committee(api, committee_with_cuts())
    llm = wrap(api, lambda _: None)  # the fake convenes every seat

    session_id = await create(api)
    frames = await follow(api, session_id)
    run_id = UUID(session_id)

    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert await run_status(db, run_id) == ("COMPLETED", "graph")
    # null: the whole repertoire; 1: one opening of it; 0: no methods tool (MET-12..14).
    divergir = lens_prompt(llm, "Divergir")
    assert "(até 2 aberturas)" in divergir and "`pre-mortem`" in divergir
    assert "(até 1 aberturas)" in lens_prompt(llm, "Todos")
    explorar = lens_prompt(llm, "Explorar")
    assert "abrir_metodo" not in explorar and "`matriz-swot`" not in explorar

    # The convocation is seats only: no method in the prompt's answer nor the event (MET-01).
    decisions = [data for name, data in await run_events(api, run_id) if name == "decision.made"]
    assert len(decisions) == 3  # divergir, todos, explorar
    for decision in decisions:
        assert "methods" not in json.dumps(decision)
    stored = await convocation_of(db, run_id, "todos")
    assert stored["version"] == 2
    assert all(set(seat) == {"key"} for seat in stored["convened"])


def todos_lens(request: LlmRequest) -> bool:
    return request.call_role is LlmCallRole.PARTICIPANT and any(
        "fase (Todos)" in m.content for m in request.messages
    )


async def rewrite_as_format_1(db: AsyncEngine, run_id: UUID) -> int:
    """Every stored convocation of the run back to the format the designating engine wrote
    (``version: 1``, ``methods`` per convened seat)."""
    async with db.begin() as conn:
        rows = (
            await conn.execute(
                text(
                    "SELECT a.id, a.content FROM ai_crew.orch_run_step s"
                    " JOIN ai_crew.orch_artifact a ON a.id = s.artifact_id"
                    " WHERE s.run_id = :r AND s.kind = 'ORCHESTRATION'"
                ),
                {"r": run_id},
            )
        ).all()
        for artifact_id, content in rows:
            legacy = {
                **content,
                "version": 1,
                "convened": [
                    {
                        "key": seat["key"],
                        "methods": [{"slug": "pre-mortem", "para_que": "Designação antiga."}],
                    }
                    for seat in content["convened"]
                ],
            }
            await conn.execute(
                text("UPDATE ai_crew.orch_artifact SET content = CAST(:c AS jsonb) WHERE id = :i"),
                {"c": json.dumps(legacy, ensure_ascii=False), "i": artifact_id},
            )
    return len(rows)


async def test_a_run_convened_in_format_1_resumes_to_the_end(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> None:
    """MET-05: a convocation stored with designated methods is read back without them."""
    api = await api_with(start_api, migrated_database, redis_container, issuer)
    await seed_committee(api)
    gated = gate_llm(api, todos_lens)
    session_id = await create(api)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    await pause_until_stopped(api, session_id, gated)

    # The lenses cut by the pause stay ``RUNNING``; the resumed session retries them.
    assert await rewrite_as_format_1(db, run_id) == 2  # divergir and todos

    llm = wrap(api, lambda _: None)
    assert (await unpause(api, session_id))["status"] == "running"
    frames = await follow(api, session_id)

    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert await run_status(db, run_id) == ("COMPLETED", "graph")
    assert llm.convocations() == []  # the stored convocations were reused, not asked again
    assert "Designação antiga." not in json.dumps(frames, ensure_ascii=False)
    assert all("Designação antiga." not in p for p in llm.lens_prompts_of(PERSONAS[0]))
