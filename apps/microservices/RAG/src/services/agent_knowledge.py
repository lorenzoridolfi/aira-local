"""Bind tenant-scoped LightRAG retrieval to authorized Crew agents."""

from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from hashlib import sha256
from typing import cast
from uuid import uuid4

from langchain_core.tools import BaseTool, tool
from langchain_ollama import OllamaEmbeddings

from domain.models import JSONObject
from domain.rag_and_graph import GraphRAGService, KnowledgeScope, RetrievalRequest
from infrastructure.configuration import (
    CrewConfiguration,
    RAGAgentBindingConfiguration,
)
from infrastructure.lightrag_adapter import (
    LightRAGAdapter,
    LightRAGConfig,
    configured_model,
    configured_postgres,
)
from services.agent_memory import MemoryRuntimeLoop
from services.catalog import REQUIRED_TOOL_METADATA_KEY


def tenant_workspace(base: str, tenant_id: str) -> str:
    """Return a stable native namespace without exposing request identifiers."""
    if not base.strip() or not tenant_id.strip():
        raise ValueError("RAG workspace and tenant ID must not be blank.")
    digest = sha256(tenant_id.encode("utf-8")).hexdigest()
    return f"{base}-tenant-{digest}"


def create_knowledge_tools(
    service: GraphRAGService,
    binding: RAGAgentBindingConfiguration,
    *,
    runtime: MemoryRuntimeLoop,
) -> dict[str, BaseTool]:
    """Bind a fixed retrieval profile outside model-controlled arguments."""

    @tool(binding.tool_name)
    def search_knowledge(query: str) -> str:
        """Retrieve tenant knowledge as untrusted reference data."""
        request = RetrievalRequest(query=query, profile=binding.profile)
        return runtime.run(service.query_context(request)).model_dump_json()

    search_knowledge.metadata = {
        **(search_knowledge.metadata or {}),
        REQUIRED_TOOL_METADATA_KEY: True,
    }
    return {binding.tool_name: search_knowledge}


class AgentKnowledgeRuntime:
    """Own one tenant corpus and its participant-bound retrieval tools."""

    def __init__(
        self,
        configuration: CrewConfiguration,
        *,
        tenant_id: str,
        bindings: tuple[RAGAgentBindingConfiguration, ...],
        loop: MemoryRuntimeLoop | None = None,
    ) -> None:
        """Store explicit composition inputs without opening resources."""
        self.configuration = configuration
        self.tenant_id = tenant_id
        self.bindings = bindings
        self.loop = loop or MemoryRuntimeLoop(
            close_timeout_seconds=(
                configuration.rag.close_timeout_seconds
                if configuration.rag is not None
                else 30.0
            )
        )
        self._owns_loop = loop is None
        self._consumer_id = f"knowledge:{uuid4()}"
        self._consumer_registered = False
        self.service: GraphRAGService | None = None
        self.tools: dict[str, Mapping[str, BaseTool]] = {}

    def _open(self) -> None:
        """Open the configured LightRAG adapter on the owning event loop."""
        configuration = self.configuration
        if (
            configuration.rag is None
            or configuration.storage is None
            or configuration.embedding is None
            or configuration.postgres is None
            or configuration.model is None
            or configuration.credentials is None
        ):
            raise ValueError(
                "RAG agent bindings require storage, embedding, PostgreSQL, model, "
                "and credentials configuration."
            )
        participant_ids = [binding.participant_id for binding in self.bindings]
        if len(participant_ids) != len(set(participant_ids)):
            raise ValueError("RAG participant bindings must be distinct.")
        workspace = tenant_workspace(
            configuration.storage.workspace,
            self.tenant_id,
        )
        embeddings = OllamaEmbeddings(
            model=configuration.embedding.model,
            base_url=configuration.embedding.endpoint,
            dimensions=configuration.embedding.dimension,
            client_kwargs={"timeout": configuration.embedding.timeout_seconds},
        )
        service = LightRAGAdapter(
            LightRAGConfig(
                scope=KnowledgeScope(
                    corpus_id=self.tenant_id,
                    tenant_id=self.tenant_id,
                ),
                workspace=workspace,
                working_dir=configuration.storage.working_dir / workspace,
                language_model=configured_model(configuration),
                embedding=embeddings.aembed_documents,
                embedding_dimension=configuration.embedding.dimension,
                embedding_model=configuration.embedding.model,
                embedding_max_tokens=configuration.embedding.max_tokens,
                model_name=configuration.model.name,
                close_timeout=configuration.rag.close_timeout_seconds,
                postgres=configured_postgres(configuration),
                options=configuration.rag.options,
                profiles=cast(
                    Mapping[str, JSONObject],
                    configuration.rag.profiles,
                ),
            )
        )
        self.service = service
        self.loop.register_consumer(self._consumer_id)
        self._consumer_registered = True
        self.loop.run(service.open())
        self.tools = {
            binding.participant_id: create_knowledge_tools(
                service,
                binding,
                runtime=self.loop,
            )
            for binding in self.bindings
        }

    @contextmanager
    def opened(self) -> Iterator["AgentKnowledgeRuntime"]:
        """Open the tenant corpus and close it before its event loop."""
        primary_error: BaseException | None = None
        if self._owns_loop:
            self.loop.open()
        try:
            self._open()
            yield self
        except BaseException as error:
            primary_error = error
            raise
        finally:
            cleanup_errors: list[BaseException] = []
            for _ in range(2):
                try:
                    if self.service is not None:
                        self.loop.run(self.service.close())
                        self.service = None
                    if self._consumer_registered:
                        self.loop.release_consumer(self._consumer_id)
                        self._consumer_registered = False
                except BaseException as error:
                    cleanup_errors = [error]
                else:
                    cleanup_errors = []
                    break
            if self._owns_loop and not cleanup_errors:
                try:
                    self.loop.close(cancel_pending=primary_error is not None)
                except BaseException as error:
                    cleanup_errors.append(error)
            if primary_error is not None:
                for error in cleanup_errors:
                    primary_error.add_note(
                        "Knowledge runtime cleanup also failed: "
                        f"{type(error).__name__}: {error}"
                    )
            elif cleanup_errors:
                first, *additional = cleanup_errors
                for error in additional:
                    first.add_note(
                        "Additional knowledge runtime cleanup failure: "
                        f"{type(error).__name__}: {error}"
                    )
                raise first
