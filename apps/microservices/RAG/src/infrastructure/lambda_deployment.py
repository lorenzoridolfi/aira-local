"""Build and provision the local container-based Lambda runtime."""

import json
import os
import subprocess
import time
from collections.abc import Mapping
from contextlib import closing
from dataclasses import dataclass, replace
from pathlib import Path
from urllib.parse import unquote, urlsplit, urlunsplit
from uuid import uuid4

import boto3
import psycopg
from botocore.client import BaseClient
from botocore.exceptions import ClientError
from omegaconf import OmegaConf

from infrastructure.configuration import (
    CONFIGURATION_BASE,
    DEFAULT_CONFIGURATION_PATH,
    CrewConfiguration,
    load_configuration,
)
from infrastructure.migrations import migrate

PROJECT_ROOT = CONFIGURATION_BASE
IMAGE_LIMIT_BYTES = 10 * 1024 * 1024 * 1024


@dataclass(frozen=True)
class ImageBuildConfig:
    """Declare the two Lambda container targets and their size limit."""

    dockerfile: str
    platform: str
    production_tag: str
    integration_tag: str
    uncompressed_limit_bytes: int

    @classmethod
    def load(
        cls,
        config_name: str = "crew_operations",
        *,
        configuration_path: Path = DEFAULT_CONFIGURATION_PATH,
        overrides: tuple[str, ...] = (),
    ) -> "ImageBuildConfig":
        """Compose and validate the native Hydra image settings."""
        payload = load_configuration(
            config_name, configuration_path=configuration_path, overrides=overrides
        ).image
        if not isinstance(payload, dict) or set(payload) != set(cls.__annotations__):
            raise ValueError("Image build configuration keys differ from the schema.")
        limit = payload["uncompressed_limit_bytes"]
        if type(limit) is not int or not 0 < limit <= IMAGE_LIMIT_BYTES:
            raise ValueError("Invalid Lambda image size limit.")
        for name, value in payload.items():
            if name != "uncompressed_limit_bytes" and (
                not isinstance(value, str) or not value.strip()
            ):
                raise ValueError(f"Image build setting {name} must be non-empty.")
        dockerfile = (PROJECT_ROOT / payload["dockerfile"]).resolve()
        if not dockerfile.is_relative_to(PROJECT_ROOT):
            raise ValueError("Image Dockerfile must remain inside the project.")
        if not dockerfile.is_file():
            raise FileNotFoundError(f"Image Dockerfile is absent: {dockerfile}")
        return cls(**payload)


def inspect_image(identity: str) -> dict[str, object]:
    """Read one local image's immutable identity and actual size."""
    result = subprocess.run(
        ["docker", "image", "inspect", identity],
        check=True,
        capture_output=True,
        text=True,
    )
    images = json.loads(result.stdout)
    if not isinstance(images, list) or len(images) != 1:
        raise ValueError(f"Docker returned an invalid image inspection: {identity}")
    return images[0]


def build_images(
    config: ImageBuildConfig, *, include_integration: bool
) -> dict[str, dict[str, str | int]]:
    """Build the current source into production and optional integration images."""
    targets = [("production", config.production_tag)]
    if include_integration:
        targets.append(("integration", config.integration_tag))
    images: dict[str, dict[str, str | int]] = {}
    for target, tag in targets:
        subprocess.run(
            [
                "docker",
                "build",
                "--platform",
                config.platform,
                "--file",
                config.dockerfile,
                "--target",
                target,
                "--tag",
                tag,
                ".",
            ],
            cwd=PROJECT_ROOT,
            check=True,
        )
        inspected = inspect_image(tag)
        size = inspected.get("Size")
        image_id = inspected.get("Id")
        if type(size) is not int or not isinstance(image_id, str):
            raise ValueError(f"Docker returned invalid image metadata: {target}")
        if size > config.uncompressed_limit_bytes:
            raise ValueError(f"Lambda image size limit exceeded: {target}.")
        images[target] = {"image_id": image_id, "size": size}
    return images


