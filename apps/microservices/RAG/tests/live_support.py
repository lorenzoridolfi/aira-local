"""Bound live model consumption and preserve complete per-execution evidence."""

import json
import math
from collections.abc import Awaitable, Callable
from contextvars import ContextVar
from pathlib import Path
from threading import Lock
from time import monotonic
from uuid import UUID, uuid4

import pytest
from langchain_core.callbacks import BaseCallbackHandler, UsageMetadataCallbackHandler
from langchain_core.embeddings import Embeddings
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import BaseMessage
from langchain_core.outputs import LLMResult

from infrastructure.tracing import JsonlTraceSink, Tracer, redact_sensitive_data

DEFAULT_CALL_LIMIT = 3
WORKFLOW_CALL_LIMIT = 20
DEFAULT_OUTPUT_LIMIT = 4096
DEFAULT_TOKEN_THRESHOLD = 60000
LIVE_OUTPUT_DIRECTORY = Path("build/real-llm")
EVIDENCE_DIRECTORY = pytest.StashKey[Path]()
ACTIVE_EVIDENCE: ContextVar["ExecutionEvidence | None"] = ContextVar(
    "crew_test_evidence", default=None
)


def sanitized(value: object) -> object:
    """Remove credential fields and URL userinfo before persisting diagnostics."""
    if isinstance(value, dict):
        normalized = {str(key): sanitized(item) for key, item in value.items()}
        return redact_sensitive_data(normalized)
    if isinstance(value, (tuple, list)):
        return redact_sensitive_data([sanitized(item) for item in value])
    if isinstance(value, str):
        return redact_sensitive_data(value)
    if isinstance(value, Path):
        return str(value)
    return value


def text_tokens(value: str) -> frozenset[str]:
    """Return complete case-folded alphanumeric tokens without substring matches."""
    return frozenset(
        "".join(character if character.isalnum() else " " for character in value)
        .casefold()
        .split()
    )


def ordered_text_tokens(value: str) -> tuple[str, ...]:
    """Return normalized tokens in source order without regular expressions."""
    return tuple(
        "".join(character if character.isalnum() else " " for character in value)
        .casefold()
        .split()
    )


def _cosine(left: list[float], right: list[float]) -> float:
    """Calculate cosine similarity for two provider vectors."""
    numerator = sum(a * b for a, b in zip(left, right, strict=True))
    denominator = math.sqrt(sum(item * item for item in left)) * math.sqrt(
        sum(item * item for item in right)
    )
    if denominator == 0:
        raise AssertionError("Embedding provider returned a zero vector.")
    return numerator / denominator


def assert_grounded_capacity(text: str, embeddings: Embeddings) -> None:
    """Require semantic relevance and the supported Atlas capacity relation."""
    tokens = text_tokens(text)
    ordered = ordered_text_tokens(text)
    assert {"47", "13"} <= tokens, (
        f"Expected exact capacity 47 and excess 13 in grounded result: {text}"
    )
    assert tokens & {"lote", "lotes", "batch", "batches"}, (
        f"Expected a batch unit in grounded result: {text}"
    )
    assert tokens & {"dia", "day"}, (
        f"Expected a daily period in grounded result: {text}"
    )
    supported = (
        "O Atlas tem capacidade documentada de 47 lotes por dia.",
        "Atlas has a documented capacity of 47 batches per day.",
    )
    unrelated = (
        "A previsão meteorológica anuncia chuva para amanhã.",
        "The project calendar contains a meeting next week.",
    )
    vectors = embeddings.embed_documents([text, *supported, *unrelated])
    assert len(vectors) == 5, (
        "Grounding oracle expected one answer and four reference vectors: "
        f"count={len(vectors)}"
    )
    assert all(len(vector) == 1024 for vector in vectors), (
        "Grounding oracle requires BGE-M3 vectors with 1,024 dimensions: "
        f"dimensions={[len(vector) for vector in vectors]}"
    )
    relevant = max(_cosine(vectors[0], item) for item in vectors[1:3])
    irrelevant = max(_cosine(vectors[0], item) for item in vectors[3:])
    assert relevant > irrelevant, (
        "Grounded conclusion was not semantically related to the retrieved Atlas "
        f"fact: relevant={relevant}, irrelevant={irrelevant}, text={text}"
    )
    negations = {"nao", "não", "not", "never"}
    replanning = {"replanejar", "replanejado", "replanejados", "replan", "replanned"}
    valid_replanning = any(
        token in replanning
        and not negations.intersection(ordered[max(0, index - 2):index])
        for index, token in enumerate(ordered)
    )
    assert valid_replanning, (
        "Grounded conclusion must affirm replanning the 13 excess batches: "
        f"text={text}"
    )
    operating = {"operar", "operate", "operating"}
    recommends_sixty = any(
        token in operating
        and not negations.intersection(ordered[max(0, index - 2):index])
        and "60" in ordered[index + 1:index + 5]
        for index, token in enumerate(ordered)
    )
    assert not recommends_sixty, (
        "Grounded conclusion cannot recommend operating Atlas at 60 batches: "
        f"text={text}"
    )


