"""Validate memory actions inside the real workflow with PostgreSQL and BGE-M3."""

import json
from collections.abc import Callable, Iterable
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
import psycopg
from psycopg import sql
from fakes import (
    InMemoryTraceSink,
    ModelRequestDump,
    ScriptedChatModel,
    ScriptedResponse,
    QueuedStep,
    ResponseQueue,
    structured_response,
)
from langchain_core.messages import AIMessage, ToolMessage
from langgraph.checkpoint.postgres import PostgresSaver
from scenarios import SPECIALIST_IDS, alternative_response, workflow_scripts
from service_support import database_url, service_configuration

from domain.agent_memory import BackendFailure, InvalidArgument
from domain.events import SessionRequest
from infrastructure.configuration import (
    CrewConfiguration,
    MemoryAgentBindingConfiguration,
    MemoryConfiguration,
    MemoryContextConfiguration,
    MemoryExperientialConfiguration,
    MemoryGraphActionConfiguration,
    MemorySearchConfiguration,
    MemoryStoreConfiguration,
    MemorySummaryConfiguration,
    load_configuration,
)
from infrastructure.postgres_repository import PostgresRepository
from infrastructure.tracing import Tracer
from services.agent_memory import AgentMemoryRuntime
from services.catalog import (
    create_agents,
    load_catalog,
    snapshot_catalog,
    snapshot_composition,
)
from services.execution import execute_session
from services.workflow import create_workflow, initial_state

PROJECT_ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.integration


