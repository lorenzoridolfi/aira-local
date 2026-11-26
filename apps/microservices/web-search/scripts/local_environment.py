"""Provision the isolated MiniStack installation using its AWS APIs."""

import argparse
import asyncio
import json
import os
import secrets
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote, urlsplit

import asyncpg
import boto3
from botocore.exceptions import ClientError
from omegaconf import DictConfig

from pesquisa_web.cli import load_configuration


def client(
    config: DictConfig,
    service: Literal["iam", "lambda", "logs", "s3", "secretsmanager", "sqs", "stepfunctions"],
) -> Any:
    """Connect to the dedicated local AWS emulator.

    Args:
        config: Infrastructure parameters.
        service: AWS service used by the local environment.

    Returns:
        Client for the selected service.
    """
    return boto3.client(
        service, endpoint_url=config.local.endpoint, region_name=config.local.region,
        aws_access_key_id=config.local.aws_access_key,
        aws_secret_access_key=config.local.aws_secret_key,
    )


def role(iam: Any, name: str, service: str) -> str:
    """Create the role required by the emulator API, without policies."""
    try:
        result = iam.create_role(
            RoleName=name,
            AssumeRolePolicyDocument=json.dumps({
                "Version": "2012-10-17",
                "Statement": [{
                    "Effect": "Allow", "Principal": {"Service": service},
                    "Action": "sts:AssumeRole",
                }],
            }),
        )
    except ClientError as error:
        if error.response["Error"]["Code"] != "EntityAlreadyExists":
            raise
        result = iam.get_role(RoleName=name)
    return result["Role"]["Arn"]


def ensure_secret(manager: Any, name: str, value: dict[str, str]) -> dict[str, str]:
    """Create a dedicated secret or retain its previously provisioned value."""
    try:
        return json.loads(manager.get_secret_value(SecretId=name)["SecretString"])
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceNotFoundException":
            raise
    manager.create_secret(Name=name, SecretString=json.dumps(value))
    return value


async def database_logins(config: DictConfig, manager: Any) -> None:
    """Create dedicated login identities with the existing migration roles.

    Args:
        config: Infrastructure parameters.
        manager: Secrets Manager client for the dedicated environment.
    """
    db = config.local.database
    connection = await asyncpg.connect(
        host=db.host, port=db.port, database=db.name, user=db.admin,
        password=os.environ["WEB_SEARCH_POSTGRES_PASSWORD"],
    )
    try:
        for login, grant, name, host, port in (
            (db.lambda_login, db.lambda_role, db.lambda_secret, db.host, db.port),
            (db.squad_login, db.squad_role, db.squad_secret, db.squad_host, db.squad_port),
        ):
            generated_password = secrets.token_urlsafe()
            dsn = f"postgresql://{login}:{quote(generated_password)}@{host}:{port}/{db.name}"
            value = ensure_secret(manager, name, {"dsn": dsn})
            # Secrets generated here contain only URL-safe characters.
            parsed = urlsplit(value["dsn"])
            if (
                parsed.scheme != "postgresql"
                or parsed.username != login
                or parsed.hostname != host
                or parsed.port != port
                or parsed.path != f"/{db.name}"
                or not parsed.password
            ):
                raise ValueError(f"Database secret {name} does not match the configured destination")
            password = parsed.password
            statement = await connection.fetchval(
                "SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', $1::text, $2::text)",
                login, password,
            )
            if not await connection.fetchval(
                "SELECT EXISTS(SELECT FROM pg_roles WHERE rolname=$1)", login
            ):
                await connection.execute(statement)
            else:
                # The emulator may lose secrets while Postgres keeps its logins.
                await connection.execute(await connection.fetchval(
                    "SELECT format('ALTER ROLE %I PASSWORD %L', $1::text, $2::text)",
                    login, password,
                ))
            await connection.execute(await connection.fetchval(
                "SELECT format('GRANT %I TO %I', $1::text, $2::text)", grant, login,
            ))
            print(f"Database login provisioned: {login}", flush=True)
    finally:
        await connection.close()


