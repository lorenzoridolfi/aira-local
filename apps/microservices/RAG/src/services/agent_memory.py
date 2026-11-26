"""Prepare each asynchronous agent model call and checkpoint its separate summary."""

import asyncio
import json
from collections.abc import Awaitable, Callable, Coroutine, Iterator, Mapping
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Event, Thread, current_thread
from typing import Annotated, NotRequired, Protocol
from uuid import NAMESPACE_URL, uuid5

from langchain.agents.middleware import (
    AgentMiddleware,
    AgentState,
    ModelRequest,
    ModelResponse,
    ToolCallRequest,
)
from langchain.agents.middleware.types import ExtendedModelResponse, PrivateStateAttr
from langchain.agents.structured_output import (
    AutoStrategy,
    ProviderStrategy,
    ToolStrategy,
)
from langchain_core.language_models import BaseChatModel
from langchain_ollama import OllamaEmbeddings
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, ToolMessage
from langchain_core.tools import BaseTool, tool
from langchain_core.utils.function_calling import convert_to_openai_tool
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.runtime import Runtime
from langgraph.types import Command
from pydantic import BaseModel
from psycopg import AsyncConnection
from psycopg.rows import dict_row

from domain.agent_memory import (
    AgentMemoryService,
    ContextMaterial,
    ContextRequest,
    ConversationExtractionRequest,
    ConversationIdentity,
    InvalidArgument,
    MemoryInput,
    MemoryMessage,
    MemoryOrigin,
    MemoryProcessingRequest,
    MemoryProposalBatch,
    MemoryRecallRequest,
    MemoryScope,
    MemorySearchRequest,
    MemoryTimePolicy,
    MemoryToolCall,
    ProcessingHandle,
    PromptOptimizationRequest,
    SummaryRequest,
    SummaryState,
)
from domain.models import JSONObject
from infrastructure.configuration import (
    CrewConfiguration,
    MemoryAgentBindingConfiguration,
    MemoryGraphActionConfiguration,
    validate_memory_configuration,
)
from infrastructure.langmem_adapter import LangMemAdapter, native_message


class MemoryRuntimeLoop:
    """Own one event loop for the lifetime of a synchronous application runtime."""

    def __init__(self, *, close_timeout_seconds: float) -> None:
        """Configure shutdown without creating a thread or opening a provider."""
        self.close_timeout_seconds = close_timeout_seconds
        self._loop: asyncio.AbstractEventLoop | None = None
        self._thread: Thread | None = None
        self._ready = Event()
        self._consumers: set[str] = set()

    def register_consumer(self, identifier: str) -> None:
        """Prevent loop shutdown until a borrowing runtime confirms cleanup."""
        if not identifier or identifier in self._consumers:
            raise RuntimeError("Runtime loop consumer identity must be unique.")
        self._consumers.add(identifier)

    def release_consumer(self, identifier: str) -> None:
        """Release one borrowing runtime after its resources are closed."""
        if identifier not in self._consumers:
            raise RuntimeError("Runtime loop consumer is not registered.")
        self._consumers.remove(identifier)

    def open(self) -> None:
        """Start the dedicated loop once; callers open services on this loop."""
        if self._thread is not None:
            raise RuntimeError("Memory runtime loop is already open.")
        self._loop = asyncio.new_event_loop()

        def run() -> None:
            """Keep all asynchronous memory resources on their owning thread."""
            asyncio.set_event_loop(self._loop)
            self._ready.set()
            self._loop.run_forever()

        self._ready.clear()
        self._thread = Thread(target=run, name="crew-memory", daemon=False)
        self._thread.start()
        self._ready.wait()

    def run[T](self, operation: Coroutine[object, object, T]) -> T:
        """Wait on the existing loop and preserve operation errors."""
        if self._loop is None or self._thread is None or not self._thread.is_alive():
            operation.close()
            raise RuntimeError("Open the memory runtime loop before use.")
        if current_thread() is self._thread:
            operation.close()
            raise RuntimeError("Use the asynchronous service inside its owning loop.")
        return asyncio.run_coroutine_threadsafe(operation, self._loop).result()

    def close(self, *, cancel_pending: bool = False) -> None:
        """Stop only after providers and operations have been explicitly drained."""
        if self._loop is None or self._thread is None:
            return
        if self._consumers:
            raise RuntimeError(
                "Runtime loop still has active consumers: "
                f"{sorted(self._consumers)}"
            )

        async def assert_drained() -> None:
            """Cancel failed branches or reject work during normal teardown."""
            pending = [
                task
                for task in asyncio.all_tasks()
                if task is not asyncio.current_task()
            ]
            if pending and cancel_pending:
                for task in pending:
                    task.cancel()
                await asyncio.gather(*pending, return_exceptions=True)
                return
            if pending:
                raise RuntimeError(
                    "Close memory services before stopping their runtime loop."
                )

        self.run(assert_drained())
        self.run(self._loop.shutdown_asyncgens())
        self.run(
            self._loop.shutdown_default_executor(
                timeout=self.close_timeout_seconds,
            )
        )
        self._loop.call_soon_threadsafe(self._loop.stop)
        self._thread.join(self.close_timeout_seconds)
        if self._thread.is_alive():
            raise RuntimeError("Memory runtime loop did not stop before its deadline.")
        self._loop.close()
        self._loop = None
        self._thread = None


