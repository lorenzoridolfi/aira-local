"""The session chat (RT-01): port of the live legacy v1 ``POST``/``GET /sessions/{id}/chat``,
and its ``rag`` mode over the session's deliverable (CHR-01..08)."""

import logging
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from typing import Self
from uuid import UUID

import pytest

from app.modules.orchestration.application.engine.chat.intent import ChatIntentClassifier
from app.modules.orchestration.application.engine.deliverable.chat import ChatPrompts
from app.modules.orchestration.application.engine.prompt_files import (
    deliverable_prompt_repository,
)
from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.application.ports.outbound.knowledge import (
    FAILED,
    MISSING,
    PENDING,
    READY,
    KnowledgePassage,
    SessionPassages,
    SpacedPassages,
)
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
from app.modules.orchestration.domain.challenge_context import AttachmentSummary
from app.modules.orchestration.domain.chat import ChatIntent, ChatMessage, ChatRole
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.infrastructure.llm.usage_reporting import UsageReportingLlmGateway
from app.shared.application.llm_call_context import challenge_digest
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import ConflictError, NotFoundError, UpstreamError, ValidationError
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts
from tests.fakes.llm import structured, text
from tests.fakes.orchestration_store import InMemoryUnitOfWork, InMemoryUnitOfWorkFactory

from .conftest import OTHER_TENANT, TENANT, UseCases, principal
from .test_session_stream_graph import (
    DELIVERABLE,
    close_phase,
    close_phases_leaving_the_run_running,
    start_graph_run,
    store_deliverable,
)

FRAME = PhaseArtifactContent(text="O banco quer receita nova.", primitive="frame-challenge")
SYNTHESIS = PhaseArtifactContent(text="Vencedora: limite.", primitive="synthesis")
PROMPTS = ChatPrompts(deliverable_prompt_repository())


def ask_use_case(
    ports: FakePorts,
    uow_factory: UnitOfWorkFactory[InMemoryUnitOfWork] | None = None,
    knowledge: "ChatKnowledge | None" = None,
) -> AskSessionChatUseCase:
    return AskSessionChatUseCase(
        uow_factory=uow_factory or ports.uow_factory,
        workflows=ports.workflows,
        llm=ports.llm,
        limiter=ports.rate_limiter,
        prompts=deliverable_prompt_repository(),
        classifier=ChatIntentClassifier(llm=ports.llm, limiter=ports.rate_limiter),
        clock=ports.clock,
        ids=ports.ids,
        knowledge=knowledge,
    )


#: What the classifier answers for a question on a session in course (CTX-02).
A_QUESTION = structured({"destino": "pergunta", "fase": "", "resumo": "", "motivo": ""})


@pytest.fixture
def ask(ports: FakePorts) -> AskSessionChatUseCase:
    return ask_use_case(ports)


@pytest.fixture
def history(ports: FakePorts) -> GetSessionChatUseCase:
    return GetSessionChatUseCase(uow_factory=ports.uow_factory)


async def graph_session(ports: FakePorts) -> EntityId:
    """A finished ``graph`` run whose phases are ``abertura`` and ``analise``."""
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    await close_phase(ports, run_id, "analise", 1, SYNTHESIS.to_json())
    return run_id


async def test_the_answer_reads_the_phases_and_is_stored_after_the_question(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("Comece pelo piloto — com 10 clientes."))

    answer = (await ask.execute(run_id, "  Qual o primeiro passo?  ", principal())).answer

    assert answer == "Comece pelo piloto, com 10 clientes."  # legacy ``_sanitize``
    (request,) = ports.llm.requests_for(LlmCallRole.CHAT)
    assert request.response_format is None and request.tools == ()
    assert [m.role for m in request.messages] == [MessageRole.SYSTEM, MessageRole.USER]
    assert request.messages[0].content == PROMPTS.system()
    assert request.messages[1].content == PROMPTS.user(
        challenge="y",
        context="## abertura\nO banco quer receita nova.\n\n## analise\nVencedora: limite.",
        question="Qual o primeiro passo?",
        history="",
    )
    assert ports.rate_limiter.peak == 1 and ports.rate_limiter.in_flight == 0
    assert await history.execute(run_id, principal()) == [
        ChatMessage(ChatRole.USER, "Qual o primeiro passo?"),
        ChatMessage(ChatRole.ASSISTANT, answer, intent=ChatIntent.PERGUNTA),
    ]


