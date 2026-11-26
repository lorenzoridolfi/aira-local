"""Access to the orchestration use cases from a request.

The composition root stores them in ``app.state.orchestration``; this module only knows
their inbound ports, never the container.
"""

from typing import Annotated, Protocol, cast

from fastapi import Depends, Request

from app.modules.orchestration.application.ports.inbound.human import (
    AnswerHumanRequest,
    ListHumanRequests,
)
from app.modules.orchestration.application.ports.inbound.runs import (
    CancelRun,
    GetArtifact,
    GetRun,
    ListRuns,
    ListRunSteps,
    ListSessionSummaries,
    PauseRun,
    StartRun,
    StartSession,
    UnpauseRun,
)
from app.modules.orchestration.application.ports.inbound.session_actions import (
    ApproveSessionGate,
    AskSessionChat,
    ChooseContext,
    DeleteSession,
    ExportLlmUsageReport,
    GetKnowledgeSlice,
    GetSessionChat,
    ListPhaseVersions,
    RenameSession,
    RerunSession,
)
from app.modules.orchestration.application.ports.inbound.session_stream import (
    GetSessionDetail,
    IssueStreamTicket,
    SessionStream,
)
from app.modules.orchestration.application.ports.inbound.triage import (
    GetTriageScript,
    SuggestSquads,
)
from app.modules.orchestration.application.ports.outbound.messaging import RunEventReader


class OrchestrationApi(Protocol):
    @property
    def start_run(self) -> StartRun: ...
    @property
    def get_run(self) -> GetRun: ...
    @property
    def list_runs(self) -> ListRuns: ...
    @property
    def list_run_steps(self) -> ListRunSteps: ...
    @property
    def get_artifact(self) -> GetArtifact: ...
    @property
    def cancel_run(self) -> CancelRun: ...
    @property
    def pause_run(self) -> PauseRun: ...
    @property
    def unpause_run(self) -> UnpauseRun: ...
    @property
    def list_human_requests(self) -> ListHumanRequests: ...
    @property
    def answer_human_request(self) -> AnswerHumanRequest: ...
    @property
    def events(self) -> RunEventReader: ...
    @property
    def list_session_summaries(self) -> ListSessionSummaries: ...
    @property
    def get_triage_script(self) -> GetTriageScript: ...
    @property
    def suggest_squads(self) -> SuggestSquads: ...
    @property
    def start_session(self) -> StartSession: ...
    @property
    def issue_stream_ticket(self) -> IssueStreamTicket: ...
    @property
    def session_stream(self) -> SessionStream: ...
    @property
    def get_session_detail(self) -> GetSessionDetail: ...
    @property
    def ask_session_chat(self) -> AskSessionChat: ...
    @property
    def get_session_chat(self) -> GetSessionChat: ...
    @property
    def list_phase_versions(self) -> ListPhaseVersions: ...
    @property
    def choose_context(self) -> ChooseContext: ...
    @property
    def get_knowledge_slice(self) -> GetKnowledgeSlice: ...
    @property
    def rename_session(self) -> RenameSession: ...
    @property
    def delete_session(self) -> DeleteSession: ...
    @property
    def rerun_session(self) -> RerunSession: ...
    @property
    def approve_session_gate(self) -> ApproveSessionGate: ...
    @property
    def export_llm_usage_report(self) -> ExportLlmUsageReport: ...


def _orchestration(request: Request) -> OrchestrationApi:
    return cast(OrchestrationApi, request.app.state.orchestration)


Orchestration = Annotated[OrchestrationApi, Depends(_orchestration)]
