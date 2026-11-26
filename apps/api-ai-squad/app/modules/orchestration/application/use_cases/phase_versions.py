"""``ListPhaseVersions``: the versions of a phase's document (spec versao-da-fase-refeita, VER-03).

The current version is the live ``PHASE`` step of the phase (when it closed): number
``superseded + 1``. The superseded ones were kept by the rewind (VER-01). Newest first. 404 for a
session of another tenant, as the detail; an unknown phase or one never closed answers ``[]``.
"""

from app.modules.orchestration.application.ports.inbound.session_actions import (
    PhaseDocumentVersion,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.step import StepKind, StepStatus
from app.shared.application.principal import Principal
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import ValidationError
from app.shared.domain.ids import EntityId

from ._common import RUNS_READ, load_owned_session


class ListPhaseVersionsUseCase:
    def __init__(self, *, uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork]) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, run_id: EntityId, phase_key: str, principal: Principal
    ) -> list[PhaseDocumentVersion]:
        principal.require_scope(RUNS_READ)
        async with self._uow_factory() as uow:
            await load_owned_session(uow, run_id, principal)
            superseded = await uow.phase_versions.list_for_phase(run_id, phase_key)
            steps = await uow.steps.list_for_phase(
                run_id, workflow_step_key=phase_key, kind=StepKind.PHASE
            )
            out: list[PhaseDocumentVersion] = []
            live = next(
                (
                    s
                    for s in steps
                    if s.status is StepStatus.SUCCEEDED and s.artifact_id is not None
                ),
                None,
            )
            if live is not None and live.artifact_id is not None:
                artifact = await uow.artifacts.get(live.artifact_id)
                if artifact is not None:
                    out.append(
                        PhaseDocumentVersion(
                            version=len(superseded) + 1,
                            text=_text(artifact.content),
                            created_at=live.finished_at or live.started_at,
                            superseded_at=None,
                        )
                    )
        out += [
            PhaseDocumentVersion(
                version=v.version,
                text=_text(v.content),
                created_at=v.created_at,
                superseded_at=v.superseded_at,
            )
            for v in superseded
        ]
        return out


def _text(content: JsonObject) -> str:
    """The document's markdown; ``""`` when the stored content has another shape."""
    try:
        return PhaseArtifactContent.from_json(content).text
    except ValidationError:
        return ""
