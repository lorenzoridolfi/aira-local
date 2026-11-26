"""Verify native installation, initialization failure and owned-resource recovery."""

import json
from dataclasses import dataclass, replace
from pathlib import Path
from uuid import uuid4

import pytest
from lightrag import LightRAG
from lightrag.kg.postgres_impl import ClientManager, PostgreSQLDB
from test_lightrag_lifecycle import configuration

import infrastructure.lightrag_adapter as module
from domain.rag_and_graph import (
    BackendFailure,
    Conflict,
    InvalidArgument,
    KnowledgeScope,
    RuntimeUnavailable,
    UnsupportedCapability,
)
from infrastructure.configuration import load_configuration
from infrastructure.lightrag_adapter import LightRAGAdapter, configured_postgres


@dataclass
class InstalledDistribution:
    """Describe package provenance without changing the actual installation."""

    version: str
    provenance: str | None

    def read_text(self, filename: str) -> str | None:
        """Expose the same distribution metadata interface as importlib."""
        assert filename == "direct_url.json"
        return self.provenance


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "version,provenance",
    [
        ("0.0.0", None),
        (module.SUPPORTED_VERSION, None),
        (module.SUPPORTED_VERSION, json.dumps({"vcs_info": {"commit_id": "wrong"}})),
    ],
)
async def test_open_rejects_unpinned_installations_before_constructing_native(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    version: str,
    provenance: str | None,
) -> None:
    """A version or revision mismatch must fail before any resource acquisition."""
    installed = InstalledDistribution(version, provenance)
    monkeypatch.setattr(module, "distribution", lambda name: installed)
    constructed = []

    def forbidden_factory(**options: object) -> object:
        """Track any allocation attempted after incompatible metadata."""
        constructed.append(options)
        raise AssertionError("Incompatible installation must not allocate resources")

    adapter = LightRAGAdapter(configuration(tmp_path), native_factory=forbidden_factory)
    with pytest.raises(UnsupportedCapability):
        await adapter.open()
    await adapter.close()
    assert constructed == []


class InitializationAndCleanupFailure(LightRAG):
    """Initialize real storages, then fail initialization and its first cleanup."""

    async def initialize_storages(self) -> None:
        """Expose an initialization error after acquiring actual resources."""
        await super().initialize_storages()
        self.cleanup_attempts = 0
        self.initialization_error = ValueError("Controlled initialization failure")
        raise self.initialization_error

    async def _shutdown_model_queues(self) -> None:
        """Fail cleanup once while retaining ownership for an explicit retry."""
        self.cleanup_attempts += 1
        if self.cleanup_attempts == 1:
            raise RuntimeError("Controlled cleanup failure")
        await super()._shutdown_model_queues()


@pytest.mark.asyncio
async def test_failed_initialization_preserves_cause_and_blocks_reopen_until_cleanup(
    tmp_path: Path,
) -> None:
    """A secondary cleanup error cannot erase the primary cause or lose ownership."""
    adapter = LightRAGAdapter(
        configuration(tmp_path),
        native_factory=InitializationAndCleanupFailure,
    )
    try:
        with pytest.raises(BackendFailure) as caught:
            await adapter.open()
        native = adapter._native
        assert caught.value.__cause__ is native.initialization_error
        assert "RuntimeError" in native.initialization_error.__notes__[0]
        with pytest.raises(RuntimeUnavailable, match="Release resources"):
            await adapter.open()
    finally:
        await adapter.close()
    assert native.cleanup_attempts == 2
    assert adapter._native is None


class ForeignWorkspace(LightRAG):
    """Expose a wrongly bound storage after normal resource initialization."""

    async def initialize_storages(self) -> None:
        """Violate the corpus binding to test the ownership boundary."""
        await super().initialize_storages()
        self.full_docs.workspace = f"{self.workspace}-foreign"


@pytest.mark.asyncio
async def test_open_rejects_storage_bound_to_another_corpus(tmp_path: Path) -> None:
    """A storage bound to a different corpus must never become available to callers."""
    adapter = LightRAGAdapter(configuration(tmp_path), native_factory=ForeignWorkspace)
    try:
        with pytest.raises(Conflict, match="different corpus"):
            await adapter.open()
        assert adapter._native is None
    finally:
        await adapter.close()


@pytest.mark.asyncio
async def test_native_invocation_without_resource_owner_fails_explicitly(
    tmp_path: Path,
) -> None:
    """The internal invocation boundary cannot dereference an absent native owner."""
    adapter = LightRAGAdapter(configuration(tmp_path))
    with pytest.raises(RuntimeUnavailable):
        await adapter._invoke("get_processing_status")


