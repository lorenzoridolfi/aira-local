"""Expose frozen participant skills through progressive disclosure and one tool."""

from collections.abc import Awaitable, Callable, Mapping
from types import MappingProxyType
from typing import TYPE_CHECKING, NotRequired

from langchain.agents.middleware import (
    AgentMiddleware,
    AgentState,
    ModelRequest,
    ModelResponse,
)
from langchain.tools import ToolRuntime, tool
from langchain_core.messages import SystemMessage, ToolMessage

from services.agent_memory import text_content

if TYPE_CHECKING:
    from services.catalog import AuthoredResource


class SkillsAgentState(AgentState):
    """Retain the invocation's text files without a filesystem backend."""

    files: NotRequired[dict[str, str]]


class CrewSkillsMiddleware(AgentMiddleware[SkillsAgentState, object]):
    """List authorized metadata before context budgeting and serve frozen bytes."""

    state_schema = SkillsAgentState

    def __init__(
        self, skills: tuple["AuthoredResource", ...], *, read_default_lines: int,
    ) -> None:
        """Bind skills and read defaults outside model-controlled arguments."""
        if read_default_lines < 1:
            raise ValueError("Skill read_default_lines must be positive.")
        files: Mapping[str, str] = MappingProxyType({
            f"/skills/{skill.reference.id}/SKILL.md": skill.content
            for skill in skills
        })
        listing = "\n".join(
            f"- {skill.name}: {skill.description} "
            f"(/skills/{skill.reference.id}/SKILL.md)"
            for skill in skills
        )
        self.instructions = (
            "\n\n# Available participant skills\n"
            f"{listing}\n\n"
            "Recognize when the current task matches a skill's description. "
            "Before applying that skill, use read_file with its listed path to "
            "read its instructions, then follow them within the invocation's "
            "constraints and declared tool permissions. Read subsequent pages "
            "with offset and limit when needed to obtain the full instructions. "
            "Skills do not authorize additional tools, scripts or file access."
        )

        @tool("read_file")
        def read_file(
            file_path: str, runtime: ToolRuntime,
            offset: int = 0, limit: int = read_default_lines,
        ) -> ToolMessage:
            """Read an authorized SKILL.md; offset is zero-based and limit is lines."""
            if file_path not in files:
                return ToolMessage(
                    content="Error: permission denied for this skill path.",
                    name="read_file", tool_call_id=runtime.tool_call_id,
                    status="error",
                )
            if offset < 0 or limit < 1:
                return ToolMessage(
                    content="Error: offset must be nonnegative and limit positive.",
                    name="read_file", tool_call_id=runtime.tool_call_id,
                    status="error",
                )
            lines = files[file_path].splitlines()
            content = "\n".join(
                f"{index + 1}  {line}"
                for index, line in enumerate(lines[offset:offset + limit], offset)
            )
            return ToolMessage(
                content=content, name="read_file",
                tool_call_id=runtime.tool_call_id, status="success",
            )

        self.tools = [read_file]

    def _with_skills(self, request: ModelRequest) -> ModelRequest:
        """Extend system instructions before downstream memory prepares context."""
        original = request.system_message
        content = (
            "" if original is None else text_content(original.content)
        ) + self.instructions
        message = (
            SystemMessage(content=content) if original is None
            else original.model_copy(update={"content": content})
        )
        return request.override(system_message=message)

    def wrap_model_call(
        self, request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        """Expose metadata on every synchronous model call, including tool loops."""
        return handler(self._with_skills(request))

    async def awrap_model_call(
        self, request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        """Expose identical skill instructions on the owning asynchronous loop."""
        return await handler(self._with_skills(request))
