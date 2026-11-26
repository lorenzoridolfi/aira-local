"""StartSession (spec ``api-ai-squad-v4-session-run``, SRUN-01, 03..06)."""

from collections.abc import Sequence
from datetime import timedelta
from uuid import UUID

import pytest

from app.modules.orchestration.application.ports.inbound.runs import StartSessionCommand
from app.modules.orchestration.application.ports.outbound.knowledge import (
    SessionPassages,
    SpacedPassages,
)
from app.modules.orchestration.application.use_cases.start_session import StartSessionUseCase
from app.modules.orchestration.domain.challenge_context import (
    CONTEXT_HEADER,
    AttachmentSummary,
    compose_context,
)
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_run import (
    session_idempotency_key,
    session_key_prefix,
)
from app.modules.orchestration.domain.session_summary import SessionStatus
from app.shared.domain.errors import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ValidationError,
)
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts

from .conftest import OTHER_TENANT, TENANT, UseCases, principal

KEY = "squad-exemplo::lançar produto"
CONTEXT_MAX_CHARS = 16_000


@pytest.fixture
def start_session(uc: UseCases) -> StartSessionUseCase:
    return StartSessionUseCase(
        uow_factory=uc.ports.uow_factory,
        start_run=uc.start,
        ids=uc.ports.ids,
        context_max_chars=CONTEXT_MAX_CHARS,
    )


def command(**overrides: object) -> StartSessionCommand:
    values: dict[str, object] = {"squad": "squad-exemplo", "challenge": "  lançar produto  "}
    values.update(overrides)
    return StartSessionCommand(**values)  # type: ignore[arg-type]


async def finish(ports: FakePorts, run_id: object) -> None:
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)  # type: ignore[arg-type]
        assert run is not None
        run.status = RunStatus.COMPLETED
        await uow.runs.save(run, owner=None)
        await uow.commit()


async def test_queues_a_run_with_the_challenge_as_input(
    start_session: StartSessionUseCase, ports: FakePorts
) -> None:
    result = await start_session.execute(command(), principal())

    assert result.status is SessionStatus.RUNNING
    assert result.reused is False
    run = ports.uow_factory.state.runs[result.run_id]
    assert run.status is RunStatus.QUEUED
    assert run.workflow_key == "squad-exemplo"
    assert run.tenant_id == TENANT
    assert run.input == {"challenge": "lançar produto"}
    assert run.dossier_ids == ()
    assert run.client_request_id is None


@pytest.mark.parametrize("challenge", ["", "   "])
async def test_blank_challenge_is_rejected(
    start_session: StartSessionUseCase, ports: FakePorts, challenge: str
) -> None:
    with pytest.raises(ValidationError):
        await start_session.execute(command(challenge=challenge), principal())
    assert not ports.uow_factory.state.runs


async def test_unknown_squad_is_not_found(start_session: StartSessionUseCase) -> None:
    with pytest.raises(NotFoundError):
        await start_session.execute(command(squad="nao-existe"), principal())


async def test_requires_runs_write(start_session: StartSessionUseCase) -> None:
    reader = principal(scopes=frozenset({"runs:read"}))
    with pytest.raises(ForbiddenError):
        await start_session.execute(command(client_key=KEY), reader)


async def test_client_key_reuses_the_alive_run(
    start_session: StartSessionUseCase, ports: FakePorts
) -> None:
    first = await start_session.execute(command(client_key=KEY), principal())
    second = await start_session.execute(command(client_key=KEY), principal())

    assert second.reused is True
    assert second.run_id == first.run_id
    assert second.status is SessionStatus.RUNNING
    assert len(ports.uow_factory.state.runs) == 1


async def test_client_key_of_a_finished_run_starts_a_new_one(
    start_session: StartSessionUseCase, ports: FakePorts
) -> None:
    first = await start_session.execute(command(client_key=KEY), principal())
    await finish(ports, first.run_id)

    second = await start_session.execute(command(client_key=KEY), principal())
    third = await start_session.execute(command(client_key=KEY), principal())

    assert second.reused is False
    assert second.run_id != first.run_id
    assert third.reused is True
    assert third.run_id == second.run_id


async def test_client_key_does_not_cross_tenants(
    start_session: StartSessionUseCase, ports: FakePorts
) -> None:
    first = await start_session.execute(command(client_key=KEY), principal())
    other = await start_session.execute(command(client_key=KEY), principal(OTHER_TENANT))

    assert other.reused is False
    assert other.run_id != first.run_id