@pytest.mark.asyncio
async def test_postgres_storage_requires_explicit_pool_configuration(
    tmp_path: Path,
) -> None:
    """Ambient PostgreSQL settings cannot substitute for missing bound parameters."""
    adapter = LightRAGAdapter(
        replace(
            configuration(tmp_path),
            options={"kv_storage": "PGKVStorage"},
        )
    )
    with pytest.raises(InvalidArgument, match="explicit pool"):
        await adapter.open()
    assert adapter._native is None


@pytest.mark.asyncio
@pytest.mark.integration
@pytest.mark.parametrize("phase", ["before_pool", "after_pool", "cleanup_failure"])
async def test_postgres_initialization_failure_releases_pool_and_preserves_cause(
    tmp_path: Path,
    request: pytest.FixtureRequest,
    monkeypatch: pytest.MonkeyPatch,
    phase: str,
) -> None:
    """Inject initialization failures around allocation of an actual PostgreSQL pool."""
    providers = load_configuration(
        request.config.getoption("rag_config"),
        overrides=tuple(request.config.getoption("config_override")),
    )
    parameters = configured_postgres(providers)
    primary = ValueError("Controlled database initialization failure")
    resources = []

    class ClosingPool:
        """Release the actual pool, then expose an independent cleanup failure."""

        def __init__(self, pool: object) -> None:
            """Retain the resource which must be released exactly once."""
            self.pool = pool
            self.closed = False

        async def close(self) -> None:
            """Close the real connections before reporting the secondary failure."""
            await self.pool.close()
            self.closed = True
            raise RuntimeError("Controlled pool close failure")

    class FailingDatabase(PostgreSQLDB):
        """Preserve the real driver while failing before publication of the pool."""

        async def initdb(self) -> None:
            """Exercise failure both before and after pool allocation."""
            resources.append(self)
            if phase == "before_pool":
                raise primary
            await super().initdb()
            if phase == "cleanup_failure":
                self.pool = ClosingPool(self.pool)

        async def check_tables(self) -> None:
            """Fail before this owner can publish a shared initialized pool."""
            raise primary

    assert ClientManager._instances["db"] is None
    monkeypatch.setattr(module, "PostgreSQLDB", FailingDatabase)
    workspace = f"recovery-{uuid4()}"
    adapter = LightRAGAdapter(
        replace(
            configuration(tmp_path),
            scope=KnowledgeScope(corpus_id=workspace),
            workspace=workspace,
            postgres=parameters,
            options=providers.rag.options,
        )
    )
    try:
        with pytest.raises(BackendFailure) as caught:
            await adapter.open()
        assert caught.value.__cause__ is primary
        assert len(resources) == 1
        pool = resources[0].pool
        if phase == "before_pool":
            assert pool is None
        elif phase == "cleanup_failure":
            assert pool.closed is True
            assert "RuntimeError" in primary.__notes__[0]
        else:
            assert pool.is_closing()
        assert ClientManager._instances["db"] is None
    finally:
        await adapter.close()


@pytest.mark.asyncio
@pytest.mark.integration
async def test_incompatible_postgres_pool_does_not_change_existing_owner(
    tmp_path: Path,
    request: pytest.FixtureRequest,
) -> None:
    """A second incompatible owner cannot replace or release the active shared pool."""
    providers = load_configuration(
        request.config.getoption("rag_config"),
        overrides=tuple(request.config.getoption("config_override")),
    )
    parameters = configured_postgres(providers)
    workspace = f"recovery-{uuid4()}"
    config = replace(
        configuration(tmp_path),
        scope=KnowledgeScope(corpus_id=workspace),
        workspace=workspace,
        postgres=parameters,
        options=providers.rag.options,
    )
    owner = LightRAGAdapter(config)
    await owner.open()
    database = ClientManager._instances["db"]
    references = ClientManager._instances["ref_count"]
    try:
        for field, current in parameters.items():
            if isinstance(current, bool):
                incompatible = not current
            elif isinstance(current, int):
                incompatible = current + 1
            elif isinstance(current, float):
                incompatible = current + 1.0
            elif isinstance(current, str):
                incompatible = f"{current}-incompatible"
            elif current is None:
                incompatible = "incompatible"
            else:
                raise AssertionError(
                    f"No deterministic incompatible value for PostgreSQL field {field}."
                )
            contender = LightRAGAdapter(
                replace(
                    config,
                    postgres={**parameters, field: incompatible},
                )
            )
            try:
                expected_error = (
                    InvalidArgument if field == "enable_vector" else Conflict
                )
                expected_message = (
                    "vector settings differ"
                    if field == "enable_vector"
                    else "pool configuration differs"
                )
                with pytest.raises(expected_error, match=expected_message):
                    await contender.open()
                assert ClientManager._instances["db"] is database
                assert ClientManager._instances["ref_count"] == references
                assert not any((await owner.get_processing_status()).values())
            finally:
                await contender.close()

    finally:
        await owner.close()
    assert ClientManager._instances["db"] is None
    assert ClientManager._instances["ref_count"] == 0
