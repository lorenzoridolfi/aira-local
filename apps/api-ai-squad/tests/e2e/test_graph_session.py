"""T14: a ``graph`` session end to end (acceptance criteria 1 and 3 of spec
``api-ai-squad-v4-motor-langgraph``).

The squad is written THROUGH the admin HTTP API (``POST /api/v1/admin/{methods,dossiers,
agents,squads}`` as ``mjv-admin``), shaped like the legacy ``opportunity-committee``: a
frame-challenge, a parallel phase seated by ``role_id``, a round-robin seated by agent slug,
an ``all`` phase and a synthesis. The real app runs the worker (``APP_MODE=all``) with
``RUN_ENGINE_DEFAULT=graph`` and ``LLM_PROVIDER=fake``; the session is created by
``POST /squad/v1/session`` and followed by its SSE until ``ended``.

The fake gateway of the container is wrapped (``GatedLlm``) to hold one call: the first one,
so the stream is open before any phase runs (and sees every ``progress``), or a round-robin
turn, so the session is cancelled while that turn is in flight.
"""

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker
from testcontainers.community.redis import RedisContainer

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmRequest,
    LlmResult,
)
from tests.e2e.conftest import Api, ApiFactory, api_settings
from tests.fakes.tokens import TokenIssuer
from tests.integration.catalog.admin_seed import AdminSeeder
from tests.integration.redis.conftest import redis_url

ADMIN = "/api/v1/admin"
PATH = "/squad/v1/session"
SQUAD = "opportunity-committee"
CHALLENGE = "Entrar em open finance agora?"
PHASES = ["enquadrar", "divergir", "debate", "todos", "sintese"]
PERSONAS = (
    "Persona do estrategista",
    "Persona do cético",
    "Persona do analista",
    "Persona do usuário",
    "Persona do sintetizador",
)

# ── the library, as the admin front posts it ─────────────────────────────────