def definition(asl: Path, function_arn: str, queue_url: str, timeout: int) -> str:
    """Apply the three ASL substitutions, retaining a numeric timeout."""
    return (asl.read_text()
            .replace("${FunctionArn}", function_arn)
            .replace("${ResearchQueueUrl}", queue_url)
             .replace('"${ResearchTaskTimeoutSeconds}"', str(timeout)))


def provision_artifacts(config: DictConfig, iam: Any) -> None:
    """Provision the private bucket and the function's write-only policy.

    Args:
        config: Shared infrastructure parameters.
        iam: Client for the dedicated function role.
    """
    artifacts = config.invocation_artifacts
    s3 = client(config, "s3")
    bucket = artifacts.bucket
    try:
        s3.create_bucket(Bucket=bucket)
    except ClientError as error:
        if error.response["Error"]["Code"] != "BucketAlreadyOwnedByYou":
            raise
    encryption = {"Rules": [{
        "ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"},
    }]}
    public_access = {
        "BlockPublicAcls": True, "IgnorePublicAcls": True,
        "BlockPublicPolicy": True, "RestrictPublicBuckets": True,
    }
    lifecycle = {"Rules": [{
        "ID": "invocation-artifacts-expiration", "Status": "Enabled",
        "Filter": {"Prefix": f"{artifacts.prefix}/"},
        "Expiration": {"Days": artifacts.expiration_days},
    }]}
    s3.put_bucket_encryption(Bucket=bucket, ServerSideEncryptionConfiguration=encryption)
    s3.put_public_access_block(Bucket=bucket, PublicAccessBlockConfiguration=public_access)
    s3.put_bucket_lifecycle_configuration(Bucket=bucket, LifecycleConfiguration=lifecycle)
    actual_encryption = s3.get_bucket_encryption(Bucket=bucket)
    assert actual_encryption["ServerSideEncryptionConfiguration"]["Rules"][0][
        "ApplyServerSideEncryptionByDefault"
    ]["SSEAlgorithm"] == "AES256"
    assert s3.get_public_access_block(Bucket=bucket)[
        "PublicAccessBlockConfiguration"
    ] == public_access
    assert s3.get_bucket_lifecycle_configuration(Bucket=bucket)["Rules"] == lifecycle["Rules"]
    iam.put_role_policy(
        RoleName=config.local.function_role, PolicyName="invocation-artifacts-write",
        PolicyDocument=json.dumps({
            "Version": "2012-10-17",
            "Statement": [{
                "Effect": "Allow", "Action": "s3:PutObject",
                "Resource": f"arn:aws:s3:::{bucket}/{artifacts.prefix}/*",
            }],
        }),
    )
    print(f"Artifact bucket provisioned: {bucket}; SSE-S3; public access blocked; "
          f"expiration={artifacts.expiration_days} days", flush=True)


