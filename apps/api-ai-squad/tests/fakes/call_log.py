"""``CallRecorder`` fake: keeps every submitted call-log entry, in order."""

from app.modules.orchestration.application.ports.outbound.llm_call_log import LlmCallEntry


class RecordingCallRecorder:
    def __init__(self) -> None:
        self.entries: list[LlmCallEntry] = []

    def submit(self, entry: LlmCallEntry) -> None:
        self.entries.append(entry)

    def by_role(self, call_role: str) -> list[LlmCallEntry]:
        return [entry for entry in self.entries if entry.call_role == call_role]
