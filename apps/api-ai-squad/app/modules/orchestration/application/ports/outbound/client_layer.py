"""Port of the client layer the engine reads when a squad personalizes (``squad.personalizar``).

The layer is written by the admin (``/squad/clients/{tenant}/layer``); the composition root
adapts it here, so the engine never imports the admin module.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol


class ClientReferenceScope(StrEnum):
    CLIENT = "cliente"
    SQUAD = "squad"


@dataclass(frozen=True, slots=True)
class ClientReference:
    """One guidelines text or document of the run's customer."""

    scope: ClientReferenceScope
    guidelines: bool
    title: str
    description: str
    body: str


class ClientLayerSource(Protocol):
    async def references(self, *, tenant_id: str, squad_slug: str) -> Sequence[ClientReference]:
        """The customer's own layer, then the layer of ``squad_slug`` for that customer;
        guidelines first in each. Empty when the customer has none."""
        ...
