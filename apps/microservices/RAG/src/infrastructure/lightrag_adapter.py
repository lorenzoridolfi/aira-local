"""Adapt the pinned LightRAG library directly to Crew's graph-RAG contract."""

import asyncio
import json
import logging
import math
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import asdict, dataclass, field, fields, is_dataclass
from datetime import datetime
from functools import partial
from http import HTTPStatus
from importlib.metadata import distribution
from pathlib import Path
from time import monotonic
from typing import cast
from urllib.parse import parse_qs, unquote, urlsplit
from uuid import uuid4

import lightrag.lightrag as native_lightrag
import numpy as np
from lightrag import LightRAG, QueryParam
from lightrag.base import DocStatus, StoragesStatus
from lightrag.constants import GRAPH_FIELD_SEP
from lightrag.kg.pgtable_impl import _DDL as PG_TABLE_GRAPH_DDL
from lightrag.kg.pgtable_impl import PGTableGraphStorage
from lightrag.kg.postgres_impl import (
    ClientManager,
    PGDocStatusStorage,
    PGGraphStorage,
    PGKVStorage,
    PGVectorStorage,
    PostgreSQLDB,
)
from lightrag.kg.shared_storage import (
    acquire_reservation,
    get_data_init_lock,
    get_namespace_data,
    get_namespace_lock,
    release_owned_reservation,
)
from lightrag.lightrag import _release_admin_busy
from lightrag.llm.openai import openai_complete_if_cache
from lightrag.utils import EmbeddingFunc, check_storage_env_vars, is_truncated_response
from numpy.typing import NDArray
from pydantic import BaseModel, TypeAdapter, ValidationError

from domain.models import JSONObject
from domain.rag_and_graph import (
    BackendFailure,
    Capabilities,
    ChunkRecord,
    Conflict,
    DocumentInput,
    DocumentRecord,
    DocumentState,
    DocumentStatus,
    EntityRecord,
    Evidence,
    ExportRequest,
    GenerationRequest,
    GenerationResult,
    GraphInput,
    GraphQuery,
    GraphRAGError,
    GraphResult,
    IngestionItem,
    IngestionResult,
    InsufficientProvenance,
    InvalidArgument,
    KnowledgeScope,
    MutationResult,
    NotFound,
    Page,
    PageRequest,
    PreparedPrompt,
    ProcessingHandle,
    RelationRecord,
    RetrievalDataResult,
    RetrievalRequest,
    RetrievalResult,
    RuntimeUnavailable,
    SourceOrigin,
    SourceReference,
    StreamEvent,
    Timeout,
    UnsupportedCapability,
)
from infrastructure.configuration import CrewConfiguration

logger = logging.getLogger(__name__)
SUPPORTED_VERSION = "1.5.8"
SUPPORTED_REVISION = "453dce83d6d0354a06e46c8d4029a0895c4e054b"
# Strategies implemented by _merge_attributes in the pinned native revision.
MERGE_STRATEGIES = (
    "concatenate",
    "keep_first",
    "keep_last",
    "join_unique",
    "join_unique_comma",
    "max",
)
JSON_OBJECT = TypeAdapter(JSONObject)
ModelFunction = Callable[..., Awaitable[object]]
EmbeddingFunction = Callable[[list[str]], Awaitable[object]]
POSTGRES_STORAGES = frozenset(
    {
        "PGKVStorage",
        "PGVectorStorage",
        "PGGraphStorage",
        "PGTableGraphStorage",
        "PGDocStatusStorage",
    }
)
_explicit_postgres: ContextVar[bool] = ContextVar("explicit_postgres", default=False)


def _check_storage_configuration(storage_name: str) -> None:
    """Bypass only the native ambient guard for an explicitly validated PG pool.

    The pinned constructor has no configuration injection hook for this guard.
    Context-local authorization preserves native checks in other tasks/threads
    and for other backends, without publishing credentials in os.environ.
    """
    if _explicit_postgres.get() and storage_name in POSTGRES_STORAGES:
        return
    check_storage_env_vars(storage_name)


# Compatibility shim for the pinned revision; storage implementations stay native.
native_lightrag.check_storage_env_vars = _check_storage_configuration

STORAGE_NAMES = (
    "full_docs",
    "text_chunks",
    "full_entities",
    "full_relations",
    "entity_chunks",
    "relation_chunks",
    "entities_vdb",
    "relationships_vdb",
    "chunks_vdb",
    "chunk_entity_relation_graph",
    "llm_response_cache",
    "doc_status",
)
STATE_MAP: dict[str, DocumentState] = {
    "pending": "pending",
    "processing": "processing",
    "processed": "ready",
    "failed": "failed",
    "preprocessed": "pending",
}
OPERATIONS = (
    "open",
    "close",
    "get_capabilities",
    "ingest_documents",
    "get_document",
    "get_document_status",
    "query_context",
    "delete_document",
    "list_documents",
    "get_document_content",
    "list_document_chunks",
    "get_chunk",
    "enqueue_documents",
    "process_pending_documents",
    "get_processing_status",
    "ingest_chunks",
    "ingest_graph",
    "query_data",
    "prepare_prompt",
    "generate_answer",
    "stream_answer",
    "generate_text",
    "get_entity",
    "get_relation",
    "query_graph",
    "list_graph_labels",
    "search_graph",
    "create_entity",
    "update_entity",
    "delete_entity",
    "create_relation",
    "update_relation",
    "delete_relation",
    "merge_entities",
    "clear_cache",
    "export_data",
)


@dataclass(frozen=True, kw_only=True)
class LightRAGConfig:
    """Trusted provider configuration, never an agent tool argument.

    Attributes:
        scope: Logical application corpus.
        workspace: Effective native storage namespace.
        working_dir: Native working directory.
        language_model: Application-provided asynchronous model function.
        embedding: Async numeric-vector provider accepting lists or arrays.
        embedding_dimension: Positive native embedding dimension.
        embedding_model: Embedding model identity.
        embedding_max_tokens: Embedding input limit.
        model_name: Native language-model identity.
        options: Validated public LightRAG construction options.
        profiles: Public profile names mapped to validated QueryParam fields.
        close_timeout: Explicit deadline for draining local calls.
    """

    scope: KnowledgeScope
    workspace: str
    working_dir: Path
    language_model: ModelFunction
    embedding: EmbeddingFunction
    embedding_dimension: int
    embedding_model: str
    embedding_max_tokens: int
    model_name: str
    close_timeout: float
    postgres: Mapping[str, object] | None = field(default=None, repr=False)
    options: Mapping[str, object] = field(default_factory=dict)
    profiles: Mapping[str, JSONObject] = field(
        default_factory=lambda: {
            "padrao": {"mode": "hybrid", "top_k": 10, "enable_rerank": False},
        }
    )


def configured_postgres(configuration: CrewConfiguration) -> dict[str, object]:
    """Translate explicit PostgreSQL configuration without environment lookups.

    Args:
        configuration: File-composed providers and native pool options.

    Returns:
        Native PostgreSQL parameters; passwords must never be logged.

    Raises:
        InvalidArgument: The URL is incomplete or contains unsupported controls.
    """
    address = urlsplit(configuration.postgres.url)
    query = parse_qs(address.query, keep_blank_values=True)
    if (
        address.scheme not in {"postgres", "postgresql"}
        or not address.hostname
        or address.port is None
        or not address.username
        or address.password is None
        or not address.path.strip("/")
        or address.fragment
        or set(query) - {"sslmode"}
        or any(len(values) != 1 for values in query.values())
    ):
        raise InvalidArgument("An explicit complete PostgreSQL URL is required.")
    parameters: dict[str, object] = asdict(configuration.postgres.native)
    parameters.update(
        host=address.hostname,
        port=address.port,
        user=unquote(address.username),
        password=unquote(address.password),
        database=unquote(address.path.lstrip("/")),
        workspace=None,
        max_connections=configuration.postgres.pool_size,
        enable_vector=configuration.rag.options["vector_storage"] == "PGVectorStorage",
    )
    if "sslmode" in query:
        parameters["ssl_mode"] = query["sslmode"][0]
    return parameters


