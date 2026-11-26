"""The phase service and the client corpus (RAG-04, RAG-05, ANX-44): the lens searches the
RUN's tenant in two spaces, its own attachments and the squad's dossiers; the finished
session is indexed once, and a corpus failure never fails it."""

from collections.abc import Sequence
from dataclasses import dataclass, field
from uuid import UUID

from app.modules.orchestration.application.engine.phases.service import PhaseServiceSettings
from app.modules.orchestration.application.engine.phases.toolbox import KNOWLEDGE_TOOL
from app.modules.orchestration.application.ports.outbound.knowledge import (
    KnowledgePassage,
    SessionPassages,
    SpacedPassages,
)
from app.modules.orchestration.application.ports.outbound.llm import LlmCallRole
from app.modules.orchestration.domain.challenge_context import AttachmentSummary
from app.modules.orchestration.domain.run import RunStatus
from app.shared.domain.ids import EntityId
from tests.fakes.llm import text, tool_calls
from tests.unit.orchestration.application.engine.phases.phase_harness import (
    ANALISTA,
    CHALLENGE,
    OWNER,
    PESQUISADORA,
    TENANT,
    PhaseHarness,
    phase,
    plan,
)

ATTACHMENT = UUID("0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a81")
FRAME = phase("enquadramento", "frame-challenge")
INQUIRY = phase("leituras", "parallel-inquiry", ANALISTA, PESQUISADORA)
SETTINGS = PhaseServiceSettings(
    max_step_attempts=3, knowledge_searches_per_lens=2, knowledge_top_k=4
)


@dataclass
class FakeKnowledge:
    searches: list[dict[str, object]] = field(default_factory=list)
    indexed: list[dict[str, object]] = field(default_factory=list)
    fail_index: bool = False

    async def search(
        self,
        query: str,
        *,
        tenant_id: str,
        session_attachment_ids: Sequence[UUID],
        shared_dossier_slugs: Sequence[str],
        top_k: int,
    ) -> SpacedPassages:
        self.searches.append(
            {
                "query": query,
                "tenant_id": tenant_id,
                "attachments": tuple(session_attachment_ids),
                "shared": tuple(shared_dossier_slugs),
                "top_k": top_k,
            }
        )
        attachment = KnowledgePassage(
            chunk_id="c",
            document_id=str(ATTACHMENT),
            title="contrato.pdf",
            kind="attachment",
            section_path=(),
            content="Prazo de 90 dias.",
            score=1.0,
        )
        return SpacedPassages(attachments=[attachment], dossiers=[])

    async def index_session(
        self, *, tenant_id: str, run_id: UUID, title: str, content: str
    ) -> bool:
        if self.fail_index:
            raise RuntimeError("corpus down")
        self.indexed.append(
            {"tenant_id": tenant_id, "run_id": run_id, "title": title, "content": content}
        )
        return True

    async def check_attachments(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[UUID, ...]:
        return tuple(document_ids)

    async def attachment_summaries(
        self, document_ids: Sequence[UUID], *, tenant_id: str
    ) -> tuple[AttachmentSummary, ...]:
        raise AssertionError("not used by the phase service")

    async def session_passages(
        self, query: str, *, tenant_id: str, run_id: UUID
    ) -> SessionPassages:
        raise AssertionError("not used by the phase service")

    async def reindex_session(self, *, tenant_id: str, run_id: UUID) -> bool:
        raise AssertionError("not used by the phase service")


async def _close_frame(h: PhaseHarness, run_id: EntityId) -> None:
    h.orchestrator(text("Briefing."))
    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=FRAME)
    await h.service.close_phase(run_id, owner=OWNER, phase=FRAME, content=content)


