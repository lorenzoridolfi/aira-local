"""Exercise deployment composition in clean interpreters without patching loaders."""

import json
import os
import shutil
import subprocess
import sys
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import pytest
from botocore.exceptions import ClientError
from omegaconf import OmegaConf

from infrastructure import lambda_deployment as deployment
from infrastructure.configuration import load_configuration
from infrastructure.lambda_deployment import (
    IMAGE_LIMIT_BYTES,
    ImageBuildConfig,
    ProvisionConfig,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEPLOYMENT_NODE = {
    "defaults": ["crew", {"runtime": "default"}, "_self_"],
    "model": {"name": "deployment-model"},
    "credentials": {"key_path": "/run/crew-vault/openai.key"},
    "embedding": {"endpoint": "http://embedding.test"},
    "postgres": {"url": "postgresql://test:test@database.test:5432/crew"},
    "storage": {"workspace": "deployment-corpus"},
    "runtime": {
        "output_queue_url": "http://sqs.test/results",
        "aws_region": "us-east-1",
    },
}


def run_loader(directory: Path, script: str) -> subprocess.CompletedProcess[str]:
    """Isolate module imports and prove that process environment is not a fallback."""
    environment = dict(os.environ)
    environment["PYTHONPATH"] = os.pathsep.join(
        (str(PROJECT_ROOT / "src"), str(directory))
    )
    environment["CREW_DATABASE_URL"] = "postgresql://wrong:wrong@wrong:5432/wrong"
    return subprocess.run(
        [sys.executable, "-c", script],
        cwd=directory,
        env=environment,
        capture_output=True,
        text=True,
        check=False,
    )


def test_mounted_yaml_node_reaches_typed_runtime_without_environment(
    tmp_path: Path,
) -> None:
    """Compose repeatedly from the mounted node, retaining explicit runtime values."""
    OmegaConf.save(OmegaConf.create(DEPLOYMENT_NODE), tmp_path / "crew_deployment.yaml")
    result = run_loader(
        tmp_path,
        """
from pathlib import Path
from infrastructure.configuration import (
    CrewConfiguration, load_deployment_configuration,
)
for _ in range(2):
    configuration = load_deployment_configuration(Path.cwd())
    assert isinstance(configuration, CrewConfiguration)
    assert configuration.model.name == 'deployment-model'
    assert configuration.postgres.url == 'postgresql://test:test@database.test:5432/crew'
    assert configuration.runtime.output_queue_url == 'http://sqs.test/results'
""",
    )
    assert result.returncode == 0, result.stderr


def test_missing_deployment_node_fails_before_runtime(tmp_path: Path) -> None:
    """An absent mount must not silently compose an incomplete default profile."""
    result = run_loader(
        tmp_path,
        """
from infrastructure.configuration import load_deployment_configuration
from pathlib import Path
load_deployment_configuration(Path.cwd())
""",
    )
    assert result.returncode != 0
    assert "crew_deployment" in result.stderr


def test_invalid_deployment_node_reports_configuration_error(tmp_path: Path) -> None:
    """Reject invalid mounted settings through the typed Hydra schema."""
    node = {**DEPLOYMENT_NODE, "embedding": {"dimension": "invalid"}}
    OmegaConf.save(OmegaConf.create(node), tmp_path / "crew_deployment.yaml")
    result = run_loader(
        tmp_path,
        """
from infrastructure.configuration import load_deployment_configuration
from pathlib import Path
load_deployment_configuration(Path.cwd())
""",
    )
    assert result.returncode != 0
    assert "dimension" in result.stderr


def test_provisioned_yaml_round_trips_the_application_configuration(
    tmp_path: Path,
) -> None:
    """Retain memory and runtime settings in the private Lambda mount without I/O."""
    result = run_loader(
        tmp_path,
        f"""
from pathlib import Path
from infrastructure.lambda_deployment import (
    ProvisionConfig, write_deployment_configuration,
)
from infrastructure.configuration import load_configuration, load_deployment_configuration
overrides = ("aws.deployment_directory=" + str(Path.cwd()),)
configuration = load_configuration("crew_compose", overrides=overrides)
provision = ProvisionConfig.load("crew_compose", overrides=overrides)
path = write_deployment_configuration(
    configuration,
    "postgresql://runtime:runtime@postgres:5432/crew",
    "http://localhost:4566/000000000000/crew-session-results",
    provision,
)
assert path.name == "crew_deployment.yaml"
assert path.stat().st_mode & 0o777 == 0o600
runtime = load_deployment_configuration(Path.cwd())
assert runtime.postgres.url == "postgresql://runtime:runtime@postgres:5432/crew"
assert runtime.runtime.aws_endpoint_url == provision.runtime_aws_endpoint_url
assert str(runtime.credentials.vault_path) == provision.azure_env_path
assert str(runtime.credentials.key_path) == provision.azure_key_path
assert runtime.memory.profile == configuration.memory.profile
assert runtime.memory.agent_bindings == configuration.memory.agent_bindings
assert runtime.aws is None
assert runtime.provision is None
""",
    )
    assert result.returncode == 0, result.stderr


def test_container_layout_resolves_hydra_under_the_runtime_root(tmp_path: Path) -> None:
    """Load the real catalog when modules occupy the container task root."""
    package = tmp_path / "package"
    shutil.copytree(PROJECT_ROOT / "src", package)
    shutil.copytree(PROJECT_ROOT / "config", package / "config")
    result = run_loader(
        package,
        """
import sys
from pathlib import Path
sys.path.insert(0, str(Path.cwd()))
from infrastructure.configuration import CONFIGURATION_BASE, load_configuration
from services.catalog import load_catalog
assert CONFIGURATION_BASE == Path.cwd()
assert load_configuration("crew_catalog").catalog is not None
catalog = load_catalog("technical-incident-triage", root=CONFIGURATION_BASE)
assert catalog.method.id == "minimax"
assert catalog.squad.id == "technical-incident-triage"
""",
    )
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize("limit", [0, True, IMAGE_LIMIT_BYTES + 1])
def test_image_configuration_cannot_relax_aws_quota(tmp_path: Path, limit: int) -> None:
    """Reject invalid quotas against the Lambda container-image limit."""
    node = {
        "defaults": ["crew_schema", "_self_"],
        "image": {
            "dockerfile": "Dockerfile.lambda",
            "platform": "linux/amd64",
            "production_tag": "crew-lambda:local",
            "integration_tag": "crew-lambda:integration",
            "uncompressed_limit_bytes": limit,
        },
    }
    OmegaConf.save(OmegaConf.create(node), tmp_path / "image.yaml")
    with pytest.raises(ValueError, match="size limit"):
        ImageBuildConfig.load("image", configuration_path=tmp_path)


def test_image_configuration_requires_an_existing_dockerfile(tmp_path: Path) -> None:
    """Reject a configured Dockerfile that is absent from the project."""
    node = {
        "defaults": ["crew_schema", "_self_"],
        "image": {
            "dockerfile": "missing.Dockerfile",
            "platform": "linux/amd64",
            "production_tag": "crew-lambda:local",
            "integration_tag": "crew-lambda:integration",
            "uncompressed_limit_bytes": IMAGE_LIMIT_BYTES,
        },
    }
    OmegaConf.save(OmegaConf.create(node), tmp_path / "image.yaml")
    with pytest.raises(FileNotFoundError, match="Dockerfile is absent"):
        ImageBuildConfig.load("image", configuration_path=tmp_path)


@pytest.mark.parametrize(
    ("name", "value"),
    [
        (name, value)
        for name in (
            "database_port",
            "queue_visibility_seconds",
            "queue_max_receive_count",
            "lambda_timeout_seconds",
            "lambda_memory_mb",
            "event_batch_size",
            "readiness_timeout_seconds",
        )
        for value in ("true", "0", "-1")
    ],
)
def test_provision_configuration_requires_positive_integers(
    name: str, value: str,
) -> None:
    """Reject booleans, zero and negative values for every integer setting."""
    with pytest.raises(ValueError, match=f"Provision setting {name}"):
        ProvisionConfig.load(
            "crew_compose", overrides=(f"provision.{name}={value}",)
        )


def configured_runtime(tmp_path: Path):
    """Return the real composed runtime with isolated credential paths."""
    configuration = load_configuration("crew_compose")
    assert configuration.aws is not None
    assert configuration.credentials is not None
    vault = tmp_path / "openai.env.encrypted"
    key = tmp_path / "openai.key"
    vault.write_text("encrypted", encoding="utf-8")
    key.write_text("key", encoding="utf-8")
    return replace(
        configuration,
        aws=replace(
            configuration.aws,
            deployment_directory=tmp_path / "deployment",
        ),
        credentials=replace(
            configuration.credentials,
            vault_path=vault,
            key_path=key,
        ),
    )


def test_image_build_executes_both_targets_and_enforces_metadata() -> None:
    """Build both declared targets and retain their immutable identities."""
    configuration = ImageBuildConfig.load("crew_compose")
    inspected = [
        {"Id": "sha256:production", "Size": 100},
        {"Id": "sha256:integration", "Size": 200},
    ]
    with (
        patch.object(deployment.subprocess, "run") as run,
        patch.object(deployment, "inspect_image", side_effect=inspected),
    ):
        images = deployment.build_images(configuration, include_integration=True)

    assert images == {
        "production": {"image_id": "sha256:production", "size": 100},
        "integration": {"image_id": "sha256:integration", "size": 200},
    }
    built_targets = [
        item.args[0][item.args[0].index("--target") + 1]
        for item in run.call_args_list
    ]
    assert built_targets == [
        "production",
        "integration",
    ]


@pytest.mark.parametrize(
    "metadata",
    [
        {"Id": None, "Size": 1},
        {"Id": "sha256:large", "Size": IMAGE_LIMIT_BYTES + 1},
    ],
)
def test_image_build_rejects_invalid_inspection(metadata: dict[str, object]) -> None:
    """Reject invalid identity metadata and images above the configured quota."""
    configuration = ImageBuildConfig.load("crew_compose")
    with (
        patch.object(deployment.subprocess, "run"),
        patch.object(deployment, "inspect_image", return_value=metadata),
        pytest.raises(ValueError),
    ):
        deployment.build_images(configuration, include_integration=False)


def test_image_inspection_requires_exactly_one_result() -> None:
    """Parse one Docker inspection result and reject every other cardinality."""
    completed = subprocess.CompletedProcess(
        args=[], returncode=0, stdout='[{"Id":"sha256:image","Size":12}]'
    )
    with patch.object(deployment.subprocess, "run", return_value=completed):
        assert deployment.inspect_image("image")["Id"] == "sha256:image"
    completed.stdout = "[]"
    with (
        patch.object(deployment.subprocess, "run", return_value=completed),
        pytest.raises(ValueError, match="invalid image inspection"),
    ):
        deployment.inspect_image("image")


def test_service_start_uses_composed_credentials(tmp_path: Path) -> None:
    """Pass the composed PostgreSQL credentials to Docker Compose on stdin."""
    configuration = configured_runtime(tmp_path)
    with patch.object(deployment.subprocess, "run") as run:
        deployment.start_services(configuration)

    invocation = run.call_args
    assert invocation.args[0][:3] == ["docker", "compose", "--project-directory"]
    compose = OmegaConf.to_container(OmegaConf.create(invocation.kwargs["input"]))
    environment = compose["services"]["postgres"]["environment"]
    assert environment["POSTGRES_USER"]
    assert environment["POSTGRES_PASSWORD"]
    assert environment["POSTGRES_DB"]


def test_aws_and_postgres_endpoints_use_composed_configuration(tmp_path: Path) -> None:
    """Bind clients and rewritten database URLs to the composed runtime."""
    configuration = configured_runtime(tmp_path)
    sentinel = object()
    with patch.object(deployment.boto3, "client", return_value=sentinel) as factory:
        assert deployment.aws_client("sqs", configuration) is sentinel
    assert factory.call_args.args == ("sqs",)
    rewritten = deployment.database_url(configuration, "postgres", 5433)
    assert "@postgres:5433/" in rewritten
    assert deployment.runtime_queue_url(
        "http://localhost:4566/000000000000/input",
        "http://ministack:4566",
    ) == "http://ministack:4566/000000000000/input"


def test_runtime_configuration_is_written_as_private_hydra_node(
    tmp_path: Path,
) -> None:
    """Write the deployable Hydra node with runtime-only endpoints and mode 0600."""
    configuration = configured_runtime(tmp_path)
    provision = ProvisionConfig.load("crew_compose")
    destination = deployment.write_deployment_configuration(
        configuration,
        "postgresql://crew:crew@postgres:5432/crew",
        "http://localhost:4566/000000000000/output",
        provision,
    )
    payload = OmegaConf.load(destination)
    assert destination.stat().st_mode & 0o777 == 0o600
    assert payload.postgres.url == "postgresql://crew:crew@postgres:5432/crew"
    assert payload.runtime.output_queue_url.endswith("/000000000000/output")
    assert payload.aws is None
    assert payload.provision is None


class QueueClient:
    """Record the SQS calls made by queue reconciliation."""

    def __init__(self) -> None:
        self.attributes: dict[str, str] | None = None
        self.closed = False

    def close(self) -> None:
        self.closed = True

    def create_queue(self, *, QueueName: str, Attributes=None):
        if Attributes is not None:
            self.attributes = Attributes
        return {"QueueUrl": f"http://sqs/{QueueName}"}

    def get_queue_attributes(self, *, QueueUrl: str, AttributeNames):
        return {"Attributes": {"QueueArn": f"arn:{QueueUrl.rsplit('/', 1)[-1]}"}}

    def get_queue_url(self, *, QueueName: str):
        return {"QueueUrl": f"http://sqs/{QueueName}"}

    def set_queue_attributes(self, *, QueueUrl: str, Attributes) -> None:
        self.attributes = Attributes


def test_queue_provisioning_sets_visibility_and_redrive(tmp_path: Path) -> None:
    """Create all queues with the configured visibility and DLQ policy."""
    configuration = configured_runtime(tmp_path)
    provision = ProvisionConfig.load("crew_compose")
    client = QueueClient()
    with patch.object(deployment, "aws_client", return_value=client):
        queue_url, queue_arn, output_url = deployment.ensure_queues(
            configuration, provision
        )

    assert queue_url.endswith(configuration.aws.input_queue_name)
    assert queue_arn.endswith(configuration.aws.input_queue_name)
    assert output_url.endswith(configuration.aws.output_queue_name)
    assert client.attributes["VisibilityTimeout"] == str(
        provision.queue_visibility_seconds
    )
    assert client.closed


def test_existing_queue_is_reconciled(tmp_path: Path) -> None:
    """Update attributes when MiniStack reports an existing input queue."""
    configuration = configured_runtime(tmp_path)
    provision = ProvisionConfig.load("crew_compose")

    class ExistingQueueClient(QueueClient):
        def create_queue(self, *, QueueName: str, Attributes=None):
            if QueueName == configuration.aws.input_queue_name:
                raise ClientError(
                    {"Error": {"Code": "QueueNameExists"}},
                    "CreateQueue",
                )
            return super().create_queue(QueueName=QueueName, Attributes=Attributes)

    client = ExistingQueueClient()
    with patch.object(deployment, "aws_client", return_value=client):
        queue_url, _, _ = deployment.ensure_queues(configuration, provision)
    assert queue_url.endswith(configuration.aws.input_queue_name)
    assert client.attributes is not None


@pytest.mark.parametrize(
    ("field", "message"),
    [
        ("aws", "aws node"),
        ("postgres", "postgres node"),
        ("credentials", "credentials node"),
        ("docker_compose", "docker_compose node"),
    ],
)
def test_service_start_requires_every_composed_node(
    tmp_path: Path, field: str, message: str,
) -> None:
    """Reject incomplete composition before invoking Docker."""
    configuration = replace(configured_runtime(tmp_path), **{field: None})
    with pytest.raises(ValueError, match=message):
        deployment.start_services(configuration)


def test_service_start_rejects_missing_credentials_and_incomplete_database_url(
    tmp_path: Path,
) -> None:
    """Reject absent credential mounts and incomplete PostgreSQL identities."""
    configuration = configured_runtime(tmp_path)
    configuration.credentials.key_path.unlink()
    with pytest.raises(FileNotFoundError, match="credential file"):
        deployment.start_services(configuration)
    invalid = replace(
        configured_runtime(tmp_path),
        postgres=replace(configuration.postgres, url="postgresql://localhost/"),
    )
    with pytest.raises(ValueError, match="complete Hydra PostgreSQL URL"):
        deployment.start_services(invalid)


def test_deployment_boundaries_require_aws_configuration(tmp_path: Path) -> None:
    """Reject every AWS operation when the Hydra AWS node is absent."""
    configuration = replace(configured_runtime(tmp_path), aws=None)
    provision = ProvisionConfig.load("crew_compose")
    operations = (
        lambda: deployment.aws_client("sqs", configuration),
        lambda: deployment.ensure_queues(configuration, provision),
        lambda: deployment.disable_event_mapping(
            configuration, "arn:queue", provision
        ),
        lambda: deployment.ensure_function(
            configuration,
            {"image_id": "sha256:image"},
            "postgresql://crew:crew@postgres:5432/crew",
            "http://sqs/output",
            provision,
        ),
        lambda: deployment.ensure_event_mapping(
            configuration, "arn:queue", provision
        ),
        lambda: deployment.verify_function(configuration),
    )
    for operation in operations:
        with pytest.raises(ValueError, match="Hydra aws node"):
            operation()


def test_endpoint_validation_rejects_incomplete_urls(tmp_path: Path) -> None:
    """Reject database and queue endpoints without complete network identities."""
    configuration = configured_runtime(tmp_path)
    invalid_database = replace(
        configuration,
        postgres=replace(configuration.postgres, url="postgresql://localhost/crew"),
    )
    with pytest.raises(ValueError, match="complete Hydra PostgreSQL URL"):
        deployment.database_url(invalid_database, "postgres", 5432)
    with pytest.raises(ValueError, match="Invalid MiniStack queue URL"):
        deployment.runtime_queue_url("input", "http://ministack:4566")
    with pytest.raises(ValueError, match="Invalid Lambda runtime endpoint"):
        deployment.runtime_queue_url("http://localhost/input", "ministack")


def test_database_wait_reports_last_connection_failure() -> None:
    """Preserve the final PostgreSQL error when readiness expires."""
    error = deployment.psycopg.OperationalError("unavailable")
    with (
        patch.object(deployment.psycopg, "connect", side_effect=error),
        patch.object(deployment.time, "sleep"),
        pytest.raises(RuntimeError, match="did not become ready") as captured,
    ):
        deployment.wait_for_database("postgresql://unavailable", 1)
    assert captured.value.__cause__ is error


class LambdaFunctionClient:
    """Expose the Lambda operations needed by function provisioning tests."""

    def __init__(self, *, exists: bool) -> None:
        self.exists = exists
        self.first_get = True
        self.closed = False
        self.configuration_updates = 0
        self.code_updates = 0

    def close(self) -> None:
        self.closed = True

    def get_function(self, *, FunctionName: str):
        if self.first_get:
            self.first_get = False
            if not self.exists:
                raise ClientError(
                    {"Error": {"Code": "ResourceNotFoundException"}},
                    "GetFunction",
                )
        return {"Code": {"ImageUri": "sha256:production"}}

    def create_function(self, **kwargs):
        return {"FunctionArn": "arn:function:created"}

    def update_function_configuration(self, **kwargs) -> None:
        self.configuration_updates += 1

    def update_function_code(self, **kwargs):
        self.code_updates += 1
        return {"FunctionArn": "arn:function:updated"}

    def get_function_configuration(self, *, FunctionName: str):
        return {"State": "Active", "LastUpdateStatus": "Successful"}


@pytest.mark.parametrize("exists", [False, True])
def test_function_provisioning_uses_built_image(
    tmp_path: Path, exists: bool,
) -> None:
    """Create or update Lambda and verify the exact built image identity."""
    configuration = configured_runtime(tmp_path)
    provision = ProvisionConfig.load("crew_compose")
    client = LambdaFunctionClient(exists=exists)
    with (
        patch.object(deployment, "aws_client", return_value=client),
        patch.object(deployment, "write_deployment_configuration"),
    ):
        function_arn = deployment.ensure_function(
            configuration,
            {"image_id": "sha256:production", "size": 100},
            "postgresql://crew:crew@postgres:5432/crew",
            "http://sqs/output",
            provision,
        )

    assert function_arn.endswith("created" if not exists else "updated")
    assert client.configuration_updates == int(exists)
    assert client.code_updates == int(exists)
    assert client.closed


class EventMappingClient:
    """Expose enabled and disabled event-source mapping transitions."""

    def __init__(self, mappings: list[dict[str, str]]) -> None:
        self.mappings = mappings
        self.state = "Enabled"
        self.closed = False

    def close(self) -> None:
        self.closed = True

    def list_event_source_mappings(self, **kwargs):
        return {"EventSourceMappings": self.mappings}

    def create_event_source_mapping(self, **kwargs):
        self.state = "Enabled"
        return {"UUID": "created"}

    def update_event_source_mapping(self, *, UUID: str, **kwargs):
        self.state = "Enabled" if kwargs.get("Enabled") else "Disabled"
        return {"UUID": UUID}

    def get_event_source_mapping(self, *, UUID: str):
        return {"State": self.state}


@pytest.mark.parametrize("existing", [False, True])
def test_event_mapping_is_created_or_updated(
    tmp_path: Path, existing: bool,
) -> None:
    """Reconcile both absent and existing mappings to the enabled state."""
    configuration = configured_runtime(tmp_path)
    provision = ProvisionConfig.load("crew_compose")
    mappings = [{"UUID": "existing", "State": "Enabled"}] if existing else []
    client = EventMappingClient(mappings)
    with patch.object(deployment, "aws_client", return_value=client):
        mapping_id = deployment.ensure_event_mapping(
            configuration, "arn:queue", provision
        )
    assert mapping_id == ("existing" if existing else "created")
    assert client.closed


def test_existing_event_mapping_is_disabled_before_update(tmp_path: Path) -> None:
    """Disable active mappings while leaving disabled mappings unchanged."""
    configuration = configured_runtime(tmp_path)
    provision = ProvisionConfig.load("crew_compose")
    client = EventMappingClient(
        [
            {"UUID": "already-disabled", "State": "Disabled"},
            {"UUID": "active", "State": "Enabled"},
        ]
    )
    with patch.object(deployment, "aws_client", return_value=client):
        deployment.disable_event_mapping(configuration, "arn:queue", provision)
    assert client.state == "Disabled"
    assert client.closed


def test_waiters_report_terminal_failures_and_timeouts() -> None:
    """Fail explicitly for terminal Lambda states and expired deadlines."""

    class FailedFunction:
        def get_function_configuration(self, **kwargs):
            return {"State": "Failed", "StateReason": "broken"}

    class UnexpectedMapping:
        def get_event_source_mapping(self, **kwargs):
            return {"State": "Cancelled"}

    with pytest.raises(RuntimeError, match="broken"):
        deployment.wait_for_function(FailedFunction(), "crew", 1)
    with pytest.raises(RuntimeError, match="Cancelled"):
        deployment.wait_for_mapping(UnexpectedMapping(), "mapping", "Enabled", 1)
    with (
        patch.object(deployment.time, "monotonic", side_effect=[0, 2]),
        pytest.raises(TimeoutError, match="did not become ready"),
    ):
        deployment.wait_for_function(FailedFunction(), "crew", 1)


def test_waiters_report_transient_state_timeouts() -> None:
    """Stop polling transient states when their readiness deadline expires."""

    class PendingFunction:
        def get_function_configuration(self, **kwargs):
            return {"State": "Pending", "LastUpdateStatus": "InProgress"}

    class EnablingMapping:
        def get_event_source_mapping(self, **kwargs):
            return {"State": "Enabling"}

    with (
        patch.object(deployment.time, "monotonic", side_effect=[0, 0, 2]),
        patch.object(deployment.time, "sleep"),
        pytest.raises(TimeoutError, match="did not become ready"),
    ):
        deployment.wait_for_function(PendingFunction(), "crew", 1)
    with (
        patch.object(deployment.time, "monotonic", side_effect=[0, 0, 2]),
        patch.object(deployment.time, "sleep"),
        pytest.raises(TimeoutError, match="did not reach Enabled"),
    ):
        deployment.wait_for_mapping(EnablingMapping(), "mapping", "Enabled", 1)


def test_function_provisioning_rejects_invalid_or_unretained_images(
    tmp_path: Path,
) -> None:
    """Reject mutable image references and deployments that retain another image."""
    configuration = configured_runtime(tmp_path)
    provision = ProvisionConfig.load("crew_compose")
    with pytest.raises(ValueError, match="immutable Docker image ID"):
        deployment.ensure_function(
            configuration,
            {"image_id": "crew-lambda:latest"},
            "postgresql://crew:crew@postgres:5432/crew",
            "http://sqs/output",
            provision,
        )
    client = LambdaFunctionClient(exists=True)

    def wrong_function(*, FunctionName: str):
        if client.first_get:
            client.first_get = False
            return {"Configuration": {}}
        return {"Code": {"ImageUri": "sha256:other"}}

    client.get_function = wrong_function
    with (
        patch.object(deployment, "aws_client", return_value=client),
        patch.object(deployment, "write_deployment_configuration"),
        pytest.raises(RuntimeError, match="retain the built image ID"),
    ):
        deployment.ensure_function(
            configuration,
            {"image_id": "sha256:production"},
            "postgresql://crew:crew@postgres:5432/crew",
            "http://sqs/output",
            provision,
        )


def test_smoke_invocation_accepts_only_partial_batch_response(tmp_path: Path) -> None:
    """Accept the handler's exact partial-batch response during smoke validation."""
    configuration = configured_runtime(tmp_path)

    class InvocationClient:
        def close(self) -> None:
            return None

        def invoke(self, **kwargs):
            event = json.loads(kwargs["Payload"])
            message_id = event["Records"][0]["messageId"]
            payload = {"batchItemFailures": [{"itemIdentifier": message_id}]}
            return {"Payload": BytesIO(json.dumps(payload).encode("utf-8"))}

    with patch.object(deployment, "aws_client", return_value=InvocationClient()):
        deployment.verify_function(configuration)


@pytest.mark.parametrize("function_error", [False, True])
def test_smoke_invocation_rejects_runtime_or_payload_errors(
    tmp_path: Path, function_error: bool,
) -> None:
    """Reject handler errors and responses outside the partial-batch contract."""
    configuration = configured_runtime(tmp_path)

    class InvocationClient:
        def close(self) -> None:
            return None

        def invoke(self, **kwargs):
            response = {"Payload": BytesIO(b'{"unexpected":true}')}
            if function_error:
                response["FunctionError"] = "Unhandled"
            return response

    expected = "failed during startup" if function_error else "invalid smoke result"
    with (
        patch.object(deployment, "aws_client", return_value=InvocationClient()),
        pytest.raises(RuntimeError, match=expected),
    ):
        deployment.verify_function(configuration)


def test_runtime_preparation_returns_provisioned_resources() -> None:
    """Orchestrate each deployment boundary and return its concrete identities."""
    configuration = object()
    image_configuration = object()
    provision = type(
        "Provision",
        (),
        {
            "database_host": "localhost",
            "database_port": 5432,
            "runtime_database_host": "postgres",
            "readiness_timeout_seconds": 60,
        },
    )()
    images = {"production": {"image_id": "sha256:production", "size": 100}}
    with (
        patch.object(deployment, "load_configuration", return_value=configuration),
        patch.object(
            deployment.ImageBuildConfig,
            "load",
            return_value=image_configuration,
        ),
        patch.object(deployment.ProvisionConfig, "load", return_value=provision),
        patch.object(deployment, "start_services") as start,
        patch.object(deployment, "build_images", return_value=images) as build,
        patch.object(
            deployment,
            "database_url",
            side_effect=["host-database", "runtime-database"],
        ),
        patch.object(deployment, "wait_for_database") as wait,
        patch.object(deployment, "migrate") as migrate,
        patch.object(
            deployment,
            "ensure_queues",
            return_value=("queue-url", "queue-arn", "output-url"),
        ),
        patch.object(deployment, "disable_event_mapping") as disable,
        patch.object(deployment, "ensure_function", return_value="function-arn"),
        patch.object(deployment, "verify_function") as verify,
        patch.object(deployment, "ensure_event_mapping", return_value="mapping-id"),
    ):
        result = deployment.prepare_runtime(include_integration=False)

    assert result == {
        "event_source_mapping_id": "mapping-id",
        "function_arn": "function-arn",
        "images": images,
        "output_queue_url": "output-url",
        "postgres_port": 5432,
        "queue_arn": "queue-arn",
        "queue_url": "queue-url",
    }
    start.assert_called_once_with(configuration)
    build.assert_called_once_with(image_configuration, include_integration=False)
    wait.assert_called_once_with("host-database", 60)
    migrate.assert_called_once_with("host-database")
    disable.assert_called_once_with(configuration, "queue-arn", provision)
    verify.assert_called_once_with(configuration)
