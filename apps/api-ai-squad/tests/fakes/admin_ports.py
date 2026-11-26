"""Recording fakes of the admin integration ports (cache, RAG bridge, executable view)."""

from collections.abc import Sequence
from dataclasses import dataclass, field

from app.modules.admin.application.ports.integrations import CastAdvisorError, ExecutableWorkflow
from app.modules.admin.application.ports.library import SliceChange
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.json_types import JsonObject
from app.modules.admin.domain.scope import LibraryScope

_JSON_SCHEMA_TYPES = {"object", "array", "string", "number", "integer", "boolean", "null"}


@dataclass
class RecordingCatalogChangeListener:
    calls: list[tuple[EntityKind, str, LibraryScope]] = field(default_factory=list)
    fail: bool = False

    async def changed(self, kind: EntityKind, slug: str, scope: LibraryScope) -> None:
        if self.fail:
            raise RuntimeError("cache unavailable")
        self.calls.append((kind, slug, scope))


@dataclass
class RecordingDossierSliceSync:
    calls: list[tuple[int, LibraryScope, tuple[SliceChange, ...]]] = field(default_factory=list)
    statuses: dict[int, str] = field(default_factory=dict)
    removed: list[tuple[int, tuple[str, ...]]] = field(default_factory=list)
    fail: bool = False

    async def slices_changed(
        self, dossier_id: int, scope: LibraryScope, changes: Sequence[SliceChange]
    ) -> None:
        if self.fail:
            raise RuntimeError("ingestion unavailable")
        self.calls.append((dossier_id, scope, tuple(changes)))

    async def slices_removed(self, dossier_id: int, filenames: Sequence[str]) -> None:
        if self.fail:
            raise RuntimeError("ingestion unavailable")
        self.removed.append((dossier_id, tuple(filenames)))

    async def ingestion_status(self, dossier_id: int) -> str | None:
        return self.statuses.get(dossier_id)


@dataclass
class InMemoryExecutableWorkflowView:
    workflows: dict[int, ExecutableWorkflow] = field(default_factory=dict)

    async def get(self, squad_version_id: int, scope: LibraryScope) -> ExecutableWorkflow | None:
        return self.workflows.get(squad_version_id)


class SimpleSchemaChecker:
    """Minimal structural check: ``type`` names and nested ``properties`` must be valid."""

    def problems(self, schema: JsonObject) -> list[str]:
        problems: list[str] = []
        self._check(schema, "$", problems)
        return problems

    def _check(self, schema: JsonObject, path: str, problems: list[str]) -> None:
        kind = schema.get("type")
        if kind is not None and kind not in _JSON_SCHEMA_TYPES:
            problems.append(f"{path}: unknown type {kind!r}")
        properties = schema.get("properties")
        if properties is None:
            return
        if not isinstance(properties, dict):
            problems.append(f"{path}.properties must be an object")
            return
        for name, sub in properties.items():
            if isinstance(sub, dict):
                self._check(sub, f"{path}.{name}", problems)
            else:
                problems.append(f"{path}.{name} must be a schema object")


@dataclass
class ScriptedCastAdvisor:
    """``CastAdvisor`` that returns ``output`` (or raises ``error``) and records each call."""

    output: JsonObject = field(default_factory=lambda: {"escolhas": []})
    error: str | None = None
    calls: list[tuple[str, str, str, JsonObject]] = field(default_factory=list)

    async def advise(
        self, system: str, user: str, schema_name: str, schema: JsonObject
    ) -> JsonObject:
        self.calls.append((system, user, schema_name, schema))
        if self.error is not None:
            raise CastAdvisorError(self.error)
        return self.output
