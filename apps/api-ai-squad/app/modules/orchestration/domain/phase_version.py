"""A superseded version of a phase's document (spec ``api-ai-squad-v4-versao-da-fase-refeita``).

When the user redoes a session from a phase K (CTX-09), the worker copies the ``PHASE`` artifact
of every closed phase ≥ K here before deleting its steps (VER-01): the redone phase becomes the
next version and the old one stays readable in the room (VER-03/06). The engine never reads
these rows (VER-04): only the live ``PHASE`` step feeds the next phases and the deliverable.
"""

from dataclasses import dataclass
from datetime import datetime

from app.shared.domain.ids import EntityId

from .json_types import JsonObject


@dataclass(frozen=True, slots=True)
class PhaseVersion:
    run_id: EntityId
    phase_key: str
    #: 1-based; the live phase is ``max(version) + 1``.
    version: int
    #: The ``PHASE`` artifact content as it was (``PhaseArtifactContent.to_json``).
    content: JsonObject
    #: When this version was produced (the ``finished_at`` of its ``PHASE`` step).
    created_at: datetime
    #: When the redo replaced it.
    superseded_at: datetime