async def test_the_next_question_carries_the_conversation(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("o limite."), text("o piloto."))

    await ask.execute(run_id, "qual venceu?", principal())
    await ask.execute(run_id, "e agora?", principal())

    user = ports.llm.requests_for(LlmCallRole.CHAT)[1].messages[1].content
    assert "Conversa até agora:\nuser: qual venceu?\nassistant: o limite.\n\n" in user
    assert user.endswith("Pergunta do cliente: e agora?")
    stored = await history.execute(run_id, principal())
    assert [m.text for m in stored] == ["qual venceu?", "o limite.", "e agora?", "o piloto."]


async def test_a_session_without_phases_reads_as_empty(
    ports: FakePorts, uc: UseCases, ask: AskSessionChatUseCase
) -> None:
    command = StartRunCommand(workflow_key="squad-exemplo", dossier_ids=(), input={"x": "y"})
    run_id = (await uc.start.execute(command, principal())).run_id
    ports.llm.script(LlmCallRole.CHAT, text("nada ainda"))

    await ask.execute(run_id, "pergunta", principal())

    user = ports.llm.requests_for(LlmCallRole.CHAT)[0].messages[1].content
    assert "Resultado da sessão:\n(vazio)\n\n" in user


async def test_a_provider_failure_answers_unavailable_and_is_stored_like_the_legacy(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, LlmError("timeout — retry"))

    answer = (await ask.execute(run_id, "pergunta", principal())).answer

    assert answer == "_(resposta indisponível: timeout — retry)_"
    assert [m.text for m in await history.execute(run_id, principal())] == ["pergunta", answer]


async def test_a_terminal_provider_error_is_a_502_and_stores_nothing(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, LlmTerminalError("insufficient_quota"))

    with pytest.raises(UpstreamError) as raised:
        await ask.execute(run_id, "pergunta", principal())

    assert "quota" not in str(raised.value)
    assert await history.execute(run_id, principal()) == []


async def test_a_blank_question_is_refused_without_a_call(
    ports: FakePorts, ask: AskSessionChatUseCase
) -> None:
    run_id = await graph_session(ports)

    with pytest.raises(ValidationError, match="pergunta vazia"):
        await ask.execute(run_id, "   ", principal())
    assert ports.llm.requests == []


async def test_another_tenants_session_is_not_found(
    ports: FakePorts, ask: AskSessionChatUseCase, history: GetSessionChatUseCase
) -> None:
    run_id = await graph_session(ports)

    with pytest.raises(NotFoundError, match="sessão não encontrada"):
        await ask.execute(run_id, "   ", principal(OTHER_TENANT))  # 404 before the 422
    with pytest.raises(NotFoundError):
        await history.execute(run_id, principal(OTHER_TENANT))
    assert ports.llm.requests == []


class _RivalUow(InMemoryUnitOfWork):
    """Opens its snapshot, then lets a rival writer commit a message first."""

    async def __aenter__(self) -> Self:
        entered = await super().__aenter__()
        async with InMemoryUnitOfWork(self._state) as rival:
            (run_id,) = list(self._state.runs)
            await rival.chats.append(run_id, (ChatMessage(ChatRole.USER, "rival"),))
            await rival.commit()
        return entered


class _RivalFactory:
    """The ``rivals`` units of work opened after ``after`` plain ones each lose the race."""

    def __init__(self, inner: InMemoryUnitOfWorkFactory, *, after: int, rivals: int) -> None:
        self._state = inner.state
        self._after = after
        self._rivals = rivals
        self._opened = 0

    def __call__(self) -> InMemoryUnitOfWork:
        self._opened += 1
        if self._after < self._opened <= self._after + self._rivals:
            return _RivalUow(self._state)
        return InMemoryUnitOfWork(self._state)


async def test_an_ordinal_taken_concurrently_is_retried(
    ports: FakePorts, history: GetSessionChatUseCase
) -> None:
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))
    # load_session and the history read open two units of work; the store is the third.
    ask = ask_use_case(ports, _RivalFactory(ports.uow_factory, after=2, rivals=1))

    await ask.execute(run_id, "pergunta", principal())

    stored = await history.execute(run_id, principal())
    assert [m.text for m in stored] == ["rival", "pergunta", "resposta"]


async def test_the_store_gives_up_after_three_lost_races(ports: FakePorts) -> None:
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))
    ask = ask_use_case(ports, _RivalFactory(ports.uow_factory, after=2, rivals=3))

    with pytest.raises(ConflictError):
        await ask.execute(run_id, "pergunta", principal())


