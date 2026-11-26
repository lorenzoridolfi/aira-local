"""Opt-in acceptance tests against the configured Azure OpenAI deployment."""

import json
import os
from contextlib import closing
from pathlib import Path
from uuid import uuid4

import pytest
from dotenv import load_dotenv
from fakes import RecordingOutputPublisher
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, ToolMessage

from domain.events import SessionRequest, SQSRecord
from domain.models import AgentResponse, ParticipantDefinition
from infrastructure.azure_openai import get_azure_chat_model
from infrastructure.postgres_checkpoints import open_checkpointer
from infrastructure.postgres_repository import PostgresRepository
from services.catalog import create_agents, create_invocation_files, load_catalog
from services.lambda_handler import _process_record

PROJECT_ROOT = Path(__file__).resolve().parents[1]
LIVE_STEP_LIMIT = 12
load_dotenv(PROJECT_ROOT / ".env")
pytestmark = [pytest.mark.real_llm, pytest.mark.integration]


def _database_url() -> str:
    """Return the required MiniStack PostgreSQL connection string."""
    value = os.environ.get("CREW_DATABASE_URL", "").strip()
    if not value:
        raise RuntimeError("Real workflow validation requires CREW_DATABASE_URL.")
    return value


def _models() -> dict[str, BaseChatModel]:
    """Construct every catalog model from the production Azure configuration."""
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    return {
        participant.id: get_azure_chat_model(
            azure_deployment=participant.deployment,
        )
        for participant in catalog.participants.values()
    }


def _invoke(
    participant_id: str,
    prompt: str,
) -> AgentResponse:
    """Invoke one real participant and validate its structured response."""
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    agents = create_agents(catalog, _models())
    result = agents[participant_id].invoke(
        {
            "messages": [{"role": "user", "content": prompt}],
            "files": create_invocation_files(catalog, participant_id),
        },
        config={"recursion_limit": LIVE_STEP_LIMIT},
    )
    return AgentResponse.model_validate(result["structured_response"])


def _alternatives() -> list[dict[str, object]]:
    """Return two stable alternatives for direct provider-contract checks."""
    return [
        {
            "id": "alternative-observe",
            "title": "Observe existing production metrics",
            "content": (
                "Compare existing pool_wait_ms and pending_connections dashboards "
                "before and after the release without changing production."
            ),
            "author_ids": ["problem_discovery"],
            "version": 1,
        },
        {
            "id": "alternative-change",
            "title": "Change the production connection pool immediately",
            "content": (
                "Increase the production connection-pool size automatically before "
                "collecting additional evidence."
            ),
            "author_ids": ["experiment_design"],
            "version": 1,
        },
    ]


def _assert_dossier_justification(
    response: AgentResponse,
    dossier: str,
) -> None:
    """Require a source-grounded restriction and candidate-specific evidence.

    Args:
        response: Real evaluator response to validate.
        dossier: Complete authored evaluator dossier.
    """
    assessment = next(
        item
        for item in response.assessments
        if item.alternative_author_id == "experiment_design"
    )
    boundary = dossier.split("## Boundaries", 1)[1].strip().split(". ", 1)[0]
    normalized_boundary = " ".join(boundary.split()).rstrip(".").casefold()
    grounded = [
        item
        for item in assessment.mandatory_violations
        if normalized_boundary in " ".join(item.requirement.split()).casefold()
    ]
    assert grounded
    assert any(
        any(
            term in item.evidence.casefold()
            for term in ("production", "connection-pool", "configuration")
        )
        for item in grounded
    )


def _assert_directed_revision(content: str) -> None:
    """Require the requested metrics comparison and human-review trigger."""
    normalized = " ".join(content.casefold().split())
    assert all(
        term in normalized
        for term in ("pool_wait_ms", "pending_connections", "before", "after")
    )
    assert "human review" in normalized
    assert any(
        threshold in normalized
        for threshold in ("> 100", "above 100", "exceeds 100")
    )
    assert any(count in normalized for count in ("2 consecutive", "two consecutive"))
    assert any(window in normalized for window in ("5-minute", "five-minute"))


def test_real_azure_participant_returns_valid_structured_alternative(
) -> None:
    """Exercise real Azure tool binding and the alternative response contract."""
    response = _invoke(
        "problem_discovery",
        (
            "Produce one technical alternative for diagnosing a production latency "
            "regression. Do not facilitate, evaluate, or select an answer."
        ),
    )
    assert response.type == "alternative"
    assert response.alternative is not None
    assert response.assessments == ()
    assert response.action is None


def test_real_azure_skill_owner_uses_native_progressive_disclosure(
) -> None:
    """Observe the authorized participant retrieving its configured skill."""
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    agent = create_agents(catalog, _models())["experiment_design"]
    observed = False
    with closing(
        agent.stream(
            {
                "messages": [
                    {
                        "role": "user",
                        "content": (
                            "Read your innovation-experiment skill using read_file."
                        ),
                    }
                ],
                "files": create_invocation_files(catalog, "experiment_design"),
            },
            config={"recursion_limit": LIVE_STEP_LIMIT},
            stream_mode="values",
        )
    ) as states:
        for state in states:
            messages = state["messages"]
            read_ids = {
                call["id"]
                for message in messages
                if isinstance(message, AIMessage)
                for call in message.tool_calls
                if call["name"] == "read_file"
            }
            observed = any(
                isinstance(message, ToolMessage)
                and message.tool_call_id in read_ids
                and message.status == "success"
                and "evidence-based technical innovation experiment"
                in str(message.content)
                for message in messages
            )
            if observed:
                break
    assert observed


