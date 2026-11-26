"""Explicit JSON encoding of the catalog types kept in the Redis cache (no pickle).

``CODEC_VERSION`` is part of every cache key: changing the encoding (or the domain types it
mirrors) must bump it, so entries written by an older deploy are never decoded.
"""

from datetime import datetime
from typing import Any, cast

from app.modules.orchestration.application.ports.outbound.catalog import WorkflowVersionInfo
from app.modules.orchestration.domain.catalog import Method, Participant
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.workflow import (
    HumanReview,
    MethodRef,
    Workflow,
    WorkflowStep,
)

# ``v2``: ``WorkflowStep.gate`` (the kind of the session gate, HITL-07).
# ``v3``: ``Workflow.deliverable_layout`` (the layout the room draws, v4_0013).
CODEC_VERSION = "v3"


def encode_workflow(workflow: Workflow) -> dict[str, Any]:
    return {
        "id": workflow.id,
        "key": workflow.key,
        "version": workflow.version,
        "name": workflow.name,
        "is_active": workflow.is_active,
        "deliverable_layout": (
            dict(workflow.deliverable_layout) if workflow.deliverable_layout else None
        ),
        "steps": [
            {
                "ordinal": step.ordinal,
                "key": step.key,
                "goal": step.goal,
                "completion_criteria": step.completion_criteria,
                "max_delegations": step.max_delegations,
                "name": step.name,
                "role_guidance": dict(step.role_guidance),
                "human_review": step.human_review.value,
                "gate": step.gate,
                "allowed_methods": sorted(
                    [ref.participant_key, ref.method_key] for ref in step.allowed_methods
                ),
            }
            for step in workflow.steps
        ],
    }


def decode_workflow(data: dict[str, Any]) -> Workflow:
    return Workflow(
        id=int(data["id"]),
        key=str(data["key"]),
        version=int(data["version"]),
        name=str(data["name"]),
        is_active=bool(data["is_active"]),
        deliverable_layout=data.get("deliverable_layout"),
        steps=tuple(
            WorkflowStep(
                ordinal=int(step["ordinal"]),
                key=str(step["key"]),
                goal=str(step["goal"]),
                completion_criteria=str(step["completion_criteria"]),
                max_delegations=int(step["max_delegations"]),
                name=str(step["name"]),
                role_guidance={str(k): str(v) for k, v in step["role_guidance"].items()},
                human_review=HumanReview(step["human_review"]),
                gate=step["gate"],
                allowed_methods=frozenset(
                    MethodRef(participant_key=str(p), method_key=str(m))
                    for p, m in step["allowed_methods"]
                ),
            )
            for step in data["steps"]
        ),
    )


def encode_participant(participant: Participant) -> dict[str, Any]:
    return {
        "id": participant.id,
        "key": participant.key,
        "version": participant.version,
        "name": participant.name,
        "description": participant.description,
        "system_prompt": participant.system_prompt,
        "max_tool_calls": participant.max_tool_calls,
        "methods": [
            {
                "id": method.id,
                "key": method.key,
                "name": method.name,
                "description": method.description,
                "instructions": method.instructions,
                "output_schema": method.output_schema,
                "uses_dossier": method.uses_dossier,
            }
            for method in participant.methods
        ],
    }


def decode_participant(data: dict[str, Any]) -> Participant:
    return Participant(
        id=int(data["id"]),
        key=str(data["key"]),
        version=int(data["version"]),
        name=str(data["name"]),
        description=str(data["description"]),
        system_prompt=str(data["system_prompt"]),
        max_tool_calls=int(data["max_tool_calls"]),
        methods=tuple(
            Method(
                id=int(method["id"]),
                key=str(method["key"]),
                name=str(method["name"]),
                description=str(method["description"]),
                instructions=str(method["instructions"]),
                output_schema=cast(JsonObject, method["output_schema"]),
                uses_dossier=bool(method["uses_dossier"]),
            )
            for method in data["methods"]
        ),
    )


def encode_version_info(info: WorkflowVersionInfo) -> dict[str, Any]:
    return {
        "workflow_id": info.workflow_id,
        "key": info.key,
        "version": info.version,
        "name": info.name,
        "status": info.status,
        "is_active": info.is_active,
        "created_at": info.created_at.isoformat(),
        "published_at": None if info.published_at is None else info.published_at.isoformat(),
    }


def decode_version_info(data: dict[str, Any]) -> WorkflowVersionInfo:
    published_at = data["published_at"]
    return WorkflowVersionInfo(
        workflow_id=int(data["workflow_id"]),
        key=str(data["key"]),
        version=int(data["version"]),
        name=str(data["name"]),
        status=str(data["status"]),
        is_active=bool(data["is_active"]),
        created_at=datetime.fromisoformat(data["created_at"]),
        published_at=None if published_at is None else datetime.fromisoformat(published_at),
    )