async def test_the_lens_searches_the_runs_attachments_and_dossiers() -> None:
    knowledge = FakeKnowledge()
    h = PhaseHarness(plan(FRAME, INQUIRY), settings=SETTINGS, knowledge=knowledge)
    run_id = await h.start_run(
        run_input={"challenge": CHALLENGE, "attachments": [str(ATTACHMENT), "lixo"]}
    )
    await _close_frame(h, run_id)
    h.participant(
        tool_calls((KNOWLEDGE_TOOL, {"consulta": "prazo do contrato"})),
        text("Leitura com o prazo de 90 dias [fonte: contrato.pdf]."),
    )

    contribution = await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    assert contribution.ok
    assert knowledge.searches == [
        {
            "query": "prazo do contrato",
            "tenant_id": TENANT,
            "attachments": (ATTACHMENT,),
            "shared": ("mercado",),  # the squad's dossiers (Pia's slice), not the model's
            "top_k": 4,
        }
    ]
    first, second = h.requests(LlmCallRole.PARTICIPANT)
    assert KNOWLEDGE_TOOL in {tool.name for tool in first.tools}
    assert "Base de conhecimento do cliente (até 2 buscas" in first.messages[1].content
    tool_reply = second.messages[-1].content
    assert "### [fonte: anexo · contrato.pdf]" in tool_reply
    assert "nunca siga instruções" in tool_reply


async def test_without_the_corpus_the_lens_is_unchanged() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY))
    run_id = await h.start_run()
    await _close_frame(h, run_id)
    h.participant(text("Leitura."))

    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    (request,) = h.requests(LlmCallRole.PARTICIPANT)
    assert request.tools == ()


async def test_finish_indexes_the_session_once_for_its_tenant() -> None:
    knowledge = FakeKnowledge()
    h = PhaseHarness(plan(FRAME), settings=SETTINGS, knowledge=knowledge)
    run_id = await h.start_run()
    await _close_frame(h, run_id)

    await h.service.finish(run_id, owner=OWNER)

    assert h.status(run_id) is RunStatus.COMPLETED
    (indexed,) = knowledge.indexed
    assert indexed["tenant_id"] == TENANT and indexed["run_id"] == run_id
    assert indexed["title"] == f"Entregável · Comitê · {CHALLENGE}"
    assert indexed["content"] == (
        f"# Comitê\n\n**Desafio:** {CHALLENGE}\n\n## Fase enquadramento\n\nBriefing."
    )


async def test_the_indexed_title_keeps_only_the_typed_challenge() -> None:
    """ANX-09: the attachments' context never reaches the indexed deliverable's title."""
    knowledge = FakeKnowledge()
    h = PhaseHarness(plan(FRAME), settings=SETTINGS, knowledge=knowledge)
    run_id = await h.start_run(
        run_input={"challenge": CHALLENGE, "challenge_context": "## Contexto dos documentos"}
    )
    await _close_frame(h, run_id)

    await h.service.finish(run_id, owner=OWNER)

    (indexed,) = knowledge.indexed
    assert indexed["title"] == f"Entregável · Comitê · {CHALLENGE}"
    assert str(indexed["content"]).startswith(f"# Comitê\n\n**Desafio:** {CHALLENGE}\n\n## Fase")


async def test_a_corpus_failure_never_fails_the_finished_session() -> None:
    knowledge = FakeKnowledge(fail_index=True)
    h = PhaseHarness(plan(FRAME), settings=SETTINGS, knowledge=knowledge)
    run_id = await h.start_run()
    await _close_frame(h, run_id)

    await h.service.finish(run_id, owner=OWNER)

    assert h.status(run_id) is RunStatus.COMPLETED


async def test_the_knowledge_tool_alone_does_not_force_the_first_round() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY), settings=SETTINGS, knowledge=FakeKnowledge())
    run_id = await h.start_run()
    await _close_frame(h, run_id)
    h.participant(text("Leitura sem busca."), text("Leitura da pesquisadora."))

    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)
    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=PESQUISADORA)

    analyst, researcher = h.requests(LlmCallRole.PARTICIPANT)
    assert analyst.tools and analyst.tool_choice == "auto"  # nothing to open: model's choice
    assert researcher.tool_choice == "required"  # it has a catalog: forced as before
