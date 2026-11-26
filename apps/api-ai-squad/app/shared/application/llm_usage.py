"""Who pays for an LLM call: the usage scope the cost ledger reads (spec LU-05, LU-06).

The ``LlmGateway`` does not know the tenant, the user or the session of a call, and putting
them on ``LlmRequest`` would spread identity through the whole engine. The entry points
(the run executors, the triage, the chat and the Studio) open a scope here instead, as
``log_context`` does; the usage-reporting gateway reads it after every successful call.
``asyncio`` copies the context into every task it creates, so a scope opened around a run
reaches the parallel lenses of a LangGraph phase.

The ``OP_*`` strings are STABLE: they feed ``llm_usage_events.operation`` in the api-app,
where ``apps/api-ai-squad-old`` already wrote them. Renaming one splits the history of the
same operation under two names.
"""

import logging
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, replace

logger = logging.getLogger(__name__)

OP_SPAWN = "squad_spawn"
OP_ROUND_ROBIN = "squad_round_robin"
OP_ORCHESTRATION = "squad_orchestration"
OP_SYNTHESIS = "squad_synthesis"
OP_QUALITY_GATE = "squad_quality_gate"
OP_GROUNDING = "squad_grounding"
OP_CHAT = "squad_chat"
OP_TRIAGE = "squad_triage"
OP_STUDIO_EXPERTS = "squad_studio_experts"
# The summary of a home attachment, a background job of the client corpus (ANX-18).
OP_ATTACHMENT_SUMMARY = "squad_attachment_summary"

KNOWN_OPERATIONS: tuple[str, ...] = (
    OP_SPAWN,
    OP_ROUND_ROBIN,
    OP_ORCHESTRATION,
    OP_SYNTHESIS,
    OP_QUALITY_GATE,
    OP_GROUNDING,
    OP_CHAT,
    OP_TRIAGE,
    OP_STUDIO_EXPERTS,
    OP_ATTACHMENT_SUMMARY,
)


@dataclass(frozen=True, slots=True)
class UsageScope:
    """The ledger identity of the calls made inside the block.

    ``operation`` ``None`` = derived from the call role by the gateway (design D-3); only
    the call sites whose role is ambiguous (a debate turn, the grounding check) set it.
    """

    tenant_id: str
    correlation_id: str
    user_id: str | None = None
    operation: str | None = None


_scope: ContextVar[UsageScope | None] = ContextVar("llm_usage_scope", default=None)


def current_usage_scope() -> UsageScope | None:
    return _scope.get()


@contextmanager
def usage_scope(
    *,
    tenant_id: str,
    correlation_id: str | None = None,
    user_id: str | None = None,
    operation: str | None = None,
) -> Iterator[UsageScope]:
    """Bind the ledger identity for the block. Without ``correlation_id`` the block gets its
    own (a triage, a chat answer: calls outside a session, as the legacy did)."""
    scope = UsageScope(
        tenant_id=tenant_id,
        correlation_id=correlation_id or uuid.uuid4().hex,
        user_id=user_id,
        operation=operation,
    )
    token = _scope.set(scope)
    try:
        yield scope
    finally:
        _scope.reset(token)


@contextmanager
def usage_operation(operation: str) -> Iterator[None]:
    """Swap the operation of the current scope for the block; a no-op without a scope (the
    gateway then reports ``usage_scope_missing`` for the call, LU-08)."""
    current = _scope.get()
    if current is None:
        yield
        return
    token = _scope.set(replace(current, operation=operation))
    try:
        yield
    finally:
        _scope.reset(token)


def user_id_from_sub(sub: str | None) -> str | None:
    """The token's ``sub`` as the ledger's ``user_id``, or ``None`` when it is not a UUID.

    The api-auth signs ``sub = users.id``, so no translation is needed. The DTO demands
    ``z.string().uuid()``: a legacy non-UUID ``sub`` would cost a 400 per event, and five of
    them open the breaker for every tenant — refusing it here is cheaper (legacy RN-035).
    The value goes out as received (``UUID`` only validates the shape).
    """
    if not sub or not sub.strip():
        return None
    candidate = sub.strip()
    try:
        uuid.UUID(candidate)
    except ValueError:
        logger.warning("usage_user_id_invalido")
        return None
    return candidate
