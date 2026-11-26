"""The card of new context through the HTTP routes (spec ``api-ai-squad-v4-pausar-sessao``,
Parte 2: CTX-04, CTX-07, CTX-08, CTX-09, CTX-14, CTX-15, AD-14..AD-16, AD-23).

The worker runs the committee squad on the ``graph`` engine with the local fake LLM, held on
the analyst's turn of ``debate`` (phase 3); the chat classifies with the same fake (a message
that does not end with ``?`` is new context). The redo is only asked here: what the worker does
with it is the engine's (C3/C10).
"""

import asyncio
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import Api
from tests.e2e.test_graph_session import (
    PATH,
    analyst_turn,
    api_graph,
    create,
    follow,
    gate_llm,
    run_status,
    seed_committee,
)

__all__ = ["api_graph"]

OTHER_TENANT = {"tenant_id": "tenant-b"}
CARD_ANSWER = "Recebi um contexto novo. Até onde ele vale?"


async def send(api: Api, session_id: str, text: str) -> dict[str, Any]:
    response = await api.client.post(
        f"{PATH}/{session_id}/chat", json={"question": text}, headers=api.headers()
    )
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def choice_url(session_id: str, context_id: str) -> str:
    return f"{PATH}/{session_id}/context/{context_id}/choice"


async def assert_refusals(api: Api, session_id: str, context_id: str) -> None:
    """404 (tenant, unknown or malformed context), 422 (option, ``desde_fase``), 401."""

    async def choose(target: str, body: dict[str, Any], **extra: str) -> Any:
        return await api.client.post(
            choice_url(session_id, target), json=body, headers=api.headers(**extra)
        )

    first_id = context_id
    foreign = await choose(first_id, {"opcao": "adiante"}, **OTHER_TENANT)
    unknown = await choose(str(uuid4()), {"opcao": "adiante"})
    malformed = await choose("abc", {"opcao": "adiante"})
    bad_option = await choose(first_id, {"opcao": "depois"})
    no_phase = await choose(first_id, {"opcao": "refazer"})
    not_started = await choose(first_id, {"opcao": "refazer", "desde_fase": 4})
    out_of_plan = await choose(first_id, {"opcao": "refazer", "desde_fase": 9})
    anonymous = await api.client.post(choice_url(session_id, first_id), json={"opcao": "adiante"})
    assert {foreign.status_code, unknown.status_code, malformed.status_code} == {404}
    assert {
        bad_option.status_code,
        no_phase.status_code,
        not_started.status_code,
        out_of_plan.status_code,
    } == {422}
    assert anonymous.status_code == 401


async def test_the_card_is_proposed_chosen_and_closed_with_the_session(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    headers = api_graph.headers()

    proposed = await send(api_graph, session_id, "O orçamento caiu para 2 milhões.")

    assert (proposed["answer"], proposed["destino"], proposed["momento"]) == (
        CARD_ANSWER,
        "contexto_novo",
        "rodando",
    )
    card = proposed["efeito"]["escolha_contexto"]
    assert card["resumo"] == "O orçamento caiu para 2 milhões."
    assert (card["fase_atual"]["n"], card["fase_atual"]["chave"]) == (3, "debate")
    assert [p["chave"] for p in card["fases_anteriores"]] == ["enquadrar", "divergir"]
    assert (card["sugerida"], card["estado"], card["escolha"]) == (None, "pendente", None)
    assert card["total_fases"] == 5
    assert (await run_status(db, run_id))[0] == "RUNNING"  # nothing before the click (D-10)
    second = (await send(api_graph, session_id, "O concorrente X saiu do mercado."))["efeito"]
    third = (await send(api_graph, session_id, "O prazo agora é março."))["efeito"]
    first_id = card["id"]
    second_id = second["escolha_contexto"]["id"]
    third_id = third["escolha_contexto"]["id"]

    async def choose(context_id: str, body: dict[str, Any], **extra: str) -> Any:
        return await api_graph.client.post(
            choice_url(session_id, context_id), json=body, headers=api_graph.headers(**extra)
        )

    await assert_refusals(api_graph, session_id, first_id)

    ahead = await choose(first_id, {"opcao": "adiante"})
    again = await choose(first_id, {"opcao": "adiante"})

    assert ahead.status_code == 200, ahead.text
    assert ahead.json() == {
        "session_id": session_id,
        "status": "running",
        "opcao": "adiante",
        "desde_fase": 4,
        "fase": "todos",
        "mensagem": ahead.json()["mensagem"],
    }
    assert ahead.json()["mensagem"].startswith("Anotado. Entra a partir da fase 4 (")
    assert again.status_code == 409  # CTX-15: no double effect

    redo = await choose(second_id, {"opcao": "refazer", "desde_fase": 2})

    assert redo.status_code == 200, redo.text
    body = redo.json()
    assert (body["status"], body["opcao"], body["desde_fase"], body["fase"]) == (
        "running",  # REWINDING reads as running (AD-21)
        "refazer",
        2,
        "divergir",
    )
    assert body["mensagem"].startswith("Refazendo desde a fase 2 (")
    assert (await run_status(db, run_id))[0] == "REWINDING"

    cancelled = await api_graph.client.post(f"{PATH}/{session_id}/cancel", headers=headers)
    assert cancelled.status_code == 200, cancelled.text
    gated.release.set()
    assert (await follow(api_graph, session_id))[-1] == ("ended", {"status": "interrupted"})
    late = await choose(third_id, {"opcao": "adiante"})
    assert late.status_code == 409  # CTX-14

    history = (await api_graph.client.get(f"{PATH}/{session_id}/chat", headers=headers)).json()
    cards = {
        item["efeito"]["escolha_contexto"]["id"]: item["efeito"]["escolha_contexto"]
        for item in history
        if item["efeito"] and "escolha_contexto" in item["efeito"]
    }
    assert {key: (c["estado"], c["escolha"]) for key, c in cards.items()} == {
        first_id: ("escolhido", {"opcao": "adiante", "desde_fase": 4}),
        second_id: ("escolhido", {"opcao": "refazer", "desde_fase": 2}),
        third_id: ("expirado", None),  # AD-23: the cancel closed it
    }
    confirmations = [
        (item["destino"], item["efeito"]["contexto"])
        for item in history
        if item["efeito"] and "contexto" in item["efeito"]
    ]
    assert confirmations == [
        ("contexto_novo", {"id": first_id, "desde_fase": 4, "fase": "todos", "opcao": "adiante"}),
        (
            "contexto_novo",
            {"id": second_id, "desde_fase": 2, "fase": "divergir", "opcao": "refazer"},
        ),
    ]
    assert history[0] == {
        "role": "user",
        "text": "O orçamento caiu para 2 milhões.",
        "destino": None,
        "efeito": None,
    }
