"""``Artifact``: the full output of a participant task. Steps keep only its id."""

import json
from dataclasses import dataclass
from datetime import datetime

from app.shared.domain.ids import EntityId

from .json_types import JsonObject
from .run import require_aware

JSON_CONTENT_TYPE = "application/json"


@dataclass(frozen=True, slots=True)
class Artifact:
    id: EntityId
    run_id: EntityId
    step_id: EntityId
    content_type: str
    content: JsonObject
    size_bytes: int
    created_at: datetime

    @classmethod
    def create(
        cls,
        *,
        artifact_id: EntityId,
        run_id: EntityId,
        step_id: EntityId,
        content: JsonObject,
        now: datetime,
        content_type: str = JSON_CONTENT_TYPE,
    ) -> "Artifact":
        require_aware(now, "now")
        encoded = json.dumps(content, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return cls(
            id=artifact_id,
            run_id=run_id,
            step_id=step_id,
            content_type=content_type,
            content=content,
            size_bytes=len(encoded),
            created_at=now,
        )
