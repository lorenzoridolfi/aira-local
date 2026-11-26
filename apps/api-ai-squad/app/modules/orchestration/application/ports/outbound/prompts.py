"""Prompt templates (versioned text files, FONTE §12)."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class PromptTemplate:
    name: str
    version: int
    text: str

    @property
    def id(self) -> str:
        """Identifier stored in ``RunStep.prompt_version`` for auditing."""
        return f"{self.name}@v{self.version}"


class PromptRepository(Protocol):
    def get(self, name: str) -> PromptTemplate:
        """The current version of template ``name``; ``NotFoundError`` if unknown."""
        ...
