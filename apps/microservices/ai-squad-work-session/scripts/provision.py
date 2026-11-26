"""Provision the standalone Crew Lambda project in MiniStack."""

import argparse
import hashlib
import json
import os
import time
import zipfile
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit

import boto3
import psycopg
from botocore.exceptions import ClientError
from build_lambda import BuildConfig
from dotenv import load_dotenv

from infrastructure.postgres_checkpoints import setup_checkpointer

PROJECT_ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS_PATH = PROJECT_ROOT / "migrations"


@dataclass(frozen=True)
class ProvisionConfig:
    """Validated non-secret MiniStack resource settings.

    Attributes:
        database_class: MiniStack RDS instance class.
        database_storage_gib: Allocated database storage in GiB.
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

    database_class: str
    database_storage_gib: int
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
    def load(cls, path: Path) -> "ProvisionConfig":
        """Load one strict JSON provisioning configuration.

        Args:
            path: JSON configuration path.

        Returns:
            Validated provisioning settings.

        Raises:
            ValueError: If keys or values violate the strict schema.
        """
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Provision configuration must be a JSON object.")
        expected = set(cls.__annotations__)
        if set(payload) != expected:
            raise ValueError(
                "Provision configuration keys differ: "
                f"expected {sorted(expected)}, received {sorted(payload)}."
            )
        for name in (
            "database_class",
            "lambda_role_arn",
            "runtime_aws_endpoint_url",
            "azure_env_path",
            "azure_key_path",
        ):
            if not isinstance(payload[name], str) or not payload[name].strip():
                raise ValueError(f"Provision setting {name} must be non-empty.")
        for name in expected - {
            "database_class",
            "lambda_role_arn",
            "runtime_aws_endpoint_url",
            "azure_env_path",
            "azure_key_path",
        }:
            if not isinstance(payload[name], int) or payload[name] < 1:
                raise ValueError(
                    f"Provision setting {name} must be a positive integer."
                )
        return cls(**payload)


def required(environment: Mapping[str, str], name: str) -> str:
    """Return one non-empty required environment setting.

    Args:
        environment: Environment values indexed by name.
        name: Required variable name.

    Returns:
        Non-empty setting value.

    Raises:
        ValueError: If the setting is absent or blank.
    """
    value = environment.get(name, "").strip()
    if not value:
        raise ValueError(f"Missing required environment variable: {name}")
    return value


def positive_int(environment: Mapping[str, str], name: str) -> int:
    """Return one required positive integer environment setting.

    Args:
        environment: Environment values indexed by name.
        name: Required variable name.

    Returns:
        Parsed positive integer.

    Raises:
        ValueError: If the value is absent, nonnumeric, or not positive.
    """
    value = int(required(environment, name))
    if value < 1:
        raise ValueError(f"{name} must be positive.")
    return value


def validate_package(config: BuildConfig) -> tuple[bytes, dict[str, object]]:
    """Validate package bytes against the generated manifest.

    Args:
        config: Validated package build configuration.

    Returns:
        Package bytes and decoded manifest.

    Raises:
        FileNotFoundError: If the ZIP or manifest is absent.
        ValueError: If integrity, hashes, metrics, or limits differ.
    """
    if not config.output_zip.is_file() or not config.output_manifest.is_file():
        raise FileNotFoundError("Build the configured Lambda package first.")
    package = config.output_zip.read_bytes()
    manifest = json.loads(config.output_manifest.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict):
        raise ValueError("Lambda package manifest must be a JSON object.")
    digest = hashlib.sha256(package).hexdigest()
    if manifest.get("sha256") != digest:
        raise ValueError("Lambda package hash does not match its manifest.")
    if manifest.get("compressed_bytes") != len(package):
        raise ValueError("Lambda package size does not match its manifest.")
    if manifest.get("compressed_limit_bytes") != config.compressed_limit_bytes:
        raise ValueError("Manifest compressed limit differs from build configuration.")
    if (
        manifest.get("uncompressed_limit_bytes")
        != config.uncompressed_limit_bytes
    ):
        raise ValueError(
            "Manifest uncompressed limit differs from build configuration."
        )
    if len(package) > config.compressed_limit_bytes:
        raise ValueError("Lambda package exceeds the configured compressed limit.")
    with zipfile.ZipFile(config.output_zip) as archive:
        if archive.testzip() is not None:
            raise ValueError("Lambda package failed its ZIP integrity check.")
        uncompressed_bytes = sum(
            entry.file_size for entry in archive.infolist() if not entry.is_dir()
        )
    if manifest.get("uncompressed_bytes") != uncompressed_bytes:
        raise ValueError("Lambda package content size differs from its manifest.")
    if uncompressed_bytes > config.uncompressed_limit_bytes:
        raise ValueError("Lambda package exceeds the configured uncompressed limit.")
    return package, manifest


def client(service: str, environment: Mapping[str, str]):
    """Create one boto3 client bound explicitly to MiniStack.

    Args:
        service: AWS service client name.
        environment: Explicit MiniStack endpoint and credentials.

    Returns:
        Configured boto3 service client.
    """
    return boto3.client(
        service,
        endpoint_url=required(environment, "AWS_ENDPOINT_URL"),
        region_name=required(environment, "AWS_DEFAULT_REGION"),
        aws_access_key_id=required(environment, "AWS_ACCESS_KEY_ID"),
        aws_secret_access_key=required(environment, "AWS_SECRET_ACCESS_KEY"),
    )


def ensure_rds(
    environment: Mapping[str, str], config: ProvisionConfig
) -> tuple[str, int]:
    """Create or locate the MiniStack PostgreSQL instance.

    Args:
        environment: Resource identifiers and database credentials.
        config: Non-secret RDS and readiness settings.

    Returns:
        Public endpoint host and port.

    Raises:
        RuntimeError: If the endpoint does not become available in time.
    """
    rds = client("rds", environment)
    identifier = required(environment, "CREW_RDS_INSTANCE_ID")
    try:
        response = rds.describe_db_instances(DBInstanceIdentifier=identifier)
    except ClientError as error:
        if error.response["Error"]["Code"] != "DBInstanceNotFound":
            raise
        response = rds.create_db_instance(
            DBInstanceIdentifier=identifier,
            DBInstanceClass=config.database_class,
            Engine="postgres",
            AllocatedStorage=config.database_storage_gib,
            MasterUsername=required(environment, "CREW_DATABASE_USER"),
            MasterUserPassword=required(environment, "CREW_DATABASE_PASSWORD"),
            DBName=required(environment, "CREW_DATABASE_NAME"),
        )
        instance = response["DBInstance"]
    else:
        instance = response["DBInstances"][0]
    endpoint = instance.get("Endpoint")
    if not endpoint:
        for _ in range(config.readiness_timeout_seconds):
            time.sleep(1)
            instance = rds.describe_db_instances(DBInstanceIdentifier=identifier)[
                "DBInstances"
            ][0]
            endpoint = instance.get("Endpoint")
            if endpoint:
                break
    if not endpoint:
        raise RuntimeError(f"RDS endpoint was not created for {identifier}.")
    return str(endpoint["Address"]), int(endpoint["Port"])


def database_url(environment: Mapping[str, str], host: str, port: int) -> str:
    """Build a PostgreSQL URL from explicit MiniStack settings.

    Args:
        environment: Database name and credentials.
        host: PostgreSQL endpoint host.
        port: PostgreSQL endpoint port.

    Returns:
        Escaped PostgreSQL connection URL.
    """
    user = quote(required(environment, "CREW_DATABASE_USER"), safe="")
    password = quote(required(environment, "CREW_DATABASE_PASSWORD"), safe="")
    name = quote(required(environment, "CREW_DATABASE_NAME"), safe="")
    return f"postgresql://{user}:{password}@{host}:{port}/{name}"


def wait_for_database(connection_info: str, timeout_seconds: int) -> None:
    """Wait for the MiniStack PostgreSQL endpoint to accept connections.

    Args:
        connection_info: PostgreSQL connection URL.
        timeout_seconds: Maximum wait in seconds.

    Raises:
        RuntimeError: If PostgreSQL remains unavailable.
    """
    last_error: psycopg.OperationalError | None = None
    for _ in range(timeout_seconds):
        try:
            with psycopg.connect(connection_info):
                return
        except psycopg.OperationalError as error:
            last_error = error
            time.sleep(1)
    raise RuntimeError("MiniStack PostgreSQL did not become ready.") from last_error


def migrate(connection_info: str) -> None:
    """Apply each immutable business migration exactly once.

    Args:
        connection_info: PostgreSQL connection URL.

    Raises:
        FileNotFoundError: If no migration files exist.
        ValueError: If an already applied migration changed on disk.
    """
    migrations = sorted(MIGRATIONS_PATH.glob("*.sql"))
    if not migrations:
        raise FileNotFoundError(f"No SQL migrations found in {MIGRATIONS_PATH}.")
    with psycopg.connect(connection_info) as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
                applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.commit()
        for migration in migrations:
            sql = migration.read_text(encoding="utf-8")
            digest = hashlib.sha256(sql.encode("utf-8")).hexdigest()
            with connection.transaction():
                row = connection.execute(
                    "SELECT sha256 FROM schema_migrations WHERE version = %s",
                    (migration.name,),
                ).fetchone()
                if row is not None:
                    if row[0] != digest:
                        raise ValueError(
                            f"Applied migration changed on disk: {migration.name}"
                        )
                    continue
                connection.execute(sql)
                connection.execute(
                    "INSERT INTO schema_migrations (version, sha256) VALUES (%s, %s)",
                    (migration.name, digest),
                )
    setup_checkpointer(connection_info)


def ensure_queues(
    environment: Mapping[str, str], config: ProvisionConfig
) -> tuple[str, str, str]:
    """Create the DLQ, source queue, and terminal session output queue.

    Args:
        environment: Queue names and MiniStack client settings.
        config: Visibility and redrive settings.

    Returns:
        Source queue URL, source queue ARN, and output queue URL.
    """
    sqs = client("sqs", environment)
    dlq_url = sqs.create_queue(QueueName=required(environment, "CREW_DLQ_NAME"))[
        "QueueUrl"
    ]
    dlq_arn = sqs.get_queue_attributes(QueueUrl=dlq_url, AttributeNames=["QueueArn"])[
        "Attributes"
    ]["QueueArn"]
    queue_url = sqs.create_queue(
        QueueName=required(environment, "CREW_QUEUE_NAME"),
        Attributes={
            "VisibilityTimeout": str(config.queue_visibility_seconds),
            "RedrivePolicy": json.dumps(
                {
                    "deadLetterTargetArn": dlq_arn,
                    "maxReceiveCount": str(config.queue_max_receive_count),
                },
                separators=(",", ":"),
            ),
        },
    )["QueueUrl"]
    queue_arn = sqs.get_queue_attributes(
        QueueUrl=queue_url, AttributeNames=["QueueArn"]
    )["Attributes"]["QueueArn"]
    output_queue_url = sqs.create_queue(
        QueueName=required(environment, "CREW_OUTPUT_QUEUE_NAME")
    )["QueueUrl"]
    return queue_url, queue_arn, output_queue_url


def lambda_environment(
    environment: Mapping[str, str],
    runtime_database_url: str,
    output_queue_url: str,
    runtime_endpoint: str,
    azure_env_path: str,
    azure_key_path: str,
) -> dict[str, str]:
    """Build the function environment with mounted vault paths.

    Args:
        environment: Runtime limits and optional Azure credentials.
        runtime_database_url: PostgreSQL URL reachable from Lambda.
        output_queue_url: Destination for terminal session events.
        runtime_endpoint: MiniStack endpoint reachable from Lambda workers.
        azure_env_path: Encrypted dotenv path mounted in the worker.
        azure_key_path: Fernet key path mounted in the worker.

    Returns:
        Environment variables passed to the function.
    """
    values = {
        "CREW_REPOSITORY_BACKEND": "postgres",
        "CREW_DATABASE_URL": runtime_database_url,
        "CREW_MAX_STEP_LIMIT": required(environment, "CREW_MAX_STEP_LIMIT"),
        "CREW_REQUEST_LEASE_SECONDS": required(
            environment, "CREW_REQUEST_LEASE_SECONDS"
        ),
        "CREW_POSTGRES_POOL_SIZE": environment.get("CREW_POSTGRES_POOL_SIZE", "4"),
        "CREW_OUTPUT_QUEUE_URL": runtime_queue_url(
            output_queue_url, runtime_endpoint
        ),
        "CREW_AWS_ENDPOINT_URL": runtime_endpoint,
        "CREW_AZURE_ENV_PATH": azure_env_path,
        "CREW_AI_KEY_PATH": azure_key_path,
    }
    return values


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


def ensure_function(
    environment: Mapping[str, str],
    package: bytes,
    manifest: Mapping[str, object],
    runtime_database_url: str,
    output_queue_url: str,
    config: ProvisionConfig,
) -> str:
    """Create or update the MiniStack Lambda function.

    Args:
        environment: Function name and MiniStack client settings.
        package: Validated deployment ZIP bytes.
        manifest: Validated package metadata.
        runtime_database_url: PostgreSQL URL reachable from Lambda.
        output_queue_url: Destination for terminal session events.
        config: Function resources and readiness settings.

    Returns:
        Provisioned function ARN.

    Raises:
        ValueError: If manifest runtime or handler is invalid.
        RuntimeError: If the function update fails or times out.
    """
    lambda_client = client("lambda", environment)
    function_name = required(environment, "CREW_LAMBDA_NAME")
    function_environment = {
        "Variables": lambda_environment(
            environment,
            runtime_database_url,
            output_queue_url,
            config.runtime_aws_endpoint_url,
            config.azure_env_path,
            config.azure_key_path,
        )
    }
    runtime = manifest.get("runtime")
    handler = manifest.get("handler")
    if not isinstance(runtime, str) or not runtime:
        raise ValueError("Lambda package manifest has no valid runtime.")
    if not isinstance(handler, str) or not handler:
        raise ValueError("Lambda package manifest has no valid handler.")
    try:
        lambda_client.get_function(FunctionName=function_name)
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceNotFoundException":
            raise
        response = lambda_client.create_function(
            FunctionName=function_name,
            Runtime=runtime,
            Role=config.lambda_role_arn,
            Handler=handler,
            Code={"ZipFile": package},
            Timeout=config.lambda_timeout_seconds,
            MemorySize=config.lambda_memory_mb,
            Environment=function_environment,
        )
    else:
        lambda_client.update_function_configuration(
            FunctionName=function_name,
            Runtime=runtime,
            Role=config.lambda_role_arn,
            Handler=handler,
            Timeout=config.lambda_timeout_seconds,
            MemorySize=config.lambda_memory_mb,
            Environment=function_environment,
        )
        wait_for_function(
            lambda_client,
            function_name,
            config.readiness_timeout_seconds,
        )
        response = lambda_client.update_function_code(
            FunctionName=function_name,
            ZipFile=package,
            Publish=True,
        )
    wait_for_function(lambda_client, function_name, config.readiness_timeout_seconds)
    return str(response["FunctionArn"])


def wait_for_function(lambda_client, function_name: str, timeout_seconds: int) -> None:
    """Wait until the function is active and its latest update succeeded.

    Args:
        lambda_client: Configured Lambda service client.
        function_name: Function name to inspect.
        timeout_seconds: Maximum wait in seconds.

    Raises:
        RuntimeError: If activation fails or times out.
    """
    for _ in range(timeout_seconds):
        configuration = lambda_client.get_function_configuration(
            FunctionName=function_name
        )
        state = configuration.get("State", "Active")
        update = configuration.get("LastUpdateStatus", "Successful")
        if state == "Active" and update == "Successful":
            return
        if state == "Failed" or update == "Failed":
            reason = configuration.get("StateReason") or configuration.get(
                "LastUpdateStatusReason"
            )
            raise RuntimeError(f"Lambda function update failed: {reason}")
        time.sleep(1)
    raise RuntimeError(f"Lambda function did not become ready: {function_name}")


def ensure_event_mapping(
    environment: Mapping[str, str], queue_arn: str, config: ProvisionConfig
) -> str:
    """Create or update the SQS event source mapping.

    Args:
        environment: Function name and MiniStack client settings.
        queue_arn: Source queue ARN.
        config: Batch size and readiness settings.

    Returns:
        Event source mapping identifier.
    """
    lambda_client = client("lambda", environment)
    function_name = required(environment, "CREW_LAMBDA_NAME")
    mappings = lambda_client.list_event_source_mappings(
        EventSourceArn=queue_arn,
        FunctionName=function_name,
    )["EventSourceMappings"]
    settings = {
        "BatchSize": config.event_batch_size,
        "FunctionResponseTypes": ["ReportBatchItemFailures"],
        "Enabled": True,
    }
    if mappings:
        response = lambda_client.update_event_source_mapping(
            UUID=mappings[0]["UUID"], **settings
        )
    else:
        response = lambda_client.create_event_source_mapping(
            EventSourceArn=queue_arn,
            FunctionName=function_name,
            **settings,
        )
    return str(response["UUID"])


def disable_event_mapping(environment: Mapping[str, str], queue_arn: str) -> None:
    """Disable an existing source mapping before changing function code.

    Args:
        environment: Function name and MiniStack client settings.
        queue_arn: Source queue ARN.
    """
    lambda_client = client("lambda", environment)
    mappings = lambda_client.list_event_source_mappings(
        EventSourceArn=queue_arn,
        FunctionName=required(environment, "CREW_LAMBDA_NAME"),
    )["EventSourceMappings"]
    if mappings and mappings[0].get("State") != "Disabled":
        lambda_client.update_event_source_mapping(
            UUID=mappings[0]["UUID"], Enabled=False
        )


def main() -> None:
    """Provision every local MiniStack resource and print its identifiers."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-config", type=Path, required=True)
    parser.add_argument("--config", type=Path, required=True)
    arguments = parser.parse_args()
    load_dotenv(PROJECT_ROOT / ".env")
    environment = os.environ
    config = ProvisionConfig.load(arguments.config)
    package, manifest = validate_package(BuildConfig.load(arguments.build_config))
    _, port = ensure_rds(environment, config)
    host_database_url = database_url(environment, "127.0.0.1", port)
    runtime_database_url = database_url(environment, "host.docker.internal", port)
    wait_for_database(host_database_url, config.readiness_timeout_seconds)
    migrate(host_database_url)
    queue_url, queue_arn, output_queue_url = ensure_queues(environment, config)
    disable_event_mapping(environment, queue_arn)
    function_arn = ensure_function(
        environment,
        package,
        manifest,
        runtime_database_url,
        output_queue_url,
        config,
    )
    mapping_id = ensure_event_mapping(environment, queue_arn, config)
    print(
        json.dumps(
            {
                "event_source_mapping_id": mapping_id,
                "function_arn": function_arn,
                "queue_arn": queue_arn,
                "queue_url": queue_url,
                "output_queue_url": output_queue_url,
                "rds_port": port,
            },
            sort_keys=True,
            separators=(",", ":"),
        )
    )


if __name__ == "__main__":
    main()