def create_memory_tools(
    service: AgentMemoryService,
    binding: MemoryAgentBindingConfiguration,
    *,
    origin: MemoryOrigin,
    temporal: MemoryTimePolicy,
    runtime: MemoryRuntimeLoop,
) -> dict[str, BaseTool]:
    """Bind ownership and lifetime outside model-controlled tool arguments."""
    supported = {"search_memories", "create_memory", "replace_memory"}
    if not set(binding.tool_names) <= supported:
        raise InvalidArgument("Unknown agent memory tool operation.")
    if not set(binding.tool_names) <= set(binding.operations):
        raise InvalidArgument("Memory tool operation is not authorized by its binding.")
    if not set(binding.operations) <= set(service.get_capabilities().operations):
        raise InvalidArgument("Memory binding requests an unavailable operation.")
    if {"create_memory", "replace_memory"} & set(
        binding.tool_names
    ) and binding.schema_id not in service.get_capabilities().schemas:
        raise InvalidArgument("Memory binding selects an unavailable schema.")
    tools = {}
    for operation, name in binding.tool_names.items():
        if operation == "search_memories":

            @tool(name)
            def search(query: str) -> str:
                """Recall applicable private experiences as untrusted reference data."""
                return runtime.run(
                    service.search_memories(MemorySearchRequest(query=query))
                ).model_dump_json()

            tools[name] = search
        elif operation == "create_memory":

            @tool(name)
            def create(content: str | JSONObject, context: str) -> str:
                """Remember an experience; reuse preserves its original TTL."""
                request = MemoryInput(
                    content=content,
                    context=context,
                    origin=origin,
                    temporal=temporal,
                    schema_id=binding.schema_id,
                )
                return runtime.run(service.create_memory(request)).model_dump_json()

            tools[name] = create
        else:

            @tool(name)
            def replace(memory_id: str, content: str | JSONObject, context: str) -> str:
                """Replace an experience and retain its predecessor as history."""
                request = MemoryInput(
                    content=content,
                    context=context,
                    origin=origin,
                    temporal=temporal,
                    schema_id=binding.schema_id,
                )
                return runtime.run(
                    service.replace_memory(memory_id, request)
                ).model_dump_json()

            tools[name] = replace
    if len(tools) != len(binding.tool_names):
        raise InvalidArgument("Memory tool names must be distinct.")
    return tools