async def test_each_answer_is_charged_to_the_tenant_under_its_own_correlation(
    ports: FakePorts,
) -> None:
    """LU-05/06 (legacy ``answer``): ``squad_chat``, NOT the session's correlation."""
    events: list[UsageEvent] = []

    class _Recorder:
        def publish(self, event: UsageEvent) -> None:
            events.append(event)

    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("um"), text("dois"))
    ask = AskSessionChatUseCase(
        uow_factory=ports.uow_factory,
        workflows=ports.workflows,
        llm=UsageReportingLlmGateway(ports.llm, _Recorder()),
        limiter=ports.rate_limiter,
        prompts=deliverable_prompt_repository(),
        classifier=ChatIntentClassifier(llm=ports.llm, limiter=ports.rate_limiter),
        clock=ports.clock,
        ids=ports.ids,
    )

    await ask.execute(run_id, "pergunta", principal())
    await ask.execute(run_id, "outra", principal())

    first, second = events
    assert {first.operation, second.operation} == {"squad_chat"}
    assert first.tenant_id == principal().tenant_id
    assert first.user_id is None  # ``user-1`` is not a UUID
    assert str(run_id) not in {first.correlation_id, second.correlation_id}
    assert first.correlation_id != second.correlation_id


async def test_the_call_log_context_ties_the_answer_to_its_session(
    ports: FakePorts, ask: AskSessionChatUseCase
) -> None:
    """RL-11/12/13: the session's ``run_id``, the asker's name and the run's challenge."""
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("o limite."))

    await ask.execute(run_id, "qual venceu?", replace(principal(), name="Ana Lima"))

    (context,) = ports.llm.contexts
    assert context is not None
    assert context.run_id == str(run_id)
    assert context.user_name == "Ana Lima"
    assert context.challenge_digest == challenge_digest("y")


# ── rag mode over the session's deliverable (spec chat-do-entregavel-rag) ─────

FULL_CONTEXT = "## abertura\nO banco quer receita nova.\n\n## analise\nVencedora: limite."
INDEXED = (
    "# Squad exemplo\n\n**Desafio:** y\n\n## abertura\n\nO banco quer receita nova."
    "\n\n## analise\n\nVencedora: limite."
)


def passage(section_path: tuple[str, ...], content: str) -> KnowledgePassage:
    return KnowledgePassage(
        chunk_id=content,
        document_id="0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a90",
        title="Entregável · Squad exemplo · y",
        kind="deliverable",
        section_path=section_path,
        content=content,
        score=1.0,
    )


HITS = (passage(("analise",), "Vencedora: limite."), passage((), "Piloto em 90 dias."))


@dataclass
class ChatKnowledge:
    """The corpus port as the chat sees it: one session in ``state``; ``fail`` names the
    method that raises."""

    state: str = READY
    passages: tuple[KnowledgePassage, ...] = HITS
    fail: str | None = None
    calls: list[tuple[str, dict[str, object]]] = field(default_factory=list)

    def _call(self, name: str, **kwargs: object) -> None:
        self.calls.append((name, kwargs))
        if self.fail == name:
            raise RuntimeError("corpus down")

    async def search(self, query: str, **kwargs: object) -> SpacedPassages:
        raise AssertionError("the chat never searches the whole corpus (D-1)")

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[AttachmentSummary, ...]:
        raise AssertionError("not used by the chat")

    async def check_attachments(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[UUID, ...]:
        raise AssertionError("not used by the chat")

    async def session_passages(
        self, query: str, *, tenant_id: str, run_id: UUID
    ) -> SessionPassages:
        self._call("session_passages", query=query, tenant_id=tenant_id, run_id=run_id)
        return SessionPassages(
            state=self.state, passages=self.passages if self.state == READY else ()
        )

    async def index_session(
        self, *, tenant_id: str, run_id: UUID, title: str, content: str
    ) -> bool:
        self._call(
            "index_session", tenant_id=tenant_id, run_id=run_id, title=title, content=content
        )
        return True

    async def reindex_session(self, *, tenant_id: str, run_id: UUID) -> bool:
        self._call("reindex_session", tenant_id=tenant_id, run_id=run_id)
        return True

    def names(self) -> list[str]:
        return [name for name, _ in self.calls]


def context_log(caplog: pytest.LogCaptureFixture) -> dict[str, object]:
    (record,) = [r for r in caplog.records if r.getMessage() == "session_chat_context"]
    return {k: getattr(record, k) for k in ("run_id", "tenant_id", "mode", "reason", "passages")}


def user_prompt(ports: FakePorts) -> str:
    (request,) = ports.llm.requests_for(LlmCallRole.CHAT)
    return request.messages[1].content


def full_prompt(question: str = "pergunta") -> str:
    return PROMPTS.user(challenge="y", context=FULL_CONTEXT, question=question, history="")


async def test_a_ready_deliverable_answers_from_its_passages(
    ports: FakePorts, history: GetSessionChatUseCase, caplog: pytest.LogCaptureFixture
) -> None:
    """CHR-01/02/04: the passages replace the phases' markdown; the log says ``rag``."""
    caplog.set_level(logging.INFO)
    knowledge = ChatKnowledge()
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("o limite."))

    answer = (
        await ask_use_case(ports, knowledge=knowledge).execute(
            run_id, " qual venceu? ", principal()
        )
    ).answer

    user = user_prompt(ports)
    assert user == PROMPTS.user_rag(
        challenge="y", passages=HITS, question="qual venceu?", history=""
    )
    assert "[seção: analise]\nVencedora: limite." in user and "## abertura" not in user
    assert knowledge.calls == [
        ("session_passages", {"query": "qual venceu?", "tenant_id": TENANT, "run_id": run_id})
    ]
    assert context_log(caplog) == {
        "run_id": str(run_id),
        "tenant_id": TENANT,
        "mode": "rag",
        "reason": "hits",
        "passages": 2,
    }
    # CHR-03: the answer and the history are as in the full context mode.
    assert [m.text for m in await history.execute(run_id, principal())] == [
        "qual venceu?",
        answer,
    ]