def test_memory_runtime_rejects_duplicate_agent_tool_names() -> None:
    """Reject an ambiguous binding before exposing memory tools to an agent."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    binding = next(
        item
        for item in configuration.memory.agent_bindings or ()
        if item.participant_id == "problem_discovery"
    )
    invalid_binding = replace(
        binding,
        tool_names={
            "create_memory": "memory",
            "search_memories": "memory",
        },
    )
    configuration = replace(
        configuration,
        memory=replace(configuration.memory, agent_bindings=[invalid_binding]),
    )
    models = {
        "problem_discovery": ScriptedChatModel(
            messages=iter(()), disable_streaming=True
        )
    }
    with pytest.raises(InvalidArgument, match="tool names must be distinct"):
        with AgentMemoryRuntime(
            configuration,
            models=models,
            squad_id="technical-incident-triage",
            session_id=str(uuid4()),
            tenant_id=f"tenant-{uuid4()}",
            user_id=f"user-{uuid4()}",
            context_id=str(uuid4()),
        ).opened():
            pytest.fail("Invalid duplicate memory tools were exposed.")


def test_application_composition_exposes_experiential_memory_tools() -> None:
    """Create, reuse, recall and isolate memory through the real agent tool loop."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    bindings = tuple(configuration.memory.agent_bindings or ())
    participant = "problem_discovery"
    binding = next(item for item in bindings if item.participant_id == participant)
    tool_names = frozenset(binding.tool_names.values())
    catalog = load_catalog(
        "technical-incident-triage",
        root=PROJECT_ROOT,
        memory_tool_names=tool_names,
        agent_tool_names={
            binding.participant_id: frozenset(binding.tool_names.values())
            for binding in bindings
        },
    )
    memory_marker = f"agent-memory-{uuid4()}"
    context = f"Capacity evidence for {memory_marker}"
    context_id = str(uuid4())
    user_id = f"user-{uuid4()}"
    created_memory_id = ""
    successor_memory_id = ""

    def finish(call_id: str) -> AIMessage:
        """Return one valid business response after a memory tool exchange."""
        return structured_response(
            call_id=call_id,
            type="alternative",
            rationale="The memory operation completed.",
            alternative={
                "title": "Use persisted experience",
                "content": "Apply the recalled capacity evidence.",
                "benefits": [],
                "costs": [],
                "requirements": [],
            },
        )

    def tool_call(name: str, call_id: str, args: dict[str, object]) -> AIMessage:
        """Build one model-requested memory operation."""
        return AIMessage(
            content="",
            tool_calls=[
                {"name": name, "args": args, "id": call_id, "type": "tool_call"}
            ],
        )

    def tool_result(request: ModelRequestDump, call_id: str) -> dict[str, object]:
        """Decode the successful tool result correlated to one model call."""
        matches = [
            message
            for message in request["messages"]
            if message["type"] == "tool" and message["tool_call_id"] == call_id
        ]
        assert len(matches) == 1
        assert matches[0]["status"] == "success"
        return json.loads(str(matches[0]["content"]))

    def invoke(
        *,
        tenant_id: str,
        session_id: str,
        steps: list[ScriptedResponse],
        participant_id: str = participant,
        thread_id: str | None = None,
        branch_id: str | None = None,
        invocation_user_id: str = user_id,
        invocation_context_id: str = context_id,
        invocation_squad_id: str = catalog.squad.id,
    ) -> tuple[dict[str, object], ScriptedChatModel]:
        """Open one production memory runtime and invoke its bound real agent."""
        resolved_branch_id = branch_id or thread_id or str(uuid4())
        resolved_thread_id = thread_id or resolved_branch_id
        models = {
            identifier: ScriptedChatModel(
                messages=iter(steps if identifier == participant_id else ()),
                disable_streaming=True,
            )
            for identifier in catalog.participants
        }
        with AgentMemoryRuntime(
            configuration,
            models=models,
            squad_id=invocation_squad_id,
            session_id=session_id,
            tenant_id=tenant_id,
            user_id=invocation_user_id,
            context_id=invocation_context_id,
        ).opened() as memory:
            agents = create_agents(
                catalog,
                models,
                memory_services=memory.services,
                memory_checkpointer=memory.checkpointer,
                memory_runtime=memory.loop,
                memory_session_id=session_id,
                memory_tools=memory.tools,
            )
            result = memory.loop.run(
                agents[participant_id].ainvoke(
                    {
                        "messages": [{"role": "user", "content": "Use your memory."}],
                        "memory_identity": {
                            "session_id": session_id,
                            "participant_id": participant_id,
                            "branch_id": resolved_branch_id,
                        },
                        "memory_mandatory_state": {"stage": "alternatives"},
                    },
                    config={
                        "configurable": {"thread_id": resolved_thread_id},
                        "recursion_limit": 15,
                    },
                )
            )
        return result, models[participant_id]

    def capture_created(request: ModelRequestDump) -> AIMessage:
        """Require the first session to persist a new memory."""
        nonlocal created_memory_id
        payload = tool_result(request, "create-first-session")
        assert payload["effect"] == "created"
        created_memory_id = str(payload["memory_ids"][0])
        return finish("finish-first-session")

    tenant_id = f"tenant-{uuid4()}"
    first_result, first_model = invoke(
        tenant_id=tenant_id,
        session_id="session-a",
        steps=[
            tool_call(
                "create_memory",
                "create-first-session",
                {"content": memory_marker, "context": context},
            ),
            capture_created,
        ],
    )
    assert created_memory_id

    def search_after_reuse(request: ModelRequestDump) -> AIMessage:
        """Require cross-session deduplication before recalling the memory."""
        payload = tool_result(request, "create-second-session")
        assert payload["effect"] == "reused"
        assert payload["memory_ids"] == [created_memory_id]
        assert {
            item["source_session_id"]
            for item in payload["records"][0]["observed_origins"]
        } == {"session-a", "session-b"}
        return tool_call(
            "search_memory",
            "search-second-session",
            {"query": memory_marker},
        )

    def finish_recall(request: ModelRequestDump) -> AIMessage:
        """Require the second session to retrieve the first session's memory."""
        payload = tool_result(request, "search-second-session")
        assert [item["memory_id"] for item in payload["records"]] == [
            created_memory_id
        ]
        return tool_call(
            "replace_memory",
            "replace-second-session",
            {
                "memory_id": created_memory_id,
                "content": f"Updated {memory_marker}",
                "context": context,
            },
        )

    def finish_replacement(request: ModelRequestDump) -> AIMessage:
        """Require replacement through the same authorized agent boundary."""
        nonlocal successor_memory_id
        payload = tool_result(request, "replace-second-session")
        assert payload["effect"] == "replaced"
        assert payload["memory_ids"][0] == created_memory_id
        assert len(payload["memory_ids"]) == 2
        successor_memory_id = str(payload["memory_ids"][1])
        return tool_call(
            "search_memory",
            "search-after-replacement",
            {"query": memory_marker},
        )

    def finish_current_recall(request: ModelRequestDump) -> AIMessage:
        """Require tool search to expose only the replacement as current."""
        payload = tool_result(request, "search-after-replacement")
        assert [item["memory_id"] for item in payload["records"]] == [
            successor_memory_id
        ]
        assert payload["records"][0]["content"] == f"Updated {memory_marker}"
        return finish("finish-second-session")

    second_result, second_model = invoke(
        tenant_id=tenant_id,
        session_id="session-b",
        steps=[
            tool_call(
                "create_memory",
                "create-second-session",
                {"content": memory_marker, "context": context},
            ),
            search_after_reuse,
            finish_recall,
            finish_replacement,
            finish_current_recall,
        ],
    )

    def finish_isolated_search(request: ModelRequestDump) -> AIMessage:
        """Require the same query in another tenant to return no memory."""
        payload = tool_result(request, "search-other-tenant")
        assert payload["records"] == []
        return finish("finish-other-tenant")

    isolated_result, isolated_model = invoke(
        tenant_id=f"other-{tenant_id}",
        session_id="session-c",
        steps=[
            tool_call(
                "search_memory",
                "search-other-tenant",
                {"query": memory_marker},
            ),
            finish_isolated_search,
        ],
    )

    for result in (first_result, second_result, isolated_result):
        assert result["structured_response"].type == "alternative"
        assert any(isinstance(message, ToolMessage) for message in result["messages"])
    expected_tools = {"create_memory", "replace_memory", "search_memory"}
    for model in (first_model, second_model, isolated_model):
        assert expected_tools <= set(model.received_requests[0]["tools"])

    for configured_binding in bindings:
        if configured_binding.participant_id == participant:
            continue
        marker = f"binding-memory-{configured_binding.participant_id}-{uuid4()}"
        created_call_id = f"create-{configured_binding.participant_id}"
        search_call_id = f"search-{configured_binding.participant_id}"
        replace_call_id = f"replace-{configured_binding.participant_id}"

        def search_bound_memory(
            request: ModelRequestDump,
            *,
            create_id: str = created_call_id,
            search_id: str = search_call_id,
            value: str = marker,
        ) -> AIMessage:
            """Require the configured participant's create tool implementation."""
            payload = tool_result(request, create_id)
            assert payload["effect"] == "created"
            return tool_call("search_memory", search_id, {"query": value})

        def replace_bound_memory(
            request: ModelRequestDump,
            *,
            search_id: str = search_call_id,
            replace_id: str = replace_call_id,
            value: str = marker,
        ) -> AIMessage:
            """Require search and then exercise the bound replacement tool."""
            payload = tool_result(request, search_id)
            assert len(payload["records"]) == 1
            memory_id = payload["records"][0]["memory_id"]
            return tool_call(
                "replace_memory",
                replace_id,
                {
                    "memory_id": memory_id,
                    "content": f"Updated {value}",
                    "context": context,
                },
            )

        def finish_bound_memory(
            request: ModelRequestDump,
            *,
            replace_id: str = replace_call_id,
            participant_id: str = configured_binding.participant_id,
        ) -> AIMessage:
            """Require the configured participant's replacement to succeed."""
            assert tool_result(request, replace_id)["effect"] == "replaced"
            return finish(f"finish-{participant_id}")

        result, model = invoke(
            tenant_id=tenant_id,
            session_id=f"binding-{configured_binding.participant_id}",
            participant_id=configured_binding.participant_id,
            steps=[
                tool_call(
                    "create_memory",
                    created_call_id,
                    {"content": marker, "context": context},
                ),
                search_bound_memory,
                replace_bound_memory,
                finish_bound_memory,
            ],
        )
        assert result["structured_response"].type == "alternative"
        assert set(configured_binding.tool_names.values()) <= set(
            model.received_requests[0]["tools"]
        )

    checkpoint_thread = str(uuid4())
    checkpoint_branch = str(uuid4())
    invoke(
        tenant_id=tenant_id,
        session_id="checkpoint-session",
        thread_id=checkpoint_thread,
        branch_id=checkpoint_branch,
        steps=[finish("finish-checkpoint-owner")],
    )
    for changed_scope in (
        {"tenant_id": f"other-{tenant_id}"},
        {"invocation_user_id": f"other-{user_id}"},
        {"invocation_context_id": str(uuid4())},
        {"invocation_squad_id": f"other-{catalog.squad.id}"},
    ):
        with pytest.raises(InvalidArgument, match="different memory scope"):
            invoke(
                tenant_id=changed_scope.get("tenant_id", tenant_id),
                session_id="checkpoint-session",
                thread_id=checkpoint_thread,
                branch_id=checkpoint_branch,
                invocation_user_id=changed_scope.get("invocation_user_id", user_id),
                invocation_context_id=changed_scope.get(
                    "invocation_context_id", context_id
                ),
                invocation_squad_id=changed_scope.get(
                    "invocation_squad_id", catalog.squad.id
                ),
                steps=[],
            )


