"""Verify explicit file nodes use the existing typed Hydra composition."""

from pathlib import Path

import pytest
from hydra.errors import ConfigCompositionException
from omegaconf import OmegaConf

from infrastructure.configuration import CrewConfiguration, load_configuration


def test_file_node_composes_existing_schema_and_releases_hydra(tmp_path: Path) -> None:
    """Repeat composition and preserve explicit overrides without opening storage."""
    path = tmp_path / "file_hydra_test.yaml"
    node = {
        "defaults": ["crew_cli", "_self_"],
        "postgres": {"url": "postgresql://configured/not-contacted"},
    }
    OmegaConf.save(OmegaConf.create(node), path)
    for _ in range(2):
        configuration = load_configuration(
            "file_hydra_test",
            configuration_path=tmp_path,
            overrides=("postgres.pool_size=2",),
        )
        assert isinstance(configuration, CrewConfiguration)
        assert configuration.postgres.url == node["postgres"]["url"]
        assert configuration.postgres.pool_size == 2
        assert configuration.model is None


@pytest.mark.parametrize("nodes", [
    ["invalid"],
    {"defaults": ["crew_cli", "_self_"], "postgres": []},
])
def test_file_rejects_invalid_node_shapes(tmp_path: Path, nodes: object) -> None:
    """Reject malformed configuration at the same public loader boundary."""
    path = tmp_path / "invalid_node.yaml"
    OmegaConf.save(OmegaConf.create(nodes), path)
    with pytest.raises(ConfigCompositionException):
        load_configuration("invalid_node", configuration_path=tmp_path)


def test_file_cannot_bypass_hydra_environment_prohibition(tmp_path: Path) -> None:
    """File nodes retain the existing prohibition on environment interpolation."""
    path = tmp_path / "file_environment_test.yaml"
    OmegaConf.save(OmegaConf.create({
        "defaults": ["crew_cli", "_self_"],
        "postgres": {"url": "${oc.env:CREW_DATABASE_URL}"},
    }), path)
    with pytest.raises(ValueError, match="Environment interpolation"):
        load_configuration("file_environment_test", configuration_path=tmp_path)


def test_file_preserves_schema_validation(tmp_path: Path) -> None:
    """Unknown application fields fail through Hydra rather than being ignored."""
    path = tmp_path / "file_unknown_test.yaml"
    OmegaConf.save(OmegaConf.create({
        "defaults": ["crew_cli", "_self_"],
        "postgres": {
            "url": "postgresql://configured/not-contacted",
            "unknown_field": "unsupported",
        },
    }), path)
    with pytest.raises(ConfigCompositionException):
        load_configuration("file_unknown_test", configuration_path=tmp_path)


def test_operational_nodes_and_catalog_use_native_hydra_yaml() -> None:
    """Compose every migrated setting and keep request identities out of bindings."""
    configuration = load_configuration("crew_compose")
    assert configuration.aws.input_queue_name == "crew-sessions"
    assert configuration.provision["runtime_database_host"] == "postgres"
    assert configuration.image["platform"] == "linux/amd64"
    assert configuration.image["uncompressed_limit_bytes"] == 10 * 1024**3
    project = Path(__file__).resolve().parents[1]
    assert configuration.aws.deployment_directory == project / "deployment"
    assert load_configuration("crew_services").storage.working_dir == (
        project / "runtime" / "rag-tests"
    )
    assert (
        configuration.docker_compose["services"]["postgres"]["image"]
        == "pgvector/pgvector:pg17"
    )
    assert (
        configuration.memory.store.dimension
        == configuration.embedding.dimension
        == 1024
    )
    assert {
        binding.participant_id: binding.tool_name
        for binding in configuration.rag.agent_bindings
    } == {
        "problem_discovery": "search_knowledge",
        "experiment_design": "search_knowledge",
        "facilitator": "search_knowledge",
    }
    for binding in configuration.rag.agent_bindings:
        assert not hasattr(binding, "tenant_id")
        assert not hasattr(binding, "user_id")
        assert not hasattr(binding, "context_id")
    for binding in configuration.memory.agent_bindings:
        assert not hasattr(binding, "tenant_id")
        assert not hasattr(binding, "user_id")
        assert not hasattr(binding, "context_id")
    catalog = load_configuration("crew_catalog").catalog
    assert set(catalog["squads"]) == {
        "technical-incident-triage",
        "technical-incident-triage-early-facilitation",
    }


@pytest.mark.parametrize("squad_id", [
    "technical-incident-triage",
    "technical-incident-triage-early-facilitation",
])
def test_native_catalog_preserves_facilitation_routes(squad_id: str) -> None:
    """Load authored squads through Hydra without coercing the YAML 'on' key."""
    from services.catalog import load_catalog

    catalog = load_catalog(squad_id, root=Path(__file__).resolve().parents[1])
    facilitation = next(
        phase for phase in catalog.squad.process.phases
        if phase.operation == "facilitation"
    )
    assert set(facilitation.on) == {"advance", "review", "end"}


def test_compose_does_not_create_directories_for_missing_credentials() -> None:
    """Require file bind sources instead of Docker's implicit directory creation."""
    configuration = load_configuration("crew_compose")
    services = configuration.docker_compose["services"]
    for name in ("ministack", "test-runner"):
        mounts = [item for item in services[name]["volumes"] if isinstance(item, dict)]
        assert len(mounts) == 2
        assert {Path(item["source"]) for item in mounts} == {
            configuration.credentials.vault_path,
            configuration.credentials.key_path,
        }
        for mount in mounts:
            assert mount["type"] == "bind"
            assert mount["read_only"] is True
            assert mount["bind"]["create_host_path"] is False