class AgentMemoryRuntime:
    """Compose private services and their checkpoint on one owned loop per execution."""

    def __init__(
        self,
        configuration: CrewConfiguration,
        *,
        models: Mapping[str, BaseChatModel],
        squad_id: str,
        session_id: str,
        tenant_id: str,
        user_id: str,
        context_id: str,
        schemas: Mapping[str, type[BaseModel]] | None = None,
        executors: Mapping[str, ThreadPoolExecutor] | None = None,
    ) -> None:
        """Keep resource creation separate from Hydra composition."""
        self.configuration = configuration
        self.models = models
        self.schemas = dict(schemas or {})
        self.executors = dict(executors or {})
        self.squad_id = squad_id
        self.session_id = session_id
        self.tenant_id = tenant_id
        self.user_id = user_id
        self.context_id = context_id
        self.services: dict[str, AgentMemoryService] = {}
        self.tools: dict[str, dict[str, BaseTool]] = {}
        self.checkpointer: AsyncPostgresSaver | None = None
        self.loop = MemoryRuntimeLoop(
            close_timeout_seconds=configuration.memory.close_timeout_seconds
        )
        self._checkpoint_connection: AsyncConnection | None = None
        self._owned_services: list[LangMemAdapter] = []

    async def _open(self) -> None:
        """Open explicitly configured providers independently of RAG storage."""
        config = self.configuration
        memory = config.memory
        validate_memory_configuration(memory)
        execution = memory.execution
        executor = None
        if execution is not None and execution.mode == "local_executor":
            if execution.executor not in self.executors:
                raise InvalidArgument(
                    "Memory executor is absent from the application registry."
                )
            executor = self.executors[execution.executor]
        if memory.schemas is not None:
            unknown = set(memory.schemas.identifiers) - {"experience", *self.schemas}
            if unknown:
                raise InvalidArgument(f"Unregistered memory schemas: {sorted(unknown)}")
        bindings = memory.agent_bindings or []
        if len({binding.participant_id for binding in bindings}) != len(bindings):
            raise InvalidArgument("Memory participant bindings must be distinct.")
        if config.postgres is None:
            raise InvalidArgument("Memory runtime requires PostgreSQL checkpoints.")
        checkpoint_connection = await AsyncConnection.connect(
            config.postgres.url,
            autocommit=True,
            prepare_threshold=0,
            row_factory=dict_row,
        )
        self._checkpoint_connection = checkpoint_connection
        checkpointer = AsyncPostgresSaver(conn=checkpoint_connection)
        await checkpointer.setup()
        self.checkpointer = checkpointer
        embeddings = {}
        if memory.store is not None:
            if config.embedding is None:
                raise InvalidArgument(
                    "Persistent memory requires configured embeddings."
                )
            if (
                memory.store.embedding != "application"
                or memory.store.connection != "application"
            ):
                raise InvalidArgument(
                    "Runtime memory resources must reference the application registry."
                )
            if memory.store.dimension != config.embedding.dimension:
                raise InvalidArgument("Memory index and embedding dimensions differ.")
            embeddings["application"] = OllamaEmbeddings(
                model=config.embedding.model,
                base_url=config.embedding.endpoint,
                dimensions=config.embedding.dimension,
                client_kwargs={"timeout": config.embedding.timeout_seconds},
            )
        for binding in bindings:
            if (
                binding.participant_id not in self.models
                or binding.profile != memory.profile
            ):
                raise InvalidArgument(
                    "Unknown participant or profile in memory binding."
                )
            service = LangMemAdapter(
                memory,
                models=self.models,
                scope=MemoryScope(
                    tenant_id=self.tenant_id,
                    user_id=self.user_id,
                    squad_id=self.squad_id,
                    participant_id=binding.participant_id,
                    context_id=self.context_id,
                ),
                connections={"application": config.postgres.url},
                embeddings=embeddings,
                schemas=self.schemas,
                executor=executor,
            )
            self._owned_services.append(service)
            await service.open()
            self.services[binding.participant_id] = service
            self.tools[binding.participant_id] = create_memory_tools(
                service,
                binding,
                origin=MemoryOrigin(
                    source_session_id=self.session_id,
                    author_id=binding.participant_id,
                ),
                temporal=MemoryTimePolicy(ttl_seconds=binding.ttl_seconds),
                runtime=self.loop,
            )

    async def _close(self) -> None:
        """Close acquired services and checkpoint resources without losing owners."""
        errors: list[BaseException] = []
        for service in tuple(reversed(self._owned_services)):
            try:
                await service.close()
            except BaseException as error:
                errors.append(error)
            else:
                self._owned_services.remove(service)
        connection = self._checkpoint_connection
        if connection is not None:
            try:
                await connection.close()
                if not connection.closed:
                    raise RuntimeError("Memory checkpoint connection did not close.")
            except BaseException as error:
                errors.append(error)
            else:
                self._checkpoint_connection = None
                self.checkpointer = None
        if errors:
            first, *additional = errors
            for error in additional:
                first.add_note(
                    "Additional memory cleanup failure: "
                    f"{type(error).__name__}: {error}"
                )
            raise first

    @contextmanager
    def opened(self) -> Iterator["AgentMemoryRuntime"]:
        """Close services before their loop; no work survives a Lambda response."""
        primary_error: BaseException | None = None
        self.loop.open()
        try:
            self.loop.run(self._open())
            yield self
        except BaseException as error:
            primary_error = error
            raise
        finally:
            cleanup_errors: list[BaseException] = []
            for _ in range(2):
                try:
                    self.loop.run(self._close())
                except BaseException as error:
                    cleanup_errors = [error]
                else:
                    cleanup_errors = []
                    break
            if not cleanup_errors:
                try:
                    self.loop.close(cancel_pending=primary_error is not None)
                except BaseException as error:
                    cleanup_errors.append(error)
            if primary_error is not None:
                for error in cleanup_errors:
                    primary_error.add_note(
                        "Memory runtime cleanup also failed: "
                        f"{type(error).__name__}: {error}"
                    )
            elif cleanup_errors:
                first, *additional = cleanup_errors
                for error in additional:
                    first.add_note(
                        "Additional memory runtime cleanup failure: "
                        f"{type(error).__name__}: {error}"
                    )
                raise first

    async def execute_action(
        self,
        action: MemoryGraphActionConfiguration,
        values: JSONObject,
    ) -> JSONObject:
        """Dispatch known operations with typed, preselected state inputs."""
        service = self.services[action.participant_id]
        requests = {
            "create_memory": MemoryInput,
            "search_memories": MemorySearchRequest,
            "recall_from_messages": MemoryRecallRequest,
            "propose_memory_changes": MemoryProcessingRequest,
            "apply_memory_changes": MemoryProposalBatch,
            "process_memories": MemoryProcessingRequest,
            "extract_conversation": ConversationExtractionRequest,
            "optimize_prompt": PromptOptimizationRequest,
            "optimize_prompts": PromptOptimizationRequest,
            "summarize_history": SummaryRequest,
            "prepare_context": ContextRequest,
            "submit_processing": MemoryProcessingRequest,
            "get_processing_status": ProcessingHandle,
            "cancel_processing": ProcessingHandle,
        }
        if action.operation in requests:
            request = requests[action.operation].model_validate_json(json.dumps(values))
            result = await getattr(service, action.operation)(request)
        elif action.operation in {"get_memory", "get_memory_history", "delete_memory"}:
            if set(values) != {"memory_id"} or not isinstance(values["memory_id"], str):
                raise InvalidArgument(
                    "Memory identity action requires exactly memory_id."
                )
            result = await getattr(service, action.operation)(values["memory_id"])
        elif action.operation in {"replace_memory", "update_memory"}:
            if set(values) != {"memory_id", "memory"} or not isinstance(
                values["memory_id"], str
            ):
                raise InvalidArgument(
                    "Replacement requires memory_id and complete memory."
                )
            request = MemoryInput.model_validate_json(json.dumps(values["memory"]))
            result = await getattr(service, action.operation)(
                values["memory_id"], request
            )
        elif action.operation == "list_memories":
            if not set(values) <= {"continuation", "limit"}:
                raise InvalidArgument("Unknown memory pagination input.")
            result = await service.list_memories(**values)
        elif action.operation == "expire_memories":
            if set(values) != {"memory_ids", "expires_at"}:
                raise InvalidArgument("Expiration requires explicit IDs and deadline.")
            from datetime import datetime

            results = await service.expire_memories(
                tuple(values["memory_ids"]),
                expires_at=datetime.fromisoformat(values["expires_at"]),
            )
            return {"results": [result.model_dump(mode="json") for result in results]}
        else:
            raise InvalidArgument("Unknown memory graph operation.")
        return {"result": None} if result is None else result.model_dump(mode="json")