def start_services(configuration: CrewConfiguration) -> None:
    """Start the configured PostgreSQL and MiniStack services."""
    if configuration.aws is None:
        raise ValueError("Service startup requires the Hydra aws node.")
    if configuration.postgres is None:
        raise ValueError("Service startup requires the Hydra postgres node.")
    if configuration.credentials is None:
        raise ValueError("Service startup requires the Hydra credentials node.")
    if configuration.docker_compose is None:
        raise ValueError("Service startup requires the Hydra docker_compose node.")
    for path in (
        configuration.credentials.vault_path,
        configuration.credentials.key_path,
    ):
        if not path.is_file():
            raise FileNotFoundError(f"Required credential file is absent: {path}")
    address = urlsplit(configuration.postgres.url)
    if not address.username or address.password is None or not address.path.strip("/"):
        raise ValueError("Compose requires a complete Hydra PostgreSQL URL.")
    compose = json.loads(json.dumps(configuration.docker_compose, default=str))
    compose["services"]["postgres"]["environment"] = {
        "POSTGRES_USER": unquote(address.username),
        "POSTGRES_PASSWORD": unquote(address.password),
        "POSTGRES_DB": unquote(address.path.lstrip("/")),
    }
    configuration.aws.deployment_directory.mkdir(
        parents=True, exist_ok=True, mode=0o700
    )
    subprocess.run(
        [
            "docker",
            "compose",
            "--project-directory",
            str(PROJECT_ROOT),
            "-f",
            "-",
            "up",
            "-d",
            "--wait",
        ],
        input=OmegaConf.to_yaml(OmegaConf.create(compose)),
        text=True,
        check=True,
    )


def aws_client(service: str, configuration: CrewConfiguration) -> BaseClient:
    """Create a boto3 client bound explicitly to the configured MiniStack."""
    if configuration.aws is None:
        raise ValueError("AWS operations require the Hydra aws node.")
    return boto3.client(
        service,
        endpoint_url=configuration.aws.endpoint_url,
        region_name=configuration.aws.region,
        aws_access_key_id=configuration.aws.access_key_id,
        aws_secret_access_key=configuration.aws.secret_access_key,
    )


def database_url(configuration: CrewConfiguration, host: str, port: int) -> str:
    """Rewrite the configured PostgreSQL URL for one execution network."""
    if configuration.postgres is None:
        raise ValueError("Provisioning requires the Hydra postgres node.")
    address = urlsplit(configuration.postgres.url)
    if address.scheme not in {"postgres", "postgresql"} or "@" not in address.netloc:
        raise ValueError("Provisioning requires a complete Hydra PostgreSQL URL.")
    credentials = address.netloc.rsplit("@", 1)[0]
    return urlunsplit(
        (address.scheme, f"{credentials}@{host}:{port}", address.path, address.query, "")
    )


def wait_for_database(connection_info: str, timeout_seconds: int) -> None:
    """Wait until PostgreSQL accepts connections or fail at the configured limit."""
    last_error: psycopg.OperationalError | None = None
    for _ in range(timeout_seconds):
        try:
            with psycopg.connect(connection_info):
                return
        except psycopg.OperationalError as error:
            last_error = error
            time.sleep(1)
    raise RuntimeError("PostgreSQL did not become ready.") from last_error


def ensure_queues(
    configuration: CrewConfiguration, config: "ProvisionConfig"
) -> tuple[str, str, str]:
    """Create or reconcile the DLQ, input queue, and output queue."""
    if configuration.aws is None:
        raise ValueError("Queue provisioning requires the Hydra aws node.")
    with closing(aws_client("sqs", configuration)) as sqs:
        dlq_url = sqs.create_queue(
            QueueName=configuration.aws.dead_letter_queue_name
        )["QueueUrl"]
        dlq_arn = sqs.get_queue_attributes(
            QueueUrl=dlq_url, AttributeNames=["QueueArn"]
        )["Attributes"]["QueueArn"]
        queue_attributes = {
            "VisibilityTimeout": str(config.queue_visibility_seconds),
            "RedrivePolicy": json.dumps(
                {
                    "deadLetterTargetArn": dlq_arn,
                    "maxReceiveCount": str(config.queue_max_receive_count),
                },
                separators=(",", ":"),
            ),
        }
        try:
            queue_url = sqs.create_queue(
                QueueName=configuration.aws.input_queue_name,
                Attributes=queue_attributes,
            )["QueueUrl"]
        except ClientError as error:
            if error.response["Error"]["Code"] != "QueueNameExists":
                raise
            queue_url = sqs.get_queue_url(
                QueueName=configuration.aws.input_queue_name
            )["QueueUrl"]
            sqs.set_queue_attributes(QueueUrl=queue_url, Attributes=queue_attributes)
        queue_arn = sqs.get_queue_attributes(
            QueueUrl=queue_url, AttributeNames=["QueueArn"]
        )["Attributes"]["QueueArn"]
        output_queue_url = sqs.create_queue(
            QueueName=configuration.aws.output_queue_name
        )["QueueUrl"]
    return queue_url, queue_arn, output_queue_url


