"""Share only the service configuration composed by the official Hydra loader."""

from dataclasses import dataclass

from hydra.core.config_store import ConfigStore
from omegaconf import MISSING

from infrastructure.configuration import CrewConfiguration, RuntimeConfiguration


@dataclass
class MiniStackTestConfiguration(RuntimeConfiguration):
    """Extend the existing Hydra runtime group with explicit test resource names."""

    aws_access_key_id: str = MISSING
    aws_secret_access_key: str = MISSING
    input_queue_url: str = MISSING
    input_queue_name: str = MISSING
    dead_letter_queue_name: str = MISSING
    function_name: str = MISSING


def register_test_runtime() -> None:
    """Register test fields in the application's existing Hydra ConfigStore."""
    ConfigStore.instance().store(
        group="runtime", name="ministack_tests", node=MiniStackTestConfiguration
    )

_configuration: CrewConfiguration | None = None


def configure_services(configuration: CrewConfiguration) -> None:
    """Receive the explicit pytest composition without consulting environment."""
    global _configuration
    _configuration = configuration


def service_configuration() -> CrewConfiguration:
    """Require the configuration selected by --rag-config and its overrides."""
    if _configuration is None:
        raise RuntimeError("Service tests require --rag-config and Hydra overrides.")
    return _configuration


def database_url() -> str:
    """Read PostgreSQL exclusively from the composed application configuration."""
    configuration = service_configuration()
    if configuration.postgres is None:
        raise ValueError("Service tests require the Hydra PostgreSQL group.")
    return configuration.postgres.url


def ministack_configuration() -> MiniStackTestConfiguration:
    """Require explicitly composed MiniStack settings; never load dotenv files."""
    configuration = service_configuration()
    if not isinstance(configuration.runtime, MiniStackTestConfiguration):
        raise ValueError("MiniStack tests require +runtime=ministack_tests in Hydra.")
    return configuration.runtime