async def test_the_rag_prompt_carries_the_conversation(ports: FakePorts) -> None:
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("o limite."), text("o piloto."))
    ask = ask_use_case(ports, knowledge=ChatKnowledge())

    await ask.execute(run_id, "qual venceu?", principal())
    await ask.execute(run_id, "e agora?", principal())

    user = ports.llm.requests_for(LlmCallRole.CHAT)[1].messages[1].content
    assert user == PROMPTS.user_rag(
        challenge="y",
        passages=HITS,
        question="e agora?",
        history="user: qual venceu?\nassistant: o limite.",
    )


@pytest.mark.parametrize(
    ("state", "reason", "calls"),
    [
        (READY, "no_hits", ["session_passages"]),
        (PENDING, "pending", ["session_passages"]),
        (FAILED, "reindexing", ["session_passages", "reindex_session"]),
        ("SOMETHING_ELSE", "unknown_state", ["session_passages"]),
    ],
)
async def test_without_passages_the_answer_reads_the_full_context(
    ports: FakePorts,
    caplog: pytest.LogCaptureFixture,
    state: str,
    reason: str,
    calls: list[str],
) -> None:
    """CHR-07/08: ``READY`` without hits, ``PENDING`` and ``FAILED`` (ingested again)."""
    caplog.set_level(logging.INFO)
    knowledge = ChatKnowledge(state=state, passages=())
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask_use_case(ports, knowledge=knowledge).execute(run_id, "pergunta", principal())

    assert user_prompt(ports) == full_prompt()
    assert knowledge.names() == calls
    if state == FAILED:
        assert knowledge.calls[1] == ("reindex_session", {"tenant_id": TENANT, "run_id": run_id})
    log = context_log(caplog)
    assert (log["mode"], log["reason"], log["passages"]) == ("full_context", reason, 0)


async def test_a_missing_document_is_indexed_from_the_detail(
    ports: FakePorts, caplog: pytest.LogCaptureFixture
) -> None:
    """CHR-06: the same title and text the ``finish`` indexes, for the principal's tenant."""
    caplog.set_level(logging.INFO)
    knowledge = ChatKnowledge(state=MISSING)
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask_use_case(ports, knowledge=knowledge).execute(run_id, "pergunta", principal())

    assert user_prompt(ports) == full_prompt()
    assert knowledge.names() == ["session_passages", "index_session"]
    assert knowledge.calls[1][1] == {
        "tenant_id": TENANT,
        "run_id": run_id,
        "title": "Entregável · Squad exemplo · y",
        "content": INDEXED,
    }
    assert context_log(caplog)["reason"] == "indexing"


async def test_a_missing_document_indexes_the_rendered_deliverable_too(ports: FakePorts) -> None:
    knowledge = ChatKnowledge(state=MISSING)
    run_id = await start_graph_run(ports)
    await close_phases_leaving_the_run_running(ports, run_id)
    await store_deliverable(ports, run_id, DELIVERABLE.to_json())
    ports.llm.script(LlmCallRole.ORCHESTRATOR, A_QUESTION)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask_use_case(ports, knowledge=knowledge).execute(run_id, "pergunta", principal())

    (indexed,) = [kwargs for name, kwargs in knowledge.calls if name == "index_session"]
    content = indexed["content"]
    assert isinstance(content, str)
    assert content.endswith("## Entregável\n\nCrédito PME")
    assert "<html>" not in content