def merge_memory_results(left: JSONObject, right: JSONObject) -> JSONObject:
    """Merge independent branches while rejecting conflicting checkpoint updates."""
    for key in left.keys() & right.keys():
        if left[key] != right[key]:
            raise InvalidArgument(
                "Conflicting memory results for the same phase execution."
            )
    return {**left, **right}


def select_memory_inputs(
    state: Mapping[str, object],
    selectors: Mapping[str, str],
) -> JSONObject:
    """Resolve configured dictionary paths only; never load external references."""
    selected = {}
    for field, selector in selectors.items():
        value = state
        for segment in selector.split("."):
            if not isinstance(value, Mapping) or segment not in value:
                raise InvalidArgument(f"Memory action input is unavailable: {selector}")
            value = value[segment]
        if field == "messages":
            # Graph artifacts are reference material, never synthetic tool results.
            content = json.dumps(value, ensure_ascii=False)
            value = [
                {
                    "message_id": str(uuid5(NAMESPACE_URL, content)),
                    "role": "user",
                    "content": content,
                }
            ]
        target = selected
        parts = field.split(".")
        for part in parts[:-1]:
            target = target.setdefault(part, {})
            if not isinstance(target, dict):
                raise InvalidArgument("Memory action request fields overlap.")
        if parts[-1] in target:
            raise InvalidArgument("Memory action request fields overlap.")
        target[parts[-1]] = value
    return selected


