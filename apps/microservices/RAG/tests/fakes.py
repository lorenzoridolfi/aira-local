"""Deterministic chat models and sinks used only by automated tests."""

import json
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass
from typing import Any

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.runnables import Runnable
from langchain_core.tools import BaseTool
from langchain_core.utils.function_calling import convert_to_openai_tool
from pydantic import Field

from domain.events import SessionOutputEvent
from infrastructure.tracing import TraceEvent

type ModelRequestDump = dict[str, object]
type ScenarioStep = Callable[[ModelRequestDump], AIMessage]
type ScriptedResponse = str | AIMessage | ScenarioStep | BaseException


@dataclass(frozen=True)
class QueuedStep:
    """Name one expected model call and its request-validating response."""

    name: str
    respond: ScenarioStep


class ResponseQueue:
    """Consume participant-local steps once, failing on unexpected extra calls."""

    def __init__(self, participant_id: str, steps: Sequence[QueuedStep]) -> None:
        """Store an immutable script and observable consumption history.

        Args:
            participant_id: Participant owning this response queue.
            steps: Ordered expected model calls.
        """
        self.participant_id = participant_id
        self.steps = tuple(steps)
        self.consumed: list[str] = []

    @property
    def remaining(self) -> tuple[str, ...]:
        """Return the exact unconsumed response names."""
        return tuple(step.name for step in self.steps[len(self.consumed) :])

    def __iter__(self) -> "ResponseQueue":
        """Share this queue across tool-bound model copies."""
        return self

    def __next__(self) -> ScenarioStep:
        """Return the next step or fail on an unexpected model call."""
        if not self.remaining:
            raise RuntimeError(
                f"Unexpected model call for {self.participant_id}: queue exhausted "
                f"after {self.consumed}."
            )
        step = self.steps[len(self.consumed)]
        self.consumed.append(step.name)

        def respond(request: ModelRequestDump) -> AIMessage:
            """Preserve the original failure with participant and step context."""
            try:
                return step.respond(request)
            except Exception as error:
                error.add_note(
                    f"Participant {self.participant_id}, queued step {step.name}."
                )
                raise

        return respond


class InMemoryTraceSink:
    """Collect trace events through the production sink boundary."""

    def __init__(self) -> None:
        """Create an empty event collection."""
        self.events: list[TraceEvent] = []

    def write(self, event: TraceEvent) -> None:
        """Store one validated trace event.

        Args:
            event: Event emitted by the production tracer.
        """
        self.events.append(event)


class RecordingOutputPublisher:
    """Collect terminal session events without an external SQS call."""

    def __init__(self) -> None:
        """Create an empty publication history."""
        self.events: list[SessionOutputEvent] = []

    def publish(self, event: SessionOutputEvent) -> None:
        """Record one published event.

        Args:
            event: Terminal session event.
        """
        self.events.append(event)


class ScriptedChatModel(GenericFakeChatModel):
    """Run isolated fixed or request-validating response steps."""

    received_messages: list[list[BaseMessage]] = Field(default_factory=list)
    received_requests: list[ModelRequestDump] = Field(default_factory=list)
    bound_tools: dict[str, dict[str, object]] = Field(default_factory=dict)
    bound_tool_choice: object | None = None
    bound_tool_kwargs: dict[str, object] = Field(default_factory=dict)
    messages: Iterator[ScriptedResponse]

    @property
    def bound(self) -> "ScriptedChatModel":
        """Expose this isolated binding for Trustcall's tool-rebinding contract.

        Rebinding copies the model's options while sharing its explicit response
        queue and request history, as ordinary bindings already do in this fake.
        """
        return self

    def bind_tools(
        self,
        tools: Sequence[dict[str, Any] | type | Callable[..., Any] | BaseTool],
        *,
        tool_choice: str | None = None,
        **kwargs: Any,
    ) -> Runnable[object, AIMessage]:
        """Retain the exact tool schemas offered to this model binding."""
        schemas: dict[str, dict[str, object]] = {}
        for tool in tools:
            function = convert_to_openai_tool(tool)["function"]
            schemas[str(function["name"])] = function
        return self.model_copy(
            update={
                "bound_tools": schemas,
                "bound_tool_choice": tool_choice,
                "bound_tool_kwargs": dict(kwargs),
                "received_messages": self.received_messages,
                "received_requests": self.received_requests,
            }
        )

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        """Return the next fixed response or request-validating scenario step."""
        del run_manager
        self.received_messages.append(messages)
        request: ModelRequestDump = {
            "messages": [message.model_dump(mode="json") for message in messages],
            "tools": self.bound_tools,
            "tool_choice": self.bound_tool_choice,
            "bind_kwargs": self.bound_tool_kwargs,
            "stop": stop,
            "model_kwargs": kwargs,
        }
        self.received_requests.append(request)
        try:
            response = next(self.messages)
        except StopIteration as error:
            raise RuntimeError("Fake model response script exhausted.") from error
        if isinstance(response, BaseException):
            raise response
        if callable(response):
            response = response(request)
        message = AIMessage(content=response) if isinstance(response, str) else response
        return ChatResult(generations=[ChatGeneration(message=message)])


def with_request_dump(response: AIMessage, request: ModelRequestDump) -> AIMessage:
    """Serialize the complete model request into one scripted response.

    Args:
        response: Scripted response retaining any tool calls.
        request: Messages, schemas, and options received by the fake.

    Returns:
        Response with the request serialized as content.
    """
    return response.model_copy(
        update={
            "content": json.dumps(
                request,
                ensure_ascii=False,
                sort_keys=True,
                default=str,
            )
        }
    )


def structured_response(
    *,
    call_id: str,
    type: str,
    rationale: str,
    alternative: dict[str, object] | None = None,
    assessments: list[dict[str, object]] | None = None,
    action: str | None = None,
    questions: list[dict[str, object]] | None = None,
) -> AIMessage:
    """Build one Deep Agents structured-output tool call.

    Args:
        call_id: Unique tool-call identifier.
        type: Agent response discriminator.
        rationale: Explicit response rationale.
        alternative: Optional alternative or revision payload.
        assessments: Optional evaluation matrix row.
        action: Optional facilitator route action.
        questions: Optional structured review questions.

    Returns:
        AI message containing an ``AgentResponse`` tool call.
    """
    return AIMessage(
        content="",
        tool_calls=[
            {
                "name": "AgentResponse",
                "args": {
                    "type": type,
                    "rationale": rationale,
                    "alternative": alternative,
                    "assessments": assessments or [],
                    "action": action,
                    "questions": questions or [],
                },
                "id": call_id,
                "type": "tool_call",
            }
        ],
    )
