"""Why and for whom an LLM call is made: the call context the call log reads (design D-1, D-4).

The ``UsageScope`` (``llm_usage``) feeds the api-app ledger and its ``correlation_id`` has a
fixed meaning; widening it would change what the api-app receives. The call log needs more —
the session, the requester's display name, a digest of the challenge (to find the triage that
suggested the squad) and the call site's own "why" — so it lives in a SECOND ContextVar here.
``tenant_id``, ``user_id``, ``correlation_id`` and ``operation`` keep coming from the
``UsageScope`` (single source); the logging gateway reads both.

The entry points (the run executors, the triage, the chat and the Studio) open a context
here, next to their ``usage_scope``; the call sites that know more add a ``call_detail``.
``asyncio`` copies the context into every task it creates, so a context opened around a run
reaches the parallel lenses of a LangGraph phase.
"""

import hashlib
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, replace

from app.shared.application.llm_usage import (
    OP_ATTACHMENT_SUMMARY,
    OP_CHAT,
    OP_GROUNDING,
    OP_ORCHESTRATION,
    OP_QUALITY_GATE,
    OP_ROUND_ROBIN,
    OP_SPAWN,
    OP_STUDIO_EXPERTS,
    OP_SYNTHESIS,
    OP_TRIAGE,
)

# Rows of the call log that are not LLM calls (spec CLT-01..03): never sent to the api-app
# ledger, so they live here and not in ``llm_usage.KNOWN_OPERATIONS``.
OP_TOOL = "squad_tool"
OP_EMBEDDING = "squad_embedding"
OP_RERANK = "squad_rerank"

# What each operation is for, in the words of the report's reader (RL-07). Keyed by the
# STABLE ``OP_*`` strings of ``llm_usage`` and the call-log-only ones above.
PURPOSE_BY_OPERATION: dict[str, str] = {
    OP_TRIAGE: "Sugerir squads para o desafio",
    OP_ORCHESTRATION: (
        "Orquestrar a sessão (convocar, enquadrar, consolidar ou decidir o próximo passo)"
    ),
    OP_SPAWN: "Contribuição de um especialista (lente)",
    OP_ROUND_ROBIN: "Turno de debate entre especialistas",
    OP_SYNTHESIS: "Estruturar o entregável",
    OP_QUALITY_GATE: "Avaliar a qualidade do entregável",
    OP_GROUNDING: "Checar se as afirmações do entregável têm base nas fontes",
    OP_CHAT: "Responder pergunta no chat da sessão",
    OP_STUDIO_EXPERTS: "Sugerir especialistas no Estúdio",
    OP_ATTACHMENT_SUMMARY: "Resumir o anexo enviado pelo cliente",
    OP_TOOL: "Executar a ferramenta pedida pela LLM",
    OP_EMBEDDING: "Gerar embeddings para a busca no conhecimento",
    OP_RERANK: "Reordenar trechos por relevância para a busca no conhecimento",
}


@dataclass(frozen=True, slots=True)
class CallContext:
    """The call-log context of the calls made inside the block.

    ``detail`` is the call site's specific "why" (``fase X · convocação · tentativa 2``),
    appended to the operation's description by :func:`purpose_for`.
    """

    run_id: str | None = None
    user_name: str | None = None
    challenge_digest: str | None = None
    detail: str | None = None


_context: ContextVar[CallContext | None] = ContextVar("llm_call_context", default=None)


def current_call_context() -> CallContext | None:
    return _context.get()


def challenge_digest(challenge: str | None) -> str | None:
    """The sha256 hex of the challenge with its whitespace collapsed, or ``None`` when empty.

    Collapsing makes the triage's challenge and the run's ``input["challenge"]`` match even
    when the front trims or re-wraps it (RL-16); the text itself never goes in the digest
    column.
    """
    if challenge is None:
        return None
    normalized = " ".join(challenge.split())
    if not normalized:
        return None
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


@contextmanager
def call_context(
    *,
    run_id: str | None = None,
    user_name: str | None = None,
    challenge: str | None = None,
) -> Iterator[CallContext]:
    """Bind the call-log context for the block; ``challenge`` is stored only as its digest."""
    context = CallContext(
        run_id=run_id,
        user_name=user_name,
        challenge_digest=challenge_digest(challenge),
    )
    token = _context.set(context)
    try:
        yield context
    finally:
        _context.reset(token)


@contextmanager
def call_detail(detail: str) -> Iterator[None]:
    """Swap the detail of the current context for the block; a no-op without a context."""
    current = _context.get()
    if current is None:
        yield
        return
    token = _context.set(replace(current, detail=detail))
    try:
        yield
    finally:
        _context.reset(token)


def purpose_for(operation: str, detail: str | None) -> str:
    """The human "why" of a call: the operation's description, plus the detail when known.

    An operation outside the catalog still gets a readable purpose (``Chamada <op>``), so a
    new ``OP_*`` never breaks the log.
    """
    description = PURPOSE_BY_OPERATION.get(operation, f"Chamada {operation}")
    if detail:
        return f"{description} — {detail}"
    return description
