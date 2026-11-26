"""Participant contracts copied from the Crew profile without memory or skills."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["specialist", "facilitator"]


class ParticipantDefinition(BaseModel):
    """Validated configuration for one fixed workflow participant.

    Attributes:
        id: Stable participant identifier.
        description: Participant purpose and perspective used in its system prompt.
        role: Fixed workflow role.
        tools: Allowed tool names.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    description: str = Field(min_length=1)
    role: Role
    tools: tuple[str, ...]