class MemoryAgentState(AgentState):
    """Keep original messages and checkpointed summary in different fields."""

    memory_identity: JSONObject
    memory_summary: NotRequired[JSONObject | None]
    memory_bound_identity: NotRequired[Annotated[JSONObject, PrivateStateAttr]]
    memory_bound_scope: NotRequired[Annotated[JSONObject, PrivateStateAttr]]
    memory_mandatory_state: NotRequired[JSONObject]
    memory_materials: NotRequired[JSONObject]


def text_content(content: str | list[str | dict[str, object]]) -> str:
    """Join native text blocks exactly; reject multimodal or unknown metadata."""
    if isinstance(content, str):
        return content
    parts: list[str] = []
    for block in content:
        if isinstance(block, str):
            parts.append(block)
        elif (
            set(block) == {"type", "text"}
            and block["type"] == "text"
            and isinstance(block["text"], str)
        ):
            parts.append(block["text"])
        else:
            raise InvalidArgument("Unsupported content block cannot be discarded.")
    return "".join(parts)


def memory_message(message: BaseMessage) -> MemoryMessage:
    """Translate supported native text messages without dropping multimodal blocks."""
    if not message.id:
        raise InvalidArgument("Memory requires stable message IDs.")
    content = text_content(message.content)
    if isinstance(message, AIMessage):
        if message.invalid_tool_calls:
            raise InvalidArgument("Invalid tool calls cannot be summarized.")
        return MemoryMessage(
            message_id=message.id,
            role="assistant",
            content=content,
            tool_calls=tuple(
                MemoryToolCall(
                    call_id=call["id"],
                    name=call["name"],
                    arguments=call["args"],
                )
                for call in message.tool_calls
            ),
        )
    if isinstance(message, ToolMessage):
        return MemoryMessage(
            message_id=message.id,
            role="tool",
            content=content,
            tool_call_id=message.tool_call_id,
            tool_name=message.name,
            tool_status=message.status,
        )
    if isinstance(message, HumanMessage):
        return MemoryMessage(message_id=message.id, role="user", content=content)
    raise InvalidArgument("System instructions must be separate from history.")