def azure_model(
    *,
    deployment: str,
    endpoint: str,
    api_key: str,
    api_version: str,
    timeout: float,
) -> ModelFunction:
    """Compose an Azure provider without exposing a native library to consumers.

    Args:
        deployment: Azure deployment identity.
        endpoint: Trusted Azure endpoint.
        api_key: Secret supplied by trusted composition.
        api_version: Azure API version.
        timeout: Positive request deadline.

    Returns:
        Asynchronous provider usable by retrieval and independent memory comparison.
    """
    return partial(
        openai_complete_if_cache,
        deployment,
        base_url=endpoint,
        api_key=api_key,
        use_azure=True,
        azure_deployment=deployment,
        api_version=api_version,
        timeout=timeout,
    )


def configured_model(configuration: CrewConfiguration) -> ModelFunction:
    """Construct the selected native callback without vendor-specific consumer fields.

    Args:
        configuration: Explicit provider selection and encrypted credentials.

    Returns:
        Callback shared by knowledge generation and independent memory comparison.

    Raises:
        UnsupportedCapability: The requested model provider is not implemented.
    """
    provider = configuration.model.provider
    if provider not in {"azure_openai", "openai"}:
        raise UnsupportedCapability(f"Unsupported model provider: {provider}")
    credentials = configuration.credentials.read()
    options: dict[str, object] = {
        "base_url": credentials["endpoint"],
        "api_key": credentials["api_key"],
        "timeout": configuration.model.timeout_seconds,
    }
    if provider == "azure_openai":
        options.update(
            use_azure=True,
            azure_deployment=configuration.model.name,
            api_version=credentials["api_version"],
        )
    return partial(openai_complete_if_cache, configuration.model.name, **options)


def _object(value: object) -> JSONObject:
    """Normalize public native records to JSON, rejecting opaque instances."""
    if is_dataclass(value) and not isinstance(value, type):
        value = asdict(value)
    elif isinstance(value, BaseModel):
        value = value.model_dump(mode="json")
    return JSON_OBJECT.validate_python(value)


def _identifier(value: str) -> str:
    """Validate opaque identifiers without interpreting their prefixes."""
    if not isinstance(value, str) or not value.strip():
        raise InvalidArgument("A nonempty identifier is required.")
    return value


def _state(value: object) -> DocumentState:
    """Translate actual native states without presuming unknown success."""
    return STATE_MAP.get(
        value.value if isinstance(value, DocStatus) else str(value), "unknown"
    )


def _status(document_id: str, value: object) -> DocumentStatus:
    """Translate native dictionary/dataclass status, including known instants."""
    data = _object(value)
    return DocumentStatus(
        document_id=document_id,
        state=_state(data.get("status")),
        diagnostic="Native processing failed." if data.get("error_msg") else None,
        created_at=(
            datetime.fromisoformat(str(data["created_at"]))
            if data.get("created_at")
            else None
        ),
        updated_at=(
            datetime.fromisoformat(str(data["updated_at"]))
            if data.get("updated_at")
            else None
        ),
    )