def provision(config: DictConfig, asl: Path, *, refresh_image: bool = False) -> None:
    """Create the resources and check only the configured API attributes.

    Args:
        config: Infrastructure parameters.
        asl: Path to the state machine definition template.
        refresh_image: Update the deployed image even when its tag is unchanged.
    """
    local, queues, fn, sm = (
        config.local, config.queues, config.lambda_function, config.state_machine
    )
    manager = client(config, "secretsmanager")
    asyncio.run(database_logins(config, manager))
    ensure_secret(manager, local.provider_secret, {
        "AZURE_OPENAI_API_KEY": local.provider_key,
        "AZURE_OPENAI_ENDPOINT": local.azure_endpoint,
        "AZURE_OPENAI_API_VERSION": local.azure_api_version,
        "TAVILY_API_KEY": local.provider_key,
    })
    iam = client(config, "iam")
    lambda_role = role(iam, local.function_role, "lambda.amazonaws.com")
    states_role = role(iam, local.states_role, "states.amazonaws.com")
    provision_artifacts(config, iam)
    _, partition, _, _, account, _ = lambda_role.split(":", 5)
    state_arn = f"arn:{partition}:states:{local.region}:{account}:stateMachine:{sm.name}"
    sqs = client(config, "sqs")
    urls: dict[str, str] = {}
    arns: dict[str, str] = {}
    attributes: dict[str, Any] = {}
    for key in ("entry_dlq", "research_dlq", "entry", "research"):
        wanted = {"VisibilityTimeout": str(queues.visibility)}
        if key in ("entry", "research"):
            wanted["RedrivePolicy"] = json.dumps({
                "deadLetterTargetArn": arns[f"{key}_dlq"],
                "maxReceiveCount": queues.max_receive_count,
            })
        url = sqs.create_queue(QueueName=queues.names[key], Attributes=wanted)["QueueUrl"]
        observed = sqs.get_queue_attributes(QueueUrl=url, AttributeNames=["All"])["Attributes"]
        assert observed["VisibilityTimeout"] == wanted["VisibilityTimeout"], key
        if "RedrivePolicy" in wanted:
            actual = json.loads(observed["RedrivePolicy"])
            assert actual["deadLetterTargetArn"] == arns[f"{key}_dlq"], key
            assert int(actual["maxReceiveCount"]) == queues.max_receive_count, key
        urls[key], arns[key], attributes[key] = url, observed["QueueArn"], observed
    print(json.dumps({"queues": attributes}), flush=True)
    environment = {
        "WEB_SEARCH_MODEL": local.model,
        "WEB_SEARCH_TAVILY_BASE_URL": local.tavily_base_url,
        "WEB_SEARCH_DATABASE_SECRET": local.database.lambda_secret,
        "WEB_SEARCH_PROVIDER_SECRET": local.provider_secret,
        "WEB_SEARCH_STATE_MACHINE_ARN": state_arn,
        "WEB_SEARCH_ENTRY_QUEUE_ARN": arns["entry"],
        "WEB_SEARCH_RESEARCH_QUEUE_ARN": arns["research"],
        "WEB_SEARCH_ENTRY_DLQ_ARN": arns["entry_dlq"],
        "WEB_SEARCH_RESEARCH_DLQ_ARN": arns["research_dlq"],
        "WEB_SEARCH_ARTIFACTS_BUCKET": config.invocation_artifacts.bucket,
        "WEB_SEARCH_ARTIFACTS_PREFIX": config.invocation_artifacts.prefix,
        "AWS_ENDPOINT_URL": local.endpoint,
    }
    environment.update({
        key: str(value)
        for key, value in (
            ("WEB_SEARCH_USAGE_URL", local.usage_url),
            ("WEB_SEARCH_REPLAY_STORE", local.replay.store),
            ("WEB_SEARCH_REPLAY_REFERENCE_REQUEST_ID", local.replay.reference_request_id),
            ("WEB_SEARCH_REPLAY_AS_OF", local.replay.execution_as_of),
        )
        if value is not None
    })
    lambdas = client(config, "lambda")
    waiter_config = {
        "Delay": local.test.poll_seconds,
        "MaxAttempts": local.test.wait_seconds // local.test.poll_seconds,
    }
    logging_config = {"LogFormat": fn.logging.format, "LogGroup": fn.logging.group}
    try:
        client(config, "logs").create_log_group(logGroupName=fn.logging.group)
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceAlreadyExistsException":
            raise
    wanted_function = {
        "Role": lambda_role, "Timeout": fn.timeout, "MemorySize": fn.memory,
        "EphemeralStorage": {"Size": fn.ephemeral_storage},
        "Architectures": list(fn.architectures), "Environment": {"Variables": environment},
        "LoggingConfig": logging_config,
    }
    try:
        lambdas.create_function(
            FunctionName=local.function_name, PackageType="Image",
            Code={"ImageUri": local.image}, **wanted_function,
        )
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceConflictException":
            raise
        current_image = lambdas.get_function(FunctionName=local.function_name)["Code"].get(
            "ImageUri"
        )
        if current_image != local.image or refresh_image:
            lambdas.update_function_code(FunctionName=local.function_name, ImageUri=local.image)
            lambdas.get_waiter("function_updated_v2").wait(
                FunctionName=local.function_name, WaiterConfig=waiter_config,
            )
        existing = lambdas.get_function_configuration(FunctionName=local.function_name)
        if (
            any(existing.get(key) != value for key, value in wanted_function.items()
                if key != "LoggingConfig")
            or any(existing.get("LoggingConfig", {}).get(key) != value
                   for key, value in logging_config.items())
        ):
            lambdas.update_function_configuration(
                FunctionName=local.function_name,
                **{k: v for k, v in wanted_function.items() if k != "Architectures"},
            )
            lambdas.get_waiter("function_updated_v2").wait(
                FunctionName=local.function_name, WaiterConfig=waiter_config,
            )
    lambdas.get_waiter("function_active_v2").wait(
        FunctionName=local.function_name, WaiterConfig=waiter_config,
    )
    actual_function = lambdas.get_function(FunctionName=local.function_name)
    assert actual_function["Code"]["ImageUri"] == local.image
    observed = lambdas.get_function_configuration(FunctionName=local.function_name)
    for key, value in wanted_function.items():
        if key == "LoggingConfig":
            assert all(observed[key].get(k) == v for k, v in logging_config.items()), key
        else:
            assert observed[key] == value, f"Lambda {key}"
    assert observed["PackageType"] == "Image"
    print(json.dumps({"function": observed}, default=str), flush=True)
    timeout = sm.queue_wait_seconds + queues.max_receive_count * queues.visibility
    states = client(config, "stepfunctions")
    rendered = definition(asl, observed["FunctionArn"], urls["research"], timeout)
    try:
        result = states.create_state_machine(
            name=sm.name, definition=rendered, type=sm.type, roleArn=states_role,
        )
        assert result["stateMachineArn"] == state_arn
    except ClientError as error:
        if error.response["Error"]["Code"] != "StateMachineAlreadyExists":
            raise
        states.update_state_machine(stateMachineArn=state_arn, definition=rendered)
    actual_sm = states.describe_state_machine(stateMachineArn=state_arn)
    assert actual_sm["type"] == sm.type
    assert json.loads(actual_sm["definition"]) == json.loads(rendered)
    print(json.dumps({"state_machine": actual_sm}, default=str), flush=True)
    for key, arn in arns.items():
        options = {
            "BatchSize": queues.batch_size,
            "FunctionResponseTypes": list(queues.response_types),
            "Enabled": True,
        }
        if key in ("entry", "research"):
            options["ScalingConfig"] = {"MaximumConcurrency": queues[f"{key}_concurrency"]}
        existing = lambdas.list_event_source_mappings(
            FunctionName=local.function_name, EventSourceArn=arn
        )["EventSourceMappings"]
        if existing:
            lambdas.update_event_source_mapping(UUID=existing[0]["UUID"], **options)
        else:
            lambdas.create_event_source_mapping(
                FunctionName=local.function_name, EventSourceArn=arn, **options
            )
        mappings = lambdas.list_event_source_mappings(
            FunctionName=local.function_name, EventSourceArn=arn
        )["EventSourceMappings"]
        assert len(mappings) == 1, key
        mapping = mappings[0]
        for setting, value in options.items():
            if setting == "Enabled":
                assert mapping["State"] == "Enabled", key
            else:
                assert mapping[setting] == value, f"{key}: {setting}"
        print(json.dumps({"mapping": mapping}, default=str), flush=True)
    print("Provisioning complete", flush=True)


def main() -> None:
    """Load the shared parameters and provision the local environment."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parameters", type=Path, required=True)
    parser.add_argument("--asl", type=Path, required=True)
    parser.add_argument("--override", action="append", default=[])
    parser.add_argument("--refresh-image", action="store_true")
    args = parser.parse_args()
    config = load_configuration(
        args.parameters.stem, directory=args.parameters.parent, overrides=tuple(args.override),
    )
    provision(config, args.asl, refresh_image=args.refresh_image)


if __name__ == "__main__":
    main()