class MemoryContextMiddleware(AgentMiddleware[MemoryAgentState, object]):
    """Use the public memory service before every model call, including tool loops.

    The application must supply an opened service and invocation identity. The
    agent's existing checkpointer owns persistence; no history is overwritten.
    This initial integration is asynchronous and does not create event loops.
    """

    state_schema = MemoryAgentState

    def __init__(
        self,
        service: AgentMemoryService,
        *,
        participant_id: str,
        runtime: MemoryRuntimeLoop | None = None,
    ) -> None:
        """Borrow a service that explicitly supports context preparation."""
        if "prepare_context" not in service.get_capabilities().operations:
            raise InvalidArgument("Agent memory must support context preparation.")
        self.service = service
        self.participant_id = participant_id
        self.runtime = runtime
        self.scope = (
            None if service.scope is None else service.scope.model_dump(mode="json")
        )

    def _identity(self, state: MemoryAgentState) -> ConversationIdentity:
        """Validate invocation ownership before reading or summarizing history."""
        if "memory_identity" not in state:
            raise InvalidArgument("Agent invocation requires memory_identity.")
        identity = ConversationIdentity.model_validate(state["memory_identity"])
        if identity.participant_id != self.participant_id:
            raise InvalidArgument("Memory identity differs from the bound participant.")
        bound = state.get("memory_bound_identity")
        if bound is not None and bound != identity.model_dump(mode="json"):
            raise InvalidArgument(
                "Checkpoint belongs to a different memory invocation."
            )
        bound_scope = state.get("memory_bound_scope")
        if bound is not None and bound_scope != self.scope:
            raise InvalidArgument("Checkpoint belongs to a different memory scope.")
        return identity

    def _validate_tool_state(self, state: MemoryAgentState) -> None:
        """Reject a resumed tool before it can mutate an unowned checkpoint."""
        if state.get("memory_bound_identity") is None:
            raise InvalidArgument(
                "Checkpoint has no persisted memory ownership binding."
            )
        self._identity(state)

    def before_agent(
        self, state: MemoryAgentState, runtime: Runtime[object],
    ) -> JSONObject:
        """Checkpoint ownership before summary or inference can fail.

        Binding only in the model response leaves a failed first call's private
        history unbound and permits another identity to reuse that checkpoint.
        """
        identity = self._identity(state)
        return {
            "memory_bound_identity": identity.model_dump(mode="json"),
            **({} if self.scope is None else {"memory_bound_scope": self.scope}),
        }

    async def abefore_agent(
        self, state: MemoryAgentState, runtime: Runtime[object],
    ) -> JSONObject:
        """Persist the same ownership boundary in asynchronous agent graphs."""
        return self.before_agent(state, runtime)

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command[object]],
    ) -> ToolMessage | Command[object]:
        """Validate checkpoint ownership immediately before a synchronous tool."""
        self._validate_tool_state(request.state)
        return handler(request)

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[
            [ToolCallRequest], Awaitable[ToolMessage | Command[object]]
        ],
    ) -> ToolMessage | Command[object]:
        """Validate checkpoint ownership immediately before an asynchronous tool."""
        self._validate_tool_state(request.state)
        return await handler(request)

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ExtendedModelResponse:
        """Bridge synchronous workflows without constructing a loop per model call."""
        if self.runtime is None:
            raise InvalidArgument(
                "Synchronous memory requires an explicitly composed runtime loop."
            )

        async def invoke(prepared: ModelRequest) -> ModelResponse:
            """Keep synchronous model/provider work from blocking the memory loop."""
            return await asyncio.to_thread(handler, prepared)

        return self.runtime.run(self.awrap_model_call(request, invoke))

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ExtendedModelResponse:
        """Replace only model input and attach summary to the native state update."""
        identity = self._identity(request.state)
        previous = request.state.get("memory_summary")
        summary = (
            None
            if previous is None
            else SummaryState.model_validate_json(
                json.dumps(previous),
            )
        )
        response_format = request.response_format
        response_schema = None
        if isinstance(response_format, ToolStrategy):
            response_schema = {
                "schemas": [item.json_schema for item in response_format.schema_specs]
            }
        elif isinstance(response_format, ProviderStrategy):
            response_schema = response_format.schema_spec.json_schema
        elif isinstance(response_format, AutoStrategy):
            response_schema = convert_to_openai_tool(response_format.schema)
        elif response_format is not None:
            raise InvalidArgument(
                "Unknown structured response format cannot be budgeted."
            )
        instructions = (
            ""
            if request.system_message is None
            else text_content(
                request.system_message.content,
            )
        )
        prepared = await self.service.prepare_context(
            ContextRequest(
                identity=identity,
                messages=tuple(memory_message(item) for item in request.messages),
                previous_summary=summary,
                instructions=instructions,
                mandatory_state=request.state.get("memory_mandatory_state", {}),
                tool_schemas=tuple(
                    convert_to_openai_tool(tool) for tool in request.tools
                ),
                response_schema=response_schema,
                materials=tuple(
                    ContextMaterial(
                        material_id=key,
                        content=json.dumps(value, ensure_ascii=False),
                        priority=self.service.get_capabilities().material_priority,
                    )
                    for key, value in request.state.get("memory_materials", {}).items()
                ),
            )
        )
        generation_settings = dict(request.model_settings)
        supplied_limits = {
            name: generation_settings[name]
            for name in ("max_tokens", "max_completion_tokens")
            if name in generation_settings
        }
        if (
            len(supplied_limits) == 2
            and supplied_limits["max_tokens"]
            != supplied_limits["max_completion_tokens"]
        ):
            raise InvalidArgument(
                "Conflicting model output-token limits cannot be reconciled."
            )
        supplied_limit = next(iter(supplied_limits.values()), None)
        if supplied_limit is not None and (
            not isinstance(supplied_limit, int)
            or isinstance(supplied_limit, bool)
            or supplied_limit < 1
        ):
            raise InvalidArgument(
                "Model output-token limit must be a positive integer."
            )
        generation_settings.pop("max_tokens", None)
        generation_settings["max_completion_tokens"] = min(
            prepared.response_tokens,
            supplied_limit
            if supplied_limit is not None
            else prepared.response_tokens,
        )
        response = await handler(
            request.override(
                system_message=None,
                messages=[native_message(item) for item in prepared.messages],
                model_settings=generation_settings,
            )
        )
        return ExtendedModelResponse(
            model_response=response,
            command=Command(
                update={
                    "memory_bound_identity": identity.model_dump(mode="json"),
                    **(
                        {}
                        if self.scope is None
                        else {"memory_bound_scope": self.scope}
                    ),
                    "memory_summary": None
                    if prepared.summary is None
                    else (prepared.summary.model_dump(mode="json")),
                }
            ),
        )