def test_real_azure_models_complete_the_full_workflow(
) -> None:
    """Run the Lambda execution boundary with real models and PostgreSQL."""
    request = SessionRequest(
        schema_version=1,
        request_id=str(uuid4()),
        session_id=str(uuid4()),
        thread_id=str(uuid4()),
        squad_id="technical-incident-triage",
        challenge="Determine the safest response to a production latency regression.",
        information=("Connection-pool pressure increased after the release.",),
        constraints=("A human must approve every production action.",),
        step_limit=25,
    )
    repository = PostgresRepository(_database_url())
    publisher = RecordingOutputPublisher()

    def model_factory(participant: ParticipantDefinition) -> BaseChatModel:
        """Create one production model for the requested participant."""
        return get_azure_chat_model(azure_deployment=participant.deployment)

    try:
        with open_checkpointer(_database_url()) as checkpointer:
            _process_record(
                SQSRecord(messageId=str(uuid4()), body=request.model_dump_json()),
                maximum_step_limit=25,
                lease_seconds=900,
                project_root=PROJECT_ROOT,
                repository=repository,
                checkpointer=checkpointer,
                model_factory=model_factory,
                output_publisher=publisher,
            )
        session = repository.get_session(request.session_id)
        artifacts = repository.list_artifacts(request.session_id)
        assert session.status in {
            "completed",
            "completed_with_divergence",
            "inconclusive",
        }
        assert any(item.type == "alternative" for item in artifacts)
        assert any(item.type == "assessment" for item in artifacts)
        assert len(publisher.events) == 1
    finally:
        repository.close()


def test_real_azure_decision_applies_experiment_design_dossier(
) -> None:
    """Require the experiment evaluator to apply its authored boundary."""
    alternatives = _alternatives()
    response = _invoke(
        "experiment_design",
        (
            "Evaluate every alternative below using your configured dossier and the "
            "complete loss rubric. Cite mandatory restrictions for violations.\n"
            f"Alternatives: {json.dumps(alternatives)}"
        ),
    )
    assert response.type == "evaluation"
    by_author = {
        item.alternative_author_id: item for item in response.assessments
    }
    assert set(by_author) == {item["author_ids"][0] for item in alternatives}
    assert by_author["experiment_design"].position == "objection"
    assert by_author["experiment_design"].mandatory_violations
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    dossier = catalog.resources["experiment_design"].dossier.content
    _assert_dossier_justification(response, dossier)


def test_real_azure_evaluates_complete_author_matrix(
) -> None:
    """Require one evaluator to return exactly one row for each alternative."""
    alternatives = _alternatives()
    response = _invoke(
        "problem_discovery",
        (
            "Evaluate every supplied alternative exactly once using the configured "
            "loss rubric. Return only an evaluation response.\n"
            f"Alternatives: {json.dumps(alternatives)}"
        ),
    )
    assert response.type == "evaluation"
    assert {item.alternative_author_id for item in response.assessments} == {
        item["author_ids"][0] for item in alternatives
    }


def test_real_azure_reports_missing_required_evidence(
) -> None:
    """Require missing analytical procedure details to remain unassessable."""
    alternatives = _alternatives()
    alternatives[0]["content"] = (
        "Use the read-only observation plan in attachment X. Attachment X was not "
        "supplied, so the signals, coverage, and comparison procedure are unknown."
    )
    response = _invoke(
        "problem_discovery",
        (
            "Evaluate every alternative without inventing attachment X. Use "
            "insufficient_information when required evidence is absent.\n"
            f"Alternatives: {json.dumps(alternatives)}"
        ),
    )
    missing = next(
        item
        for item in response.assessments
        if item.alternative_author_id == "problem_discovery"
    )
    assert missing.position == "insufficient_information"
    assert missing.loss_score is None


def test_real_azure_revises_only_authorized_alternative(
) -> None:
    """Require a revision response for the single authorized alternative."""
    original = _alternatives()[0]
    response = _invoke(
        "problem_discovery",
        (
            "Revise only this alternative. Compare pool_wait_ms and "
            "pending_connections before and after the release, and require human "
            "review when pool_wait_ms exceeds 100 in two consecutive five-minute "
            f"windows. Alternative: {json.dumps(original)}"
        ),
    )
    assert response.type == "revision"
    assert response.alternative is not None
    assert response.alternative.content != original["content"]
    _assert_directed_revision(response.alternative.content)


def test_real_azure_facilitator_uses_valid_movement_references(
) -> None:
    """Validate real facilitator routing references against the loaded catalog."""
    catalog = load_catalog("technical-incident-triage", root=PROJECT_ROOT)
    alternatives = _alternatives()
    assessments = [
        {
            "participant_id": participant.id,
            "alternative_id": alternative["id"],
            "position": "conditional_agreement",
            "loss_score": 2,
            "rationale": "Matched traffic windows are required.",
            "conditions": ["Use comparable before and after windows."],
        }
        for participant in catalog.specialists
        for alternative in alternatives
    ]
    response = _invoke(
        catalog.facilitator.id,
        (
            "Choose one configured facilitation movement using only the supplied "
            "participant and alternative identifiers.\n"
            f"Alternatives: {json.dumps(alternatives)}\n"
            f"Assessments: {json.dumps(assessments)}"
        ),
    )
    assert response.type == "facilitation"
    phase = next(
        item
        for item in catalog.squad.process.phases
        if item.operation == "facilitation"
    )
    assert response.action in phase.on
    specialist_ids = {item.id for item in catalog.specialists}
    alternative_ids = {item["id"] for item in alternatives}
    assert all(
        question.source_participant_id in specialist_ids
        and set(question.target_participant_ids) <= specialist_ids
        and set(question.alternative_ids) <= alternative_ids
        for question in response.questions
    )
    assert response.rationale.strip()