@dataclass(frozen=True)
class ProvisionConfig:
    """Validated non-secret MiniStack resource settings.

    Attributes:
        database_host: Host endpoint of the single PostgreSQL service.
        database_port: Published PostgreSQL port.
        runtime_database_host: PostgreSQL hostname on the Lambda Docker network.
        queue_visibility_seconds: Source queue visibility timeout.
        queue_max_receive_count: Failed deliveries allowed before DLQ redrive.
        lambda_role_arn: Local role ARN assigned to the function.
        lambda_timeout_seconds: Function timeout in seconds.
        lambda_memory_mb: Function memory allocation in MiB.
        event_batch_size: Records delivered in each Lambda invocation.
        readiness_timeout_seconds: Maximum readiness wait in seconds.
        runtime_aws_endpoint_url: MiniStack endpoint reachable by Lambda workers.
        azure_env_path: Encrypted Azure dotenv path mounted in the worker.
        azure_key_path: Fernet key path mounted in the worker.
    """

    database_host: str
    database_port: int
    runtime_database_host: str
    queue_visibility_seconds: int
    queue_max_receive_count: int
    lambda_role_arn: str
    lambda_timeout_seconds: int
    lambda_memory_mb: int
    event_batch_size: int
    readiness_timeout_seconds: int
    runtime_aws_endpoint_url: str
    azure_env_path: str
    azure_key_path: str

    @classmethod
    def load(
        cls,
        config_name: str = "crew_operations",
        *,
        configuration_path: Path = DEFAULT_CONFIGURATION_PATH,
        overrides: tuple[str, ...] = (),
    ) -> "ProvisionConfig":
        """Compose and validate provisioning configuration through Hydra.

        Args:
            config_name: Hydra node containing provisioning settings.
            configuration_path: Directory containing native Hydra YAML nodes.
            overrides: Explicit Hydra overrides.

        Returns:
            Validated provisioning settings.

        Raises:
            ValueError: If keys or values violate the strict schema.
        """
        payload = load_configuration(
            config_name, configuration_path=configuration_path, overrides=overrides
        ).provision
        if not isinstance(payload, dict):
            raise ValueError("Hydra provision configuration must be a mapping.")
        expected = set(cls.__annotations__)
        if set(payload) != expected:
            raise ValueError(
                "Provision configuration keys differ: "
                f"expected {sorted(expected)}, received {sorted(payload)}."
            )
        for name in (
            "database_host",
            "runtime_database_host",
            "lambda_role_arn",
            "runtime_aws_endpoint_url",
            "azure_env_path",
            "azure_key_path",
        ):
            if not isinstance(payload[name], str) or not payload[name].strip():
                raise ValueError(f"Provision setting {name} must be non-empty.")
        for name in expected - {
            "database_host",
            "runtime_database_host",
            "lambda_role_arn",
            "runtime_aws_endpoint_url",
            "azure_env_path",
            "azure_key_path",
        }:
            if type(payload[name]) is not int or payload[name] < 1:
                raise ValueError(
                    f"Provision setting {name} must be a positive integer."
                )
        return cls(**payload)


def runtime_queue_url(queue_url: str, runtime_endpoint: str) -> str:
    """Rewrite a MiniStack queue URL for the Lambda runtime network.

    Args:
        queue_url: Queue URL returned to the host-side provisioner.
        runtime_endpoint: MiniStack endpoint reachable from the Lambda worker.

    Returns:
        Queue URL retaining the account and queue path on the runtime endpoint.

    Raises:
        ValueError: If either URL lacks an HTTP(S) scheme and network location.
    """
    queue = urlsplit(queue_url)
    endpoint = urlsplit(runtime_endpoint)
    if queue.scheme not in {"http", "https"} or not queue.netloc:
        raise ValueError(f"Invalid MiniStack queue URL: {queue_url}")
    if endpoint.scheme not in {"http", "https"} or not endpoint.netloc:
        raise ValueError(f"Invalid Lambda runtime endpoint: {runtime_endpoint}")
    return urlunsplit((endpoint.scheme, endpoint.netloc, queue.path, "", ""))


