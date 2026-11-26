"""W9: acceptance of the wave-2 deliverable through the HTTP API (spec
``api-ai-squad-v4-motor-langgraph-entregavel``, criteria 3 and 4).

The committee of :mod:`tests.e2e.test_graph_session` is written through the admin API, linked
to a readout template seeded by SQL, and runs on the ``graph`` engine with the deterministic
fake LLM in the app's worker. What the fake cannot do (a judge that fails, recording the chat
prompt) is a wrapper over the container's gateway, as the other e2e tests hold a call:

- quality gate ON with a judge that keeps failing → exactly one repair of the fragments, a
  second judgement, and a degraded deliverable carrying the reason and the verdict (QG-03);
- the chat of a session with a deliverable reads the phases, never the HTML (RT-01);
- a source the deliverable cites in ``data.fontes`` opens through the knowledge route (RT-02);
- a paused and resumed session ends with the deliverable (PAU-12, DLV-07; it was the rerun
  of an interrupted one until a cancelled session became final, CAN-02).
"""

import asyncio
import json
from dataclasses import replace
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmRequest,
    LlmResult,
    MessageRole,
)
from app.modules.orchestration.domain.json_types import JsonObject
from tests.e2e.conftest import Api
from tests.e2e.test_graph_session import (
    ADMIN,
    COMMITTEE_WITH_READOUT,
    PATH,
    PHASES,
    SQUAD,
    analyst_turn,
    api_graph,
    create,
    follow,
    gate_llm,
    pause_until_stopped,
    run_status,
    seed_committee,
    seed_readout_template,
    unpause,
)

__all__ = ["api_graph"]

KNOWLEDGE = "/squad/v1/knowledge"
GROUNDING_MARK = "Afirmações-chave do entregável"
REPAIR_MARK = "Um verificador independente"
RUBRIC_SLUG = "rubrica-comite"
RUBRIC_DIMENSION = "Recomendação ancorada"
RUBRIC_BODY = (
    "# Rubrica do comitê\n\n"
    "| Dimensão | O que verificar | Severidade se violada |\n"
    "| --- | --- | --- |\n"
    f"| {RUBRIC_DIMENSION} | A recomendação cita a deliberação | alta |\n"
)
CITED = "setor-financeiro/tendencias.md"
RECOMMENDATION_MARK = "entregável final: recomendacao."


def user_of(request: LlmRequest) -> str:
    return "\n\n".join(m.content for m in request.messages if m.role is MessageRole.USER)


def deliverable_service(api: Api) -> Any:
    return api.app.state.container.graph_engine._api._deliverable


class FailingJudge:
    """The container's fake gateway, except that every deliverable judgement fails the rubric
    dimension (the grounding check stays the fake's ``suportada``); records the deliverable
    calls."""

    def __init__(self, inner: LlmGateway) -> None:
        self._inner = inner
        self.requests: list[LlmRequest] = []

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.requests.append(request)
        result = await self._inner.complete(request)
        if request.call_role is not LlmCallRole.JUDGE or GROUNDING_MARK in user_of(request):
            return result
        verdict: JsonObject = {
            "veredito": "fail",
            "dimensoes": [
                {
                    "dimensao": RUBRIC_DIMENSION,
                    "status": "falha",
                    "observacao": "a recomendação não cita a deliberação",
                }
            ],
            "itens": [
                {"severidade": "alta", "item": "ancorar a recomendação", "citacao": ""},
            ],
        }
        if result.output is not None:
            return replace(result, output=verdict)
        return replace(result, text=json.dumps(verdict, ensure_ascii=False))

    def judgements(self) -> list[LlmRequest]:
        return [
            r
            for r in self.requests
            if r.call_role is LlmCallRole.JUDGE and GROUNDING_MARK not in user_of(r)
        ]

    def fragments(self, *, repair: bool) -> list[LlmRequest]:
        return [
            r
            for r in self.requests
            if r.call_role is LlmCallRole.SYNTHESIS and (REPAIR_MARK in user_of(r)) is repair
        ]


class CitingRecommendation:
    """The fake gateway, except that the ``recomendacao`` fragment answers like a model that
    keeps the provenance tag of the records (the fake echoes the template example, and an echo
    of a sentence is dropped as a copied hint)."""

    def __init__(self, inner: LlmGateway) -> None:
        self._inner = inner

    async def complete(self, request: LlmRequest) -> LlmResult:
        result = await self._inner.complete(request)
        if request.call_role is LlmCallRole.SYNTHESIS and RECOMMENDATION_MARK in user_of(request):
            answer = {
                "recomendacao": {
                    "principal": "Entrar em open finance com um piloto",
                    "racional": f"O mercado já se move nessa direção [fonte: {CITED}].",
                }
            }
            return replace(result, text=json.dumps(answer, ensure_ascii=False))
        return result


class RecordingLlm:
    def __init__(self, inner: LlmGateway) -> None:
        self._inner = inner
        self.requests: list[LlmRequest] = []

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.requests.append(request)
        return await self._inner.complete(request)


async def committee_with_template(api: Api, db: AsyncEngine, **squad: Any) -> None:
    await seed_readout_template(db)
    await seed_committee(api, {**COMMITTEE_WITH_READOUT, **squad})


async def finished(api: Api) -> tuple[str, dict[str, Any]]:
    session_id = await create(api)
    frames = await follow(api, session_id)
    name, ended = frames[-1]
    assert name == "ended" and ended["status"] == "done", frames[-1]
    return session_id, ended


