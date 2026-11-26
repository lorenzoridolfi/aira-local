from datetime import datetime

import pytest

from app.modules.orchestration.domain.json_types import JsonValue
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_summary import (
    SessionStatus,
    SessionSummary,
    challenge_from_input,
    legacy_status,
)
from app.shared.domain.errors import ValidationError

from .conftest import RUN_ID, T0


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (RunStatus.QUEUED, "running"),
        (RunStatus.RUNNING, "running"),
        (RunStatus.WAITING_HUMAN, "awaiting"),
        (RunStatus.PAUSED, "paused"),
        (RunStatus.COMPLETED, "done"),
        (RunStatus.FAILED, "error"),
        (RunStatus.CANCELLED, "interrupted"),
    ],
)
def test_legacy_status_maps_every_run_status(status: RunStatus, expected: str) -> None:
    assert legacy_status(status) == expected
    assert legacy_status(status) is SessionStatus(expected)


def test_every_run_status_has_a_legacy_word() -> None:
    # ``queued`` is the one word that also needs the queue position (FILA-10).
    words = {legacy_status(s) for s in RunStatus} | {legacy_status(RunStatus.QUEUED, 1)}
    assert words == set(SessionStatus)


@pytest.mark.parametrize(("position", "expected"), [(1, "queued"), (3, "queued"), (0, "running")])
def test_a_queued_run_with_runs_ahead_is_queued(position: int, expected: str) -> None:
    """FILA-10/15: ``queued`` only with someone ahead; a run the worker has not picked up yet
    (nobody ahead) is still shown as running."""
    assert legacy_status(RunStatus.QUEUED, queue_position=position) == expected


@pytest.mark.parametrize("status", [s for s in RunStatus if s is not RunStatus.QUEUED])
def test_the_position_only_matters_for_a_queued_run(status: RunStatus) -> None:
    assert legacy_status(status, queue_position=2) is legacy_status(status)


@pytest.mark.parametrize(
    ("run_input", "expected"),
    [
        (
            {"challenge": "  Vale entrar no crédito rural?  ", "tema": "crédito"},
            "Vale entrar no crédito rural?",
        ),
        ({"tema": "crédito", "challenge": "o desafio"}, "o desafio"),
        ({"briefing": "lançar produto"}, "lançar produto"),
        ({"n": 3, "flag": True, "pergunta": "vale a pena?"}, "vale a pena?"),
        ({"challenge": 42, "pergunta": "fallback"}, "fallback"),
        ({"challenge": "   ", "tema": "  "}, ""),
        ({"challenge": ["a"], "obj": {"challenge": "aninhado"}}, ""),
        ({"challenge": None}, ""),
        ({}, ""),
    ],
)
def test_challenge_from_input(run_input: dict[str, JsonValue], expected: str) -> None:
    assert challenge_from_input(run_input) == expected


def test_of_run_builds_the_card() -> None:
    summary = SessionSummary.of_run(
        run_id=RUN_ID,
        squad_name="Comitê de Oportunidades",
        workflow_key="opportunity-committee",
        recipe="crisis-committee",
        run_input={"challenge": "Expandir para o Nordeste?"},
        status=RunStatus.WAITING_HUMAN,
        created_at=T0,
    )
    assert summary == SessionSummary(
        id=RUN_ID,
        squad="Comitê de Oportunidades",
        squad_slug="opportunity-committee",
        recipe="crisis-committee",
        challenge="Expandir para o Nordeste?",
        status=SessionStatus.AWAITING,
        created=T0,
    )


def test_of_run_without_recipe_is_empty_string() -> None:
    summary = SessionSummary.of_run(
        run_id=RUN_ID,
        squad_name="S",
        workflow_key="s",
        recipe=None,
        run_input={},
        status=RunStatus.QUEUED,
        created_at=T0,
    )
    assert summary.recipe == ""
    assert summary.challenge == ""


def test_created_must_be_timezone_aware() -> None:
    with pytest.raises(ValidationError):
        SessionSummary(
            id=RUN_ID,
            squad="S",
            squad_slug="s",
            recipe="",
            challenge="",
            status=SessionStatus.DONE,
            created=datetime(2026, 10, 8, 12, 0),
        )
