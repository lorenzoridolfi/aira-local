"""Provider-agnostic LLM port (FONTE §7, §12). Nothing from the ``openai`` SDK crosses it.

Structured output is requested with a strict JSON Schema, and the adapter returns the decoded
JSON object. A request without ``response_format`` is a free-text call (the ``graph`` engine's
markdown phases, LG-12): the adapter returns the model's text untouched in ``LlmResult.text``.
"""

from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal, Protocol

from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Usage


class LlmCallRole(StrEnum):
    """Who is calling; the adapter maps it to a deployment and a reasoning effort."""

    ORCHESTRATOR = "orchestrator"
    PARTICIPANT = "participant"
    AUTHORING = "authoring"
    """Authoring help outside a run (the Studio's cast suggestion, AD-22): runs on the
    orchestrator's deployment and reasoning effort."""
    TRIAGE = "triage"
    """The triage's squad suggestion outside a run (TSG-01): it decides, so it runs on the
    orchestrator's deployment and reasoning effort too."""
    SYNTHESIS = "synthesis"
    """Structuring of the deliverable's fragments (wave 2, DLV-03): the orchestrator's
    deployment and reasoning effort, unless ``model_id`` names another model."""
    JUDGE = "judge"
    """The quality-gate judge and the grounding check (QG-04): ``model_id`` carries
    ``quality_gate_judge_model`` (resolved to ``LLM_MODEL``); without it, the
    orchestrator's deployment."""
    CHAT = "chat"
    """Follow-up questions about a finished session (RT-01): the orchestrator's deployment."""


class MessageRole(StrEnum):
    SYSTEM = "system"
    USER = "user"
    ASSISTANT = "assistant"
    TOOL = "tool"


@dataclass(frozen=True, slots=True)
class ToolCall:
    id: str
    name: str
    arguments: JsonObject


@dataclass(frozen=True, slots=True)
class LlmMessage:
    role: MessageRole
    content: str
    tool_calls: tuple[ToolCall, ...] = ()
    tool_call_id: str | None = None


@dataclass(frozen=True, slots=True)
class LlmTool:
    """A function the model may call. ``parameters`` is a strict JSON Schema."""

    name: str
    description: str
    parameters: JsonObject


@dataclass(frozen=True, slots=True)
class LlmResponseFormat:
    """The JSON Schema the final answer must follow (Structured Outputs, strict)."""

    name: str
    schema: JsonObject


type ToolChoice = Literal["auto", "required"]


@dataclass(frozen=True, slots=True)
class LlmRequest:
    call_role: LlmCallRole
    messages: tuple[LlmMessage, ...]
    response_format: LlmResponseFormat | None = None
    """Strict JSON Schema of the final answer; ``None`` = free text (``LlmResult.text``)."""
    tools: tuple[LlmTool, ...] = ()
    model_id: str | None = None
    """Catalog model of the participant (an alias or a deployment); ``None`` = role default."""
    max_output_tokens: int | None = None
    """Ceiling on generated tokens (reasoning included); ``None`` = the provider's default."""
    tool_choice: ToolChoice = "auto"
    """``required`` forces a tool call (only meaningful with ``tools``). A provider that rejects
    it is retried once with ``auto``, as the v2 ``complete_tools(force_first=True)`` does."""
    temperature: float | None = None
    """Sampling temperature; ``None`` = the provider's default. Adapters drop it for reasoning
    models (gpt-5 and the o-series), which reject it, as the v2 provider does."""


@dataclass(frozen=True, slots=True)
class LlmResult:
    """One model response: either tool calls to execute, or the final answer — ``output`` for
    a structured call, ``text`` for a free-text one."""

    deployment: str
    usage: Usage
    latency_ms: int
    output: JsonObject | None = None
    tool_calls: tuple[ToolCall, ...] = field(default=())
    text: str | None = None
    provider_response_id: str | None = None
    """The provider's id of this response (the cost ledger's dedup key); ``None`` = unknown."""
    reasoning_tokens: int | None = None
    """Reasoning tokens inside ``usage.output_tokens``; ``None`` = not reported."""


class LlmError(Exception):
    """The provider call failed after the adapter's own retries (throttling, 5xx, invalid
    response). The engine counts it as a failed attempt of the step."""


class LlmTimeoutError(LlmError):
    """The call exceeded ``LLM_TIMEOUT_SECONDS``."""


class LlmTerminalError(LlmError):
    """A failure that retrying will not fix: no quota/credit, invalid key, deactivated account,
    HTTP 401/403 (v2 ``is_terminal_provider_error``). The ``graph`` engine fails the whole run
    instead of degrading the step (LG-06)."""


class LlmGateway(Protocol):
    async def complete(self, request: LlmRequest) -> LlmResult:
        """Run one model call. Raises :class:`LlmError` on failure."""
        ...


class LlmRateLimiter(Protocol):
    def slot(self) -> AbstractAsyncContextManager[None]:
        """Hold one of the ``LLM_MAX_CONCURRENCY`` permits for the duration of a call."""
        ...
