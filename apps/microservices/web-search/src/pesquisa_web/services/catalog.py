"""Crew agent construction copied for the profile without memory or skills."""

from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any, Protocol, cast

from langchain.agents import create_agent
from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse
from langchain.agents.structured_output import ToolStrategy
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import ToolMessage
from langchain_core.tools import BaseTool
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.types import Command
from pydantic import BaseModel

from ..domain.models import ParticipantDefinition
from ..prompts import PARTICIPANT_SYSTEM_PROMPT
from .skills import SkillsAgentState

TOOLS: dict[str, BaseTool] = {}
# Application-owned tool metadata declares prerequisites, never retrieved text.
REQUIRED_TOOL_METADATA_KEY = "required_before_response"
class Agent(Protocol):
    """Invocation contract exposed by a compiled LangGraph agent."""

    async def ainvoke(
        self,
        input: Mapping[str, object] | None,
        config: Mapping[str, object] | None = None,
    ) -> Mapping[str, object]:
        """Invoke one participant asynchronously with isolated state.

        Args:
            input: Invocation messages and virtual files.
            config: Optional LangChain execution configuration.

        Returns:
            Agent result containing the validated structured response.
        """
        ...

    def invoke(
        self,
        input: Mapping[str, object] | None,
        config: Mapping[str, object] | None = None,
    ) -> Mapping[str, object]:
        """Invoke one participant with isolated state.

        Args:
            input: Invocation messages and virtual files.
            config: Optional LangChain execution configuration.

        Returns:
            Agent result containing the validated structured response.
        """
        ...


@dataclass(frozen=True)
class Catalog:
    """Validated participants selected for the local Crew profile.

    Attributes:
        participants: Selected participant definitions indexed by ID.
    """

    participants: Mapping[str, ParticipantDefinition]

    @property
    def specialists(self) -> tuple[ParticipantDefinition, ...]:
        """Return specialists in declared order.

        Returns:
            Specialist definitions in catalog order.
        """
        return tuple(
            item for item in self.participants.values() if item.role == "specialist"
        )


class ToolBoundaryMiddleware(AgentMiddleware):
    """Expose and execute only explicitly authorized participant tools."""

    def __init__(
        self,
        allowed_tools: frozenset[str],
        *,
        response_tool_name: str,
        required_tools: tuple[str, ...] = (),
        fail_fast_tools: frozenset[str] = frozenset(),
    ) -> None:
        """Create a deny-by-default model and execution boundary.

        Args:
            allowed_tools: Tool names the participant may use.
            response_tool_name: Structured response tool of the selected schema.
            required_tools: Tools that must succeed before a structured response.
            fail_fast_tools: Integration tools whose failures abort the agent call.

        Raises:
            ValueError: If prerequisite or fail-fast tools are not authorized.
        """
        if not set(required_tools).issubset(allowed_tools):
            raise ValueError("Required tools must be authorized for this participant.")
        if not fail_fast_tools.issubset(allowed_tools):
            raise ValueError("Fail-fast tools must be authorized for this participant.")
        self.allowed_tools = allowed_tools | {response_tool_name}
        self.required_tools = required_tools
        self.fail_fast_tools = fail_fast_tools

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        """Restrict tools and force declared prerequisites before accepting output.

        Args:
            request: Current model request.
            handler: Next model-call handler.

        Returns:
            Model response from the restricted request.
        """
        return handler(self._restricted_request(request))

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        """Enforce identical tool permissions for asynchronous calls.

        Args:
            request: Current model request.
            handler: Next asynchronous model-call handler.

        Returns:
            Model response from the restricted request.
        """
        return await handler(self._restricted_request(request))

    def _restricted_request(self, request: ModelRequest) -> ModelRequest:
        """Use original invocation state so context reduction cannot erase evidence.

        Args:
            request: Current model request and original invocation state.

        Returns:
            Request restricted to authorized tools and pending prerequisites.

        Raises:
            RuntimeError: If a required or fail-fast tool failed.
        """
        tools = [
            tool for tool in request.tools if _tool_name(tool) in self.allowed_tools
        ]
        completed = {
            message.name
            for message in request.state["messages"]
            if isinstance(message, ToolMessage) and message.status == "success"
        }
        failing_tools = self.fail_fast_tools.union(self.required_tools)
        failed = next(
            (
                message.name
                for message in request.state["messages"]
                if isinstance(message, ToolMessage)
                and message.status == "error"
                and message.name in failing_tools
            ),
            None,
        )
        if failed is not None:
            if failed in self.required_tools:
                raise RuntimeError(f"Required tool failed: {failed}")
            raise RuntimeError(f"Integration tool failed: {failed}")
        for name in self.required_tools:
            if name not in completed:
                return request.override(
                    tools=[tool for tool in tools if _tool_name(tool) == name],
                    tool_choice={"type": "function", "function": {"name": name}},
                    response_format=None,
                )
        return request.override(tools=tools)

    def wrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], ToolMessage | Command[Any]],
    ) -> ToolMessage | Command[Any]:
        """Reject any undeclared tool call before execution.

        Args:
            request: Requested tool call.
            handler: Authorized tool execution handler.

        Returns:
            Authorized tool result.

        Raises:
            PermissionError: If the model requested an undeclared tool.
        """
        name = request.tool_call["name"]
        if name not in self.allowed_tools:
            raise PermissionError(
                f"Tool is not authorized for this participant: {name}"
            )
        return handler(request)

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command[Any]]],
    ) -> ToolMessage | Command[Any]:
        """Apply catalog authorization on asynchronous tool execution as well.

        Args:
            request: Requested tool call.
            handler: Authorized asynchronous tool execution handler.

        Returns:
            Authorized tool result.

        Raises:
            PermissionError: If the model requested an undeclared tool.
        """
        name = request.tool_call["name"]
        if name not in self.allowed_tools:
            raise PermissionError(
                f"Tool is not authorized for this participant: {name}"
            )
        return await handler(request)