class ExecutionEvidence:
    """Retain observed model exchanges and native callback counts for one test."""

    def __init__(self, directory: Path, nodeid: str) -> None:
        """Bind existing trace and consumption handlers to a unique case directory."""
        self.directory = directory
        self.tracer = Tracer(
            trace_id=str(uuid4()), session_id=nodeid, thread_id=nodeid,
            sink=JsonlTraceSink(directory / "trace.jsonl"),
        )
        self.guard = LiveUsageGuard(
            calls=WORKFLOW_CALL_LIMIT, tokens=DEFAULT_TOKEN_THRESHOLD,
            tracer=self.tracer,
        )
        self.native_calls: list[dict[str, object]] = []

    def bind(self, model: BaseChatModel, participant: str) -> BaseChatModel:
        """Attach callbacks and an explicit test cap, preserving smaller provider caps.

        This instrumentation changes generation settings; its cap is not evidence
        that the production composition bounds generation.
        """
        configured = getattr(model, "max_tokens", None)
        limit = (
            DEFAULT_OUTPUT_LIMIT
            if configured is None
            else min(configured, DEFAULT_OUTPUT_LIMIT)
        )
        model = model.model_copy(update={"max_tokens": limit})
        model.callbacks = [
            *(model.callbacks or []), self.guard,
            LiveEvidenceHandler(self.tracer, participant),
        ]
        return model

    def native(
        self, provider: Callable[..., Awaitable[object]],
    ) -> Callable[..., Awaitable[object]]:
        """Count callback invocations; never label them as billed provider calls."""
        async def observed(*args: object, **kwargs: object) -> object:
            started = monotonic()
            call: dict[str, object] = {
                "ordinal": len(self.native_calls) + 1,
                "keyword_extraction": kwargs.get("keyword_extraction"),
                "provider_tokens": None,
            }
            self.native_calls.append(call)
            self.tracer.emit(
                "test.native.request", component="test",
                payload={
                    "ordinal": call["ordinal"],
                    "prompt": str(args[0]) if args
                    else str(kwargs.get("prompt", "")),
                    "system_prompt": str(kwargs.get("system_prompt", "")),
                },
            )
            try:
                result = await provider(*args, **kwargs)
                call["outcome"] = "returned"
                self.tracer.emit(
                    "test.native.response", component="test",
                    payload={
                        "ordinal": call["ordinal"],
                        "text": result if isinstance(result, str) else None,
                    },
                )
                return result
            except BaseException as error:
                call["outcome"] = type(error).__name__
                raise
            finally:
                call["elapsed_seconds"] = monotonic() - started
        return observed

    def write(self) -> None:
        """Persist usage and callback measurements, including missing usage explicitly."""
        self.guard.write_report(self.directory, output_limit=DEFAULT_OUTPUT_LIMIT)
        (self.directory / "native-calls.json").write_text(
            json.dumps(self.native_calls, ensure_ascii=False, indent=2), encoding="utf-8"
        )


def observed_model(model: BaseChatModel, participant: str) -> BaseChatModel:
    """Attach evidence when executing a pytest case; remain usable by helper tests."""
    evidence = ACTIVE_EVIDENCE.get()
    return model if evidence is None else evidence.bind(model, participant)