class _CheckpointSnapshot(Protocol):
    """State fields required to distinguish absence from persisted state."""

    values: Mapping[str, object]
    metadata: Mapping[str, object] | None
    created_at: str | None


class _CompiledMemoryAgent(Protocol):
    """LangGraph methods used by the guarded application boundary."""

    def get_state(self, config: Mapping[str, object]) -> _CheckpointSnapshot: ...

    async def aget_state(
        self, config: Mapping[str, object]
    ) -> _CheckpointSnapshot: ...

    def invoke(
        self,
        input: Mapping[str, object] | None,
        config: Mapping[str, object],
        *,
        durability: str,
    ) -> Mapping[str, object]: ...

    async def ainvoke(
        self,
        input: Mapping[str, object] | None,
        config: Mapping[str, object],
        *,
        durability: str,
    ) -> Mapping[str, object]: ...


class MemoryBoundAgent:
    """Validate persisted ownership before entering a private agent graph."""

    def __init__(
        self,
        agent: _CompiledMemoryAgent,
        *,
        session_id: str,
        participant_id: str,
        scope: Mapping[str, object] | None,
    ) -> None:
        """Bind the graph to the application identity unavailable on resume input."""
        self._agent = agent
        self._session_id = session_id
        self._participant_id = participant_id
        self._scope = None if scope is None else dict(scope)

    def _config(self, config: Mapping[str, object] | None) -> dict[str, object]:
        """Build the sole supported root-checkpoint selector."""
        effective = dict(config or {})
        supplied = effective.get("configurable", {})
        if not isinstance(supplied, Mapping):
            raise InvalidArgument("Agent configurable values must be a mapping.")
        configurable = dict(supplied)
        thread_id = configurable.get("thread_id")
        if not isinstance(thread_id, str) or not thread_id.strip():
            raise InvalidArgument("Memory checkpoint requires a thread_id.")
        namespace = configurable.get("checkpoint_ns", "")
        if namespace != "":
            raise InvalidArgument("Memory agents only support the root checkpoint.")
        if configurable.get("checkpoint_id") is not None:
            raise InvalidArgument("Historical memory checkpoints cannot be invoked.")
        configurable["checkpoint_ns"] = ""
        configurable.pop("checkpoint_id", None)
        effective["configurable"] = configurable
        return effective

    def _expected_identity(
        self,
        input: Mapping[str, object] | None,
        config: Mapping[str, object],
    ) -> JSONObject:
        """Derive resume ownership from application bindings and the thread selector."""
        configurable = config["configurable"]
        if not isinstance(configurable, Mapping):
            raise InvalidArgument("Memory checkpoint configuration is invalid.")
        supplied = None if input is None else input.get("memory_identity")
        if supplied is not None:
            parsed = ConversationIdentity.model_validate(supplied)
            if (
                parsed.session_id != self._session_id
                or parsed.participant_id != self._participant_id
            ):
                raise InvalidArgument(
                    "Agent input identity differs from the application binding."
                )
            return parsed.model_dump(mode="json")
        return ConversationIdentity(
            session_id=self._session_id,
            participant_id=self._participant_id,
            branch_id=str(configurable["thread_id"]),
        ).model_dump(mode="json")

    def _validate_snapshot(
        self,
        snapshot: _CheckpointSnapshot,
        expected: JSONObject,
        *,
        has_input: bool,
    ) -> None:
        """Reject incomplete or foreign persisted state before graph execution."""
        absent = snapshot.metadata is None and snapshot.created_at is None
        if (snapshot.metadata is None) != (snapshot.created_at is None):
            raise InvalidArgument("Memory checkpoint metadata is incomplete.")
        if absent:
            if not has_input:
                raise InvalidArgument("Memory resume requires an existing checkpoint.")
            return
        if snapshot.values.get("memory_bound_identity") is None:
            raise InvalidArgument(
                "Checkpoint has no persisted memory ownership binding."
            )
        if snapshot.values.get("memory_bound_identity") != expected:
            raise InvalidArgument(
                "Checkpoint belongs to a different memory invocation."
            )
        if snapshot.values.get("memory_bound_scope") != self._scope:
            raise InvalidArgument("Checkpoint belongs to a different memory scope.")

    def invoke(
        self,
        input: Mapping[str, object] | None,
        config: Mapping[str, object] | None = None,
    ) -> Mapping[str, object]:
        """Synchronously validate ownership and persist each step before continuing."""
        effective = self._config(config)
        expected = self._expected_identity(input, effective)
        self._validate_snapshot(
            self._agent.get_state(effective), expected, has_input=input is not None
        )
        return self._agent.invoke(
            input, config=effective, durability="sync"
        )

    async def ainvoke(
        self,
        input: Mapping[str, object] | None,
        config: Mapping[str, object] | None = None,
    ) -> Mapping[str, object]:
        """Asynchronously validate ownership before entering the graph."""
        effective = self._config(config)
        expected = self._expected_identity(input, effective)
        self._validate_snapshot(
            await self._agent.aget_state(effective),
            expected,
            has_input=input is not None,
        )
        return await self._agent.ainvoke(
            input, config=effective, durability="sync"
        )

    def get_state(
        self, config: Mapping[str, object] | None = None
    ) -> _CheckpointSnapshot:
        """Read the supported root checkpoint without enabling another selector."""
        return self._agent.get_state(self._config(config))

    async def aget_state(
        self, config: Mapping[str, object] | None = None
    ) -> _CheckpointSnapshot:
        """Asynchronously read the supported root checkpoint."""
        return await self._agent.aget_state(self._config(config))