def write_deployment_configuration(
    configuration: CrewConfiguration,
    database_url: str,
    output_queue_url: str,
    config: ProvisionConfig,
) -> Path:
    """Write the composed runtime as a private native Hydra YAML node.

    Database credentials stay in the mounted file. Vault contents are never read,
    exported to the environment, included in an image, or printed here.
    """
    runtime_configuration = replace(
        configuration,
        credentials=replace(
            configuration.credentials,
            vault_path=Path(config.azure_env_path),
            key_path=Path(config.azure_key_path),
        ),
        postgres=replace(configuration.postgres, url=database_url),
        runtime=replace(
            configuration.runtime,
            output_queue_url=runtime_queue_url(
                output_queue_url, config.runtime_aws_endpoint_url
            ),
            aws_region=configuration.aws.region,
            aws_endpoint_url=config.runtime_aws_endpoint_url,
        ),
        aws=None,
        image=None,
        provision=None,
        docker_compose=None,
    )
    resolved = OmegaConf.to_container(
        OmegaConf.structured(runtime_configuration), resolve=True
    )
    resolved = json.loads(json.dumps(resolved, default=str))
    resolved = {"defaults": ["crew_schema", "_self_"], **resolved}
    directory = configuration.aws.deployment_directory
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    destination = directory / "crew_deployment.yaml"
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
    descriptor = os.open(destination, flags, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
        stream.write(OmegaConf.to_yaml(OmegaConf.create(resolved), sort_keys=True))
    return destination


def wait_for_function(
    lambda_client: BaseClient, function_name: str, timeout_seconds: int
) -> None:
    """Wait until the function is active and its latest update succeeded."""
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        current = lambda_client.get_function_configuration(FunctionName=function_name)
        state = current.get("State", "Active")
        update = current.get("LastUpdateStatus", "Successful")
        if state == "Active" and update == "Successful":
            return
        if state == "Failed" or update == "Failed":
            reason = current.get("StateReason") or current.get(
                "LastUpdateStatusReason"
            )
            raise RuntimeError(f"Lambda function update failed: {reason}")
        time.sleep(1)
    raise TimeoutError(f"Lambda function did not become ready: {function_name}")


def wait_for_mapping(
    lambda_client: BaseClient,
    mapping_id: str,
    expected_state: str,
    timeout_seconds: int,
) -> None:
    """Wait for an event source mapping to reach one exact state."""
    deadline = time.monotonic() + timeout_seconds
    transient = {"Creating", "Enabling", "Disabling", "Updating"}
    while time.monotonic() < deadline:
        current = lambda_client.get_event_source_mapping(UUID=mapping_id)
        state = current["State"]
        if state == expected_state:
            return
        if state not in transient:
            raise RuntimeError(f"Event source mapping entered state {state}.")
        time.sleep(1)
    raise TimeoutError(
        f"Event source mapping did not reach {expected_state}: {mapping_id}"
    )


def disable_event_mapping(
    configuration: CrewConfiguration, queue_arn: str, config: ProvisionConfig
) -> None:
    """Disable the current source mapping before replacing function code."""
    if configuration.aws is None:
        raise ValueError("Mapping provisioning requires the Hydra aws node.")
    with closing(aws_client("lambda", configuration)) as lambda_client:
        mappings = lambda_client.list_event_source_mappings(
            EventSourceArn=queue_arn,
            FunctionName=configuration.aws.function_name,
        )["EventSourceMappings"]
        for mapping in mappings:
            if mapping.get("State") == "Disabled":
                continue
            response = lambda_client.update_event_source_mapping(
                UUID=mapping["UUID"], Enabled=False
            )
            wait_for_mapping(
                lambda_client,
                str(response["UUID"]),
                "Disabled",
                config.readiness_timeout_seconds,
            )


def ensure_function(
    configuration: CrewConfiguration,
    production_image: Mapping[str, str | int],
    runtime_database_url: str,
    output_queue_url: str,
    config: ProvisionConfig,
) -> str:
    """Create or update the function with the image built in this execution."""
    if configuration.aws is None:
        raise ValueError("Function provisioning requires the Hydra aws node.")
    image_id = production_image.get("image_id")
    if not isinstance(image_id, str) or not image_id.startswith("sha256:"):
        raise ValueError("The production image has no immutable Docker image ID.")
    write_deployment_configuration(
        configuration, runtime_database_url, output_queue_url, config
    )
    function_name = configuration.aws.function_name
    settings = {
        "Role": config.lambda_role_arn,
        "Timeout": config.lambda_timeout_seconds,
        "MemorySize": config.lambda_memory_mb,
        "Environment": {"Variables": {}},
    }
    with closing(aws_client("lambda", configuration)) as lambda_client:
        try:
            lambda_client.get_function(FunctionName=function_name)
        except ClientError as error:
            if error.response["Error"]["Code"] != "ResourceNotFoundException":
                raise
            response = lambda_client.create_function(
                FunctionName=function_name,
                PackageType="Image",
                Code={"ImageUri": image_id},
                **settings,
            )
        else:
            lambda_client.update_function_configuration(
                FunctionName=function_name, **settings
            )
            wait_for_function(
                lambda_client, function_name, config.readiness_timeout_seconds
            )
            response = lambda_client.update_function_code(
                FunctionName=function_name,
                ImageUri=image_id,
                Publish=True,
            )
        wait_for_function(lambda_client, function_name, config.readiness_timeout_seconds)
        code = lambda_client.get_function(FunctionName=function_name).get("Code")
        if not isinstance(code, Mapping) or image_id not in {
            code.get("ImageUri"),
            code.get("ResolvedImageUri"),
        }:
            raise RuntimeError("Lambda function did not retain the built image ID.")
    return str(response["FunctionArn"])


def ensure_event_mapping(
    configuration: CrewConfiguration, queue_arn: str, config: ProvisionConfig
) -> str:
    """Create or reconcile the enabled SQS event source mapping."""
    if configuration.aws is None:
        raise ValueError("Mapping provisioning requires the Hydra aws node.")
    settings = {
        "BatchSize": config.event_batch_size,
        "FunctionResponseTypes": ["ReportBatchItemFailures"],
        "Enabled": True,
    }
    with closing(aws_client("lambda", configuration)) as lambda_client:
        mappings = lambda_client.list_event_source_mappings(
            EventSourceArn=queue_arn,
            FunctionName=configuration.aws.function_name,
        )["EventSourceMappings"]
        if mappings:
            response = lambda_client.update_event_source_mapping(
                UUID=mappings[0]["UUID"], **settings
            )
        else:
            response = lambda_client.create_event_source_mapping(
                EventSourceArn=queue_arn,
                FunctionName=configuration.aws.function_name,
                **settings,
            )
        mapping_id = str(response["UUID"])
        wait_for_mapping(
            lambda_client,
            mapping_id,
            "Enabled",
            config.readiness_timeout_seconds,
        )
    return mapping_id


def verify_function(configuration: CrewConfiguration) -> None:
    """Invoke the deployed handler through MiniStack and require valid startup."""
    if configuration.aws is None:
        raise ValueError("Function verification requires the Hydra aws node.")
    message_id = str(uuid4())
    event = {"Records": [{"messageId": message_id, "body": "{}"}]}
    with closing(aws_client("lambda", configuration)) as lambda_client:
        response = lambda_client.invoke(
            FunctionName=configuration.aws.function_name,
            Payload=json.dumps(event).encode("utf-8"),
        )
        with response["Payload"] as stream:
            payload = json.load(stream)
    if "FunctionError" in response:
        raise RuntimeError(f"Deployed Lambda failed during startup: {payload}")
    expected = {"batchItemFailures": [{"itemIdentifier": message_id}]}
    if payload != expected:
        raise RuntimeError(f"Deployed Lambda returned an invalid smoke result: {payload}")


def prepare_runtime(*, include_integration: bool) -> dict[str, object]:
    """Build current images and provision the complete local Lambda runtime."""
    configuration = load_configuration("crew_compose")
    image_config = ImageBuildConfig.load("crew_compose")
    provision = ProvisionConfig.load("crew_compose")
    start_services(configuration)
    images = build_images(image_config, include_integration=include_integration)
    host_database_url = database_url(
        configuration, provision.database_host, provision.database_port
    )
    runtime_database_url = database_url(
        configuration, provision.runtime_database_host, provision.database_port
    )
    wait_for_database(host_database_url, provision.readiness_timeout_seconds)
    migrate(host_database_url)
    queue_url, queue_arn, output_queue_url = ensure_queues(configuration, provision)
    disable_event_mapping(configuration, queue_arn, provision)
    function_arn = ensure_function(
        configuration,
        images["production"],
        runtime_database_url,
        output_queue_url,
        provision,
    )
    verify_function(configuration)
    mapping_id = ensure_event_mapping(configuration, queue_arn, provision)
    return {
        "event_source_mapping_id": mapping_id,
        "function_arn": function_arn,
        "images": images,
        "output_queue_url": output_queue_url,
        "postgres_port": provision.database_port,
        "queue_arn": queue_arn,
        "queue_url": queue_url,
    }
