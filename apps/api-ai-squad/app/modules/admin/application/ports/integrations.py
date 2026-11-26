"""Ports to the other modules, implemented in ``app.bootstrap`` (the admin never imports
``orchestration`` or ``dossiers``)."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.json_types import JsonObject
from app.modules.admin.domain.scope import LibraryScope

from .library import SliceChange


@dataclass(frozen=True, slots=True)
class ExecutableMethod:
    participant_key: str
    method_key: str
    method_name: str
    output_schema: JsonObject


@dataclass(frozen=True, slots=True)
class ExecutableStep:
    key: str
    name: str
    goal: str
    completion_criteria: str
    max_delegations: int
    methods: tuple[ExecutableMethod, ...]


@dataclass(frozen=True, slots=True)
class ExecutableWorkflow:
    """A squad version exactly as the engine will run it (never the LLM ``model``)."""

    workflow_id: int
    key: str
    version: int
    name: str
    steps: tuple[ExecutableStep, ...]


class ExecutableWorkflowView(Protocol):
    async def get(self, squad_version_id: int, scope: LibraryScope) -> ExecutableWorkflow | None:
        """The engine's projection of that squad version; ``None`` if it cannot run."""
        ...


class CatalogChangeListener(Protocol):
    async def changed(self, kind: EntityKind, slug: str, scope: LibraryScope) -> None:
        """Called after a committed write; e.g. invalidates the engine's catalog cache."""
        ...


class DossierSliceSync(Protocol):
    """Bridge to the RAG: the dossier of the admin is the dossier of the ``dossiers`` module."""

    async def slices_changed(
        self, dossier_id: int, scope: LibraryScope, changes: Sequence[SliceChange]
    ) -> None:
        """Schedule the (re)ingestion of the slices that got a new version."""
        ...

    async def slices_removed(self, dossier_id: int, filenames: Sequence[str]) -> None:
        """Forget the RAG documents of slices that left the dossier (removed or moved)."""
        ...

    async def ingestion_status(self, dossier_id: int) -> str | None:
        """``READY`` / ``INGESTING`` / ``FAILED`` of the dossier in the RAG, if known."""
        ...


class SchemaChecker(Protocol):
    def problems(self, schema: JsonObject) -> list[str]:
        """Why ``schema`` is not a well-formed JSON Schema (empty when it is)."""
        ...


class CastAdvisorError(Exception):
    """The model call failed (provider error, timeout, unusable answer). The message is for
    the log only: provider errors often name endpoints, deployments and models."""


class CastAdvisor(Protocol):
    """The LLM behind the Studio's cast suggestion (AD-22), implemented over the engine's
    ``LlmGateway`` in ``app.bootstrap``."""

    async def advise(
        self, system: str, user: str, schema_name: str, schema: JsonObject
    ) -> JsonObject:
        """One structured-output call (strict ``schema``); the decoded JSON object. Raises
        :class:`CastAdvisorError` on failure."""
        ...
