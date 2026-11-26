"""Exercise real LangGraph agents and PostgreSQL checkpoints with queued models."""

import json
from collections.abc import Callable
from pathlib import Path
from uuid import uuid4

import pytest
import psycopg
from langchain.agents import create_agent
from langchain.agents.structured_output import ToolStrategy
from fakes import QueuedStep, ResponseQueue, ScriptedChatModel
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_core.messages.utils import count_tokens_approximately
from langchain_core.tools import tool
from pydantic import BaseModel, Field
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.checkpoint.postgres import PostgresSaver
from scenarios import alternative_response
from service_support import database_url as configured_database_url

from domain.agent_memory import (
    BackendFailure, ContextBudgetExceeded, InvalidArgument, MemoryScope,
)
from domain.models import AgentResponse
from infrastructure.configuration import load_configuration
from infrastructure.langmem_adapter import LangMemAdapter
from services.catalog import (
    ToolBoundaryMiddleware,
    create_agents,
    create_invocation_files,
    load_catalog,
)
from services.agent_memory import (
    AgentMemoryRuntime,
    MemoryAgentState,
    MemoryBoundAgent,
    MemoryContextMiddleware,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


async def test_memory_boundary_rejects_unsupported_checkpoint_selectors() -> None:
    """Reject ambiguous selectors and unbound resumes before any model call."""
    participant = "experiment_design"
    model = ScriptedChatModel(messages=iter(()))
    async with AsyncPostgresSaver.from_conn_string(
        configured_database_url()
    ) as saver:
        agent = MemoryBoundAgent(
            create_agent(model, checkpointer=saver),
            session_id="owned-session",
            participant_id=participant,
            scope=None,
        )
        invalid_configs = (
            ({"configurable": []}, "values must be a mapping"),
            ({"configurable": {}}, "requires a thread_id"),
            (
                {"configurable": {"thread_id": "thread", "checkpoint_ns": "child"}},
                "only support the root checkpoint",
            ),
            (
                {"configurable": {"thread_id": "thread", "checkpoint_id": "old"}},
                "Historical memory checkpoints",
            ),
        )
        for config, message in invalid_configs:
            with pytest.raises(InvalidArgument, match=message):
                await agent.ainvoke(None, config=config)
        config = {"configurable": {"thread_id": str(uuid4())}}
        with pytest.raises(InvalidArgument, match="application binding"):
            await agent.ainvoke(
                {
                    "memory_identity": {
                        "session_id": "foreign-session",
                        "participant_id": participant,
                        "branch_id": config["configurable"]["thread_id"],
                    }
                },
                config=config,
            )
        with pytest.raises(InvalidArgument, match="requires an existing checkpoint"):
            await agent.ainvoke(None, config=config)
    assert model.received_requests == []


@pytest.mark.parametrize("schema_words", [0, 400, 30000])
async def test_effective_middleware_budgets_schemas_and_tool_results(
    schema_words: int,
    record_property: Callable[[str, object], None],
) -> None:
    """Inspect the actual agent requests and reject impossible schemas before inference."""
    class LookupInput(BaseModel):
        """A real authorized tool schema whose description consumes model context."""
        service: str = Field(
            description="Atlas service " + "capacity evidence " * schema_words
        )

    @tool(args_schema=LookupInput)
    def lookup(service: str) -> str:
        """Read the explicitly supplied Atlas capacity fixture."""
        assert service == "Atlas"
        return "Atlas capacity is 47 batches per day."

    settings = load_configuration("crew_memory", overrides=(
        "memory.summary.model=summary", "memory.summary.trigger_tokens=5000",
        "memory.summary.input_tokens=4000", "memory.summary.max_summary_tokens=60",
        "memory.context.window_tokens=6000", "memory.context.response_tokens=512",
        "memory.context.material_tokens=1000",
    ))
    summary_queue = ResponseQueue("summary", ())
    memory = LangMemAdapter(
        settings.memory, models={"summary": ScriptedChatModel(messages=summary_queue)}
    )
    queue = ResponseQueue("agent", (
        QueuedStep("lookup", lambda _: AIMessage(content="", tool_calls=[{
            "name": "lookup", "args": {"service": "Atlas"},
            "id": "budget-lookup", "type": "tool_call",
        }])),
        QueuedStep("finish", lambda _: alternative_response("experiment_design")),
    ))
    model = ScriptedChatModel(messages=queue)
    await memory.open()
    try:
        async with AsyncPostgresSaver.from_conn_string(configured_database_url()) as saver:
            agent = create_agent(
                model, tools=[lookup], system_prompt="Preserve current instructions.",
                middleware=[
                    ToolBoundaryMiddleware(frozenset({"lookup"})),
                    MemoryContextMiddleware(memory, participant_id="experiment_design"),
                ],
                response_format=ToolStrategy(AgentResponse, handle_errors=False),
                checkpointer=saver,
            )
            invocation = {
                "messages": [HumanMessage(
                    content="Look up Atlas then propose an alternative."
                )],
                "memory_identity": {
                    "session_id": str(uuid4()), "participant_id": "experiment_design",
                    "branch_id": str(uuid4()),
                },
                "memory_mandatory_state": {"phase": "evaluation"},
                "memory_materials": {"required-input": "Preserve the per-day unit."},
            }
            config = {"configurable": {"thread_id": str(uuid4())}, "recursion_limit": 10}
            if schema_words == 30000:
                with pytest.raises(ContextBudgetExceeded):
                    await agent.ainvoke(invocation, config=config)
                assert queue.consumed == []
                assert summary_queue.consumed == []
                return
            result = await agent.ainvoke(invocation, config=config)
            assert result["structured_response"].type == "alternative"
            assert queue.remaining == () and summary_queue.consumed == []
            for index, (messages, request) in enumerate(zip(
                model.received_messages, model.received_requests, strict=True
            )):
                text = str(request["messages"])
                assert request["bind_kwargs"]["max_completion_tokens"] == 512
                assert "Preserve current instructions." in text and "evaluation" in text
                assert "per-day unit" in text
                schemas = [
                    {"type": "function", "function": function}
                    for function in request["tools"].values()
                ]
                schema_cost = count_tokens_approximately([
                    SystemMessage(content=json.dumps(schemas))
                ])
                input_cost = count_tokens_approximately(messages) + schema_cost
                assert input_cost + 512 <= 6000
                record_property(f"request_{index}:schema_tokens_approx", schema_cost)
                record_property(f"request_{index}:input_tokens_approx", input_cost)
                if schema_words:
                    assert schema_cost > schema_words
            results = [
                message for message in model.received_requests[1]["messages"]
                if message.get("tool_call_id") == "budget-lookup"
            ]
            assert len(results) == 1 and "47 batches per day" in results[0]["content"]
    finally:
        await memory.close()


async def test_deep_agent_summary_and_original_history_persist_in_postgres() -> None:
    """Reopen the saver and prove persisted summary, original history and isolation."""
    database_url = configured_database_url()
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    participant = "experiment_design"
    summary_queue = ResponseQueue(
        "summary",
        [
            QueuedStep(
                "summarize-old-prefix",
                lambda _: AIMessage(content="Historical finding: demand 120."),
            ),
            QueuedStep(
                "summarize-completed-turn",
                lambda _: AIMessage(
                    content=(
                        "Historical finding: demand 120. "
                        "Previous alternative completed."
                    )
                ),
            ),
        ],
    )
    summary_model = ScriptedChatModel(messages=summary_queue)
    settings = load_configuration(
        "crew_memory",
        overrides=(
            "memory.summary.model=summary",
            "memory.summary.trigger_tokens=200",
            "memory.summary.input_tokens=4000",
            "memory.summary.max_summary_tokens=60",
            "memory.context.window_tokens=20000",
            "memory.context.response_tokens=2000",
            "memory.context.material_tokens=1000",
        ),
    )
    memory = LangMemAdapter(settings.memory, models={"summary": summary_model})
    await memory.open()
    received: list[str] = []

    def answer(request: dict[str, object]) -> AIMessage:
        """Capture exactly what the actual LangGraph agent sent to its model."""
        text = " ".join(item["content"] for item in request["messages"])
        received.append(text)
        return alternative_response(participant)

    def read_skill(request: dict[str, object]) -> AIMessage:
        """Exercise a real authorized tool between two prepared model calls."""
        received.append(" ".join(item["content"] for item in request["messages"]))
        return AIMessage(
            content="",
            tool_calls=[
                {
                    "id": "read-skill",
                    "name": "read_file",
                    "args": {"file_path": "/skills/innovation-experiment/SKILL.md"},
                    "type": "tool_call",
                }
            ],
        )

    queue = ResponseQueue(
        participant,
        [
            QueuedStep("prepared-tool-call", read_skill),
            QueuedStep("prepared-call", answer),
            QueuedStep("resumed-call", answer),
            QueuedStep("new-branch", answer),
        ],
    )
    models = {
        identifier: ScriptedChatModel(
            messages=queue if identifier == participant else iter(())
        )
        for identifier in catalog.participants
    }
    identity = {
        "session_id": str(uuid4()),
        "participant_id": participant,
        "branch_id": str(uuid4()),
    }
    invocation_config = {
        "configurable": {"thread_id": identity["branch_id"]},
        "recursion_limit": 15,
    }
    originals = [
        HumanMessage(id="old", content="OLD_MARKER " + "observed evidence " * 50),
        AIMessage(id="old-answer", content="Old analysis " * 30),
        HumanMessage(id="current", content="Produce an alternative."),
    ]
    try:
        async with AsyncPostgresSaver.from_conn_string(database_url) as saver:
            agents = create_agents(
                catalog,
                models,
                memory_services={participant: memory},
                memory_checkpointer=saver,
                memory_session_id=identity["session_id"],
            )
            agent = agents[participant]
            result = await agent.ainvoke(
                {
                    "messages": originals,
                    "files": create_invocation_files(catalog, participant),
                    "memory_identity": identity,
                    "memory_mandatory_state": {"stage": "alternatives"},
                },
                config=invocation_config,
            )
            assert result["structured_response"].type == "alternative"
            assert "Historical finding: demand 120." in received[0]
            assert "OLD_MARKER" not in received[0]
            assert "Produce an alternative." in received[0]
            assert "alternatives" in received[0]
            assert "Historical finding: demand 120." in received[1]
            assert "OLD_MARKER" not in received[1]
            assert "evidence-based technical innovation experiment" in received[1]
            prepared_requests = models[participant].received_requests
            assert {"read_file", "AgentResponse"} <= set(
                prepared_requests[0]["tools"]
            )
            assert any(
                message.get("tool_call_id") == "read-skill"
                for message in prepared_requests[1]["messages"]
            )
            assert "alternatives" in str(prepared_requests[1]["messages"])
            assert result["messages"][0].content == originals[0].content
            assert result["memory_summary"]["covered_message_ids"] == [
                "old",
                "old-answer",
            ]
            persisted_summary = result["memory_summary"]
        async with AsyncPostgresSaver.from_conn_string(database_url) as reopened:
            agent = create_agents(
                catalog,
                models,
                memory_services={participant: memory},
                memory_checkpointer=reopened,
                memory_session_id=identity["session_id"],
            )[participant]
            state = await agent.aget_state(invocation_config)
            assert state.values["memory_summary"] == persisted_summary
            assert state.values["messages"][0].content == originals[0].content
            await agent.ainvoke(
                {
                    "messages": [
                        HumanMessage(
                            id="follow-up", content="Give another alternative."
                        )
                    ],
                },
                config=invocation_config,
            )
            assert "Historical finding: demand 120." in received[2]
            new_branch = str(uuid4())
            new_config = {
                "configurable": {"thread_id": new_branch},
                "recursion_limit": 15,
            }
            await agent.ainvoke(
                {
                    "messages": [HumanMessage(id="new", content="New unrelated task.")],
                    "memory_identity": {**identity, "branch_id": new_branch},
                    "files": create_invocation_files(catalog, participant),
                },
                config=new_config,
            )
            assert "Historical finding" not in received[3]
            assert "OLD_MARKER" not in received[3]
            calls_before = len(received)
            incompatible_identities = (
                (
                    {**identity, "session_id": str(uuid4())},
                    "application binding",
                ),
                (
                    {**identity, "branch_id": str(uuid4())},
                    "different memory invocation",
                ),
                (
                    {**identity, "participant_id": "problem_discovery"},
                    "application binding",
                ),
            )
            for incompatible, message in incompatible_identities:
                with pytest.raises(InvalidArgument, match=message):
                    await agent.ainvoke(
                        {
                            "messages": [
                                HumanMessage(id=str(uuid4()), content="Wrong identity.")
                            ],
                            "memory_identity": incompatible,
                        },
                        config=invocation_config,
                    )
                assert len(received) == calls_before
        assert not queue.remaining
        assert not summary_queue.remaining
    finally:
        await memory.close()


@pytest.mark.parametrize("failure_point", ["model", "summary"])
@pytest.mark.parametrize("changed_field", [
    "tenant_id", "user_id", "squad_id", "participant_id", "context_id",
    "session_id", "branch_id", "scope_absent",
])
async def test_failed_first_call_checkpoint_rejects_foreign_identity(
    failure_point: str, changed_field: str,
) -> None:
    """Keep failed first-call history private before any successful model response."""
    participant = "experiment_design"
    settings = load_configuration("crew_memory", overrides=(
        "memory.summary.model=summary", "memory.summary.trigger_tokens=200",
        "memory.summary.input_tokens=4000", "memory.summary.max_summary_tokens=60",
        "memory.context.window_tokens=20000", "memory.context.response_tokens=2000",
        "memory.context.material_tokens=1000",
    ))
    scope = MemoryScope(
        tenant_id=f"tenant-{uuid4()}", user_id=f"user-{uuid4()}",
        squad_id="technical-incident-triage", participant_id=participant,
        context_id=str(uuid4()),
    )
    identity = {
        "session_id": str(uuid4()), "participant_id": participant,
        "branch_id": str(uuid4()),
    }
    private_marker = f"private-first-call-{uuid4()}"

    def fail(request: dict[str, object]) -> AIMessage:
        """Fail only after the intended dependency received the private transcript."""
        assert private_marker in str(request["messages"])
        raise OSError(f"injected first {failure_point} failure")

    summary_queue = ResponseQueue("summary", (
        QueuedStep("fail-summary", fail),
        QueuedStep("recover-summary", lambda _: AIMessage(content="Private history.")),
    ) if failure_point == "summary" else ())
    queue = ResponseQueue(participant, (
        *([QueuedStep("fail-model", fail)] if failure_point == "model" else []),
        QueuedStep("recover-model", lambda _: alternative_response(participant)),
    ))
    model = ScriptedChatModel(messages=queue)
    models = {"summary": ScriptedChatModel(messages=summary_queue)}
    memory = LangMemAdapter(settings.memory, models=models, scope=scope)
    await memory.open()
    config = {
        "configurable": {"thread_id": identity["branch_id"]},
        "recursion_limit": 10,
    }
    messages = (
        [HumanMessage(id="private", content=private_marker + " evidence" * 300),
         HumanMessage(id="current", content="Produce an alternative.")]
        if failure_point == "summary" else
        [HumanMessage(id="private", content=private_marker)]
    )

    def agent_for(
        service: LangMemAdapter,
        saver: AsyncPostgresSaver,
        bound_identity: dict[str, str] = identity,
    ):
        """Use the same native agent and saver path as the production middleware."""
        compiled = create_agent(
            model, middleware=[MemoryContextMiddleware(
                service, participant_id=participant
            )], response_format=ToolStrategy(AgentResponse, handle_errors=False),
            checkpointer=saver,
        )
        return MemoryBoundAgent(
            compiled,
            session_id=bound_identity["session_id"],
            participant_id=participant,
            scope=(
                None
                if service.scope is None
                else service.scope.model_dump(mode="json")
            ),
        )

    try:
        async with AsyncPostgresSaver.from_conn_string(configured_database_url()) as saver:
            agent = agent_for(memory, saver)
            expected_error = BackendFailure if failure_point == "summary" else OSError
            with pytest.raises(expected_error) as failure:
                await agent.ainvoke({
                    "messages": messages, "memory_identity": identity,
                    "memory_bound_identity": {**identity, "session_id": "attacker"},
                    "memory_bound_scope": {"tenant_id": "attacker"},
                }, config=config)
            cause = failure.value.__cause__ if failure_point == "summary" else failure.value
            assert isinstance(cause, OSError)
            assert str(cause) == f"injected first {failure_point} failure"
            checkpoint = await agent.aget_state(config)
            assert private_marker in str(checkpoint.values["messages"])
            assert checkpoint.values["memory_bound_identity"] == identity
            assert checkpoint.values["memory_bound_scope"] == scope.model_dump(mode="json")
            protected_values = checkpoint.values
        consumed = (list(queue.consumed), list(summary_queue.consumed))
        foreign_identity = dict(identity)
        foreign_scope = scope
        if changed_field == "scope_absent":
            foreign_scope = None
            message = "different memory scope"
        elif changed_field in identity:
            foreign_identity[changed_field] = str(uuid4())
            message = (
                "application binding"
                if changed_field == "participant_id"
                else "different memory invocation"
            )
        else:
            foreign_scope = scope.model_copy(update={changed_field: str(uuid4())})
            if changed_field == "participant_id":
                foreign_identity[changed_field] = foreign_scope.participant_id
            message = (
                "application binding"
                if changed_field == "participant_id"
                else "different memory scope"
            )
        foreign = LangMemAdapter(settings.memory, models=models, scope=foreign_scope)
        await foreign.open()
        try:
            async with AsyncPostgresSaver.from_conn_string(
                configured_database_url()
            ) as reopened:
                with pytest.raises(InvalidArgument, match=message):
                    await agent_for(foreign, reopened, foreign_identity).ainvoke({
                        "memory_identity": foreign_identity,
                    }, config=config)
                rejected_state = await agent_for(
                    memory, reopened
                ).aget_state(config)
                assert rejected_state.values == protected_values
                assert (queue.consumed, summary_queue.consumed) == consumed
                result = await agent_for(memory, reopened).ainvoke({
                    "memory_identity": identity,
                }, config=config)
                assert result["structured_response"].type == "alternative"
                resumed_state = await agent_for(memory, reopened).aget_state(config)
                assert resumed_state.values["memory_bound_identity"] == identity
                assert resumed_state.values["memory_bound_scope"] == (
                    scope.model_dump(mode="json")
                )
                assert queue.remaining == () and summary_queue.remaining == ()
        finally:
            await foreign.close()
    finally:
        await memory.close()


async def test_unbound_persisted_history_cannot_acquire_a_memory_owner() -> None:
    """Reject a legacy checkpoint whose history has no provable memory owner."""
    participant = "experiment_design"
    settings = load_configuration(
        "crew_memory",
        overrides=(
            "memory.summary.model=summary",
            "memory.summary.trigger_tokens=5000",
            "memory.summary.input_tokens=4000",
            "memory.summary.max_summary_tokens=60",
            "memory.context.window_tokens=6000",
            "memory.context.response_tokens=512",
            "memory.context.material_tokens=1000",
        ),
    )
    identity = {
        "session_id": str(uuid4()),
        "participant_id": participant,
        "branch_id": str(uuid4()),
    }
    config = {
        "configurable": {"thread_id": identity["branch_id"]},
        "recursion_limit": 10,
    }
    legacy_queue = ResponseQueue(participant, (
        QueuedStep("legacy-response", lambda _: alternative_response(participant)),
    ))
    protected_queue = ResponseQueue(participant, ())
    summary_queue = ResponseQueue("summary", ())
    memory = LangMemAdapter(
        settings.memory,
        models={"summary": ScriptedChatModel(messages=summary_queue)},
    )
    await memory.open()
    try:
        async with AsyncPostgresSaver.from_conn_string(
            configured_database_url()
        ) as saver:
            legacy = create_agent(
                ScriptedChatModel(messages=legacy_queue),
                state_schema=MemoryAgentState,
                response_format=ToolStrategy(AgentResponse, handle_errors=False),
                checkpointer=saver,
            )
            await legacy.ainvoke(
                {
                    "messages": [HumanMessage(id="legacy", content="Private history")],
                    "memory_identity": identity,
                },
                config=config,
            )
            protected = MemoryBoundAgent(create_agent(
                ScriptedChatModel(messages=protected_queue),
                middleware=[MemoryContextMiddleware(
                    memory, participant_id=participant
                )],
                response_format=ToolStrategy(AgentResponse, handle_errors=False),
                checkpointer=saver,
            ), session_id=identity["session_id"], participant_id=participant,
                scope=None)
            with pytest.raises(
                InvalidArgument,
                match="no persisted memory ownership binding",
            ):
                await protected.ainvoke(
                    {
                        "messages": [HumanMessage(
                            id="resume", content="Continue private history"
                        )],
                        "memory_identity": identity,
                    },
                    config=config,
                )
        assert legacy_queue.remaining == ()
        assert protected_queue.consumed == []
        assert summary_queue.consumed == []
    finally:
        await memory.close()


async def test_pending_memory_tool_rejects_foreign_resume_before_effect() -> None:
    """Resume a persisted tool only for its original complete memory scope."""
    configuration = load_configuration("crew_application")
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    participant = "problem_discovery"
    session_id, branch_id = str(uuid4()), str(uuid4())
    thread_id = branch_id
    tenant_id, user_id, context_id = (
        f"tenant-{uuid4()}", f"user-{uuid4()}", str(uuid4())
    )
    queue = ResponseQueue(participant, (
        QueuedStep("request-memory-write", lambda _: AIMessage(
            content="", tool_calls=[{
                "name": "create_memory",
                "args": {
                    "content": "Atlas capacity is 47 batches per day.",
                    "context": "Documented Atlas daily capacity.",
                },
                "id": "pending-memory-write", "type": "tool_call",
            }],
        )),
        QueuedStep("finish-after-write", lambda _: alternative_response(participant)),
    ))
    model = ScriptedChatModel(messages=queue)
    models = {
        identifier: model if identifier == participant
        else ScriptedChatModel(messages=iter(()))
        for identifier in catalog.participants
    }
    identity = {
        "session_id": session_id, "participant_id": participant,
        "branch_id": branch_id,
    }
    invocation = {
        "messages": [HumanMessage(id="request", content="Remember the Atlas fact.")],
        "memory_identity": identity,
    }
    graph_config = {
        "configurable": {"thread_id": thread_id}, "recursion_limit": 10,
    }

    def runtime(tenant: str) -> AgentMemoryRuntime:
        """Compose the production memory runtime for one request-owned scope."""
        return AgentMemoryRuntime(
            configuration, models=models,
            squad_id="technical-incident-triage", session_id=session_id,
            tenant_id=tenant, user_id=user_id, context_id=context_id,
        )

    def agent_for(memory: AgentMemoryRuntime, saver: PostgresSaver):
        """Build the real middleware and memory tool with a static tool breakpoint."""
        service = memory.services[participant]
        tools = list(memory.tools[participant].values())
        compiled = create_agent(
            model, tools=tools,
            middleware=[
                ToolBoundaryMiddleware(frozenset(tool.name for tool in tools)),
                MemoryContextMiddleware(
                    service, participant_id=participant, runtime=memory.loop
                ),
            ],
            response_format=ToolStrategy(AgentResponse, handle_errors=False),
            checkpointer=saver, interrupt_before=["tools"],
        )
        return MemoryBoundAgent(
            compiled,
            session_id=session_id,
            participant_id=participant,
            scope=service.scope.model_dump(mode="json"),
        )

    connection = configured_database_url()
    original_prefix = foreign_prefix = ""
    original = runtime(tenant_id)
    with original.opened():
        original_prefix = ".".join(original.services[participant]._namespace())
        with PostgresSaver.from_conn_string(connection) as saver:
            saver.setup()
            interrupted = agent_for(original, saver).invoke(
                invocation, config=graph_config
            )
            assert interrupted.get("structured_response") is None
            state = agent_for(original, saver).get_state(graph_config)
            assert state.next == ("tools",)
            assert state.values["memory_bound_identity"] == identity
    assert queue.consumed == ["request-memory-write"]

    foreign = runtime(f"foreign-{uuid4()}")
    with foreign.opened():
        foreign_prefix = ".".join(foreign.services[participant]._namespace())
        with PostgresSaver.from_conn_string(connection) as saver:
            saver.setup()
            with pytest.raises(InvalidArgument, match="different memory scope"):
                agent_for(foreign, saver).invoke(None, config=graph_config)
        assert not foreign.loop.run(
            foreign.services[participant].list_memories(limit=10)
        ).records
    assert queue.consumed == ["request-memory-write"]
    with psycopg.connect(connection) as database:
        for prefix in (original_prefix, foreign_prefix):
            assert database.execute(
                "SELECT key FROM store WHERE prefix = %s", (prefix,)
            ).fetchall() == []
            assert database.execute(
                "SELECT key FROM store_vectors WHERE prefix = %s", (prefix,)
            ).fetchall() == []

    resumed = runtime(tenant_id)
    with resumed.opened():
        with PostgresSaver.from_conn_string(connection) as saver:
            saver.setup()
            result = agent_for(resumed, saver).invoke(None, config=graph_config)
            assert result["structured_response"].type == "alternative"
        records = resumed.loop.run(
            resumed.services[participant].list_memories(limit=10)
        ).records
        assert len(records) == 1
        assert records[0].content == "Atlas capacity is 47 batches per day."
    assert queue.consumed == ["request-memory-write", "finish-after-write"]
    with psycopg.connect(connection) as database:
        assert database.execute(
            "SELECT key FROM store WHERE prefix = %s", (original_prefix,)
        ).fetchall() == [(records[0].memory_id,)]
        assert database.execute(
            "SELECT key FROM store_vectors WHERE prefix = %s", (original_prefix,)
        ).fetchall() == [(records[0].memory_id,)]
        assert database.execute(
            "SELECT key FROM store WHERE prefix = %s", (foreign_prefix,)
        ).fetchall() == []