class LiveEvidenceHandler(BaseCallbackHandler):
    """Record effective messages and tool exchanges without dumping client credentials."""

    raise_error = True

    def __init__(self, tracer: Tracer, participant_id: str) -> None:
        """Bind evidence to the participant and the test trace."""
        self.tracer = tracer
        self.participant_id = participant_id

    def _emit(
        self, event: str, run_id: UUID, parent_run_id: UUID | None, **payload: object
    ) -> None:
        """Join full-content evidence to production callbacks by LangChain run ID."""
        self.tracer.emit(
            event,
            component="test",
            participant_id=self.participant_id,
            payload={
                "langchain_run_id": str(run_id),
                "langchain_parent_run_id": str(parent_run_id)
                if parent_run_id
                else None,
                **payload,
            },
        )

    def on_chat_model_start(
        self,
        serialized: dict[str, object],
        messages: list[list[BaseMessage]],
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: object,
    ) -> None:
        """Persist actual model inputs and an allowlist of inference parameters."""
        parameters = kwargs.get("invocation_params", {})
        allowed = {
            "model",
            "model_name",
            "azure_deployment",
            "temperature",
            "max_tokens",
            "max_completion_tokens",
            "tools",
            "tool_choice",
            "response_format",
        }
        self._emit(
            "test.model.request",
            run_id,
            parent_run_id,
            messages=[
                [message.model_dump(mode="json") for message in batch]
                for batch in messages
            ],
            parameters={
                key: sanitized(value) for key, value in parameters.items() if key in allowed
            },
        )

    def on_llm_end(
        self,
        response: LLMResult,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: object,
    ) -> None:
        """Persist generations, tool calls, finish reasons and provider usage."""
        self._emit(
            "test.model.response",
            run_id,
            parent_run_id,
            response=sanitized(response.model_dump(mode="json")),
            messages=[
                [
                    sanitized(generation.message.model_dump(mode="json"))
                    if hasattr(generation, "message")
                    else sanitized(generation.model_dump(mode="json"))
                    for generation in batch
                ]
                for batch in response.generations
            ],
        )

    def on_llm_error(
        self,
        error: BaseException,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: object,
    ) -> None:
        """Retain the failed request's exception without suppressing it."""
        self._emit(
            "test.model.error",
            run_id,
            parent_run_id,
            error_type=type(error).__name__,
            message=str(error),
        )

    def on_tool_start(
        self,
        serialized: dict[str, object],
        input_str: str,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: object,
    ) -> None:
        """Record the tool identity and exact execution arguments."""
        self._emit(
            "test.tool.request",
            run_id,
            parent_run_id,
            name=serialized["name"],
            input=input_str,
        )

    def on_tool_end(
        self,
        output: object,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: object,
    ) -> None:
        """Persist complete tool results, including authorized skill content."""
        self._emit("test.tool.response", run_id, parent_run_id, output=output)

    def on_tool_error(
        self,
        error: BaseException,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: object,
    ) -> None:
        """Retain tool errors without replacing their original propagation."""
        self._emit(
            "test.tool.error",
            run_id,
            parent_run_id,
            error_type=type(error).__name__,
            message=str(error),
        )


def write_pytest_report(directory: Path, report: pytest.TestReport) -> None:
    """Save phase outcome, traceback and captured stdout, stderr and logs."""
    payload = {
        "nodeid": report.nodeid,
        "phase": report.when,
        "outcome": report.outcome,
        "duration_seconds": report.duration,
        "properties": report.user_properties,
        "failure": report.longreprtext,
        "sections": [
            {"name": name, "content": content} for name, content in report.sections
        ],
    }
    (directory / f"pytest-{report.when}.json").write_text(
        json.dumps(sanitized(payload), ensure_ascii=False, indent=2), encoding="utf-8"
    )


class LiveUsageGuard(UsageMetadataCallbackHandler):
    """Reject excess calls before submission and report unreported usage explicitly.

    The token threshold blocks subsequent requests, not already admitted calls.
    One admission lock covers every participant in the test, including fan-out.
    """

    raise_error = True

    def __init__(self, *, calls: int, tokens: int, tracer: Tracer) -> None:
        """Initialize positive request and provider-reported token limits."""
        super().__init__()
        if calls < 1 or tokens < 1:
            raise ValueError("Live-test call and token limits must be positive.")
        self.call_limit = calls
        self.token_threshold = tokens
        self.tracer = tracer
        self.calls = 0
        self.reported_tokens = 0
        self.unreported_calls = 0
        self._admission_lock = Lock()
        self.started_at = monotonic()

    def on_chat_model_start(
        self,
        serialized: dict[str, object],
        messages: list[list[BaseMessage]],
        *,
        run_id: UUID,
        **kwargs: object,
    ) -> None:
        """Atomically admit a request or fail before provider execution."""
        with self._admission_lock:
            if (
                self.calls >= self.call_limit
                or self.reported_tokens >= self.token_threshold
            ):
                self.tracer.emit(
                    "test.budget.rejected",
                    component="test",
                    payload={
                        "calls": self.calls,
                        "reported_tokens": self.reported_tokens,
                    },
                )
                raise RuntimeError("Real-LLM test request/token limit reached.")
            self.calls += 1
            self.unreported_calls += 1

    def on_llm_end(self, response: LLMResult, **kwargs: object) -> None:
        """Count reported usage; failed or missing reports remain unknown."""
        super().on_llm_end(response, **kwargs)
        usage = [
            generation.message.usage_metadata
            for batch in response.generations
            for generation in batch
            if getattr(getattr(generation, "message", None), "usage_metadata", None)
        ]
        with self._admission_lock:
            if usage:
                self.reported_tokens += sum(item["total_tokens"] for item in usage)
                self.unreported_calls -= 1

    def write_report(self, directory: Path, *, output_limit: int) -> None:
        """Write consumption and limits even after model or assertion failures."""
        report = {
            "calls": self.calls,
            "call_limit": self.call_limit,
            "max_output_tokens_per_call": output_limit,
            "reported_tokens": self.reported_tokens,
            "token_threshold": self.token_threshold,
            "calls_without_usage": self.unreported_calls,
            "usage_complete": self.unreported_calls == 0,
            "usage_by_model": self.usage_metadata,
            "elapsed_seconds": monotonic() - self.started_at,
        }
        (directory / "usage.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
        )
