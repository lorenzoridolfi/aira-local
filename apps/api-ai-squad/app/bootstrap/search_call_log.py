"""Call-log rows for the embedding and rerank calls of the search (spec CLT-02, CLT-03, CLT-06).

The providers live in ``dossiers`` and the call log in ``orchestration``; the modules are
independent (import-linter), so only the composition root, which sees both, wraps the
``dossiers`` ports here. Every call is recorded — the lens's knowledge search, the loop
engine's dossier search, the ``/rag`` route and the ingestion of documents —, ok or error,
with the identity of the current context (CLT-04). The vectors themselves never go in the
log: only how many came back and their size. Recording never fails the call (RL-03).
"""

import logging
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from time import monotonic

from app.modules.dossiers.application.ports.providers import (
    EmbeddingGateway,
    EmbeddingInputType,
    Reranker,
    RerankResult,
)
from app.modules.dossiers.domain.chunk import Embedding
from app.modules.orchestration.application.ports.outbound.llm_call_log import (
    CallRecorder,
    call_entry,
)
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.shared.application.llm_call_context import OP_EMBEDDING, OP_RERANK

logger = logging.getLogger(__name__)

EMBEDDING_CALL_ROLE = "embedding"
RERANK_CALL_ROLE = "rerank"
ERROR_MAX_CHARS = 500

_INPUT_LABEL = {
    EmbeddingInputType.SEARCH_QUERY: "consulta",
    EmbeddingInputType.SEARCH_DOCUMENT: "documentos",
}


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _error(exc: Exception | None) -> str | None:
    return f"{type(exc).__name__}: {exc}"[:ERROR_MAX_CHARS] if exc is not None else None


def _elapsed_ms(started: float) -> int:
    return int((monotonic() - started) * 1000)


class CallLoggingEmbeddingGateway:
    def __init__(
        self,
        inner: EmbeddingGateway,
        recorder: CallRecorder,
        *,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._inner = inner
        self._recorder = recorder
        self._clock = clock

    @property
    def model(self) -> str:
        return self._inner.model

    async def embed(
        self, texts: Sequence[str], *, input_type: EmbeddingInputType
    ) -> list[Embedding]:
        started = monotonic()
        try:
            vectors = await self._inner.embed(texts, input_type=input_type)
        except Exception as exc:
            self._submit(texts, input_type, None, exc, started)
            raise
        self._submit(texts, input_type, vectors, None, started)
        return vectors

    def _submit(
        self,
        texts: Sequence[str],
        input_type: EmbeddingInputType,
        vectors: list[Embedding] | None,
        exc: Exception | None,
        started: float,
    ) -> None:
        try:
            output: JsonObject | None = None
            if vectors is not None:
                output = {
                    "json": {
                        "vectors": len(vectors),
                        "dimensions": len(vectors[0]) if vectors else 0,
                    }
                }
            entry = call_entry(
                operation=OP_EMBEDDING,
                default_operation=OP_EMBEDDING,
                call_role=EMBEDDING_CALL_ROLE,
                input=list[JsonValue](
                    {"role": input_type.value, "content": text} for text in texts
                ),
                request_meta={"input_type": input_type.value, "texts": len(texts)},
                created_at=self._clock(),
                detail=_INPUT_LABEL.get(input_type, input_type.value),
                model=self._inner.model,
                output=output,
                error=_error(exc),
                latency_ms=_elapsed_ms(started),
            )
        except Exception as failure:
            logger.warning("llm_call_log_failed", extra={"error_type": type(failure).__name__})
            return
        self._recorder.submit(entry)


class CallLoggingReranker:
    def __init__(
        self,
        inner: Reranker,
        recorder: CallRecorder,
        *,
        model: str,
        clock: Callable[[], datetime] = _utc_now,
    ) -> None:
        self._inner = inner
        self._recorder = recorder
        self._model = model
        self._clock = clock

    async def rerank(
        self, query: str, documents: Sequence[str], *, top_n: int
    ) -> list[RerankResult]:
        started = monotonic()
        try:
            results = await self._inner.rerank(query, documents, top_n=top_n)
        except Exception as exc:
            self._submit(query, documents, top_n, results=None, exc=exc, started=started)
            raise
        self._submit(query, documents, top_n, results=results, exc=None, started=started)
        return results

    def _submit(
        self,
        query: str,
        documents: Sequence[str],
        top_n: int,
        *,
        results: list[RerankResult] | None,
        exc: Exception | None,
        started: float,
    ) -> None:
        try:
            output: JsonObject | None = None
            if results is not None:
                ranked: list[JsonValue] = [
                    {"index": result.index, "score": result.score} for result in results
                ]
                output = {"json": ranked}
            messages: list[JsonValue] = [{"role": "query", "content": query}]
            messages.extend({"role": "document", "content": text} for text in documents)
            entry = call_entry(
                operation=OP_RERANK,
                default_operation=OP_RERANK,
                call_role=RERANK_CALL_ROLE,
                input=messages,
                request_meta={"top_n": top_n, "documents": len(documents)},
                created_at=self._clock(),
                model=self._model,
                output=output,
                error=_error(exc),
                latency_ms=_elapsed_ms(started),
            )
        except Exception as failure:
            logger.warning("llm_call_log_failed", extra={"error_type": type(failure).__name__})
            return
        self._recorder.submit(entry)
