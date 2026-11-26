"""Redis key naming (FONTE §9).

Every key starts with ``{APP_NAME}:{ENV}:``. Keys that must live on the same cluster slot carry
a *hash tag* — the first ``{...}`` of the key — so everything about one run hashes by the run
id. No command of this service touches more than one key, and the only Lua script (the LLM
semaphore) works on a single key, so no operation ever spans slots.
"""

from uuid import UUID


class KeyBuilder:
    def __init__(self, prefix: str) -> None:
        if "{" in prefix or "}" in prefix:
            raise ValueError("the key prefix must not contain hash tag braces")
        self._prefix = prefix

    @property
    def prefix(self) -> str:
        return self._prefix

    def work_stream(self) -> str:
        """Stream that wakes workers when a run becomes ``QUEUED``."""
        return f"{self._prefix}{{orchestration}}:work"

    def run_events(self, run_id: UUID) -> str:
        """Progress events of one run (read by the SSE endpoint)."""
        return f"{self._prefix}run:{{{run_id}}}:events"

    def idempotency(self, key: str) -> str:
        """``Idempotency-Key`` of ``POST /runs`` → run id."""
        return f"{self._prefix}idem:{{{key}}}"

    def stream_ticket(self, ticket: str, namespace: str | None = None) -> str:
        """Single-use ticket of an SSE → its grant. No ``namespace`` is the session stream
        (run and tenant, the original key); another stream names its own (``rag-attachment``),
        so a ticket of one never opens the other."""
        if namespace is None:
            return f"{self._prefix}sse-ticket:{{{ticket}}}"
        return f"{self._prefix}sse-ticket:{namespace}:{{{ticket}}}"

    def llm_semaphore(self) -> str:
        """Sorted set holding the LLM concurrency permits of every instance."""
        return f"{self._prefix}{{llm}}:semaphore"

    def catalog_generation(self) -> str:
        """Counter bumped on every catalog publication; part of every catalog cache key."""
        return f"{self._prefix}catalog:{{catalog}}:generation"

    def catalog_entry(self, generation: int, *parts: str) -> str:
        """One cached catalog read. ``parts`` identify the read (kind, tenant, key...)."""
        return f"{self._prefix}catalog:g{generation}:" + ":".join(parts)