METHODS = [
    {
        "slug": "matriz-swot",
        "name": "Matriz SWOT",
        "kind": "technique",
        "body": "---\nname: Matriz SWOT\nmodes: [divergir]\n---\n# Matriz SWOT\n\nPasso 1: forças.",
    },
    {
        "slug": "pre-mortem",
        "name": "pre-mortem",
        "kind": "technique",
        "body": "# Pre-mortem\n\nImagine que falhou.",
    },
]
DOSSIERS = [
    {
        "slug": "setor-financeiro",
        "name": "Setor-Financeiro",
        "slices": [
            {
                "filename": "tendencias.md",
                "slice": "tendencias",
                "ordinal": 0,
                "body": "# Tendências\nOpen finance.",
            },
            {
                "filename": "estrutura.md",
                "slice": "estrutura",
                "ordinal": 1,
                "body": "# Estrutura\n\nBancos dominam.",
            },
            {
                "filename": "regulacao.md",
                "slice": "regulacao",
                "ordinal": 2,
                "body": "# Regulação\nResolução 1.",
            },
        ],
    },
    {
        "slug": "oportunidade",
        "name": "Oportunidade",
        "slices": [
            {"filename": "mercado.md", "slice": "mercado", "ordinal": 0, "body": "# Mercado"},
            {"filename": "contexto.md", "slice": "contexto", "ordinal": 1, "body": "# Contexto"},
        ],
    },
]
AGENTS = [
    {
        "slug": "estrategista",
        "name": "Estrategista",
        "archetype": "expert",
        "persona": PERSONAS[0],
        "uses_methods": True,
        "uses_dossiers": True,
        "methods": [
            {
                "method_slug": "matriz-swot",
                "ordinal": 0,
                "purpose": "Mapear o terreno",
                "modes": ["Divergir", "convergir"],
            },
            {"method_slug": "pre-mortem", "ordinal": 1},
        ],
        "dossiers": [
            {
                "dossier_slug": "setor-financeiro",
                "slices": [
                    {"filename": "tendencias.md", "purpose": "Para ler o movimento"},
                    {"filename": "estrutura.md", "purpose": "Para o mapa"},
                ],
            }
        ],
    },
    {
        "slug": "cetico",
        "name": "Cético",
        "archetype": "expert",
        "persona": PERSONAS[1],
        "uses_methods": True,
        "uses_dossiers": True,
        "methods": [{"method_slug": "pre-mortem", "ordinal": 0, "purpose": "Atacar a tese"}],
        "dossiers": [{"dossier_slug": "setor-financeiro"}],
    },
    {
        "slug": "analista-financeiro",
        "name": "Analista financeiro",
        "archetype": "expert",
        "persona": PERSONAS[2],
        "methods": [{"method_slug": "matriz-swot", "ordinal": 0}],
        "dossiers": [{"dossier_slug": "setor-financeiro"}],
    },
    {
        "slug": "voz-do-usuario",
        "name": "Voz do usuário",
        "archetype": "expert",
        "persona": PERSONAS[3],
        "uses_dossiers": True,
        "dossiers": [{"dossier_slug": "setor-financeiro"}],
    },
    {
        "slug": "sintetizador",
        "name": "Sintetizador",
        "archetype": "expert",
        "persona": PERSONAS[4],
    },
]
COMMITTEE = {
    "slug": SQUAD,
    "name": "Comitê de oportunidade",
    "language": "pt-BR",
    "orchestrator_title": "Presidente do comitê",
    "context": "Banco médio avaliando open finance.",
    "posture": ["Seja direto", "Sem jargão"],
    "synthesizer_fallback_agent_slug": "sintetizador",
    "roles": [
        {"role_id": "estrategia", "ordinal": 0},
        {"role_id": "critica", "ordinal": 1},
        {"role_id": "financas", "ordinal": 2},
        {"role_id": "usuario", "ordinal": 3},
    ],
    "members": [
        {"agent_slug": "estrategista", "role_id": "estrategia", "ordinal": 0},
        {
            "agent_slug": "cetico",
            "role_id": "critica",
            "ordinal": 1,
            "dossier_slug": "oportunidade",
        },
        {"agent_slug": "analista-financeiro", "role_id": "financas", "ordinal": 2},
        {"agent_slug": "voz-do-usuario", "role_id": "usuario", "ordinal": 3},
    ],
    "phases": [
        {
            "phase_id": "enquadrar",
            "ordinal": 0,
            "name": "Enquadrar",
            "primitive": "frame-challenge",
            "gate": "Briefing aprovado",
            "tasks": {"orchestrator": "Reformule o desafio", "orchestrator_auto": "Siga"},
        },
        {
            "phase_id": "divergir",
            "ordinal": 1,
            "name": "Divergir",
            "primitive": "diverge",
            "participants": ["estrategia", "critica"],
            "tasks": {"estrategia": "Mapeie", "cetico": "Ataque", "extra": 3},
            "budget": 2,
        },
        {
            "phase_id": "debate",
            "ordinal": 2,
            "name": "Debate",
            "primitive": "round-robin",
            "participants": ["estrategista", "analista-financeiro"],
            "rounds": ["abertura", "replica"],
            "variant": "duelo",
            "consolidate": "record",
            "writer": "orchestrator",
        },
        {
            "phase_id": "todos",
            "ordinal": 3,
            "name": "Todos",
            "primitive": "converge",
            "participants": ["all"],
            "consolidate": "none",
        },
        {"phase_id": "sintese", "ordinal": 4, "name": "Síntese", "primitive": "synthesis"},
    ],
}


# Wave 2 (W6): the committee linked to a readout template. The admin has no write path for
# visual artifacts (it links one by path), so the template row is seeded by SQL.
READOUT_PATH = "readouts/readout-comite.html"
READOUT_HTML = "<h1>{{ titulo }}</h1><p>{{ recomendacao.principal }}</p>"
READOUT_EXAMPLE = {
    "titulo": "Título curto do entregável",
    "recomendacao": {"principal": "o que recomendar", "racional": "por quê"},
}
COMMITTEE_WITH_READOUT = {
    **COMMITTEE,
    "recipe_origin": SQUAD,
    "readout_template": READOUT_PATH,
}


async def seed_readout_template(db: AsyncEngine) -> None:
    await AdminSeeder(db, async_sessionmaker(db, expire_on_commit=False)).visual_artifact(
        READOUT_PATH,
        READOUT_HTML,
        category="readout",
        context_schema=json.dumps(READOUT_EXAMPLE, ensure_ascii=False),
    )


async def seed_committee(api: Api, squad: dict[str, Any] = COMMITTEE) -> None:
    headers = api.headers(roles=("mjv-admin",))
    for path, bodies in (
        ("methods", METHODS),
        ("dossiers", DOSSIERS),
        ("agents", AGENTS),
        ("squads", [squad]),
    ):
        for body in bodies:
            response = await api.client.post(f"{ADMIN}/{path}", json=body, headers=headers)
            assert response.status_code == 201, (path, response.text)
    # Created without a customer the squad is Interno (D-2): open it to every customer, as the
    # Studio does (AUD-05), so the customers' sessions below may run it.
    response = await api.client.put(
        f"/squad/catalog/squads/{squad['slug']}/audience",
        json={"tenantIds": [], "allClients": True},
        headers=headers,
    )
    assert response.status_code == 200, response.text