def test_idempotency_key_fits_the_start_run_limit_with_a_long_challenge() -> None:
    key = session_idempotency_key("squad::" + "x" * 10_000, "0199a1b2-0000-7000-8000-000000000000")
    assert len(key) <= 255
    assert key.startswith(session_key_prefix("squad::" + "x" * 10_000))


# ── attachments of the client corpus (RAG-02) ────────────────────────────────


class Attachments:
    """``KnowledgeBase.check_attachments`` over a fixed set of ``(tenant, id)`` and
    ``attachment_summaries`` over ``summaries`` (every owned id is ``READY`` with no summary
    unless ``summaries`` says otherwise)."""

    def __init__(
        self,
        owned: set[tuple[str, UUID]],
        summaries: Sequence[AttachmentSummary] = (),
    ) -> None:
        self.owned = owned
        self.summaries = {s.id: s for s in summaries}
        self.checked: list[tuple[tuple[UUID, ...], str]] = []
        self.summarized: list[tuple[tuple[UUID, ...], str]] = []

    async def search(self, *args: object, **kwargs: object) -> SpacedPassages:
        raise AssertionError("not used when starting a session")

    async def index_session(self, **kwargs: object) -> bool:
        raise AssertionError("not used when starting a session")

    async def session_passages(self, *args: object, **kwargs: object) -> SessionPassages:
        raise AssertionError("not used when starting a session")

    async def reindex_session(self, **kwargs: object) -> bool:
        raise AssertionError("not used when starting a session")

    async def attachment_summaries(
        self, document_ids: Sequence[EntityId], *, tenant_id: str
    ) -> tuple[AttachmentSummary, ...]:
        self.summarized.append((tuple(document_ids), tenant_id))
        if any((tenant_id, i) not in self.owned for i in document_ids):
            raise NotFoundError("attachment not found")
        return tuple(
            self.summaries.get(
                i, AttachmentSummary(id=i, title=f"{i}.pdf", status="READY", summary=None)
            )
            for i in document_ids
        )

    async def check_attachments(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[UUID, ...]:
        ids = tuple(dict.fromkeys(document_ids))
        self.checked.append((ids, tenant_id))
        if any((tenant_id, i) not in self.owned for i in ids):
            raise NotFoundError("attachment not found")
        return ids


ATTACHMENT = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a81")
SECOND = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a82")


def with_knowledge(uc: UseCases, attachments: Attachments) -> StartSessionUseCase:
    return StartSessionUseCase(
        uow_factory=uc.ports.uow_factory,
        start_run=uc.start,
        ids=uc.ports.ids,
        knowledge=attachments,
        context_max_chars=CONTEXT_MAX_CHARS,
    )


async def test_attachments_of_the_tenant_go_into_the_run_input(
    uc: UseCases, ports: FakePorts
) -> None:
    attachments = Attachments({(TENANT, ATTACHMENT)})
    use_case = with_knowledge(uc, attachments)

    result = await use_case.execute(command(attachment_ids=(ATTACHMENT, ATTACHMENT)), principal())

    run = ports.uow_factory.state.runs[result.run_id]
    assert run.input == {"challenge": "lançar produto", "attachments": [str(ATTACHMENT)]}
    assert attachments.checked == [((ATTACHMENT,), TENANT)]


async def test_a_foreign_attachment_creates_no_session(uc: UseCases, ports: FakePorts) -> None:
    attachments = Attachments({(OTHER_TENANT, ATTACHMENT)})
    use_case = with_knowledge(uc, attachments)

    with pytest.raises(NotFoundError):
        await use_case.execute(command(attachment_ids=(ATTACHMENT,)), principal())
    assert not ports.uow_factory.state.runs


# ── challenge context: the attachments' summaries in the run input (ANX-06, 07, 10, 53) ──


SUMMARIES = (
    AttachmentSummary(id=ATTACHMENT, title="briefing.pdf", status="READY", summary="Resumo A."),
    AttachmentSummary(id=SECOND, title="mercado.docx", status="READY", summary="Resumo B."),
)


async def test_the_run_input_gets_the_challenge_context_of_the_attachments(
    uc: UseCases, ports: FakePorts
) -> None:
    attachments = Attachments({(TENANT, ATTACHMENT), (TENANT, SECOND)}, SUMMARIES)

    result = await with_knowledge(uc, attachments).execute(
        command(attachment_ids=(ATTACHMENT, SECOND)), principal()
    )

    run = ports.uow_factory.state.runs[result.run_id]
    context = compose_context(SUMMARIES, max_chars=CONTEXT_MAX_CHARS)
    assert context is not None
    assert context.startswith(CONTEXT_HEADER)
    assert run.input == {
        "challenge": "lançar produto",
        "attachments": [str(ATTACHMENT), str(SECOND)],
        "challenge_context": context,
    }
    assert attachments.summarized == [((ATTACHMENT, SECOND), TENANT)]


async def test_attachments_without_summaries_add_no_challenge_context(
    uc: UseCases, ports: FakePorts
) -> None:
    attachments = Attachments({(TENANT, ATTACHMENT)})

    result = await with_knowledge(uc, attachments).execute(
        command(attachment_ids=(ATTACHMENT,)), principal()
    )

    run = ports.uow_factory.state.runs[result.run_id]
    assert "challenge_context" not in run.input


async def test_no_attachments_add_no_challenge_context(uc: UseCases, ports: FakePorts) -> None:
    attachments = Attachments(set(), SUMMARIES)

    result = await with_knowledge(uc, attachments).execute(command(), principal())

    run = ports.uow_factory.state.runs[result.run_id]
    assert run.input == {"challenge": "lançar produto"}
    assert attachments.summarized == []


@pytest.mark.parametrize("status", ["PENDING", "FAILED"])
async def test_an_attachment_not_ready_is_a_conflict_and_creates_no_session(
    uc: UseCases, ports: FakePorts, status: str
) -> None:
    pending = AttachmentSummary(id=SECOND, title="mercado.docx", status=status, summary=None)
    attachments = Attachments({(TENANT, ATTACHMENT), (TENANT, SECOND)}, (SUMMARIES[0], pending))

    with pytest.raises(ConflictError, match="ATTACHMENT_NOT_READY"):
        await with_knowledge(uc, attachments).execute(
            command(attachment_ids=(ATTACHMENT, SECOND)), principal()
        )
    assert not ports.uow_factory.state.runs


async def test_the_reused_session_still_checks_the_attachments(
    uc: UseCases, ports: FakePorts
) -> None:
    attachments = Attachments({(TENANT, ATTACHMENT)}, SUMMARIES[:1])
    use_case = with_knowledge(uc, attachments)
    await use_case.execute(command(client_key=KEY, attachment_ids=(ATTACHMENT,)), principal())
    attachments.summaries[ATTACHMENT] = AttachmentSummary(
        id=ATTACHMENT, title="briefing.pdf", status="PENDING", summary=None
    )

    with pytest.raises(ConflictError, match="ATTACHMENT_NOT_READY"):
        await use_case.execute(command(client_key=KEY, attachment_ids=(ATTACHMENT,)), principal())


async def test_rename_challenge_keeps_the_challenge_context(uc: UseCases, ports: FakePorts) -> None:
    attachments = Attachments({(TENANT, ATTACHMENT)}, SUMMARIES[:1])
    result = await with_knowledge(uc, attachments).execute(
        command(attachment_ids=(ATTACHMENT,)), principal()
    )
    run = ports.uow_factory.state.runs[result.run_id]
    context = run.input["challenge_context"]

    run.rename_challenge("  novo nome  ", now=ports.clock.now())

    assert run.input == {
        "challenge": "novo nome",
        "attachments": [str(ATTACHMENT)],
        "challenge_context": context,
    }


async def test_attachments_without_the_corpus_are_refused(
    start_session: StartSessionUseCase, ports: FakePorts
) -> None:
    with pytest.raises(ValidationError):
        await start_session.execute(command(attachment_ids=(ATTACHMENT,)), principal())
    assert not ports.uow_factory.state.runs


# --- FILA-10/11: the answer says when the session waits in the tenant's queue -----------------


async def test_a_free_tenant_answers_running_with_position_zero(
    start_session: StartSessionUseCase,
) -> None:
    result = await start_session.execute(command(), principal())

    assert (result.status, result.queue_position) == (SessionStatus.RUNNING, 0)


async def test_a_busy_tenant_answers_queued_with_the_position(
    start_session: StartSessionUseCase, ports: FakePorts
) -> None:
    await start_session.execute(command(), principal())
    await ports.lease.claim(owner="w", limit=5, ttl=timedelta(seconds=120))
    await start_session.execute(command(), principal())

    third = await start_session.execute(command(client_key=KEY), principal())
    again = await start_session.execute(command(client_key=KEY), principal())  # reused

    assert (third.status, third.queue_position) == (SessionStatus.QUEUED, 2)
    assert (again.reused, again.status, again.queue_position) == (True, SessionStatus.QUEUED, 2)
    other = await start_session.execute(command(), principal(OTHER_TENANT))
    assert (other.status, other.queue_position) == (SessionStatus.RUNNING, 0)