def test_two_complete_sessions_persist_recall_and_use_experience(
    record_property: Callable[[str, object], None],
) -> None:
    """Run execute_session twice without carrying private history between threads."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    memory_only_configuration = replace(configuration, rag=None)
    connection = database_url()
    repository = PostgresRepository(connection)
    tenant_id = f"tenant-{uuid4()}"
    user_id = f"workflow-memory-{uuid4()}"
    context_id = str(uuid4())
    fact = "Atlas processa no máximo 47 lotes de faturamento por dia."
    created_memory_id = ""

    def tool_call(name: str, call_id: str, arguments: dict[str, object]) -> AIMessage:
        """Request one authorized memory operation from the queued model."""
        return AIMessage(
            content="",
            tool_calls=[
                {
                    "name": name,
                    "args": arguments,
                    "id": call_id,
                    "type": "tool_call",
                }
            ],
        )

    def tool_payload(request: ModelRequestDump, call_id: str) -> dict[str, object]:
        """Read the correlated tool result received by the next model call."""
        result = next(
            message
            for message in request["messages"]
            if message["type"] == "tool" and message["tool_call_id"] == call_id
        )
        assert result["status"] == "success"
        return json.loads(str(result["content"]))

    def run_session(
        request: SessionRequest,
        scripts: dict[str, Iterable[ScriptedResponse]],
        session_configuration: CrewConfiguration = memory_only_configuration,
    ):
        """Execute and persist one complete application session."""
        models = {
            identifier: ScriptedChatModel(
                messages=iter(responses), disable_streaming=True
            )
            for identifier, responses in scripts.items()
        }
        repository.claim_request(
            request_id=request.request_id,
            session_id=request.session_id,
            payload_hash=request.request_id.replace("-", "")[:32].ljust(64, "0"),
            owner_id=request.request_id,
            lease_seconds=900,
        )
        captured = {}
        with repository.execution_scope(
            request.request_id, request.session_id, request.request_id
        ):
            with PostgresSaver.from_conn_string(connection) as saver:
                saver.setup()
                execute_session(
                    request,
                    repository=repository,
                    checkpointer=saver,
                    tracer=Tracer(
                        trace_id=str(uuid4()),
                        session_id=request.session_id,
                        thread_id=request.thread_id,
                        sink=InMemoryTraceSink(),
                    ),
                    model_factory=lambda participant: models[participant.id],
                    root=PROJECT_ROOT,
                    configuration=session_configuration,
                    result_callback=captured.update,
                )
        return captured, models

    try:
        first_request = SessionRequest(
            request_id=str(uuid4()),
            session_id=str(uuid4()),
            thread_id=str(uuid4()),
            tenant_id=tenant_id,
            user_id=user_id,
            context_id=context_id,
            squad_id="technical-incident-triage",
            challenge="Registrar a experiência operacional do Atlas.",
            information=(fact,),
            constraints=("Preservar valor, unidade e período.",),
            step_limit=25,
        )
        first_scripts = workflow_scripts(first_request.session_id)

        def capture_create(request: ModelRequestDump) -> AIMessage:
            """Require durable creation before the first alternative."""
            nonlocal created_memory_id
            payload = tool_payload(request, "complete-session-create")
            assert payload["effect"] == "created"
            created_memory_id = str(payload["memory_ids"][0])
            return alternative_response("problem_discovery")

        first_scripts["problem_discovery"] = [
            tool_call(
                "create_memory",
                "complete-session-create",
                {"content": fact, "context": "Capacidade diária do Atlas"},
            ),
            capture_create,
            *first_scripts["problem_discovery"][1:],
        ]
        first_state, _ = run_session(first_request, first_scripts)
        assert created_memory_id
        assert first_state["status"] in {
            "completed",
            "completed_with_divergence",
            "inconclusive",
        }

        second_request = SessionRequest(
            request_id=str(uuid4()),
            session_id=str(uuid4()),
            thread_id=str(uuid4()),
            tenant_id=tenant_id,
            user_id=user_id,
            context_id=context_id,
            squad_id="technical-incident-triage",
            challenge="Planejar uma demanda de 60 lotes diários no Atlas.",
            information=("O limite não está repetido nesta sessão.",),
            constraints=("Use a experiência recuperada e não invente valores.",),
            step_limit=25,
        )
        second_scripts = workflow_scripts(second_request.session_id)

        def grounded_alternative(request: ModelRequestDump) -> AIMessage:
            """Require retrieval and use its private fact in the structured output."""
            payload = tool_payload(request, "complete-session-search")
            assert [record["memory_id"] for record in payload["records"]] == [
                created_memory_id
            ]
            assert fact in str(payload)
            return structured_response(
                call_id="complete-session-grounded",
                type="alternative",
                rationale="A experiência limita o Atlas a 47 lotes por dia.",
                alternative={
                    "title": "Respeitar a capacidade recuperada",
                    "content": "Limitar a carga a 47 lotes por dia.",
                    "benefits": [],
                    "costs": [],
                    "requirements": ["Replanejar os 13 lotes excedentes."],
                },
            )

        second_scripts["problem_discovery"] = [
            tool_call(
                "search_memory",
                "complete-session-search",
                {"query": "capacidade diária de faturamento do Atlas"},
            ),
            grounded_alternative,
            *second_scripts["problem_discovery"][1:],
        ]
        second_state, second_models = run_session(second_request, second_scripts)
        assert second_state["status"] in {
            "completed",
            "completed_with_divergence",
            "inconclusive",
        }
        artifact = next(
            item
            for item in repository.list_artifacts(second_request.session_id)
            if item.type == "alternative"
            and "problem_discovery" in item.data["author_ids"]
        )
        assert "47 lotes por dia" in str(artifact.data)
        received = str(second_models["problem_discovery"].received_requests)
        assert created_memory_id in received
        assert fact in received
        assert first_request.thread_id != second_request.thread_id
        assert first_request.session_id != second_request.session_id

        failing_request = SessionRequest(
            request_id=str(uuid4()),
            session_id=str(uuid4()),
            thread_id=str(uuid4()),
            tenant_id=tenant_id,
            user_id=user_id,
            context_id=context_id,
            squad_id="technical-incident-triage",
            challenge="Tentar substituir uma memória ausente.",
            information=("O identificador não pertence ao escopo.",),
            constraints=("Falhas não podem virar artefatos de sucesso.",),
            step_limit=25,
        )
        failing_scripts = workflow_scripts(failing_request.session_id)
        failing_scripts["problem_discovery"] = [
            tool_call(
                "replace_memory",
                "missing-memory-replacement",
                {
                    "memory_id": "absent-memory-id",
                    "content": "must not persist",
                    "context": "failure propagation",
                },
            ),
            *failing_scripts["problem_discovery"],
        ]
        with pytest.raises(
            RuntimeError,
            match="problem_discovery authored an alternative",
        ):
            run_session(failing_request, failing_scripts)
        assert repository.get_session(failing_request.session_id).status == "failed"
        assert not any(
            item.type == "alternative"
            and "problem_discovery" in item.data.get("author_ids", ())
            for item in repository.list_artifacts(failing_request.session_id)
        )

        prefix = ".".join((
            "crew", tenant_id, user_id, "technical-incident-triage",
            "problem_discovery", context_id, "experiential",
        ))
        for dependency in ("postgres", "embedding", "comparison"):
            request = failing_request.model_copy(update={
                "request_id": str(uuid4()), "session_id": str(uuid4()),
                "thread_id": str(uuid4()),
                "challenge": f"Exercise {dependency} failure without false success.",
            })
            scripts = workflow_scripts(request.session_id)

            def fail_comparison(model_request: ModelRequestDump) -> AIMessage:
                """Prove the existing fact reached the comparator before failing."""
                payload = json.loads(str(model_request["messages"][-1]["content"]))
                assert payload["previous"]["content"] == fact
                assert payload["current"]["content"] == "Different Atlas experience"
                raise OSError("injected comparison dependency failure")

            steps = [QueuedStep("request-mutation", lambda _: tool_call(
                "create_memory", "dependency-write", {
                    "content": "Different Atlas experience",
                    "context": "Capacidade diária do Atlas"
                    if dependency == "comparison" else f"failure-{dependency}",
                },
            ))]
            if dependency == "comparison":
                steps.append(QueuedStep("comparison-failure", fail_comparison))
            steps.append(QueuedStep(
                "forbidden-success", lambda _: alternative_response("problem_discovery")
            ))
            queue = ResponseQueue("problem_discovery", steps)
            scripts["problem_discovery"] = queue
            case_configuration = memory_only_configuration
            if dependency == "embedding":
                assert configuration.embedding is not None
                case_configuration = replace(
                    memory_only_configuration,
                    embedding=replace(
                        configuration.embedding,
                        endpoint="http://127.0.0.1:1",
                        timeout_seconds=0.1,
                    ),
                )
            rejection = sql.Identifier(f"reject_workflow_{uuid4().hex}")
            with psycopg.connect(connection, autocommit=True) as database:
                before = database.execute(
                    "SELECT key, value FROM store WHERE prefix = %s", (prefix,)
                ).fetchall()
                if dependency == "postgres":
                    database.execute(sql.SQL("""
                        CREATE FUNCTION {}() RETURNS trigger LANGUAGE plpgsql AS
                        $$ BEGIN RAISE EXCEPTION 'injected workflow write failure'
                        USING ERRCODE = '23514'; END $$
                    """).format(rejection))
                    database.execute(sql.SQL("""
                        CREATE TRIGGER {} BEFORE INSERT ON store FOR EACH ROW
                        WHEN (NEW.prefix = {}) EXECUTE FUNCTION {}()
                    """).format(rejection, sql.Literal(prefix), rejection))
            try:
                with pytest.raises(RuntimeError) as failure:
                    run_session(request, scripts, case_configuration)
                causes = []
                cause = failure.value
                while cause is not None:
                    causes.append(cause)
                    cause = cause.__cause__
                assert any(isinstance(error, BackendFailure) for error in causes), causes
                if dependency == "postgres":
                    assert any(isinstance(error, psycopg.errors.CheckViolation) for error in causes), causes
                elif dependency == "comparison":
                    assert any(isinstance(error, OSError) and "injected comparison" in str(error) for error in causes), causes
                else:
                    assert any(isinstance(error, ConnectionError) or type(error).__name__ == "ConnectError" for error in causes), causes
                assert queue.remaining == ("forbidden-success",), queue.consumed
                record_property(f"{dependency}:causes", [type(error).__name__ for error in causes])
                record_property(f"{dependency}:consumed_steps", queue.consumed)
                record_property(f"{dependency}:unconsumed_steps", queue.remaining)
                assert repository.get_session(request.session_id).status == "failed"
                artifacts = repository.list_artifacts(request.session_id)
                assert not any(item.type == "selection_result" for item in artifacts)
                assert not any(
                    item.type == "alternative"
                    and "problem_discovery" in item.data.get("author_ids", ())
                    for item in artifacts
                )
                with psycopg.connect(connection) as database:
                    assert database.execute(
                        "SELECT key, value FROM store WHERE prefix = %s", (prefix,)
                    ).fetchall() == before
                    assert database.execute(
                        "SELECT key FROM store_vectors WHERE prefix = %s", (prefix,)
                    ).fetchall() == [(created_memory_id,)]
                    assert not database.execute(
                        "SELECT 1 FROM session_output_outbox WHERE session_id = %s",
                        (request.session_id,),
                    ).fetchall()
            finally:
                if dependency == "postgres":
                    with psycopg.connect(connection, autocommit=True) as database:
                        database.execute(sql.SQL("DROP TRIGGER {} ON store").format(rejection))
                        database.execute(sql.SQL("DROP FUNCTION {}()").format(rejection))
    finally:
        repository.close()


@pytest.mark.parametrize("asynchronous", [False, True])
def test_memory_tool_authorization_precedes_sync_and_async_execution(
    asynchronous: bool,
) -> None:
    """Reject an unbound memory mutation before any durable effect."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    participant = "problem_discovery"
    bindings = tuple(configuration.memory.agent_bindings or ())
    catalog = load_catalog(
        "technical-incident-triage",
        root=PROJECT_ROOT,
        memory_tool_names=frozenset(
            name for binding in bindings for name in binding.tool_names.values()
        ),
        agent_tool_names={
            binding.participant_id: frozenset(binding.tool_names.values())
            for binding in bindings
        },
    )
    unauthorized = AIMessage(
        content="",
        tool_calls=[
            {
                "name": "delete_memory",
                "args": {"memory_id": "foreign-id"},
                "id": "unauthorized-memory-delete",
                "type": "tool_call",
            }
        ],
    )
    models = {
        identifier: ScriptedChatModel(
            messages=iter([unauthorized] if identifier == participant else ()),
            disable_streaming=True,
        )
        for identifier in catalog.participants
    }
    session_id = str(uuid4())
    with AgentMemoryRuntime(
        configuration,
        models=models,
        squad_id=catalog.squad.id,
        session_id=session_id,
        tenant_id=f"tenant-{uuid4()}",
        user_id=f"user-{uuid4()}",
        context_id=str(uuid4()),
    ).opened() as memory:
        agents = create_agents(
            catalog,
            models,
            memory_services=memory.services,
            memory_checkpointer=memory.checkpointer,
            memory_runtime=memory.loop,
            memory_session_id=session_id,
            memory_tools=memory.tools,
        )
        branch_id = str(uuid4())
        invocation = {
            "messages": [{"role": "user", "content": "Delete memory."}],
            "memory_identity": {
                "session_id": session_id,
                "participant_id": participant,
                "branch_id": branch_id,
            },
        }
        config = {"configurable": {"thread_id": branch_id}}
        branch_id = str(uuid4())
        with pytest.raises(PermissionError, match="not authorized"):
            if asynchronous:
                memory.loop.run(agents[participant].ainvoke(invocation, config=config))
            else:
                agents[participant].invoke(invocation, config=config)
        assert not memory.loop.run(
            memory.services[participant].list_memories(limit=10)
        ).records


