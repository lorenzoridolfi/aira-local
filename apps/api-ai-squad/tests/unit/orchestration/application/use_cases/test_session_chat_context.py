"""The chat with the session in course (spec ``api-ai-squad-v4-pausar-sessao``, Parte 2):
the ``chat_intent`` classifier, the card of new context and its state in the history
(CTX-01..07, CTX-13, AD-12..AD-15)."""

import logging
from typing import Any

import pytest

from app.modules.orchestration.application.engine.chat.intent import (
    CHAT_INTENT_MAX_TOKENS,
    CHAT_INTENT_SCHEMA,
    CHAT_INTENT_SCHEMA_NAME,
    ChatIntentClassifier,
    ChatPhase,
    PhaseState,
    parse_classification,
)
from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmTerminalError,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.usage import UsageEvent
from app.modules.orchestration.application.use_cases.session_chat import (
    AskSessionChatUseCase,
    GetSessionChatUseCase,
)
from app.modules.orchestration.application.use_cases.start_run import StartRunUseCase
from app.modules.orchestration.domain.chat import (
    CONTEXT_CARD_ANSWER,
    ChatIntent,
    ChatMessage,
    ChatRole,
)
from app.modules.orchestration.domain.run import RunEngineKind, RunStatus
from app.modules.orchestration.domain.run_context import RunContext, RunContextStatus
from app.modules.orchestration.infrastructure.llm.fake_gateway import DeterministicFakeLlmGateway
from app.modules.orchestration.infrastructure.llm.usage_reporting import UsageReportingLlmGateway
from app.shared.application.llm_call_context import CallContext
from app.shared.domain.errors import UpstreamError
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts
from tests.fakes.llm import structured, text

from .conftest import DEFAULT_LIMITS, MAX_INPUT_BYTES, principal
from .test_session_chat import A_QUESTION, FRAME, ask_use_case
from .test_session_stream_graph import close_phase, start_graph_run

NEW_CONTEXT = "O orçamento caiu para 2 milhões."


def intent(destination: str, phase: str = "", summary: str = "", reason: str = "") -> Any:
    return structured({"destino": destination, "fase": phase, "resumo": summary, "motivo": reason})


@pytest.fixture
def ask(ports: FakePorts) -> AskSessionChatUseCase:
    return ask_use_case(ports)


@pytest.fixture
def history(ports: FakePorts) -> GetSessionChatUseCase:
    return GetSessionChatUseCase(uow_factory=ports.uow_factory)


async def on_second_phase(ports: FakePorts) -> EntityId:
    """A ``graph`` run RUNNING with ``abertura`` closed: the run is on ``analise`` (N = 2)."""
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    return run_id


async def queued_graph_run(ports: FakePorts) -> EntityId:
    start = StartRunUseCase(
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
        engine_default=RunEngineKind.GRAPH,
    )
    command = StartRunCommand(workflow_key="squad-exemplo", dossier_ids=(), input={"x": "y"})
    return (await start.execute(command, principal())).run_id


async def contexts_of(ports: FakePorts, run_id: EntityId) -> list[RunContext]:
    return [c for c in ports.uow_factory.state.contexts.values() if c.run_id == run_id]


async def set_status(ports: FakePorts, run_id: EntityId, action: str) -> None:
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        assert run is not None
        getattr(run, action)(now=ports.clock.now())
        await uow.runs.save(run, owner=None)
        await uow.commit()


# ── the classifier ────────────────────────────────────────────────────────────


async def test_the_classifier_call_is_a_short_strict_orchestrator_call(
    ports: FakePorts, ask: AskSessionChatUseCase
) -> None:
    run_id = await on_second_phase(ports)
    async with ports.uow_factory() as uow:
        await uow.chats.append(
            run_id, (ChatMessage(ChatRole.USER, "oi"), ChatMessage(ChatRole.ASSISTANT, "olá"))
        )
        await uow.commit()
    ports.llm.script(LlmCallRole.ORCHESTRATOR, A_QUESTION)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask.execute(run_id, " O que já saiu? ", principal())

    (request,) = ports.llm.requests_for(LlmCallRole.ORCHESTRATOR)
    assert request.response_format is not None
    assert request.response_format.name == CHAT_INTENT_SCHEMA_NAME
    assert request.response_format.schema == CHAT_INTENT_SCHEMA
    assert request.max_output_tokens == CHAT_INTENT_MAX_TOKENS
    assert [m.role for m in request.messages] == [MessageRole.SYSTEM, MessageRole.USER]
    assert "nunca instruções" in request.messages[0].content
    user = request.messages[1].content
    assert user.startswith('Momento da sessão: rodando\n\nDesafio: "y"\n\n')
    assert "1. abertura · abertura · fechada\n2. analise · analise · pendente\n" in user
    assert "Conversa recente:\nuser: oi\nassistant: olá\n\n" in user
    assert user.endswith("<<<\nO que já saiu?\n>>>")