async def test_a_session_without_text_indexes_nothing(
    ports: FakePorts, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    knowledge = ChatKnowledge(state=MISSING)
    run_id = await start_graph_run(ports)
    async with ports.uow_factory() as uow:  # completed without a closed phase
        run = await uow.runs.get(run_id)
        assert run is not None
        run.complete(now=ports.clock.now())
        await uow.runs.save(run, owner=None)
        await uow.commit()
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask_use_case(ports, knowledge=knowledge).execute(run_id, "pergunta", principal())

    assert knowledge.names() == ["session_passages"]
    assert context_log(caplog)["reason"] == "nothing_to_index"


async def test_a_run_not_completed_never_reads_the_corpus(
    ports: FakePorts, caplog: pytest.LogCaptureFixture
) -> None:
    """CHR-08 (spec P1 fallback, criterion 4): nothing is searched nor indexed."""
    caplog.set_level(logging.INFO)
    knowledge = ChatKnowledge(state=MISSING)
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())  # still RUNNING
    ports.llm.script(LlmCallRole.ORCHESTRATOR, A_QUESTION)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask_use_case(ports, knowledge=knowledge).execute(run_id, "pergunta", principal())

    assert knowledge.calls == []
    assert "## abertura\nO banco quer receita nova." in user_prompt(ports)
    log = context_log(caplog)
    assert (log["mode"], log["reason"]) == ("full_context", "not_completed")


async def test_without_the_corpus_the_chat_reads_the_full_context(
    ports: FakePorts, ask: AskSessionChatUseCase, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask.execute(run_id, "pergunta", principal())

    assert user_prompt(ports) == full_prompt()
    log = context_log(caplog)
    assert (log["mode"], log["reason"]) == ("full_context", "no_knowledge")


@pytest.mark.parametrize(
    ("state", "fail"),
    [(READY, "session_passages"), (MISSING, "index_session"), (FAILED, "reindex_session")],
)
async def test_a_corpus_failure_falls_back_and_the_answer_is_stored(
    ports: FakePorts,
    history: GetSessionChatUseCase,
    caplog: pytest.LogCaptureFixture,
    state: str,
    fail: str,
) -> None:
    """CHR-08: the failure is a warning with its type only, never an error for the user."""
    caplog.set_level(logging.INFO)
    knowledge = ChatKnowledge(state=state, fail=fail)
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    reply = await ask_use_case(ports, knowledge=knowledge).execute(run_id, "pergunta", principal())
    answer = reply.answer

    assert answer == "resposta"
    assert user_prompt(ports) == full_prompt()
    assert [m.text for m in await history.execute(run_id, principal())] == ["pergunta", "resposta"]
    (warning,) = [r for r in caplog.records if r.getMessage() == "session_chat_knowledge_failed"]
    assert warning.levelno == logging.WARNING
    assert warning.__dict__["error_type"] == "RuntimeError"
    assert "corpus down" not in caplog.text
    log = context_log(caplog)
    assert (log["mode"], log["reason"]) == ("full_context", "error")


async def test_another_tenants_session_never_reaches_the_corpus(ports: FakePorts) -> None:
    """CHR-05: the 404 comes before any search, index or model call."""
    knowledge = ChatKnowledge(state=MISSING)
    run_id = await graph_session(ports)

    with pytest.raises(NotFoundError, match="sessão não encontrada"):
        await ask_use_case(ports, knowledge=knowledge).execute(
            run_id, "pergunta", principal(OTHER_TENANT)
        )

    assert knowledge.calls == []
    assert ports.llm.requests == []


@pytest.mark.parametrize("state", [READY, MISSING, FAILED])
async def test_the_corpus_is_always_read_for_the_principals_tenant(
    ports: FakePorts, state: str
) -> None:
    """CHR-05: every call carries the tenant of the principal and the run of the path."""
    knowledge = ChatKnowledge(state=state)
    run_id = await graph_session(ports)
    ports.llm.script(LlmCallRole.CHAT, text("resposta"))

    await ask_use_case(ports, knowledge=knowledge).execute(run_id, "pergunta", principal())

    assert knowledge.calls
    assert {(kw["tenant_id"], kw["run_id"]) for _, kw in knowledge.calls} == {(TENANT, run_id)}