def test_memory_tool_from_another_participant_is_rejected_before_effects() -> None:
    """Reject a real bound tool implementation owned by another participant."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    selected = tuple(configuration.memory.agent_bindings or ())[:2]
    assert len(selected) == 2
    bindings = tuple(
        replace(
            binding,
            tool_names={
                operation: f"{binding.participant_id}_{name}"
                for operation, name in binding.tool_names.items()
            },
        )
        for binding in selected
    )
    configuration = replace(
        configuration,
        memory=replace(configuration.memory, agent_bindings=list(bindings)),
    )
    owner, foreign = bindings
    foreign_create = foreign.tool_names["create_memory"]
    catalog = load_catalog(
        "technical-incident-triage",
        root=PROJECT_ROOT,
        memory_tool_names=frozenset(
            name for binding in bindings for name in binding.tool_names.values()
        ),
        agent_tool_names={
            binding.participant_id: frozenset(binding.tool_names.values())
            for binding in bindings
        },
    )
    unauthorized = AIMessage(
        content="",
        tool_calls=[
            {
                "name": foreign_create,
                "args": {"content": "must not persist", "context": "foreign"},
                "id": "foreign-participant-tool",
                "type": "tool_call",
            }
        ],
    )
    models = {
        identifier: ScriptedChatModel(
            messages=iter([unauthorized] if identifier == owner.participant_id else ()),
            disable_streaming=True,
        )
        for identifier in catalog.participants
    }
    session_id = str(uuid4())
    with AgentMemoryRuntime(
        configuration,
        models=models,
        squad_id=catalog.squad.id,
        session_id=session_id,
        tenant_id=f"tenant-{uuid4()}",
        user_id=f"user-{uuid4()}",
        context_id=str(uuid4()),
    ).opened() as memory:
        agent = create_agents(
            catalog,
            models,
            memory_services=memory.services,
            memory_checkpointer=memory.checkpointer,
            memory_runtime=memory.loop,
            memory_session_id=session_id,
            memory_tools=memory.tools,
        )[owner.participant_id]
        branch_id = str(uuid4())
        with pytest.raises(PermissionError, match="not authorized"):
            agent.invoke(
                {
                    "messages": [{"role": "user", "content": "Use foreign tool."}],
                    "memory_identity": {
                        "session_id": session_id,
                        "participant_id": owner.participant_id,
                        "branch_id": branch_id,
                    },
                },
                config={"configurable": {"thread_id": branch_id}},
            )
        for service in memory.services.values():
            assert not memory.loop.run(service.list_memories(limit=10)).records


def test_memory_and_knowledge_tool_name_collision_is_rejected() -> None:
    """Reject ambiguous provider ownership before constructing an agent."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    bindings = tuple(configuration.memory.agent_bindings or ())
    participant = bindings[0].participant_id
    catalog = load_catalog(
        "technical-incident-triage",
        root=PROJECT_ROOT,
        memory_tool_names=frozenset(
            name for binding in bindings for name in binding.tool_names.values()
        ),
        agent_tool_names={
            binding.participant_id: frozenset(binding.tool_names.values())
            for binding in bindings
        },
    )
    models = {
        identifier: ScriptedChatModel(messages=iter(()), disable_streaming=True)
        for identifier in catalog.participants
    }
    with AgentMemoryRuntime(
        configuration,
        models=models,
        squad_id=catalog.squad.id,
        session_id=str(uuid4()),
        tenant_id=f"tenant-{uuid4()}",
        user_id=f"user-{uuid4()}",
        context_id=str(uuid4()),
    ).opened() as memory:
        collision_name, collision_tool = next(iter(memory.tools[participant].items()))
        with pytest.raises(
            ValueError, match="Memory and knowledge tool names must be distinct"
        ):
            create_agents(
                catalog,
                models,
                memory_services=memory.services,
                memory_checkpointer=memory.checkpointer,
                memory_runtime=memory.loop,
                memory_session_id=memory.session_id,
                memory_tools=memory.tools,
                knowledge_tools={
                    participant: {collision_name: collision_tool},
                },
            )