def create_agents(
    catalog: Catalog,
    models: Mapping[str, BaseChatModel],
    *,
    response_schemas: Mapping[str, type[BaseModel]],
) -> dict[str, Agent]:
    """Create one LangGraph agent per participant with explicit model injection.

    Args:
        catalog: Validated fixed participant catalog.
        models: Model instance indexed by participant ID.
        response_schemas: Structured response schema indexed by participant ID.

    Returns:
        Compiled agents indexed by participant ID.

    Raises:
        ValueError: If model or schema IDs differ from the catalog, or tools
            have no bound implementation.
    """
    ids = set(catalog.participants)
    if set(models) != ids:
        raise ValueError(
            "Models must exactly match participants: "
            f"expected={sorted(ids)}, received={sorted(models)}"
        )
    if set(response_schemas) != ids:
        raise ValueError(
            "Response schemas must exactly match participants: "
            f"expected={sorted(ids)}, received={sorted(response_schemas)}"
        )

    agents: dict[str, Agent] = {}
    specialist_ids = ", ".join(item.id for item in catalog.specialists)
    for participant in catalog.participants.values():
        registry = {**TOOLS}
        missing_tools = set(participant.tools) - set(registry)
        if missing_tools:
            raise ValueError(
                f"Catalog tools have no bound implementation: {sorted(missing_tools)}"
            )
        tools = [registry[name] for name in participant.tools]
        allowed_tools = frozenset(participant.tools)
        schema = response_schemas[participant.id]
        compiled = create_agent(
            model=models[participant.id],
            name=participant.id,
            system_prompt=PARTICIPANT_SYSTEM_PROMPT.format(
                description=participant.description, specialist_ids=specialist_ids
            ),
            tools=tools,
            state_schema=SkillsAgentState,
            middleware=[
                ToolBoundaryMiddleware(
                    allowed_tools,
                    response_tool_name=schema.__name__,
                    required_tools=tuple(
                        tool.name
                        for tool in tools
                        if tool.metadata
                        and tool.metadata.get(REQUIRED_TOOL_METADATA_KEY) is True
                    ),
                ),
            ],
            response_format=ToolStrategy(schema, handle_errors=False),
            checkpointer=False,
        )
        agents[participant.id] = cast(Agent, compiled)
    return agents


def _tool_name(tool_definition: BaseTool | dict[str, object]) -> str:
    """Return a tool name from a LangChain tool or provider schema.

    Args:
        tool_definition: Tool exposed in a model request.

    Returns:
        Declared tool name.

    Raises:
        ValueError: If the schema does not expose a tool name.
    """
    if isinstance(tool_definition, BaseTool):
        return tool_definition.name
    name = tool_definition.get("name")
    if isinstance(name, str):
        return name
    function = tool_definition.get("function")
    if isinstance(function, dict) and isinstance(function.get("name"), str):
        return function["name"]
    raise ValueError("A model tool has no declared name.")