# ── the gated fake LLM ───────────────────────────────────────────────────────


class GatedLlm:
    """Wraps the container's fake gateway; holds the first call ``hold`` matches until
    :attr:`release` is set."""

    def __init__(self, inner: LlmGateway, hold: Callable[[LlmRequest], bool]) -> None:
        self._inner = inner
        self._hold = hold
        self._used = False
        self.held = asyncio.Event()
        self.release = asyncio.Event()

    async def complete(self, request: LlmRequest) -> LlmResult:
        if not self._used and self._hold(request):
            self._used = True
            self.held.set()
            await self.release.wait()
        return await self._inner.complete(request)


def gate_llm(api: Api, hold: Callable[[LlmRequest], bool]) -> GatedLlm:
    service: Any = api.app.state.container.graph_engine._api
    gated = GatedLlm(service._llm, hold)
    service._llm = gated
    return gated


def system_of(request: LlmRequest) -> str:
    return request.messages[0].content if request.messages else ""


def first_call(_: LlmRequest) -> bool:
    return True


def analyst_turn(request: LlmRequest) -> bool:
    # ``analista-financeiro`` first speaks in the round-robin ``debate`` (2nd seat, round 1).
    return request.call_role is LlmCallRole.PARTICIPANT and system_of(request).startswith(
        PERSONAS[2]
    )


# ── fixtures and stream helpers ──────────────────────────────────────────────


@pytest.fixture
async def api_graph(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> Api:
    """The worker runs in the app (``APP_MODE=all``); new runs go to the ``graph`` engine."""
    return await start_api(
        api_settings(
            migrated_database,
            issuer,
            redis=redis_url(redis_container),
            run_engine_default="graph",
        )
    )


async def create(api: Api) -> str:
    response = await api.client.post(
        PATH, json={"challenge": CHALLENGE, "squad": SQUAD}, headers=api.headers()
    )
    assert response.status_code == 200, response.text
    session_id: str = response.json()["session_id"]
    return session_id


async def ticket(api: Api, session_id: str) -> str:
    response = await api.client.post(f"{PATH}/{session_id}/stream/ticket", headers=api.headers())
    assert response.status_code == 200, response.text
    value: str = response.json()["ticket"]
    return value


async def frames_of(api: Api, session_id: str) -> AsyncIterator[tuple[str, Any]]:
    event = ""
    async with api.client.stream(
        "GET", f"{PATH}/{session_id}/stream", params={"ticket": await ticket(api, session_id)}
    ) as response:
        assert response.status_code == 200
        async for line in response.aiter_lines():
            if line.startswith("event:"):
                event = line.removeprefix("event:").strip()
            elif line.startswith("data:"):
                yield event, json.loads(line.removeprefix("data:").strip())


async def follow(api: Api, session_id: str) -> list[tuple[str, Any]]:
    """Every frame until ``ended``. ``httpx.ASGITransport`` buffers the body, so the frames
    arrive together once the stream closed."""
    frames: list[tuple[str, Any]] = []
    async with asyncio.timeout(90):
        async for frame in frames_of(api, session_id):
            frames.append(frame)
    return frames


async def pause_until_stopped(api: Api, session_id: str, gated: GatedLlm) -> None:
    """Pause the session held in ``gated`` (PAU-02), let the held call answer and wait until
    the worker discarded it and let the lease go: the detail reads ``paused``, not pausing."""
    paused = await api.client.post(f"{PATH}/{session_id}/pause", headers=api.headers())
    assert paused.status_code == 200, paused.text
    assert paused.json() == {"session_id": session_id, "status": "pausing"}
    gated.release.set()
    async with asyncio.timeout(30):
        while True:
            detail = (await api.client.get(f"{PATH}/{session_id}", headers=api.headers())).json()
            assert detail["status"] == "paused", detail["status"]
            if not detail["pausing"]:
                return
            await asyncio.sleep(0.1)


async def unpause(api: Api, session_id: str) -> dict[str, Any]:
    """Resume a paused session (PAU-11); the worker stopped, so it goes back to the queue."""
    resumed = await api.client.delete(f"{PATH}/{session_id}/pause", headers=api.headers())
    assert resumed.status_code == 200, resumed.text
    body: dict[str, Any] = resumed.json()
    return body


def assert_no_leak(payload: Any, *, challenge: bool = False) -> None:
    """No tenant, model, usage or prompt in ``payload``; nor the challenge unless allowed (the
    deliverable's ``data.meta.question`` carries it, as the legacy v2)."""
    body = json.dumps(payload, ensure_ascii=False)
    for secret in (
        "tenant-a",
        "model",
        "deployment",
        "tokens",
        "cost",
        "usage",
        "prompt",
        *(() if challenge else (CHALLENGE,)),
        *PERSONAS,
        "Etapa atual",
    ):
        assert secret not in body, secret


async def turn_steps(db: AsyncEngine, run_id: UUID) -> list[tuple[str, str, str]]:
    """``(participant, status, artifact?)`` of the ``TURN`` steps, in sequence order."""
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT participant_key, status, artifact_id IS NOT NULL"
                " FROM ai_crew.orch_run_step WHERE run_id = :r AND kind = 'TURN'"
                " ORDER BY sequence"
            ),
            {"r": run_id},
        )
        return [(str(p), str(s), "artifact" if a else "-") for p, s, a in rows]