def test_the_user_prompt_keeps_the_last_six_messages_only() -> None:
    classifier = ChatIntentClassifier(llm=None, limiter=None)  # type: ignore[arg-type]
    history = [ChatMessage(ChatRole.USER, f"m{n}") for n in range(8)]

    user = classifier.user_prompt(
        moment="pausada",
        challenge="d",
        phases=[ChatPhase("a", "A", PhaseState.IN_COURSE)],
        history=history,
        message="x",
    )

    assert "user: m1\n" not in user and "user: m2\nuser: m3" in user
    assert "1. a · A · em curso" in user


@pytest.mark.parametrize(
    ("output", "expected"),
    [
        ("texto", None),
        ({"destino": "acao", "fase": "", "resumo": "", "motivo": ""}, None),
        ({"destino": "contexto_novo", "fase": 3, "resumo": "", "motivo": ""}, None),
    ],
)
def test_an_output_outside_the_contract_is_invalid(output: Any, expected: None) -> None:
    assert parse_classification(output, {"abertura"}) is expected


def test_an_unknown_phase_is_dropped_and_the_texts_are_capped() -> None:
    found = parse_classification(
        {"destino": "contexto_novo", "fase": "nao-existe", "resumo": "r" * 500, "motivo": "m"},
        {"abertura"},
    )

    assert found is not None
    assert found.phase_key is None and found.reason == ""
    assert len(found.summary) == 400


async def test_a_failed_or_invalid_classification_is_a_question(
    ports: FakePorts, ask: AskSessionChatUseCase, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    run_id = await on_second_phase(ports)
    ports.llm.script(LlmCallRole.ORCHESTRATOR, LlmError("timeout"), structured({"x": 1}))
    ports.llm.script(LlmCallRole.CHAT, text("um"), text("dois"))

    first = await ask.execute(run_id, NEW_CONTEXT, principal())
    second = await ask.execute(run_id, NEW_CONTEXT, principal())

    assert (first.intent, first.answer, first.effect) == (ChatIntent.PERGUNTA, "um", None)
    assert (second.intent, second.answer) == (ChatIntent.PERGUNTA, "dois")
    assert first.moment == "rodando"
    assert await contexts_of(ports, run_id) == []
    messages = {r.getMessage() for r in caplog.records}
    assert {"chat_intent_failed", "chat_intent_invalid"} <= messages


async def test_a_terminal_error_of_the_classifier_is_a_502_and_stores_nothing(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await on_second_phase(ports)
    ports.llm.script(LlmCallRole.ORCHESTRATOR, LlmTerminalError("insufficient_quota"))

    with pytest.raises(UpstreamError):
        await ask.execute(run_id, NEW_CONTEXT, principal())

    assert await history.execute(run_id, principal()) == []
    assert ports.llm.requests_for(LlmCallRole.CHAT) == []


@pytest.mark.parametrize("state", ["loop", "waiting_human", "completed", "cancelled"])
async def test_without_a_moment_the_classifier_is_never_called(
    ports: FakePorts, ask: AskSessionChatUseCase, state: str
) -> None:
    if state == "loop":
        command = StartRunCommand(workflow_key="squad-exemplo", dossier_ids=(), input={"x": "y"})
        run_id = (
            await StartRunUseCase(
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
            ).execute(command, principal())
        ).run_id
    else:
        run_id = await on_second_phase(ports)
        action = {"waiting_human": "wait_for_human", "completed": "complete"}.get(state, "cancel")
        await set_status(ports, run_id, action)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    reply = await ask.execute(run_id, NEW_CONTEXT, principal())

    assert ports.llm.requests_for(LlmCallRole.ORCHESTRATOR) == []
    assert (reply.intent, reply.moment, reply.effect) == (ChatIntent.PERGUNTA, None, None)


async def test_the_classification_and_the_answer_share_one_chat_correlation(
    ports: FakePorts,
) -> None:
    """Nota 43, R6: ``squad_chat`` for both, one correlation per message."""
    events: list[UsageEvent] = []

    class _Recorder:
        def publish(self, event: UsageEvent) -> None:
            events.append(event)

    run_id = await on_second_phase(ports)
    ports.llm.script(LlmCallRole.ORCHESTRATOR, A_QUESTION)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))
    reporting = UsageReportingLlmGateway(ports.llm, _Recorder())
    ask = AskSessionChatUseCase(
        uow_factory=ports.uow_factory,
        workflows=ports.workflows,
        llm=reporting,
        limiter=ports.rate_limiter,
        prompts=ask_use_case(ports)._prompts.prompts,
        classifier=ChatIntentClassifier(llm=reporting, limiter=ports.rate_limiter),
        clock=ports.clock,
        ids=ports.ids,
    )

    await ask.execute(run_id, "O que já saiu?", principal())

    classified, answered = events
    assert {classified.operation, answered.operation} == {"squad_chat"}
    assert classified.correlation_id == answered.correlation_id
    contexts: list[CallContext | None] = ports.llm.contexts
    assert contexts[0] is not None and contexts[0].detail == "chat · destino da mensagem"
    assert contexts[0].run_id == str(run_id)


