"""Configuration contract tests for finite, composition-declared processes."""

from pathlib import Path
from shutil import copytree

import pytest
from omegaconf import OmegaConf

from domain.models import SquadDefinition
from services.catalog import load_catalog
from services.process import validate_process

ROOT = Path(__file__).resolve().parents[1]
SQUAD_PATH = Path("config/hydra/crew_catalog.yaml")
SPECIALISTS = ("problem_discovery", "experiment_design")


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ("entry", "entry must reference"),
        ("duplicate_id", "IDs must be unique"),
        ("reserved_id", "cannot be 'start'"),
        ("duplicate_operation", "one phase per operation"),
        ("participants", "participants must be"),
        ("duplicate_input", "duplicate inputs"),
        ("unauthorized_input", "unauthorized operation inputs"),
        ("missing_input", "required inputs are unavailable"),
        ("premature_evaluation", "required inputs are unavailable"),
        ("missing_next", "next must reference"),
        ("unknown_route", "unknown destination"),
        ("bad_review", "invalid review destination"),
        ("bad_end", "invalid end destination"),
        ("bad_advance", "invalid advance destination"),
        ("no_end", "explicit advance/end"),
        ("facilitator_next", "explicit advance/end"),
        ("non_facilitator_routes", "only facilitation"),
        ("terminal_next", "terminal operations"),
        ("zero_revision", "one authorized revision"),
        ("cycle", "cycles are unsupported"),
        ("unreachable", "must be reachable"),
        ("selection_without_matrix", "current matrix"),
        ("revision_without_reevaluation", "current matrix"),
        ("revision_without_movement", "explicit review route"),
        ("end_without_movement", "explicit end route"),
    ],
)
def test_invalid_process_is_rejected(change: str, message: str) -> None:
    """Reject malformed control flow and unavailable context before execution."""
    data = OmegaConf.to_container(
        OmegaConf.load(ROOT / SQUAD_PATH), resolve=True
    )["catalog"]["squads"]["technical-incident-triage"]
    process = data["process"]
    phases = {phase["id"]: phase for phase in process["phases"]}
    if change == "entry":
        process["entry"] = "missing"
    elif change == "duplicate_id":
        process["phases"].append(phases["alternatives"].copy())
    elif change == "reserved_id":
        phases["alternatives"]["id"] = "start"
    elif change == "duplicate_operation":
        phases["evaluation"]["operation"] = "alternatives"
    elif change == "participants":
        phases["evaluation"]["participant_ids"] = ["facilitator"]
    elif change == "duplicate_input":
        phases["evaluation"]["inputs"] *= 2
    elif change == "unauthorized_input":
        phases["alternatives"]["inputs"] = ["initial_assessments"]
    elif change == "missing_input":
        phases["evaluation"]["inputs"] = []
    elif change == "premature_evaluation":
        process["entry"] = "evaluation"
    elif change == "missing_next":
        phases["alternatives"]["next"] = "missing"
    elif change == "unknown_route":
        phases["facilitation"]["on"]["advance"] = "missing"
    elif change == "bad_review":
        phases["facilitation"]["on"]["review"] = "selection"
    elif change == "bad_end":
        phases["facilitation"]["on"]["end"] = "selection"
    elif change == "bad_advance":
        phases["facilitation"]["on"]["advance"] = "revision"
    elif change == "no_end":
        del phases["facilitation"]["on"]["end"]
    elif change == "facilitator_next":
        phases["facilitation"]["next"] = "selection"
    elif change == "non_facilitator_routes":
        phases["evaluation"]["on"] = {"advance": "selection"}
    elif change == "terminal_next":
        phases["selection"]["next"] = "end"
    elif change == "zero_revision":
        data["max_revision_rounds"] = 0
    elif change == "cycle":
        phases["evaluation"]["next"] = "alternatives"
    elif change == "unreachable":
        phases["evaluation"]["next"] = "selection"
    elif change == "selection_without_matrix":
        phases["alternatives"]["next"] = "selection"
    elif change == "revision_without_reevaluation":
        phases["revision"]["next"] = "selection"
    elif change == "revision_without_movement":
        phases["facilitation"]["on"]["advance"] = "evaluation"
        phases["facilitation"]["inputs"] = ["initial_alternatives"]
        phases["alternatives"]["next"] = "facilitation"
        phases["evaluation"]["next"] = "revision"
    elif change == "end_without_movement":
        phases["facilitation"]["on"]["advance"] = "evaluation"
        phases["facilitation"]["inputs"] = ["initial_alternatives"]
        phases["alternatives"]["next"] = "facilitation"
        phases["evaluation"]["next"] = "end"
    with pytest.raises(ValueError, match=message):
        validate_process(
            SquadDefinition.model_validate(data), SPECIALISTS, "facilitator"
        )


def test_catalog_rejects_invalid_process_before_resource_resolution(
    tmp_path: Path,
) -> None:
    """Apply process validation at the actual catalog-loading boundary."""
    copytree(ROOT / "config", tmp_path / "config")
    path = tmp_path / SQUAD_PATH
    nodes = OmegaConf.to_container(OmegaConf.load(path), resolve=True)
    data = nodes["catalog"]["squads"]["technical-incident-triage"]
    data["process"]["entry"] = "selection"
    OmegaConf.save(OmegaConf.create(nodes), path)
    with pytest.raises(ValueError, match="current matrix"):
        load_catalog("technical-incident-triage", root=tmp_path)


def test_process_is_required_and_unknown_operations_are_rejected() -> None:
    """Do not silently substitute a default workflow for missing capabilities."""
    data = OmegaConf.to_container(
        OmegaConf.load(ROOT / SQUAD_PATH), resolve=True
    )["catalog"]["squads"]["technical-incident-triage"]
    data["process"]["phases"][0]["operation"] = "unimplemented"
    with pytest.raises(ValueError, match="operation"):
        SquadDefinition.model_validate(data)
    del data["process"]
    with pytest.raises(ValueError, match="process"):
        SquadDefinition.model_validate(data)
