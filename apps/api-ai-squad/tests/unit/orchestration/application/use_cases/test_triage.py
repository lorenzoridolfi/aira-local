"""Triage use cases: the script (TRI-01) behind ``runs:read`` and the squad suggestion
(TSG-01..07) behind ``runs:write``."""

from collections.abc import Sequence
from dataclasses import replace
from uuid import UUID, uuid4

import pytest

from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole, LlmError
from app.modules.orchestration.application.ports.outbound.usage import UsageEvent
from app.modules.orchestration.application.use_cases.triage import (
    NOTHING_VALID,
    SUGGESTION_FAILED,
    GetTriageScriptUseCase,
    SuggestSquadsUseCase,
)
from app.modules.orchestration.domain.challenge_context import (
    ATTACHMENT_NOT_READY,
    CONTEXT_HEADER,
    AttachmentSummary,
)
from app.modules.orchestration.domain.triage import TRIAGE_SCRIPT
from app.modules.orchestration.domain.triage_suggestion import (
    CHOICES_SCHEMA_NAME,
    SquadSuggestion,
    TriageCandidate,
)
from app.modules.orchestration.infrastructure.llm.usage_reporting import UsageReportingLlmGateway
from app.shared.application.llm_call_context import challenge_digest, current_call_context
from app.shared.application.principal import Principal
from app.shared.domain.errors import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    UpstreamError,
    ValidationError,
)
from tests.fakes.llm import FakeLlmGateway, LocalLlmRateLimiter, structured

READER = Principal(sub="u-1", tenant_id="t-1", scopes=frozenset({"runs:read"}))
WRITER = Principal(sub="u-1", tenant_id="t-1", scopes=frozenset({"runs:write"}))

CANDIDATES = (
    TriageCandidate("churn", "Churn", "Reduzir cancelamentos"),
    TriageCandidate("filas", "Filas", "Encurtar filas"),
)


async def test_returns_the_templates() -> None:
    script = await GetTriageScriptUseCase().execute(READER)
    assert script is TRIAGE_SCRIPT
    assert len(script.analysis) == 3
    assert len(script.match) == 3
    assert len(script.finalize) == 4
    assert "{prompt}" in script.analysis[0]
    assert "{squad}" in script.match[-1]
    assert "{prompt}" in script.checkpoint


async def test_without_runs_read_is_forbidden() -> None:
    with pytest.raises(ForbiddenError):
        await GetTriageScriptUseCase().execute(WRITER)


# ── suggestion ───────────────────────────────────────────────────────────────


class Candidates:
    def __init__(self, candidates: Sequence[TriageCandidate] = CANDIDATES) -> None:
        self.candidates = candidates
        self.tenants: list[str] = []
        self.unscoped: list[bool] = []

    async def for_tenant(
        self, tenant_id: str, *, unscoped: bool = False
    ) -> Sequence[TriageCandidate]:
        self.tenants.append(tenant_id)
        self.unscoped.append(unscoped)
        return self.candidates