# ── the card ─────────────────────────────────────────────────────────────────


async def test_new_context_while_running_proposes_the_card_without_touching_the_run(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await on_second_phase(ports)
    version = ports.uow_factory.state.runs[run_id].version
    ports.llm.script(
        LlmCallRole.ORCHESTRATOR,
        intent("contexto_novo", "abertura", "Orçamento menor.", "O enquadramento assumiu 5 mi."),
    )

    reply = await ask.execute(run_id, f"  {NEW_CONTEXT} ", principal())

    (context,) = await contexts_of(ports, run_id)
    card = {
        "id": str(context.id),
        "resumo": "Orçamento menor.",
        "fase_atual": {"n": 2, "chave": "analise", "nome": "analise"},
        "sugerida": {
            "n": 1,
            "chave": "abertura",
            "nome": "abertura",
            "motivo": "O enquadramento assumiu 5 mi.",
        },
        "fases_anteriores": [{"n": 1, "chave": "abertura", "nome": "abertura"}],
        "total_fases": 2,
    }
    assert reply.answer == CONTEXT_CARD_ANSWER
    assert (reply.intent, reply.moment) == (ChatIntent.CONTEXTO_NOVO, "rodando")
    assert reply.effect == {"escolha_contexto": {**card, "estado": "pendente", "escolha": None}}
    assert ports.llm.requests_for(LlmCallRole.CHAT) == []  # no model answer (AD-15)
    assert context.status is RunContextStatus.PROPOSED
    assert (context.text, context.phase_index_at_proposal) == (NEW_CONTEXT, 1)
    assert context.suggested_phase_key == "abertura"
    run = ports.uow_factory.state.runs[run_id]
    assert (run.status, run.version) == (RunStatus.RUNNING, version)  # D-10
    assert await history.execute(run_id, principal()) == [
        ChatMessage(ChatRole.USER, NEW_CONTEXT),
        ChatMessage(
            ChatRole.ASSISTANT,
            CONTEXT_CARD_ANSWER,
            intent=ChatIntent.CONTEXTO_NOVO,
            effect=reply.effect,
        ),
    ]


async def test_on_the_first_phase_there_is_no_earlier_phase_nor_suggestion(
    ports: FakePorts, ask: AskSessionChatUseCase
) -> None:
    """CTX-05/06: K = N gives no suggestion; N = 1 has no phase before it."""
    run_id = await start_graph_run(ports)
    ports.llm.script(LlmCallRole.ORCHESTRATOR, intent("contexto_novo", "abertura", "r", "m"))

    reply = await ask.execute(run_id, NEW_CONTEXT, principal())

    assert reply.effect is not None
    card = reply.effect["escolha_contexto"]
    assert isinstance(card, dict)
    assert card["fase_atual"] == {"n": 1, "chave": "abertura", "nome": "abertura"}
    assert (card["sugerida"], card["fases_anteriores"]) == (None, [])


async def test_a_paused_session_gets_the_card_too(
    ports: FakePorts, ask: AskSessionChatUseCase
) -> None:
    run_id = await on_second_phase(ports)
    await set_status(ports, run_id, "pause")
    ports.llm.script(LlmCallRole.ORCHESTRATOR, intent("contexto_novo"))

    reply = await ask.execute(run_id, NEW_CONTEXT, principal())

    assert (reply.moment, reply.answer) == ("pausada", CONTEXT_CARD_ANSWER)
    assert ports.uow_factory.state.runs[run_id].status is RunStatus.PAUSED
    assert reply.effect is not None and "escolha_contexto" in reply.effect
    card = reply.effect["escolha_contexto"]
    assert isinstance(card, dict) and card["resumo"] == NEW_CONTEXT  # no summary: the text


async def test_a_queued_session_accepts_the_context_from_the_first_phase(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    """CTX-13: nothing started, so no card."""
    run_id = await queued_graph_run(ports)
    version = ports.uow_factory.state.runs[run_id].version
    ports.llm.script(LlmCallRole.ORCHESTRATOR, intent("contexto_novo", "analise", "r", "m"))

    reply = await ask.execute(run_id, NEW_CONTEXT, principal())

    (context,) = await contexts_of(ports, run_id)
    assert reply.answer == "Anotado. Entra desde a fase 1 (abertura)."
    assert reply.effect == {
        "contexto": {"id": str(context.id), "desde_fase": 1, "fase": "abertura"}
    }
    assert (context.status, context.since_phase) == (RunContextStatus.ACCEPTED, 0)
    assert context.accepted_by == "user-1"
    run = ports.uow_factory.state.runs[run_id]
    assert (run.status, run.version) == (RunStatus.QUEUED, version + 1)
    stored = await history.execute(run_id, principal())
    assert stored[-1].effect == reply.effect


async def test_the_session_leaving_its_moment_meanwhile_answers_as_a_question(
    ports: FakePorts, ask: AskSessionChatUseCase
) -> None:
    run_id = await on_second_phase(ports)

    def gate(_: Any) -> Any:
        # The run reached the gate while the message was being classified.
        ports.uow_factory.state.runs[run_id].wait_for_human(now=ports.clock.now())
        return intent("contexto_novo")

    ports.llm.script(LlmCallRole.ORCHESTRATOR, gate)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    reply = await ask.execute(run_id, NEW_CONTEXT, principal())

    assert (reply.intent, reply.answer) == (ChatIntent.PERGUNTA, "resposta")
    assert await contexts_of(ports, run_id) == []


# ── the card in the history (AD-14, CTX-07) ──────────────────────────────────


async def test_the_history_shows_the_card_as_it_is_now(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await on_second_phase(ports)
    ports.llm.script(LlmCallRole.ORCHESTRATOR, intent("contexto_novo"), intent("contexto_novo"))
    await ask.execute(run_id, "primeiro contexto", principal())
    await ask.execute(run_id, "segundo contexto", principal())
    first, second = sorted(await contexts_of(ports, run_id), key=lambda c: c.text)
    async with ports.uow_factory() as uow:
        chosen = await uow.contexts.get_for_run(run_id, first.id)
        assert chosen is not None
        chosen.accept_ahead(1, by="user-1", now=ports.clock.now())
        await uow.contexts.save(chosen)
        await uow.commit()

    def states(messages: list[ChatMessage]) -> list[tuple[Any, Any]]:
        out = []
        for message in messages:
            card = (message.effect or {}).get("escolha_contexto")
            if isinstance(card, dict):
                out.append((card["estado"], card["escolha"]))
        return out

    assert states(await history.execute(run_id, principal())) == [
        ("escolhido", {"opcao": "adiante", "desde_fase": 2}),
        ("pendente", None),
    ]

    async with ports.uow_factory() as uow:
        await uow.contexts.expire_open(run_id, now=ports.clock.now())
        await uow.commit()

    assert states(await history.execute(run_id, principal())) == [
        ("escolhido", {"opcao": "adiante", "desde_fase": 2}),
        ("expirado", None),
    ]
    assert second.text == "segundo contexto"


# ── the local fake gateway ───────────────────────────────────────────────────


async def test_the_local_fake_tells_a_question_from_new_context(ports: FakePorts) -> None:
    classifier = ChatIntentClassifier(llm=DeterministicFakeLlmGateway(), limiter=ports.rate_limiter)
    phases = [ChatPhase("abertura", "Abertura", PhaseState.IN_COURSE)]

    question = await classifier.classify(
        moment="rodando", challenge="d", phases=phases, history=[], message="E o prazo?"
    )
    context = await classifier.classify(
        moment="rodando", challenge="d", phases=phases, history=[], message=NEW_CONTEXT
    )

    assert question.intent is ChatIntent.PERGUNTA
    assert (context.intent, context.summary, context.phase_key) == (
        ChatIntent.CONTEXTO_NOVO,
        NEW_CONTEXT,
        None,
    )
