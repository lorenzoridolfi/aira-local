"""Integration-only Lambda handler using deterministic participant models."""

from dataclasses import replace
from pathlib import Path

from fakes import ScriptedChatModel
from scenarios import workflow_scripts

from domain.events import SQSEvent
from domain.models import JSONObject, ParticipantDefinition
from infrastructure.configuration import load_deployment_configuration
from infrastructure.postgres_checkpoints import open_checkpointer
from services.lambda_handler import _create_output_publisher, process_event
from services.repository_factory import create_repository


def handler(event: JSONObject, context: object) -> JSONObject:
    """Execute one deployed MiniStack batch without an external model call.

    Args:
        event: Raw SQS Lambda event.
        context: Unused Lambda invocation context.

    Returns:
        SQS partial batch failure response.
    """
    del context
    envelope = SQSEvent.model_validate(event)
    configuration = load_deployment_configuration()
    runtime = configuration.runtime
    if runtime is None:
        raise ValueError("Lambda requires runtime configuration.")
    maximum_step_limit = runtime.maximum_step_limit
    lease_seconds = runtime.request_lease_seconds
    database_url = configuration.postgres.url
    project_root = Path(__file__).resolve().parent
    request = envelope.Records[0].request(maximum_step_limit=maximum_step_limit)
    scripts = workflow_scripts(request.session_id)

    def model_factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Create the scripted model assigned to one participant.

        Args:
            participant: Participant requesting its model.

        Returns:
            Isolated deterministic chat model.
        """
        return ScriptedChatModel(
            messages=iter(scripts[participant.id]),
            disable_streaming=True,
        )

    repository = create_repository(configuration.postgres)
    try:
        with open_checkpointer(database_url) as checkpointer:
            return process_event(
                envelope,
                maximum_step_limit=maximum_step_limit,
                lease_seconds=lease_seconds,
                project_root=project_root,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=model_factory,
                output_publisher=_create_output_publisher(runtime),
                memory_configuration=replace(configuration, rag=None),
            )
    finally:
        repository.close()