async def run_status(db: AsyncEngine, run_id: UUID) -> tuple[str, str]:
    async with db.connect() as conn:
        row = (
            await conn.execute(
                text("SELECT status, engine FROM ai_crew.orch_run WHERE id = :r"), {"r": run_id}
            )
        ).one()
    return str(row[0]), str(row[1])


# ── tests ────────────────────────────────────────────────────────────────────


async def test_an_admin_seeded_committee_streams_every_phase_to_the_synthesis(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, first_call)
    session_id = await create(api_graph)

    async with asyncio.timeout(60):
        await gated.held.wait()
    stream = asyncio.create_task(follow(api_graph, session_id))
    # The server sends the plan as soon as the stream opens; only then the first phase runs,
    # so the stream sees every phase start and finish.
    await asyncio.sleep(1.0)
    gated.release.set()
    frames = await stream

    assert await run_status(db, UUID(session_id)) == ("COMPLETED", "graph")
    names = [name for name, _ in frames]
    assert names[0] == "plan" and names[-1] == "ended" and names.count("ended") == 1
    plan = frames[0][1]
    assert [p["phase_id"] for p in plan["phases"]] == PHASES
    assert plan["total"] == len(PHASES)  # DLV-08: no template, no ``__deliverable__`` tail

    progress = [data for name, data in frames if name == "progress"]
    for phase_id in PHASES:
        done = [p for p in progress if p["phase_id"] == phase_id and p["status"] == "done"]
        assert len(done) == 1, (phase_id, progress)
    assert progress[0] == {
        "phase_id": "enquadrar",
        "name": "Enquadrar",
        "index": 1,
        "total": len(PHASES),
        "status": "running",
    }

    phases = [data for name, data in frames if name == "phase"]
    assert [p["phase_id"] for p in phases] == PHASES
    assert all(
        set(p) - {"used_methods"}
        == {
            "phase_id",
            "name",
            "primitive",
            "text",
            "contributors",
            "contributors_ok",
            "contributors_total",
            "phase_ok",
        }
        for p in phases
    )
    # MET-17: ``used_methods`` names what the lenses opened; the fake lens opens no tool.
    assert all("used_methods" not in p for p in phases)
    by_id = {p["phase_id"]: p for p in phases}
    assert [by_id[k]["primitive"] for k in PHASES] == [
        "frame-challenge",
        "diverge",
        "round-robin",
        "converge",
        "synthesis",
    ]
    assert all(p["text"] and p["phase_ok"] for p in phases)
    assert by_id["divergir"]["contributors"] == ["Estrategista", "Cético"]
    assert (by_id["divergir"]["contributors_ok"], by_id["divergir"]["contributors_total"]) == (
        2,
        2,
    )
    assert by_id["todos"]["contributors_total"] == 4
    assert by_id["todos"]["contributors_ok"] == 4
    # Each phase frame comes before the ``progress: done`` of its phase.
    for phase_id in PHASES:
        phase_at = frames.index(("phase", by_id[phase_id]))
        done_at = next(
            i
            for i, (name, data) in enumerate(frames)
            if name == "progress" and data["phase_id"] == phase_id and data["status"] == "done"
        )
        assert phase_at < done_at

    ended = frames[-1][1]
    assert ended == {
        "status": "done",
        "readout": by_id["sintese"]["text"],
        "readout_format": "markdown",
    }
    assert_no_leak(frames)

    detail = await api_graph.client.get(f"{PATH}/{session_id}", headers=api_graph.headers())
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["status"] == "done"
    assert body["squad"] == "Comitê de oportunidade"
    assert body["squad_slug"] == SQUAD
    assert body["challenge"] == CHALLENGE
    assert body["artifacts"] == phases
    assert body["readout"] == ended["readout"]
    assert body["readout_format"] == "markdown"
    assert body["deliverable"] is None
    assert body["error"] is None
    assert_no_leak({k: v for k, v in body.items() if k != "challenge"})