class Knowledge:
    """The attachments of tenant ``t-1``: any other id is ``NotFoundError`` (RAG-02)."""

    def __init__(self, *summaries: AttachmentSummary) -> None:
        self.owned = {UUID(str(s.id)): s for s in summaries}
        self.checked: list[tuple[tuple[UUID, ...], str]] = []

    async def check_attachments(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[UUID, ...]:
        self.checked.append((tuple(document_ids), tenant_id))
        if tenant_id != "t-1" or any(i not in self.owned for i in document_ids):
            raise NotFoundError("attachment not found")
        return tuple(dict.fromkeys(document_ids))

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[AttachmentSummary, ...]:
        if tenant_id != "t-1" or any(i not in self.owned for i in document_ids):
            raise NotFoundError("attachment not found")
        return tuple(self.owned[i] for i in document_ids)


def attachment(title: str, status: str = "READY", summary: str | None = None) -> AttachmentSummary:
    return AttachmentSummary(id=uuid4(), title=title, status=status, summary=summary)


def suggest(
    llm: FakeLlmGateway,
    candidates: Candidates | None = None,
    knowledge: Knowledge | None = None,
    max_chars: int = 16_000,
) -> tuple[SuggestSquadsUseCase, LocalLlmRateLimiter]:
    limiter = LocalLlmRateLimiter()
    use_case = SuggestSquadsUseCase(
        candidates=candidates or Candidates(),
        llm=llm,
        limiter=limiter,
        knowledge=knowledge,  # type: ignore[arg-type]
        context_max_chars=max_chars,
    )
    return use_case, limiter


async def test_suggests_the_valid_choices_in_the_models_order() -> None:
    llm = FakeLlmGateway()
    llm.script(
        LlmCallRole.TRIAGE,
        structured(
            {
                "choices": [
                    {"squad_id": "filas", "rationale": "encurta filas"},
                    {"squad_id": "inventado", "rationale": "x"},
                    {"squad_id": "churn", "rationale": "retém"},
                ]
            }
        ),
    )
    candidates = Candidates()
    use_case, limiter = suggest(llm, candidates)

    result = await use_case.execute("  Filas no caixa  ", 3, WRITER)

    assert result == (
        SquadSuggestion("filas", "filas", "Filas", "encurta filas"),
        SquadSuggestion("churn", "churn", "Churn", "retém"),
    )
    assert candidates.tenants == ["t-1"]
    assert candidates.unscoped == [False]
    assert limiter.peak == 1
    (request,) = llm.requests_for(LlmCallRole.TRIAGE)
    assert request.response_format.name == CHOICES_SCHEMA_NAME
    user = request.messages[1].content
    assert user.startswith("Desafio:\nFilas no caixa\n")
    assert "churn | Churn | Reduzir cancelamentos" in user
    assert user.endswith("Devolva no máximo 3 times.")


async def test_mjv_without_customer_reads_every_visible_squad() -> None:
    # AUD-09/D-10: the reader is asked for the unscoped audience
    llm = FakeLlmGateway()
    candidates = Candidates(())
    use_case, _ = suggest(llm, candidates)
    mjv = replace(WRITER, roles=frozenset({"mjv-admin"}), unscoped=True)

    assert await use_case.execute("desafio", 3, mjv) == ()
    assert candidates.unscoped == [True]


async def test_without_runs_write_is_forbidden() -> None:
    use_case, _ = suggest(FakeLlmGateway())
    with pytest.raises(ForbiddenError):
        await use_case.execute("desafio", 3, READER)


@pytest.mark.parametrize(("challenge", "limit"), [("   ", 3), ("desafio", 0), ("desafio", 6)])
async def test_invalid_input_is_422_before_reading_the_catalog(challenge: str, limit: int) -> None:
    candidates = Candidates()
    use_case, _ = suggest(FakeLlmGateway(), candidates)
    with pytest.raises(ValidationError):
        await use_case.execute(challenge, limit, WRITER)
    assert candidates.tenants == []


async def test_no_squad_of_the_tenant_is_empty_without_calling_the_llm() -> None:
    llm = FakeLlmGateway()
    use_case, _ = suggest(llm, Candidates(()))
    assert await use_case.execute("desafio", 3, WRITER) == ()
    assert llm.requests == []


async def test_llm_failure_is_502_with_a_fixed_message() -> None:
    llm = FakeLlmGateway()
    llm.script(LlmCallRole.TRIAGE, LlmError("deployment gpt-x at https://endpoint failed"))
    use_case, _ = suggest(llm)
    with pytest.raises(UpstreamError) as raised:
        await use_case.execute("desafio", 3, WRITER)
    assert str(raised.value) == SUGGESTION_FAILED


async def test_nothing_valid_is_502() -> None:
    llm = FakeLlmGateway()
    llm.script(LlmCallRole.TRIAGE, structured({"choices": [{"squad_id": "x", "rationale": ""}]}))
    use_case, _ = suggest(llm)
    with pytest.raises(UpstreamError, match=NOTHING_VALID):
        await use_case.execute("desafio", 3, WRITER)


class _UsageRecorder:
    def __init__(self) -> None:
        self.events: list[UsageEvent] = []

    def publish(self, event: UsageEvent) -> None:
        self.events.append(event)


async def test_the_suggestion_is_charged_to_the_callers_tenant_under_its_own_correlation() -> None:
    """LU-05/06: ``squad_triage``, tenant and user of the token, a correlation of its own."""
    llm = FakeLlmGateway()
    llm.script(
        LlmCallRole.TRIAGE, structured({"choices": [{"squad_id": "filas", "rationale": "r"}]})
    )
    recorder = _UsageRecorder()
    use_case, _ = suggest(UsageReportingLlmGateway(llm, recorder))  # type: ignore[arg-type]
    caller = Principal(
        sub="33333333-3333-3333-3333-333333333333",
        tenant_id="t-1",
        scopes=frozenset({"runs:write"}),
    )

    await use_case.execute("Filas", 3, caller)

    (event,) = recorder.events
    assert (event.tenant_id, event.user_id, event.operation) == (
        "t-1",
        "33333333-3333-3333-3333-333333333333",
        "squad_triage",
    )
    assert event.correlation_id


async def test_the_call_log_context_carries_the_requester_and_the_challenge_digest() -> None:
    """RL-11/12/13: the requester's name and the digest of the challenge; no ``run_id``."""
    llm = FakeLlmGateway()
    llm.script(
        LlmCallRole.TRIAGE, structured({"choices": [{"squad_id": "filas", "rationale": "r"}]})
    )
    use_case, _ = suggest(llm)
    caller = replace(WRITER, name="Ana Lima")

    await use_case.execute("  Encurtar   as filas ", 3, caller)

    (context,) = llm.contexts
    assert context is not None
    assert context.user_name == "Ana Lima"
    assert context.challenge_digest == challenge_digest("Encurtar as filas")
    assert context.run_id is None
    assert context.detail is None
    assert current_call_context() is None


# ── attachments (ANX-12, ANX-53) ─────────────────────────────────────────────


def _one_choice(llm: FakeLlmGateway) -> None:
    llm.script(
        LlmCallRole.TRIAGE, structured({"choices": [{"squad_id": "filas", "rationale": "r"}]})
    )


async def test_the_prompt_carries_the_attachments_context_after_the_challenge() -> None:
    llm = FakeLlmGateway()
    _one_choice(llm)
    edital = attachment("edital.pdf", summary="Prazo de 30 dias para o caixa.")
    vazio = attachment("vazio.txt")
    knowledge = Knowledge(edital, vazio)
    use_case, _ = suggest(llm, knowledge=knowledge)

    await use_case.execute(
        "  Filas no caixa ", 3, WRITER, attachment_ids=[UUID(str(edital.id)), UUID(str(vazio.id))]
    )

    assert knowledge.checked == [((UUID(str(edital.id)), UUID(str(vazio.id))), "t-1")]
    (request,) = llm.requests_for(LlmCallRole.TRIAGE)
    user = request.messages[1].content
    assert user.startswith(f"Desafio:\nFilas no caixa\n\n{CONTEXT_HEADER}\n")
    assert "### [anexo: edital.pdf]\nPrazo de 30 dias para o caixa." in user
    assert "vazio.txt" not in user
    assert "churn | Churn | Reduzir cancelamentos" in user


async def test_the_call_log_digest_stays_on_the_typed_challenge() -> None:
    llm = FakeLlmGateway()
    _one_choice(llm)
    edital = attachment("edital.pdf", summary="Resumo.")
    use_case, _ = suggest(llm, knowledge=Knowledge(edital))

    await use_case.execute("Filas", 3, WRITER, attachment_ids=[UUID(str(edital.id))])

    (context,) = llm.contexts
    assert context is not None
    assert context.challenge_digest == challenge_digest("Filas")


async def test_the_context_is_cut_at_max_chars() -> None:
    llm = FakeLlmGateway()
    _one_choice(llm)
    edital = attachment("edital.pdf", summary="a" * 50)
    use_case, _ = suggest(llm, knowledge=Knowledge(edital), max_chars=10)

    await use_case.execute("Filas", 3, WRITER, attachment_ids=[UUID(str(edital.id))])

    (request,) = llm.requests_for(LlmCallRole.TRIAGE)
    assert "### [anexo: edital.pdf]\n" + "a" * 10 + "\n" in request.messages[1].content
    assert "a" * 11 not in request.messages[1].content


async def test_an_attachment_of_another_tenant_is_404_without_calling_the_llm() -> None:
    llm = FakeLlmGateway()
    candidates = Candidates()
    use_case, _ = suggest(llm, candidates, knowledge=Knowledge(attachment("meu.pdf")))

    with pytest.raises(NotFoundError):
        await use_case.execute("Filas", 3, WRITER, attachment_ids=[uuid4()])
    assert llm.requests == []
    assert candidates.tenants == []


@pytest.mark.parametrize("status", ["PENDING", "FAILED"])
async def test_an_attachment_not_ready_is_409_without_calling_the_llm(status: str) -> None:
    llm = FakeLlmGateway()
    pending = attachment("lento.pdf", status=status)
    use_case, _ = suggest(llm, knowledge=Knowledge(attachment("ok.pdf"), pending))

    with pytest.raises(ConflictError, match=ATTACHMENT_NOT_READY):
        await use_case.execute("Filas", 3, WRITER, attachment_ids=[UUID(str(pending.id))])
    assert llm.requests == []


async def test_attachments_without_a_knowledge_base_are_422() -> None:
    llm = FakeLlmGateway()
    use_case, _ = suggest(llm)
    with pytest.raises(ValidationError):
        await use_case.execute("Filas", 3, WRITER, attachment_ids=[uuid4()])
    assert llm.requests == []


async def test_without_ids_the_knowledge_base_is_not_read_and_the_prompt_is_unchanged() -> None:
    llm = FakeLlmGateway()
    _one_choice(llm)
    knowledge = Knowledge()
    use_case, _ = suggest(llm, knowledge=knowledge)

    await use_case.execute("Filas", 3, WRITER, attachment_ids=[])

    assert knowledge.checked == []
    (request,) = llm.requests_for(LlmCallRole.TRIAGE)
    assert CONTEXT_HEADER not in request.messages[1].content
    assert request.messages[1].content.startswith("Desafio:\nFilas\n\nTimes disponíveis")
