"""Exercise resource ownership with the pinned native local storages.

These tests exercise shutdown, not PostgreSQL behavior. No database is replaced
and no model or embedding provider is invoked.
"""

import os
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

import lightrag.lightrag as native_lightrag
import pytest
from lightrag import LightRAG

from domain.rag_and_graph import (
    BackendFailure,
    DocumentInput,
    InvalidArgument,
    KnowledgeScope,
)
from infrastructure.configuration import load_configuration
from infrastructure.lightrag_adapter import (
    LightRAGAdapter,
    LightRAGConfig,
    configured_postgres,
)


async def unused_provider(*args: object, **kwargs: object) -> object:
    """Reject unexpected provider calls in resource-only tests."""
    raise AssertionError("Resource lifecycle must not call providers.")


def configuration(directory: Path) -> LightRAGConfig:
    """Bind actual native local storages to a retained test directory."""
    return LightRAGConfig(
        scope=KnowledgeScope(corpus_id=directory.name),
        workspace=directory.name,
        working_dir=directory,
        language_model=unused_provider,
        embedding=unused_provider,
        embedding_dimension=1024,
        embedding_model="unused",
        embedding_max_tokens=10,
        model_name="unused",
        close_timeout=5.0,
    )


class InterruptedInitialization(LightRAG):
    """Initialize real storages and then report a controlled failure."""

    async def initialize_storages(self) -> None:
        """Fail after the native resource acquisition has completed."""
        await super().initialize_storages()
        raise ValueError("Controlled initialization failure")


class InterruptedShutdown(LightRAG):
    """Fail one queue shutdown without substituting native storages."""

    failed_once = False

    async def _shutdown_model_queues(self) -> None:
        """Release actual queues, then interrupt only the first shutdown."""
        await super()._shutdown_model_queues()
        if not self.failed_once:
            self.failed_once = True
            raise ValueError("Controlled shutdown failure")


class InterruptedTracking(LightRAG):
    """Interrupt a status read after both documents were genuinely enqueued."""

    async def aget_docs_by_ids(self, doc_ids: str | list[str]) -> dict:
        """Use the real status storage except for a controlled second-read error."""
        if doc_ids == "second":
            raise ValueError("Controlled tracking failure")
        return await super().aget_docs_by_ids(doc_ids)


@pytest.mark.asyncio
async def test_native_partial_initialization_releases_resources(tmp_path: Path) -> None:
    """Preserve the initialization cause and allow idempotent later closure."""
    adapter = LightRAGAdapter(
        configuration(tmp_path), native_factory=InterruptedInitialization
    )
    with pytest.raises(BackendFailure) as failure:
        await adapter.open()
    assert isinstance(failure.value.__cause__, ValueError)
    await adapter.close()
    await adapter.close()


@pytest.mark.asyncio
async def test_native_shutdown_failure_can_be_retried(tmp_path: Path) -> None:
    """Do not forget the owned native object after an interrupted release."""
    adapter = LightRAGAdapter(
        configuration(tmp_path), native_factory=InterruptedShutdown
    )
    await adapter.open()
    with pytest.raises(BackendFailure) as failure:
        await adapter.close()
    assert isinstance(failure.value.__cause__, ValueError)
    await adapter.close()
    await adapter.close()


@pytest.mark.asyncio
async def test_pending_processing_uses_native_status_api(tmp_path: Path) -> None:
    """Process an empty real queue without providers or invented native methods."""
    adapter = LightRAGAdapter(configuration(tmp_path))
    await adapter.open()
    try:
        assert (await adapter.process_pending_documents()).outcome == "completed"
        assert not any((await adapter.get_processing_status()).values())
    finally:
        await adapter.close()


@pytest.mark.asyncio
async def test_tracking_failure_preserves_completed_batch_items(tmp_path: Path) -> None:
    """Retain known first-document identity when the second tracking read fails."""
    adapter = LightRAGAdapter(
        configuration(tmp_path), native_factory=InterruptedTracking
    )
    await adapter.open()
    try:
        with pytest.raises(BackendFailure) as failure:
            await adapter.enqueue_documents(
                [
                    DocumentInput(
                        document_id="first", content="First retained source."
                    ),
                    DocumentInput(
                        document_id="second", content="Second retained source."
                    ),
                ]
            )
        partial = failure.value.partial_result
        assert len(partial.items) == 1
        assert partial.items[0].document_id == "first"
        assert partial.handle is not None
        assert isinstance(failure.value.__cause__, ValueError)
    finally:
        await adapter.close()


@pytest.mark.asyncio
@pytest.mark.parametrize("missing", ["enable_vector", "ivfflat_lists", "host"])
async def test_invalid_postgres_fails_before_connecting(
    tmp_path: Path,
    missing: str,
) -> None:
    """Report invalid configuration without attempting an unreachable database."""
    providers = load_configuration(
        overrides=(
            "credentials.key_path=unused.key",
            "model.name=unused",
            "embedding.endpoint=http://localhost:1",
            "storage.workspace=unused",
            "postgres.url=postgresql://unused:unused@127.0.0.1:1/unused",
        )
    )
    parameters = configured_postgres(providers)
    parameters.pop(missing)
    adapter = LightRAGAdapter(
        replace(
            configuration(tmp_path),
            postgres=parameters,
            options=providers.rag.options,
        )
    )
    with pytest.raises(InvalidArgument):
        await adapter.open()
    await adapter.close()


@pytest.mark.asyncio
async def test_explicit_postgres_does_not_relax_other_native_constructors(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Keep environment checks outside the constructor context, including threads."""
    required = ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DATABASE")
    for name in required:
        monkeypatch.delenv(name, raising=False)
    providers = load_configuration(
        overrides=(
            "credentials.key_path=unused.key",
            "model.name=unused",
            "embedding.endpoint=http://localhost:1",
            "storage.workspace=unused",
            "postgres.url=postgresql://unused:unused@127.0.0.1:1/unused",
        )
    )

    def interrupted_constructor(**kwargs: object) -> object:
        """Check the real native guard, then interrupt before acquiring resources."""
        native_lightrag.check_storage_env_vars("PGKVStorage")
        assert all(name not in os.environ for name in required)
        with ThreadPoolExecutor(max_workers=1) as executor:
            result = executor.submit(
                native_lightrag.check_storage_env_vars,
                "PGKVStorage",
            )
            with pytest.raises(ValueError, match="environment variables"):
                result.result()
        raise ValueError("Controlled constructor failure")

    adapter = LightRAGAdapter(
        replace(
            configuration(tmp_path),
            postgres=configured_postgres(providers),
            options=providers.rag.options,
        ),
        native_factory=interrupted_constructor,
    )
    with pytest.raises(BackendFailure):
        await adapter.open()
    with pytest.raises(ValueError, match="environment variables"):
        native_lightrag.check_storage_env_vars("PGKVStorage")
    assert all(name not in os.environ for name in required)
    await adapter.close()