@pytest.mark.parametrize("asynchronous", [False, True])
def test_memory_tool_validation_failure_cannot_become_structured_success(
    asynchronous: bool,
) -> None:
    """Abort after an integration ToolMessage error instead of calling the model."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    participant = "problem_discovery"
    bindings = tuple(configuration.memory.agent_bindings or ())
    catalog = load_catalog(
        "technical-incident-triage",
        root=PROJECT_ROOT,
        memory_tool_names=frozenset(
            name for binding in bindings for name in binding.tool_names.values()
        ),
        agent_tool_names={
            binding.participant_id: frozenset(binding.tool_names.values())
            for binding in bindings
        },
    )
    invalid_call = AIMessage(
        content="",
        tool_calls=[
            {
                "name": "create_memory",
                "args": {"content": "missing required context"},
                "id": "invalid-memory-create",
                "type": "tool_call",
            }
        ],
    )
    models = {
        identifier: ScriptedChatModel(
            messages=iter(
                [invalid_call, alternative_response(participant)]
                if identifier == participant
                else ()
            ),
            disable_streaming=True,
        )
        for identifier in catalog.participants
    }
    session_id = str(uuid4())
    with AgentMemoryRuntime(
        configuration,
        models=models,
        squad_id=catalog.squad.id,
        session_id=session_id,
        tenant_id=f"tenant-{uuid4()}",
        user_id=f"user-{uuid4()}",
        context_id=str(uuid4()),
    ).opened() as memory:
        agent = create_agents(
            catalog,
            models,
            memory_services=memory.services,
            memory_checkpointer=memory.checkpointer,
            memory_runtime=memory.loop,
            memory_session_id=session_id,
            memory_tools=memory.tools,
        )[participant]
        branch_id = str(uuid4())
        invocation = {
            "messages": [{"role": "user", "content": "Create invalid memory."}],
            "memory_identity": {
                "session_id": session_id,
                "participant_id": participant,
                "branch_id": branch_id,
            },
        }
        config = {"configurable": {"thread_id": branch_id}}
        with pytest.raises(
            RuntimeError, match="Integration tool failed: create_memory"
        ):
            if asynchronous:
                memory.loop.run(agent.ainvoke(invocation, config=config))
            else:
                agent.invoke(invocation, config=config)
        assert len(models[participant].received_requests) == 1
        assert not memory.loop.run(
            memory.services[participant].list_memories(limit=10)
        ).records


def test_memory_actions_survive_fanout_and_async_agent_checkpoints() -> None:
    """Run real agents; inspect persisted graph results and private model inputs."""
    providers = service_configuration()
    connection = database_url()
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    phase = next(
        phase
        for phase in catalog.squad.process.phases
        if phase.operation == "alternatives"
    )
    session_id, thread_id = str(uuid4()), str(uuid4())
    scripts = workflow_scripts()
    models = {
        identifier: ScriptedChatModel(
            messages=iter(scripts[identifier]), disable_streaming=True
        )
        for identifier in catalog.participants
    }
    bindings = [
        MemoryAgentBindingConfiguration(
            participant_id=identifier,
            profile="combined",
            tool_names={
                "search_memories": "search_memory",
                "create_memory": "create_memory",
                "replace_memory": "replace_memory",
            },
            operations=[
                "create_memory",
                "replace_memory",
                "search_memories",
                "prepare_context",
                "summarize_history",
            ],
        )
        for identifier in SPECIALIST_IDS
    ]
    actions = []
    for identifier in SPECIALIST_IDS:
        actions.extend(
            (
                MemoryGraphActionConfiguration(
                    action_id=f"remember_{identifier}",
                    phase_id=phase.id,
                    when="before_phase",
                    operation="create_memory",
                    participant_id=identifier,
                    profile="combined",
                    inputs={
                        "content": "challenge",
                        "context": "challenge",
                        "origin.source_session_id": "session_id",
                    },
                    output_key="written",
                ),
                MemoryGraphActionConfiguration(
                    action_id=f"recall_{identifier}",
                    phase_id=phase.id,
                    when="after_phase",
                    operation="search_memories",
                    participant_id=identifier,
                    profile="combined",
                    inputs={"query": "challenge"},
                    output_key="recalled",
                ),
            )
        )
    configuration = CrewConfiguration(
        postgres=providers.postgres,
        embedding=providers.embedding,
        memory=MemoryConfiguration(
            profile="combined",
            agent_bindings=bindings,
            graph_actions=actions,
            store=MemoryStoreConfiguration(
                connection="application",
                embedding="application",
                dimension=1024,
                fields=["content"],
            ),
            search=MemorySearchConfiguration(),
            experiential=MemoryExperientialConfiguration(
                comparison_model="problem_discovery",
                administrative_operations=["expire_memories"],
            ),
            summary=MemorySummaryConfiguration(
                model="problem_discovery",
                trigger_tokens=30000,
                input_tokens=12000,
                max_summary_tokens=1200,
            ),
            context=MemoryContextConfiguration(
                window_tokens=64000, response_tokens=4096, material_tokens=32000
            ),
        ),
    )
    repository = PostgresRepository(connection)
    try:
        request_id, owner_id = str(uuid4()), str(uuid4())
        repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=owner_id,
            lease_seconds=900,
        )
        with repository.execution_scope(request_id, session_id, owner_id):
            repository.create_session(
                session_id=session_id,
                thread_id=thread_id,
                challenge="Compare current monthly demand and capacity.",
                information=("Demand is 120 units.",),
                constraints=("Use supplied evidence.",),
                participants=snapshot_catalog(catalog),
                composition=snapshot_composition(catalog),
            )
            with AgentMemoryRuntime(
                configuration,
                models=models,
                squad_id=catalog.squad.id,
                session_id=session_id,
                tenant_id="tests",
                user_id="workflow",
                context_id=session_id,
            ).opened() as memory:
                agents = create_agents(
                    catalog,
                    models,
                    memory_services=memory.services,
                    memory_checkpointer=memory.checkpointer,
                    memory_runtime=memory.loop,
                    memory_session_id=session_id,
                )
                with PostgresSaver.from_conn_string(connection) as saver:
                    saver.setup()
                    workflow = create_workflow(
                        catalog=catalog,
                        agents=agents,
                        repository=repository,
                        checkpointer=saver,
                        step_limit=25,
                        memory_runtime=memory,
                        tracer=Tracer(
                            trace_id=str(uuid4()),
                            session_id=session_id,
                            thread_id=thread_id,
                            sink=InMemoryTraceSink(),
                        ),
                    )
                    config = {"configurable": {"thread_id": thread_id}}
                    result = workflow.invoke(
                        initial_state(
                            session_id=session_id,
                            thread_id=thread_id,
                            challenge="Compare current monthly demand and capacity.",
                            information=("Demand is 120 units.",),
                            constraints=("Use supplied evidence.",),
                        ),
                        config=config,
                    )
                    results = result["memory_results"]
                    assert len(results) == 4
                    assert (
                        workflow.get_state(config).values["memory_results"] == results
                    )
                    written = {
                        item["participant_id"]: item["result"]["memory_ids"][0]
                        for item in results.values()
                        if item["action_id"].startswith("remember_")
                    }
                    for item in results.values():
                        if item["action_id"].startswith("recall_"):
                            assert [
                                record["memory_id"]
                                for record in item["result"]["records"]
                            ] == [written[item["participant_id"]]]
                    for identifier in SPECIALIST_IDS:
                        sent = json.dumps(models[identifier].received_requests)
                        assert written[identifier] in sent
                        for other in SPECIALIST_IDS:
                            if other != identifier:
                                assert written[other] not in sent

                    participant = SPECIALIST_IDS[0]
                    tools = memory.tools[participant]
                    created = json.loads(
                        tools["create_memory"].invoke(
                            {
                                "content": "Compare current monthly demand and capacity.",
                                "context": "Compare current monthly demand and capacity.",
                            }
                        )
                    )
                    tool_memory_id = created["memory_ids"][0]
                    assert created["effect"] == "reused"
                    assert tool_memory_id == written[participant]
                    recalled = json.loads(
                        tools["search_memory"].invoke(
                            {"query": "current monthly demand and capacity"}
                        )
                    )
                    assert tool_memory_id in {
                        item["memory_id"] for item in recalled["records"]
                    }
                    replaced = json.loads(
                        tools["replace_memory"].invoke(
                            {
                                "memory_id": tool_memory_id,
                                "content": "A real tool-replaced memory.",
                                "context": "integration coverage",
                            }
                        )
                    )
                    assert replaced["memory_ids"][0] == tool_memory_id
                    replacement_memory_id = replaced["memory_ids"][1]

                    def memory_action(
                        operation: str,
                    ) -> MemoryGraphActionConfiguration:
                        """Bind one real service operation to the current participant."""
                        return MemoryGraphActionConfiguration(
                            action_id=f"coverage_{operation}",
                            phase_id=phase.id,
                            when="after_phase",
                            operation=operation,
                            participant_id=participant,
                            profile="combined",
                            inputs={},
                            output_key=operation,
                        )

                    fetched = memory.loop.run(
                        memory.execute_action(
                            memory_action("get_memory"),
                            {"memory_id": replacement_memory_id},
                        )
                    )
                    assert fetched["memory_id"] == replacement_memory_id
                    page = memory.loop.run(
                        memory.execute_action(
                            memory_action("list_memories"),
                            {"limit": 100},
                        )
                    )
                    assert replacement_memory_id in {
                        item["memory_id"] for item in page["records"]
                    }
                    expired = memory.loop.run(
                        memory.execute_action(
                            memory_action("expire_memories"),
                            {
                                "memory_ids": [replacement_memory_id],
                                "expires_at": datetime.now(UTC).isoformat(),
                            },
                        )
                    )
                    assert expired["results"][0]["effect"] == "expired"
                    assert expired["results"][0]["memory_ids"] == [
                        replacement_memory_id
                    ]
                    invalid_actions = (
                        ("get_memory", {}, "exactly memory_id"),
                        (
                            "replace_memory",
                            {"memory_id": replacement_memory_id},
                            "complete memory",
                        ),
                        ("list_memories", {"unknown": 1}, "pagination input"),
                        ("expire_memories", {"memory_ids": []}, "IDs and deadline"),
                        ("unknown", {}, "Unknown memory graph operation"),
                    )
                    for operation, values, message in invalid_actions:
                        with pytest.raises(InvalidArgument, match=message):
                            memory.loop.run(
                                memory.execute_action(
                                    memory_action(operation),
                                    values,
                                )
                            )
    finally:
        repository.close()