class LightRAGAdapter:
    """Own one native corpus and normalize its public capabilities.

    No LangMem resources, own catalogue, worker, rebuild algorithm or mutation
    retries are introduced. Native data changes are delegated, not simulated.
    """

    def __init__(
        self,
        config: LightRAGConfig,
        *,
        native_factory: Callable[..., object] = LightRAG,
    ) -> None:
        """Validate trusted configuration without opening backend connections.

        Args:
            config: Bound corpus, providers and public native configuration.
            native_factory: Constructor injection for controlled contract tests.

        Raises:
            InvalidArgument: Unknown configuration or invalid numeric limits.
            UnsupportedCapability: Unknown native modality or unsupported option.
        """
        if not config.workspace.strip() or config.embedding_dimension < 1:
            raise InvalidArgument("Workspace and embedding dimension are required.")
        if (
            config.embedding_max_tokens < 1
            or config.close_timeout <= 0
            or not math.isfinite(config.close_timeout)
        ):
            raise InvalidArgument("Token limits and close timeout must be positive.")
        allowed = {entry.name for entry in fields(LightRAG) if entry.init}
        reserved = {
            "workspace",
            "working_dir",
            "llm_model_func",
            "llm_model_name",
            "embedding_func",
            "auto_manage_storages_states",
        }
        if set(config.options) - allowed or set(config.options) & reserved:
            raise InvalidArgument("Unknown or composition-owned native option.")
        if "padrao" not in config.profiles:
            raise InvalidArgument("The padrao retrieval profile is required.")
        query_fields = {entry.name for entry in fields(QueryParam)}
        controlled = {"only_need_context", "only_need_prompt", "stream"}
        for name, options in config.profiles.items():
            _identifier(name)
            if set(options) - query_fields or set(options) & controlled:
                raise InvalidArgument("Unknown or output-owned profile option.")
            if options.get("mode", "mix") not in {
                "naive",
                "local",
                "global",
                "hybrid",
                "mix",
            }:
                raise UnsupportedCapability("Retrieval profiles cannot use bypass.")
            self._validate_query_options(options)
        self.config = config
        self._native_factory = native_factory
        self._native: object | None = None
        self._condition = asyncio.Condition()
        self._active = 0
        self._closing = False
        self._opened = False
        self._lifecycle = asyncio.Lock()

    @staticmethod
    def _validate_query_options(options: Mapping[str, object]) -> None:
        """Reject invalid native budget/candidate values before effects."""
        for name in (
            "top_k",
            "chunk_top_k",
            "max_entity_tokens",
            "max_relation_tokens",
            "max_total_tokens",
        ):
            if name in options and (
                type(options[name]) is not int or cast(int, options[name]) < 1
            ):
                raise InvalidArgument(f"{name} must be a positive integer.")

    def get_capabilities(self) -> Capabilities:
        """Return the fixed-version coverage matrix without backend I/O.

        Returns:
            Public operations, configured profiles and native restrictions.
        """
        return Capabilities(
            adapter_id="lightrag",
            mechanism_version=SUPPORTED_VERSION,
            operations=OPERATIONS,
            profiles=dict(self.config.profiles),
            restrictions={
                "revision": SUPPORTED_REVISION,
                "document_attributes": [],
                "origin_fields": ["location"],
                "collision": "Native insertion ignores existing document IDs.",
                "full_text": True,
                "graph_directed": False,
                "relation_identity": "endpoint_pair",
                "transactional_batch": False,
                "merge_strategies": list(MERGE_STRATEGIES),
                "merge_target_properties": [
                    "entity_type",
                    "description",
                    "source_id",
                    "file_path",
                ],
                "document_ordering": ["created_at", "updated_at", "id"],
                "document_page_size": {"minimum": 10, "maximum": 200},
                "document_state_filters": ["processing", "ready", "failed"],
                "chunk_properties": ["file_path"],
                "custom_graph_required_relation_properties": [
                    "description",
                    "keywords",
                ],
                "entity_properties": [
                    "entity_name",
                    "entity_type",
                    "description",
                    "source_id",
                    "file_path",
                ],
                "relation_properties": [
                    "description",
                    "keywords",
                    "weight",
                    "source_id",
                    "file_path",
                ],
                "generation_options": [
                    "response_type",
                    "user_prompt",
                    "disable_user_prompt_prefix",
                ],
                "on_empty": ["return_empty"],
                "export_formats": ["csv", "excel", "md", "txt"],
                "cache_scope": "corpus LLM responses; not selective by document",
                "deletion": "Native shared-source reconstruction; no global ACID.",
                "partial_initialization": "Owned acquired storages are finalized.",
                "configuration": (
                    "Single compatible PostgreSQL client configuration per process."
                ),
            },
        )

    async def open(self) -> None:
        """Initialize owned storages on the caller's event loop.

        Raises:
            Conflict: PostgreSQL environment overrides the bound workspace.
            BackendFailure: Native initialization fails; cleanup preserves its cause.
        """
        async with self._lifecycle:
            if self._opened:
                return
            if self._native is not None:
                raise RuntimeUnavailable(
                    "Release resources from the failed initialization before reopening."
                )
            installed = distribution("lightrag-hku")
            provenance = installed.read_text("direct_url.json")
            if installed.version != SUPPORTED_VERSION or provenance is None:
                raise UnsupportedCapability(
                    "The pinned LightRAG installation is required."
                )
            if (
                json.loads(provenance).get("vcs_info", {}).get("commit_id")
                != SUPPORTED_REVISION
            ):
                raise UnsupportedCapability(
                    "LightRAG revision differs from the supported pin."
                )
            self._closing = False
            try:
                uses_postgres = any(
                    value in POSTGRES_STORAGES
                    for key, value in self.config.options.items()
                    if key.endswith("_storage") and isinstance(value, str)
                )
                if uses_postgres:
                    self._postgres_parameters()
                token = _explicit_postgres.set(uses_postgres)
                try:
                    async def native_embeddings(texts: list[str]) -> NDArray[np.float32]:
                        """Keep LightRAG's config deepcopy away from owned client locks."""
                        return await self._native_embeddings(texts)

                    native = self._native_factory(
                        working_dir=str(self.config.working_dir),
                        workspace=self.config.workspace,
                        llm_model_func=self.config.language_model,
                        llm_model_name=self.config.model_name,
                        embedding_func=EmbeddingFunc(
                            embedding_dim=self.config.embedding_dimension,
                            max_token_size=self.config.embedding_max_tokens,
                            model_name=self.config.embedding_model,
                            func=native_embeddings,
                        ),
                        **dict(self.config.options),
                    )
                finally:
                    _explicit_postgres.reset(token)
                self._native = native
                self._finalized_storages: set[str] = set()
                await self._bind_postgres()
                await self._invoke("initialize_storages")
                for name in STORAGE_NAMES:
                    storage = getattr(native, name)
                    if (
                        storage is not None
                        and storage.workspace != self.config.workspace
                    ):
                        raise Conflict(
                            "A native storage uses a different corpus workspace."
                        )
            except BaseException as error:
                if self._native is not None:
                    try:
                        await self._finalize_owned_resources()
                    except BaseException as cleanup_error:
                        error.add_note(
                            "Owned resource cleanup failed: "
                            f"{type(cleanup_error).__name__}"
                        )
                    else:
                        self._native = None
                if isinstance(error, (GraphRAGError, asyncio.CancelledError)):
                    raise
                raise BackendFailure("LightRAG initialization failed.") from error
            self._opened = True

    async def _native_embeddings(self, texts: list[str]) -> NDArray[np.float32]:
        """Translate provider vectors to the pinned native array contract.

        LangChain embeddings return lists, while native LightRAG requires a
        two-dimensional NumPy array. Reject invalid cardinality, dimension or
        coordinates here rather than failing later during a storage flush.
        """
        values = await self.config.embedding(texts)
        try:
            vectors = np.asarray(values, dtype=np.float32)
        except (TypeError, ValueError) as error:
            raise InvalidArgument(
                "Embedding provider returned nonnumeric vectors."
            ) from error
        if vectors.shape != (len(texts), self.config.embedding_dimension):
            raise InvalidArgument(
                "Embedding provider cardinality or dimension differs."
            )
        if not np.isfinite(vectors).all():
            raise InvalidArgument("Embedding provider returned nonfinite coordinates.")
        return vectors

    def _postgres_parameters(self) -> tuple[dict[str, object], dict[str, object]]:
        """Validate pool and vector settings before opening resources."""
        if self.config.postgres is None:
            raise InvalidArgument("PostgreSQL requires explicit pool parameters.")
        parameters = dict(self.config.postgres)
        vector_storage = self.config.options.get("vector_storage")
        if parameters.get("enable_vector") != (vector_storage == "PGVectorStorage"):
            raise InvalidArgument("PostgreSQL vector settings differ from storage.")
        try:
            signature = ClientManager._build_vector_signature(
                parameters, vector_storage
            )
            PostgreSQLDB(parameters)
        except (KeyError, TypeError, ValueError) as error:
            raise InvalidArgument("Invalid PostgreSQL parameters.") from error
        return parameters, signature

    async def _bind_postgres(self) -> None:
        """Bind native PG storages to an explicitly configured shared native pool.

        Native reference counting owns release. The pinned table graph skips
        its DDL and normalization when db is prebound, so those native operations
        are invoked explicitly under the native initialization lock, without
        copying SQL or changing the process-wide configuration loader.
        """
        storages = [
            storage
            for name in STORAGE_NAMES
            if isinstance(
                storage := getattr(self._native, name, None),
                (
                    PGKVStorage,
                    PGVectorStorage,
                    PGGraphStorage,
                    PGTableGraphStorage,
                    PGDocStatusStorage,
                ),
            )
        ]
        if not storages:
            return
        parameters, signature = self._postgres_parameters()
        async with ClientManager._lock:
            shared = ClientManager._instances
            if shared["db"] is not None:
                if (
                    shared.get("adapter_configuration") != parameters
                    or shared["vector_signature"] != signature
                ):
                    raise Conflict("The active PostgreSQL pool configuration differs.")
            else:
                database = PostgreSQLDB(parameters)
                try:
                    await database.initdb()
                    await database.check_tables()
                except BaseException as error:
                    if database.pool is not None:
                        try:
                            await database.pool.close()
                        except BaseException as cleanup_error:
                            error.add_note(
                                "PostgreSQL cleanup failed: "
                                f"{type(cleanup_error).__name__}"
                            )
                    raise
                shared["db"] = database
                shared["ref_count"] = 0
                shared["vector_signature"] = signature
                shared["adapter_configuration"] = parameters
            for storage in storages:
                storage.db = shared["db"]
                shared["ref_count"] += 1
        async with get_data_init_lock():
            for storage in storages:
                if isinstance(storage, PGTableGraphStorage):
                    await storage.db.execute(PG_TABLE_GRAPH_DDL)
                    await storage._normalize_legacy_edges()

    async def close(self) -> None:
        """Block new calls, drain local work, and finalize only owned storages.

        Raises:
            Timeout: Local calls did not finish before the configured deadline.
            BackendFailure: Native finalization failed.
        """
        async with self._lifecycle:
            if self._native is None:
                return
            self._closing = True
            try:
                async with asyncio.timeout(self.config.close_timeout):
                    async with self._condition:
                        await self._condition.wait_for(lambda: self._active == 0)
                    await self._finalize_owned_resources()
            except TimeoutError as error:
                raise Timeout(
                    "Graph-RAG shutdown did not finish before its deadline.",
                    effects="possible",
                ) from error
            except Exception as error:
                raise BackendFailure(
                    "LightRAG finalization failed.", effects="possible"
                ) from error
            else:
                self._native = None
                self._opened = False

    async def _finalize_owned_resources(self) -> None:
        """Commit buffered vectors before stopping providers, then release owners.

        Successfully released storages are not released twice on a retry. The
        native finalizer logs and swallows these errors, so it cannot implement
        the public fail-fast shutdown contract. A vector flush failure leaves
        clients and providers available for an explicit later close attempt.

        Raises:
            ExceptionGroup: One or more owned storages could not be released.
        """
        native = self._native
        native._shutdown_parser_executor()
        await native._cancel_admin_release_drives()
        # PG vector writes defer embeddings until flush. Native finalize closes
        # the embedding queue first, which loses buffered writes after extraction
        # failures. Flush before releasing any client so failure stays retryable.
        vector_storages = [
            storage
            for name in STORAGE_NAMES
            if name not in self._finalized_storages
            and isinstance(storage := getattr(native, name, None), PGVectorStorage)
        ]
        if native._storages_status == StoragesStatus.INITIALIZED and vector_storages:
            await native._flush_storages(vector_storages)
        await native._shutdown_model_queues()
        if native._storages_status == StoragesStatus.INITIALIZED:
            await native._commit_cache_pair_before_finalize()
        failures: list[Exception] = []
        failed_names: set[str] = set()
        for name in STORAGE_NAMES:
            storage = getattr(native, name, None)
            if storage is None or name in self._finalized_storages:
                continue
            try:
                if name == "llm_response_cache":
                    await native._quarantine_cache_before_finalize(
                        chunks_finalize_failed="text_chunks" in failed_names
                    )
                await storage.finalize()
            except Exception as error:
                failures.append(error)
                failed_names.add(name)
            else:
                self._finalized_storages.add(name)
        if failures:
            raise ExceptionGroup("Owned storage finalization failed.", failures)
        native._storages_status = StoragesStatus.FINALIZED

    async def _invoke(self, name: str, *args: object, **kwargs: object) -> object:
        """Invoke only a method selected by adapter implementation, never user input."""
        if self._native is None:
            raise RuntimeUnavailable("The graph-RAG service is unavailable.")
        return await getattr(self._native, name)(*args, **kwargs)

    @asynccontextmanager
    async def _operation(
        self, name: str, *, mutation: bool = False
    ) -> AsyncIterator[None]:
        """Track local work and translate failures without mutation retries."""
        async with self._condition:
            if not self._opened or self._closing:
                raise RuntimeUnavailable("The graph-RAG service is not open.")
            self._active += 1
        started = monotonic()
        effects = "possible" if mutation else "none"
        outcome = "failed"
        try:
            yield
            outcome = "completed"
        except (GraphRAGError, asyncio.CancelledError):
            raise
        except TimeoutError as error:
            raise Timeout(
                f"Graph-RAG operation {name} timed out.", effects=effects
            ) from error
        except ValidationError as error:
            raise BackendFailure(
                f"Invalid native result for {name}.", effects=effects
            ) from error
        except Exception as error:
            raise BackendFailure(
                f"Graph-RAG operation {name} failed.", effects=effects
            ) from error
        finally:
            async with self._condition:
                self._active -= 1
                self._condition.notify_all()
            logger.info(
                "graph_rag operation=%s corpus=%s duration=%.3f status=%s",
                name,
                self.config.scope.corpus_id,
                monotonic() - started,
                outcome,
            )

    def _query_param(self, request: RetrievalRequest, **output: object) -> QueryParam:
        """Translate public controls without losing profile parameters."""
        profile = request.profile or "padrao"
        if profile not in self.config.profiles:
            raise InvalidArgument("Unknown retrieval profile.")
        options: dict[str, object] = dict(self.config.profiles[profile])
        if request.context_token_budget is not None:
            options["max_total_tokens"] = request.context_token_budget
        if request.chunk_limit is not None:
            options["chunk_top_k"] = request.chunk_limit
        if request.rerank is not None:
            options["enable_rerank"] = request.rerank
        if options.get("enable_rerank", True) and not self.config.options.get(
            "rerank_model_func"
        ):
            raise UnsupportedCapability("Reranking requires a configured provider.")
        if request.history:
            options["conversation_history"] = [
                message.model_dump() for message in request.history
            ]
        options.update(output)
        return QueryParam(**options)

    @staticmethod
    def _validate_documents(documents: list[DocumentInput]) -> None:
        """Reject unsupported metadata before any batch member is ingested."""
        if not documents:
            raise InvalidArgument("At least one document is required.")
        for document in documents:
            if document.attributes or (
                document.origin
                and (document.origin.source_id or document.origin.attributes)
            ):
                raise UnsupportedCapability(
                    "Native ingestion preserves location, not arbitrary metadata."
                )

    async def _ingest(
        self, documents: list[DocumentInput], *, enqueue: bool
    ) -> IngestionResult:
        """Preserve batch progress and typed failures without retrying mutations."""
        self._validate_documents(documents)
        items: list[IngestionItem] = []
        last_handle: ProcessingHandle | None = None
        # Native mixed supplied/generated IDs are expressed as individual calls;
        # no Crew mapping database or own hash-based identity is created.
        for position, document in enumerate(documents):
            method = "apipeline_enqueue_documents" if enqueue else "ainsert"
            try:
                raw_handle = await self._invoke(
                    method,
                    document.content,
                    ids=([document.document_id] if document.document_id else None)
                    if enqueue
                    else document.document_id,
                    file_paths=(
                        [document.origin.location]
                        if document.origin and document.origin.location
                        else None
                    )
                    if enqueue
                    else (document.origin.location if document.origin else None),
                )
                if not isinstance(raw_handle, str) or not raw_handle:
                    raise BackendFailure(
                        "Native ingestion returned no tracking identity.",
                        effects="possible",
                    )
                last_handle = ProcessingHandle(handle_id=raw_handle)
                if document.document_id is not None:
                    ids = await self._invoke("aget_docs_by_ids", document.document_id)
                else:
                    ids = await self._invoke("aget_docs_by_track_id", raw_handle)
                if not isinstance(ids, dict):
                    raise BackendFailure(
                        "Native ingestion returned invalid document tracking.",
                        effects="possible",
                    )
                if len(ids) == 1:
                    identity, record = next(iter(ids.items()))
                    items.append(
                        IngestionItem(
                            position=position,
                            document_id=identity,
                            state=_status(identity, record).state,
                        )
                    )
                else:
                    items.append(
                        IngestionItem(
                            position=position, document_id=document.document_id
                        )
                    )
            except asyncio.CancelledError:
                raise
            except Exception as error:
                if isinstance(error, GraphRAGError):
                    failure = error
                else:
                    error_type = (
                        Timeout if isinstance(error, TimeoutError) else BackendFailure
                    )
                    failure = error_type(
                        "Native batch ingestion failed.", effects="possible"
                    )
                partial = failure.partial_result
                if partial is None:
                    failure.partial_result = IngestionResult(
                        items=tuple(items),
                        handle=last_handle,
                        effects=failure.effects,
                    )
                elif isinstance(partial, IngestionResult):
                    # The failing native call handles one input; its positions
                    # are relative to that input, not to the enclosing batch.
                    failure.partial_result = IngestionResult(
                        items=tuple(items)
                        + tuple(
                            item.model_copy(
                                update={"position": position + item.position}
                            )
                            for item in partial.items
                        ),
                        handle=partial.handle or last_handle,
                        effects=partial.effects,
                    )
                if (
                    isinstance(failure.partial_result, IngestionResult)
                    and failure.partial_result.effects == "confirmed"
                ):
                    failure.effects = "confirmed"
                if (items or last_handle is not None) and failure.effects == "none":
                    failure.effects = "possible"
                if isinstance(failure.partial_result, IngestionResult):
                    failure.partial_result = failure.partial_result.model_copy(
                        update={"effects": failure.effects}
                    )
                if failure is error:
                    raise
                raise failure from error
        return IngestionResult(items=tuple(items), handle=last_handle)

    async def ingest_documents(self, documents: list[DocumentInput]) -> IngestionResult:
        """Delegate native ingestion without own normalization or exactly-once claims.

        Args:
            documents: Application-loaded document contents.

        Returns:
            Input-position outcomes and last native tracking handle.
        """
        async with self._operation("ingest_documents", mutation=True):
            return await self._ingest(documents, enqueue=False)

    async def enqueue_documents(
        self, documents: list[DocumentInput]
    ) -> IngestionResult:
        """Enqueue native work without a Crew daemon or automatic continuation."""
        async with self._operation("enqueue_documents", mutation=True):
            return await self._ingest(documents, enqueue=True)

    async def process_pending_documents(self) -> MutationResult:
        """Process the whole native pending queue, not an invented per-ID selection."""
        async with self._operation("process_pending_documents", mutation=True):
            await self._invoke("apipeline_process_enqueue_documents")
            counts = await self._invoke("get_processing_status")
            unfinished = any(
                counts.get(state, 0)
                for state in ("pending", "processing", "preprocessed")
            )
            return MutationResult(
                operation="process_pending_documents",
                outcome="accepted"
                if unfinished
                else "unknown"
                if counts.get("failed", 0)
                else "completed",
            )

    async def _read_status(self, document_id: str) -> DocumentStatus:
        """Read status through the public native document API."""
        document_id = _identifier(document_id)
        result = await self._invoke("aget_docs_by_ids", document_id)
        if not isinstance(result, dict):
            raise BackendFailure("Invalid native document status result.")
        if document_id not in result:
            raise NotFound("Document does not exist.")
        return _status(document_id, result[document_id])

    async def get_document_status(self, document_id: str) -> DocumentStatus:
        """Read processing state independently of content retrieval."""
        async with self._operation("get_document_status"):
            return await self._read_status(document_id)

    async def _read_document(self, document_id: str) -> DocumentRecord:
        """Read identity and actually stored source location."""
        status = await self._read_status(document_id)
        value = await self._native.full_docs.get_by_id(document_id)
        data = _object(value) if value is not None else {}
        location = data.get("file_path")
        return DocumentRecord(
            document_id=document_id,
            state=status.state,
            origin=SourceOrigin(location=location)
            if isinstance(location, str) and location
            else None,
        )

    async def get_document(self, document_id: str) -> DocumentRecord:
        """Read known identity and state without substituting a content summary."""
        async with self._operation("get_document"):
            return await self._read_document(document_id)

    async def get_document_content(self, document_id: str) -> str:
        """Read actual full text through the public KV storage protocol."""
        async with self._operation("get_document_content"):
            _identifier(document_id)
            value = await self._native.full_docs.get_by_id(document_id)
            if value is None:
                raise NotFound("Full document content does not exist.")
            data = _object(value)
            if not isinstance(data.get("content"), str):
                raise BackendFailure("The backend did not provide full document text.")
            return cast(str, data["content"])

    async def list_documents(self, request: PageRequest) -> Page[DocumentRecord]:
        """Use native bounded pagination and preserve known totals."""
        if not 10 <= request.limit <= 200:
            raise UnsupportedCapability("Native document page size must be 10..200.")
        if request.order_by not in {"created_at", "updated_at", "id"}:
            raise UnsupportedCapability("Unsupported document ordering.")
        page = 1
        if request.cursor is not None:
            try:
                value = json.loads(request.cursor)
                if (
                    value["limit"] != request.limit
                    or value["order"] != request.order_by
                    or value["descending"] != request.descending
                    or value["state"] != request.state
                ):
                    raise InvalidArgument("Cursor does not match the listing controls.")
                page = value["page"]
                if type(page) is not int or page < 1:
                    raise ValueError("Invalid page")
            except (ValueError, KeyError, TypeError) as error:
                raise InvalidArgument("Invalid document cursor.") from error
        status = next(
            (native for native, public in STATE_MAP.items() if public == request.state),
            None,
        )
        if request.state in {"pending", "unknown"}:
            # Native pending/preprocessed are separate filters, not their union.
            raise UnsupportedCapability(
                "Native listing cannot express this state filter."
            )
        async with self._operation("list_documents"):
            records, total = await self._native.doc_status.get_docs_paginated(
                status_filter=DocStatus(status) if status else None,
                page=page,
                page_size=request.limit,
                sort_field=request.order_by,
                sort_direction="desc" if request.descending else "asc",
            )
            items = tuple(
                DocumentRecord(
                    document_id=identity, state=_status(identity, record).state
                )
                for identity, record in records
            )
            has_more = page * request.limit < total
            cursor = (
                json.dumps(
                    {
                        "page": page + 1,
                        "limit": request.limit,
                        "order": request.order_by,
                        "descending": request.descending,
                        "state": request.state,
                    }
                )
                if has_more
                else None
            )
            return Page[DocumentRecord](
                items=items, next_cursor=cursor, has_more=has_more, total=total
            )

    async def _read_chunk(self, chunk_id: str) -> ChunkRecord:
        """Translate actual native text and association fields."""
        _identifier(chunk_id)
        value = await self._native.text_chunks.get_by_id(chunk_id)
        if value is None:
            raise NotFound("Chunk does not exist.")
        data = _object(value)
        return ChunkRecord(
            chunk_id=chunk_id,
            text=data["content"],
            document_id=data.get("full_doc_id"),
            position=data.get("chunk_order_index"),
            attributes=data,
        )

    async def get_chunk(self, chunk_id: str) -> ChunkRecord:
        """Read actual chunk text without external file access."""
        async with self._operation("get_chunk"):
            return await self._read_chunk(chunk_id)

    async def list_document_chunks(self, document_id: str) -> Page[ChunkRecord]:
        """Read only chunk IDs associated by the native document status."""
        async with self._operation("list_document_chunks"):
            _identifier(document_id)
            value = await self._native.doc_status.get_by_id(document_id)
            if value is None:
                raise NotFound("Document does not exist.")
            data = _object(value)
            ids = data.get("chunks_list")
            if not isinstance(ids, list):
                return Page[ChunkRecord](items=(), has_more=None)
            chunks = tuple(
                [await self._read_chunk(_identifier(identity)) for identity in ids]
            )
            return Page[ChunkRecord](items=chunks, has_more=False, total=len(chunks))

    async def get_processing_status(
        self, handle: ProcessingHandle | None = None
    ) -> JSONObject:
        """Read native tracking or counts without invented percentages."""
        async with self._operation("get_processing_status"):
            if handle is None:
                return _object(await self._invoke("get_processing_status"))
            records = await self._invoke("aget_docs_by_track_id", handle.handle_id)
            if not isinstance(records, dict):
                raise BackendFailure("Invalid native tracking result.")
            return {
                identity: _status(identity, record).model_dump(mode="json")
                for identity, record in records.items()
            }

    @staticmethod
    def _deletion(
        operation: str, targets: tuple[str, ...], value: object
    ) -> MutationResult:
        """Translate deletion facts; native fail does not prove partial deletion.

        Raw backend messages can contain credentials. Keep them in the internal
        exception cause; public diagnostics contain only the native status/code.
        """
        data = _object(value)
        status = data.get("status")
        details: JSONObject = {"native_status": status}
        status_code = data.get("status_code")
        if status_code is not None:
            if type(status_code) is not int:
                raise BackendFailure(
                    "Invalid native deletion status code.", effects="possible"
                )
            details["native_status_code"] = status_code
        if status in {"not_allowed", "fail"}:
            effects = "none" if status == "not_allowed" else "possible"
            result = MutationResult(
                operation=operation,
                targets=targets,
                outcome="unknown",
                effects=effects,
                details=details,
            )
            # A native conflict can still persist retry metadata; it does not
            # prove the whole operation was free of effects.
            error_type = (
                Conflict
                if status == "not_allowed" or status_code == HTTPStatus.CONFLICT
                else BackendFailure
            )
            raise error_type(
                f"Native {operation} was refused or failed.",
                effects=effects,
                partial_result=result,
            ) from RuntimeError(str(data.get("message", "Native deletion failed.")))
        outcome = {
            "success": "completed",
            "not_found": "not_found",
        }.get(status)
        if outcome is None:
            raise BackendFailure("Invalid native deletion outcome.", effects="possible")
        return MutationResult(
            operation=operation,
            targets=targets,
            outcome=outcome,
            effects="none" if outcome == "not_found" else "confirmed",
            details=details,
        )

    async def delete_document(self, document_id: str) -> MutationResult:
        """Delegate document deletion and shared-source reconstruction to LightRAG."""
        _identifier(document_id)
        async with self._operation("delete_document", mutation=True):
            return self._deletion(
                "delete_document",
                (document_id,),
                await self._invoke("adelete_by_doc_id", document_id),
            )

    async def ingest_chunks(
        self, document: DocumentInput, chunks: list[str]
    ) -> MutationResult:
        """Delegate supplied segmentation; native extraction still applies."""
        self._validate_documents([document])
        if document.origin is not None:
            raise UnsupportedCapability(
                "Native custom chunk insertion cannot preserve origin."
            )
        if not chunks or any(
            not isinstance(text, str) or not text.strip() for text in chunks
        ):
            raise InvalidArgument("At least one nonempty chunk is required.")
        async with self._operation("ingest_chunks", mutation=True):
            await self._invoke(
                "ainsert_custom_chunks",
                document.content,
                chunks,
                doc_id=document.document_id,
            )
            return MutationResult(
                operation="ingest_chunks",
                targets=(document.document_id,) if document.document_id else (),
                outcome="completed",
            )

    async def ingest_graph(self, graph: GraphInput) -> MutationResult:
        """Translate supplied graph records without creating fictitious documents."""
        names = {entity.entity_id for entity in graph.entities}
        for entity in graph.entities:
            if entity.entity_id != entity.name:
                raise UnsupportedCapability("Native entity identity is its name.")
            self._properties("entity", entity.properties)
            if entity.description is None or not entity.description.strip():
                raise InvalidArgument("Graph entities require a nonempty description.")
        for relation in graph.relations:
            if relation.relation_id is not None or relation.relation_type is not None:
                raise UnsupportedCapability(
                    "Native relations use endpoints and keywords, not independent IDs."
                )
            self._properties("relation", relation.properties)
            description = relation.properties.get("description")
            if not isinstance(description, str) or not description.strip():
                raise InvalidArgument("Graph relations require a nonempty description.")
            if "keywords" not in relation.properties:
                raise InvalidArgument("Graph relations require string keywords.")
        for chunk in graph.chunks:
            self._properties("chunk", chunk.attributes)
            if chunk.document_id is not None or chunk.position is not None:
                raise UnsupportedCapability(
                    "Custom graph ingestion cannot preserve chunk document or position."
                )
        if any(
            relation.source not in names or relation.target not in names
            for relation in graph.relations
        ):
            raise InvalidArgument("Graph relations must reference supplied entities.")
        chunk_ids = {chunk.chunk_id for chunk in graph.chunks}
        for record in (*graph.entities, *graph.relations):
            source = record.properties.get("source_id")
            if source and source not in chunk_ids:
                raise InvalidArgument(
                    "Graph source_id must reference a supplied chunk."
                )
        payload = {
            "entities": [
                dict(
                    entity.properties,
                    entity_name=entity.name,
                    description=entity.description,
                    **(
                        {"entity_type": entity.entity_type}
                        if entity.entity_type is not None
                        else {}
                    ),
                )
                for entity in graph.entities
            ],
            "relationships": [
                dict(
                    relation.properties, src_id=relation.source, tgt_id=relation.target
                )
                for relation in graph.relations
            ],
            "chunks": [
                dict(chunk.attributes, content=chunk.text, source_id=chunk.chunk_id)
                for chunk in graph.chunks
            ],
        }
        async with self._operation("ingest_graph", mutation=True):
            await self._invoke("ainsert_custom_kg", payload)
            return MutationResult(operation="ingest_graph", outcome="completed")

    @staticmethod
    def _data(raw: object, request: RetrievalRequest) -> RetrievalDataResult:
        """Normalize structured evidence from exactly one native response."""
        if not isinstance(raw, dict):
            raise BackendFailure("Invalid native retrieval response.")
        metadata = _object(raw.get("metadata", {}))
        empty = (
            raw.get("status") == "failure"
            and metadata.get("failure_reason") == "no_results"
        )
        if raw.get("status") != "success" and not empty:
            raise BackendFailure("Native retrieval failed.")
        data = _object(raw.get("data", {}))
        references = tuple(
            SourceReference(
                reference_id=entry["reference_id"], location=entry.get("file_path")
            )
            for entry in data.get("references", [])
        )
        by_id = {reference.reference_id: reference for reference in references}
        by_chunk = {
            entry["chunk_id"]: by_id[entry["reference_id"]]
            for entry in data.get("chunks", [])
            if entry.get("reference_id") in by_id
        }
        by_location = {
            reference.location: reference
            for reference in references
            if reference.location
        }
        evidence: dict[str, tuple[Evidence, ...]] = {}
        for kind, entries, identity in (
            ("entity", data.get("entities", []), "entity_name"),
            ("relation", data.get("relationships", []), "src_id"),
        ):
            values = []
            for entry in entries:
                properties = _object(entry)
                # Native graph records carry source_id/file_path, not the chunk's
                # reference_id. Resolve their explicit links within this response;
                # source IDs and file paths are independently truncated by LightRAG
                # and must never be paired by position or completed with another query.
                linked: set[str] = set()
                direct = by_id.get(properties.get("reference_id"))
                if direct is not None:
                    linked.add(direct.reference_id)
                for field_name, index in (
                    ("source_id", by_chunk),
                    ("file_path", by_location),
                ):
                    value = properties.get(field_name)
                    if isinstance(value, str):
                        for source in value.split(GRAPH_FIELD_SEP):
                            reference = index.get(source)
                            if reference is not None:
                                linked.add(reference.reference_id)
                item_references = tuple(
                    reference
                    for reference in references
                    if reference.reference_id in linked
                )
                evidence_id = properties[identity]
                if kind == "relation":
                    evidence_id = json.dumps(
                        [properties["src_id"], properties["tgt_id"]]
                    )
                if request.reference_policy == "required" and not item_references:
                    raise InsufficientProvenance(
                        "An evidence item has no available reference."
                    )
                values.append(
                    Evidence(
                        kind=kind,
                        evidence_id=evidence_id,
                        properties=properties,
                        references=item_references,
                    )
                )
            evidence[kind] = tuple(values)
        chunks = []
        for entry in data.get("chunks", []):
            if (
                request.reference_policy == "required"
                and entry.get("reference_id") not in by_id
            ):
                raise InsufficientProvenance(
                    "A retrieved chunk has no available reference."
                )
            chunks.append(
                ChunkRecord(
                    chunk_id=entry["chunk_id"],
                    text=entry["content"],
                    document_id=entry.get("full_doc_id"),
                    attributes=_object(entry),
                )
            )
        ready = bool(chunks or evidence["entity"] or evidence["relation"])
        return RetrievalDataResult(
            status="ready" if ready else "empty",
            chunks=tuple(chunks),
            entities=evidence["entity"],
            relations=evidence["relation"],
            references=references,
            effective_profile=request.profile or "padrao",
            diagnostics=metadata,
        )

    async def query_data(self, request: RetrievalRequest) -> RetrievalDataResult:
        """Retrieve final structured candidates without final generation."""
        param = self._query_param(request)
        async with self._operation("query_data"):
            return self._data(
                await self._invoke("aquery_data", request.query, param), request
            )

    @classmethod
    def _context(cls, raw: object, request: RetrievalRequest) -> RetrievalResult:
        """Take native context and evidence from the same response only."""
        data = cls._data(raw, request)
        if data.status == "empty":
            return RetrievalResult(
                status="empty",
                context="",
                effective_profile=data.effective_profile,
                diagnostics=data.diagnostics,
            )
        content = raw["llm_response"]["content"]
        if not isinstance(content, str) or not content.strip():
            raise BackendFailure("Native context output is missing.")
        chunk_evidence = tuple(
            Evidence(
                kind="chunk",
                evidence_id=chunk.chunk_id,
                properties=chunk.model_dump(mode="json"),
                references=tuple(
                    reference
                    for reference in data.references
                    if reference.reference_id == chunk.attributes.get("reference_id")
                ),
            )
            for chunk in data.chunks
        )
        return RetrievalResult(
            status="ready",
            context=content,
            references=data.references,
            evidence=data.entities + data.relations + chunk_evidence,
            effective_profile=data.effective_profile,
            diagnostics=data.diagnostics,
        )

    async def query_context(self, request: RetrievalRequest) -> RetrievalResult:
        """Retrieve native context and references together without final generation."""
        param = self._query_param(request, only_need_context=True, stream=False)
        async with self._operation("query_context"):
            raw = await self._invoke("aquery_llm", request.query, param)
            return self._context(raw, request)

    def _generation_param(
        self, request: GenerationRequest, **output: object
    ) -> QueryParam:
        """Reject unsupported policies and provider controls before generation."""
        if request.on_empty != "return_empty":
            raise UnsupportedCapability(
                "Native generation cannot generate on empty without another retrieval."
            )
        allowed = {"response_type", "user_prompt", "disable_user_prompt_prefix"}
        if set(request.options) - allowed:
            raise InvalidArgument("Unknown generation option.")
        return self._query_param(request.retrieval, **dict(request.options), **output)

    @classmethod
    def _generation(
        cls, raw: object, request: RetrievalRequest, text: str
    ) -> GenerationResult:
        """Keep sources from generation without performing a second query."""
        data = cls._data(raw, request)
        return GenerationResult(
            response=text if data.status == "ready" else "",
            retrieval_status=data.status,
            retrieval=data,
            references=data.references,
            complete=not is_truncated_response(text),
        )

    async def generate_answer(self, request: GenerationRequest) -> GenerationResult:
        """Generate explicitly; unavailable context is absent, not fetched again."""
        param = self._generation_param(request, stream=False)
        async with self._operation("generate_answer"):
            raw = await self._invoke(
                "aquery_llm",
                request.retrieval.query,
                param,
                system_prompt=request.instruction,
            )
            data = self._data(raw, request.retrieval)
            text = raw["llm_response"]["content"]
            if data.status == "ready" and not isinstance(text, str):
                raise BackendFailure(
                    "Native generation returned no response.", partial_result=data
                )
            return self._generation(raw, request.retrieval, text)

    async def prepare_prompt(self, request: GenerationRequest) -> PreparedPrompt:
        """Return only the native prepared prompt from its own retrieval."""
        param = self._generation_param(request, only_need_prompt=True, stream=False)
        async with self._operation("prepare_prompt"):
            raw = await self._invoke(
                "aquery_llm",
                request.retrieval.query,
                param,
                system_prompt=request.instruction,
            )
            data = self._data(raw, request.retrieval)
            text = raw["llm_response"]["content"]
            if data.status == "empty":
                return PreparedPrompt(text="", retrieval=data)
            if not isinstance(text, str):
                raise BackendFailure("Native prepared prompt is unavailable.")
            return PreparedPrompt(text=text, retrieval=data)

    async def stream_answer(
        self, request: GenerationRequest
    ) -> AsyncIterator[StreamEvent]:
        """Yield incremental output and complete only after native cleanup succeeds.

        Cancellation, early consumer closure and consumption errors keep their
        original cause even when cleanup fails too. Partial output is retained
        in public failures; secondary cleanup failures are exception notes.

        Yields:
            Native text deltas followed by actual completion.

        Raises:
            BackendFailure: Native streaming failed, preserving partial public output.
        """
        param = self._generation_param(request, stream=True)
        async with self._operation("stream_answer"):
            raw = await self._invoke(
                "aquery_llm",
                request.retrieval.query,
                param,
                system_prompt=request.instruction,
            )
            response = raw["llm_response"]
            iterator = response.get("response_iterator")
            text = ""
            data = None
            primary_error: BaseException | None = None
            try:
                try:
                    data = self._data(raw, request.retrieval)
                    yield StreamEvent(kind="retrieval", retrieval=data)
                    if iterator is not None:
                        async for delta in iterator:
                            if not isinstance(delta, str):
                                raise BackendFailure(
                                    "Native stream produced a non-text delta."
                                )
                            text += delta
                            yield StreamEvent(kind="text_delta", text=delta)
                    elif isinstance(response.get("content"), str):
                        # Cached output is not presented as incremental streaming.
                        text = response["content"]
                    elif data.status != "empty":
                        raise BackendFailure("Native stream is unavailable.")
                except BaseException as error:
                    primary_error = error
                    raise
                finally:
                    close = getattr(iterator, "aclose", None)
                    if close is not None:
                        try:
                            await close()
                        except BaseException as cleanup_error:
                            if primary_error is None:
                                raise
                            primary_error.add_note(
                                "Native stream cleanup also failed: "
                                f"{type(cleanup_error).__name__}"
                            )
            except (asyncio.CancelledError, GeneratorExit):
                raise
            except Exception as error:
                if data is None:
                    raise
                if isinstance(error, GraphRAGError):
                    failure = error
                else:
                    error_type = (
                        Timeout if isinstance(error, TimeoutError) else BackendFailure
                    )
                    failure = error_type("Native stream failed.")
                if failure.partial_result is None:
                    failure.partial_result = GenerationResult(
                        response=text,
                        retrieval_status=data.status,
                        retrieval=data,
                        references=data.references,
                        complete=False,
                    )
                if failure is error:
                    raise
                raise failure from error
            yield StreamEvent(
                kind="completed",
                result=self._generation(raw, request.retrieval, text),
            )

    async def generate_text(
        self, prompt: str, instruction: str | None = None
    ) -> GenerationResult:
        """Use native bypass explicitly, without retrieval or RAG sources."""
        _identifier(prompt)
        async with self._operation("generate_text"):
            raw = await self._invoke(
                "aquery_llm",
                prompt,
                QueryParam(mode="bypass", stream=False),
                system_prompt=instruction,
            )
            if not isinstance(raw, dict) or raw.get("status") != "success":
                raise BackendFailure("Direct generation failed.")
            text = raw["llm_response"]["content"]
            if not isinstance(text, str):
                raise BackendFailure("Direct generation produced no text.")
            return GenerationResult(
                response=text,
                retrieval_status="not_requested",
                complete=not is_truncated_response(text),
            )

    async def get_entity(self, entity_id: str) -> EntityRecord:
        """Read native graph data, not a fabricated vector-derived entity."""
        _identifier(entity_id)
        async with self._operation("get_entity"):
            raw = _object(await self._invoke("get_entity_info", entity_id))
            data = raw.get("graph_data")
            if data is None:
                raise NotFound("Entity does not exist.")
            properties = _object(data)
            return EntityRecord(
                entity_id=entity_id,
                name=entity_id,
                entity_type=properties.get("entity_type"),
                description=properties.get("description"),
                properties=properties,
            )

    async def get_relation(self, source: str, target: str) -> RelationRecord:
        """Read a native undirected relationship by endpoints."""
        _identifier(source)
        _identifier(target)
        async with self._operation("get_relation"):
            raw = _object(await self._invoke("get_relation_info", source, target))
            if raw.get("graph_data") is None:
                raise NotFound("Relation does not exist.")
            return RelationRecord(
                source=source, target=target, properties=_object(raw["graph_data"])
            )

    async def query_graph(self, request: GraphQuery) -> GraphResult:
        """Delegate bounded native traversal, preserving its truncation flag."""
        async with self._operation("query_graph"):
            raw = _object(
                await self._invoke(
                    "get_knowledge_graph",
                    request.start,
                    max_depth=request.depth,
                    max_nodes=request.limit,
                )
            )
            entities = tuple(
                EntityRecord(
                    entity_id=node["id"],
                    name=node["id"],
                    properties=_object(node.get("properties", {})),
                )
                for node in raw["nodes"]
            )
            relations = tuple(
                RelationRecord(
                    source=edge["source"],
                    target=edge["target"],
                    relation_id=edge.get("id"),
                    properties=_object(edge.get("properties", {})),
                )
                for edge in raw["edges"]
            )
            return GraphResult(
                entities=entities,
                relations=relations,
                truncated=raw.get("is_truncated"),
            )

    async def list_graph_labels(self) -> Page[str]:
        """Return native label enumeration without claiming snapshot consistency."""
        async with self._operation("list_graph_labels"):
            labels = await self._invoke("get_graph_labels")
            return Page[str](items=tuple(labels), has_more=False)

    async def search_graph(self, query: str, limit: int) -> Page[str]:
        """Search labels using native bounded search, not a full graph scan."""
        _identifier(query)
        if type(limit) is not int or limit < 1:
            raise InvalidArgument("Search limit must be positive.")
        async with self._operation("search_graph"):
            labels = await self._native.chunk_entity_relation_graph.search_labels(
                query, limit
            )
            return Page[str](items=tuple(labels), has_more=None)

    def _properties(self, kind: str, properties: JSONObject) -> None:
        """Reject unknown or unsupported mutation properties before effects."""
        allowed = self.get_capabilities().restrictions[f"{kind}_properties"]
        if set(properties) - set(allowed):
            raise InvalidArgument("Unknown graph property.")
        for name, value in properties.items():
            if name == "weight":
                if (
                    type(value) not in (int, float)
                    or not math.isfinite(value)
                    or value < 0
                ):
                    raise InvalidArgument(
                        "Relation weight must be a finite nonnegative number."
                    )
            elif not isinstance(value, str):
                raise InvalidArgument(f"Graph property {name} must be a string.")

    async def create_entity(self, entity: EntityRecord) -> MutationResult:
        """Delegate creation and native vector/reference synchronization."""
        if entity.entity_id != entity.name:
            raise UnsupportedCapability("Native entity identity is its name.")
        if entity.description is None or not entity.description.strip():
            raise InvalidArgument("Entity creation requires a nonempty description.")
        properties = dict(entity.properties)
        if entity.entity_type is not None:
            properties["entity_type"] = entity.entity_type
        # The boundary check above already requires a nonempty description.
        properties["description"] = entity.description
        self._properties("entity", properties)
        async with self._operation("create_entity", mutation=True):
            result = _object(
                await self._invoke("acreate_entity", entity.name, properties)
            )
            return MutationResult(
                operation="create_entity",
                targets=(entity.entity_id,),
                outcome="completed",
                details=result,
            )

    async def update_entity(
        self, entity_id: str, properties: JSONObject, *, allow_rename: bool = False
    ) -> MutationResult:
        """Apply explicit updates; renaming is not silently enabled."""
        _identifier(entity_id)
        self._properties("entity", properties)
        if "entity_name" in properties and not allow_rename:
            raise InvalidArgument("Renaming requires allow_rename=True.")
        async with self._operation("update_entity", mutation=True):
            result = _object(
                await self._invoke(
                    "aedit_entity", entity_id, properties, allow_rename=allow_rename
                )
            )
            return MutationResult(
                operation="update_entity",
                targets=(entity_id,),
                outcome="completed",
                details=result,
            )

    async def delete_entity(self, entity_id: str) -> MutationResult:
        """Delegate native entity deletion without own cleanup algorithms."""
        _identifier(entity_id)
        async with self._operation("delete_entity", mutation=True):
            return self._deletion(
                "delete_entity",
                (entity_id,),
                await self._invoke("adelete_by_entity", entity_id),
            )

    async def create_relation(self, relation: RelationRecord) -> MutationResult:
        """Create a native endpoint-pair relation with supported properties."""
        if relation.relation_id is not None or relation.relation_type is not None:
            raise UnsupportedCapability(
                "Native relations use endpoints and keywords, not independent IDs."
            )
        self._properties("relation", relation.properties)
        description = relation.properties.get("description")
        if not isinstance(description, str) or not description.strip():
            raise InvalidArgument("Relation creation requires a nonempty description.")
        async with self._operation("create_relation", mutation=True):
            result = _object(
                await self._invoke(
                    "acreate_relation",
                    relation.source,
                    relation.target,
                    relation.properties,
                )
            )
            return MutationResult(
                operation="create_relation",
                targets=(relation.source, relation.target),
                outcome="completed",
                details=result,
            )

    async def update_relation(
        self, source: str, target: str, properties: JSONObject
    ) -> MutationResult:
        """Delegate relation updates with no ignored properties."""
        _identifier(source)
        _identifier(target)
        self._properties("relation", properties)
        async with self._operation("update_relation", mutation=True):
            result = _object(
                await self._invoke("aedit_relation", source, target, properties)
            )
            return MutationResult(
                operation="update_relation",
                targets=(source, target),
                outcome="completed",
                details=result,
            )

    async def delete_relation(self, source: str, target: str) -> MutationResult:
        """Delegate native relation cleanup and report its real outcome."""
        _identifier(source)
        _identifier(target)
        async with self._operation("delete_relation", mutation=True):
            return self._deletion(
                "delete_relation",
                (source, target),
                await self._invoke("adelete_by_relation", source, target),
            )

    async def merge_entities(
        self,
        sources: list[str],
        target: str,
        policy: dict[str, str] | None = None,
        *,
        target_properties: JSONObject | None = None,
    ) -> MutationResult:
        """Delegate consolidation with validated overrides, before any mutation.

        Target properties override merged values. The target argument alone
        defines identity; entity_name is not a native merge override property.
        """
        _identifier(target)
        if not sources:
            raise InvalidArgument("Merge sources cannot be empty.")
        for identity in sources:
            _identifier(identity)
        if policy and any(
            strategy not in MERGE_STRATEGIES for strategy in policy.values()
        ):
            raise UnsupportedCapability("Unknown native merge strategy.")
        if target_properties is not None:
            self._properties("entity", target_properties)
            if "entity_name" in target_properties:
                raise InvalidArgument("Merge identity must be supplied as target.")
        async with self._operation("merge_entities", mutation=True):
            result = _object(
                await self._invoke(
                    "amerge_entities",
                    sources,
                    target,
                    merge_strategy=policy,
                    target_entity_data=target_properties,
                )
            )
            return MutationResult(
                operation="merge_entities",
                targets=(*sources, target),
                outcome="completed",
                details=result,
            )

    async def clear_cache(self) -> MutationResult:
        """Delegate coordinated corpus LLM-cache clearing, not index rebuild."""
        async with self._operation("clear_cache", mutation=True):
            workspace = self.config.workspace
            status = await get_namespace_data("pipeline_status", workspace=workspace)
            lock = get_namespace_lock("pipeline_status", workspace=workspace)
            token = uuid4().hex
            # The pinned cache API requires a pipeline reservation on every backend.
            try:
                reservation = await acquire_reservation(
                    status,
                    lock,
                    owner_key="busy_owner",
                    owner=token,
                    owner_kind="admin",
                    flags={"busy": True},
                    reject_when=(
                        ("busy", "Pipeline is busy."),
                        ("scanning", "Pipeline is scanning."),
                    ),
                )
                if not reservation.acquired:
                    raise Conflict(
                        "Cache clearing conflicts with native pipeline work."
                    )
                await self._invoke("aclear_cache")
            finally:
                await release_owned_reservation(
                    workspace,
                    owner_key="busy_owner",
                    token=token,
                    action=_release_admin_busy,
                )
            return MutationResult(operation="clear_cache", outcome="completed")

    async def export_data(self, request: ExportRequest) -> MutationResult:
        """Delegate native export; never overwrite an existing output file."""
        if request.format not in {"csv", "excel", "md", "txt"}:
            raise UnsupportedCapability("Unknown native export format.")
        if Path(request.destination).exists():
            raise Conflict("The export destination already exists.")
        async with self._operation("export_data", mutation=True):
            await self._invoke(
                "aexport_data",
                request.destination,
                file_format=request.format,
                include_vector_data=request.include_vectors,
            )
            return MutationResult(
                operation="export_data",
                targets=(request.destination,),
                outcome="completed",
            )
