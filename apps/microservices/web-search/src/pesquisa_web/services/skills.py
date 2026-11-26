"""Invocation state copied from Crew without activating skills."""

from typing import NotRequired

from langchain.agents.middleware import AgentState


class SkillsAgentState(AgentState):
    """Retain the invocation's text files without a filesystem backend.

    Attributes:
        files: Optional text files belonging to this invocation.
    """

    files: NotRequired[dict[str, str]]