async def test_cancelling_during_the_round_robin_ends_interrupted_without_the_turn(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    run_id = UUID(session_id)

    async with asyncio.timeout(60):
        await gated.held.wait()
    assert await turn_steps(db, run_id) == [
        ("estrategista", "SUCCEEDED", "artifact"),
        ("analista-financeiro", "RUNNING", "-"),
    ]

    cancelled = await api_graph.client.post(
        f"{PATH}/{session_id}/cancel", headers=api_graph.headers()
    )
    assert cancelled.status_code == 200, cancelled.text
    gated.release.set()  # the turn in flight answers after the cancel

    frames = await follow(api_graph, session_id)

    assert frames[-1] == ("ended", {"status": "interrupted"})
    closed = [data["phase_id"] for name, data in frames if name == "phase"]
    assert closed == ["enquadrar", "divergir"]
    assert_no_leak(frames)

    async def turn_closed() -> bool:
        return (await turn_steps(db, run_id))[-1][1] != "RUNNING"

    async with asyncio.timeout(30):
        while not await turn_closed():  # noqa: ASYNC110 - polling the database state
            await asyncio.sleep(0.1)
    turns = await turn_steps(db, run_id)
    assert turns[0] == ("estrategista", "SUCCEEDED", "artifact")
    assert turns[1][0] == "analista-financeiro"
    assert turns[1][1:] == ("FAILED", "-")  # the answer in flight was discarded
    assert len(turns) == 2  # no later turn ran
    assert (await run_status(db, run_id))[0] == "CANCELLED"

    detail = (
        await api_graph.client.get(f"{PATH}/{session_id}", headers=api_graph.headers())
    ).json()
    assert detail["status"] == "interrupted"
    assert [a["phase_id"] for a in detail["artifacts"]] == ["enquadrar", "divergir"]
    assert detail["readout"] == ""


async def test_a_committee_with_a_readout_template_ends_with_the_html_deliverable(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_readout_template(db)
    await seed_committee(api_graph, COMMITTEE_WITH_READOUT)
    gated = gate_llm(api_graph, first_call)
    session_id = await create(api_graph)

    async with asyncio.timeout(60):
        await gated.held.wait()
    stream = asyncio.create_task(follow(api_graph, session_id))
    await asyncio.sleep(1.0)
    gated.release.set()
    frames = await stream

    assert await run_status(db, UUID(session_id)) == ("COMPLETED", "graph")
    # ST-02: the plan ends with the synthetic tail, which runs then finishes before ``ended``.
    plan = frames[0][1]
    assert [p["phase_id"] for p in plan["phases"]] == [*PHASES, "__deliverable__"]
    assert plan["phases"][-1] == {
        "phase_id": "__deliverable__",
        "name": "Entregável",
        "index": len(PHASES) + 1,
        "status": "pending",
    }
    assert plan["total"] == len(PHASES) + 1
    tail = [
        data["status"]
        for name, data in frames
        if name == "progress" and data["phase_id"] == "__deliverable__"
    ]
    assert tail[-1] == "done" and set(tail) <= {"running", "done"}
    assert [data["phase_id"] for name, data in frames if name == "phase"] == PHASES

    # ST-01: the ended frame is the legacy v2 one with the rendered deliverable.
    name, ended = frames[-1]
    assert name == "ended"
    assert ended["status"] == "done" and ended["readout_format"] == "html"
    assert ended["readout"] == "<h1>Título curto do entregável</h1><p>o que recomendar</p>"
    assert ended["degraded"] is False
    assert (ended["panel_ok"], ended["panel_total"]) == (6, 6)  # divergir 2 + todos 4
    data = ended["data"]
    assert data["meta"]["recipe"] == SQUAD
    assert data["titulo"] == "Título curto do entregável"
    assert data["degradacao"]["degraded"] is False
    assert_no_leak(frames[:-1])
    assert_no_leak(ended, challenge=True)

    detail = await api_graph.client.get(f"{PATH}/{session_id}", headers=api_graph.headers())
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["readout"] == ended["readout"] and body["readout_format"] == "html"
    assert body["deliverable"] == {
        "html": ended["readout"],
        "degraded": False,
        "panel_ok": ended["panel_ok"],
        "panel_total": ended["panel_total"],
        "data": data,
    }
    assert [a["phase_id"] for a in body["artifacts"]] == PHASES
    assert_no_leak(body, challenge=True)