async def test_a_judge_that_keeps_failing_repairs_once_and_degrades_the_deliverable(
    api_graph: Api, db: AsyncEngine
) -> None:
    rubric = {"slug": RUBRIC_SLUG, "name": "Rubrica", "kind": "rubric", "body": RUBRIC_BODY}
    created = await api_graph.client.post(
        f"{ADMIN}/methods", json=rubric, headers=api_graph.headers(roles=("mjv-admin",))
    )
    assert created.status_code == 201, created.text
    await committee_with_template(
        api_graph, db, quality_gate_enabled=True, quality_gate_rubric=RUBRIC_SLUG
    )
    service = deliverable_service(api_graph)
    judge = FailingJudge(service._llm)
    service._llm = judge

    session_id, ended = await finished(api_graph)

    assert await run_status(db, UUID(session_id)) == ("COMPLETED", "graph")
    # QG-03: one judgement, ONE repair of every fragment, one re-check; then it degrades.
    assert len(judge.judgements()) == 2
    first = judge.fragments(repair=False)
    repaired = judge.fragments(repair=True)
    assert first and len(repaired) == len(first)
    assert all("ancorar a recomendação" in user_of(r) for r in repaired)
    assert ended["readout_format"] == "html" and ended["degraded"] is True
    data = ended["data"]
    reason = f"reprovado no quality-gate: {RUBRIC_DIMENSION}"
    assert data["degradacao"]["degraded"] is True
    assert data["degradacao"]["motivo"] == reason
    assert data["verificacao"]["veredito"] == "fail"
    # ``ok`` is the legacy "the judge answered", not the verdict.
    assert data["verificacao"]["ok"] is True
    (dimension,) = data["verificacao"]["dimensoes"]
    assert (dimension["dimensao"], dimension["status"]) == (RUBRIC_DIMENSION, "falha")
    assert data["meta"]["recipe"] == SQUAD

    detail = (
        await api_graph.client.get(f"{PATH}/{session_id}", headers=api_graph.headers())
    ).json()
    assert detail["deliverable"]["degraded"] is True
    assert detail["deliverable"]["data"] == data


async def test_chat_after_a_deliverable_reads_the_phases(api_graph: Api, db: AsyncEngine) -> None:
    await committee_with_template(api_graph, db)
    session_id, ended = await finished(api_graph)
    assert ended["readout_format"] == "html"
    use_case = api_graph.app.state.container.orchestration.ask_session_chat
    recording = RecordingLlm(use_case._llm)
    use_case._llm = recording
    detail = (
        await api_graph.client.get(f"{PATH}/{session_id}", headers=api_graph.headers())
    ).json()

    answered = await api_graph.client.post(
        f"{PATH}/{session_id}/chat",
        json={"question": "Qual o primeiro passo?"},
        headers=api_graph.headers(),
    )

    assert answered.status_code == 200, answered.text
    assert answered.json()["answer"]
    (request,) = recording.requests
    assert request.call_role is LlmCallRole.CHAT
    prompt = user_of(request)
    for phase in detail["artifacts"]:
        assert f"## {phase['name']}\n{phase['text']}" in prompt
    assert ended["readout"] not in prompt  # the HTML never reaches the chat context
    assert "Qual o primeiro passo?" in prompt


async def test_a_source_cited_by_the_deliverable_opens_in_the_knowledge_route(
    api_graph: Api, db: AsyncEngine
) -> None:
    await committee_with_template(api_graph, db)
    service = deliverable_service(api_graph)
    service._llm = CitingRecommendation(service._llm)

    _, ended = await finished(api_graph)

    fontes = ended["data"]["fontes"]
    (fonte,) = [f for f in fontes if f["ref"] == CITED]
    assert (fonte["dossie"], fonte["arquivo"], fonte["tipo"]) == (
        "setor-financeiro",
        "tendencias.md",
        "dossie",
    )
    opened = await api_graph.client.get(
        f"{KNOWLEDGE}/{fonte['dossie']}/{fonte['arquivo']}", headers=api_graph.headers()
    )
    assert opened.status_code == 200, opened.text
    body = opened.json()
    assert body["ref"] == CITED
    assert body["titulo"] == fonte["rotulo"] == "Tendências"
    assert body["markdown"] == "# Tendências\nOpen finance."


async def test_a_paused_and_resumed_session_ends_with_the_deliverable(
    api_graph: Api, db: AsyncEngine
) -> None:
    await committee_with_template(api_graph, db)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    await pause_until_stopped(api_graph, session_id, gated)

    assert (await unpause(api_graph, session_id))["status"] == "running"

    frames = await follow(api_graph, session_id)
    name, ended = frames[-1]
    assert name == "ended" and ended["status"] == "done"
    assert ended["readout_format"] == "html" and ended["degraded"] is False
    assert ended["data"]["titulo"] == "Título curto do entregável"
    assert ended["data"]["meta"]["recipe"] == SQUAD
    assert [d["phase_id"] for n, d in frames if n == "phase"] == PHASES
    assert (await run_status(db, run_id))[0] == "COMPLETED"
    detail = (
        await api_graph.client.get(f"{PATH}/{session_id}", headers=api_graph.headers())
    ).json()
    assert detail["readout_format"] == "html"
    assert detail["deliverable"]["html"] == ended["readout"]
