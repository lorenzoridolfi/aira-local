"""Throttling retry and error mapping shared by the Azure OpenAI adapters (LG-41).

Both the SDK adapter and the LangChain adapter disable their client's own retries and call
:func:`call_with_retries`: only a 429 is retried, honouring ``retry-after-ms``/``retry-after``
or falling back to exponential backoff with jitter. Every other provider failure is mapped to
:class:`LlmError` (or :class:`LlmTimeoutError`) on the first attempt. LangChain's own error
types subclass the ``openai`` ones, so one mapping serves both clients.

Failures that retrying cannot fix (no quota, invalid key, deactivated account, HTTP 401/403)
become :class:`LlmTerminalError`, ported from the v2 ``is_terminal_provider_error``
(``apps/api-ai-squad/src/llm/provider.py``), and are never retried — not even a 429 that says
``insufficient_quota``.
"""

import email.utils
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx2
from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    OpenAIError,
    RateLimitError,
)

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmError,
    LlmTerminalError,
    LlmTimeoutError,
)

logger = logging.getLogger(__name__)

BACKOFF_BASE_SECONDS = 1.0
BACKOFF_MAX_SECONDS = 60.0

# Matched on the error TEXT (and the API ``code``), like the v2: the ``code`` is the stable
# signal across OpenAI-compatible providers and SDK versions.
_TERMINAL_MARKERS = (
    "insufficient_quota",
    "billing_hard_limit_reached",
    "account_deactivated",
    "invalid_api_key",
)
_TERMINAL_STATUSES = frozenset({401, 403})
# Cut of the provider's error body in the server log.
_DETAIL_MAX_CHARS = 1000

type Sleep = Callable[[float], Awaitable[None]]


@dataclass(frozen=True, slots=True)
class RetryPolicy:
    max_retries: int
    sleep: Sleep
    jitter: Callable[[], float]


async def call_with_retries[T](
    call: Callable[[], Awaitable[T]], *, policy: RetryPolicy, deployment: str
) -> T:
    """Run ``call``, retrying only on 429 up to ``policy.max_retries`` times."""
    attempt = 0
    while True:
        try:
            return await call()
        except OpenAIError as error:
            if is_terminal_provider_error(error):
                raise LlmTerminalError(
                    f"provider will not serve this account: {_describe(error)}"
                ) from error
            if not isinstance(error, RateLimitError):
                raise _map_error(error) from error
            if attempt >= policy.max_retries:
                raise LlmError("provider throttled the request (429)") from error
            delay = retry_delay(error.response, attempt, policy.jitter)
            attempt += 1
            logger.warning(
                "llm_throttled",
                extra={"deployment": deployment, "attempt": attempt, "delay_s": delay},
            )
            await policy.sleep(delay)


async def call_forcing_tool[T](
    call: Callable[[bool], Awaitable[T]],
    *,
    force: bool,
    policy: RetryPolicy,
    deployment: str,
) -> T:
    """``call(force)`` with retries; ``force`` sends ``tool_choice=required``.

    A provider that rejects ``tool_choice`` is called again in free mode, with a log — the v2
    ``_rodada_com_ferramenta`` fail-soft (an error whose text mentions ``tool_choice``).
    """
    if not force:
        return await call_with_retries(lambda: call(False), policy=policy, deployment=deployment)
    try:
        return await call_with_retries(lambda: call(True), policy=policy, deployment=deployment)
    except LlmError as error:
        if not rejected_tool_choice(error):
            raise
        logger.info("llm_tool_choice_rejected", extra={"deployment": deployment})
        return await call_with_retries(lambda: call(False), policy=policy, deployment=deployment)


def is_terminal_provider_error(error: BaseException) -> bool:
    """A failure that retrying will not fix (v2 ``is_terminal_provider_error``)."""
    if isinstance(error, LlmTerminalError):
        return True
    if getattr(error, "status_code", None) in _TERMINAL_STATUSES:
        return True
    text = f"{type(error).__name__}: {error} {getattr(error, 'code', None) or ''}".lower()
    return any(marker in text for marker in _TERMINAL_MARKERS)


def rejected_tool_choice(error: LlmError) -> bool:
    """The provider refused ``tool_choice`` (a non-terminal error that names it)."""
    if isinstance(error, (LlmTerminalError, LlmTimeoutError)):
        return False
    cause = error.__cause__
    return cause is not None and "tool_choice" in str(cause).lower()


def _map_error(error: OpenAIError) -> LlmError:
    if isinstance(error, APITimeoutError):
        return LlmTimeoutError("LLM call timed out")
    if isinstance(error, APIStatusError):
        # The provider's reason goes to the server log only: the LlmError text reaches the
        # deliverable ("contribuição indisponível: …"), and the model never shows to the client.
        logger.warning(
            "llm_provider_rejected",
            extra={"status": error.status_code, "detail": str(error)[:_DETAIL_MAX_CHARS]},
        )
        return LlmError(f"provider returned HTTP {error.status_code}")
    if isinstance(error, APIConnectionError):
        return LlmError("could not reach the provider")
    return LlmError(f"provider client error: {type(error).__name__}")


def _describe(error: OpenAIError) -> str:
    status = getattr(error, "status_code", None)
    code = getattr(error, "code", None)
    parts = [type(error).__name__]
    if status is not None:
        parts.append(f"HTTP {status}")
    if code:
        parts.append(str(code))
    return ", ".join(parts)


def retry_delay(response: httpx2.Response, attempt: int, jitter: Callable[[], float]) -> float:
    hinted = retry_after_seconds(response.headers)
    if hinted is not None:
        return min(hinted, BACKOFF_MAX_SECONDS)
    ceiling = min(BACKOFF_BASE_SECONDS * (2.0**attempt), BACKOFF_MAX_SECONDS)
    return ceiling / 2 + jitter() * ceiling / 2


def retry_after_seconds(headers: httpx2.Headers) -> float | None:
    """``retry-after-ms`` (Azure) wins over ``retry-after`` (seconds or an HTTP date)."""
    raw_ms = headers.get("retry-after-ms")
    if raw_ms:
        try:
            return max(0.0, float(raw_ms) / 1000)
        except ValueError:
            pass
    raw = headers.get("retry-after")
    if not raw:
        return None
    try:
        return max(0.0, float(raw))
    except ValueError:
        pass
    try:
        when = email.utils.parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=UTC)
    return max(0.0, (when - datetime.now(UTC)).total_seconds())
