"""Loads the platform's shared JSON secret into the process environment, before ``Settings``.

The ECS task receives only the pointer to the secret (``AWS_SECRET_NAME``/``AWS_SECRET_ARN``,
always a full ARN); every other variable lives in the secret. Each key of the JSON becomes an
environment variable unless the environment already sets it (a direct env always wins).

The pointer is also exposed as ``AWS_SECRET_ARN``, so the Azure OpenAI client keeps reading
the shared secret as before (AD-23). Without a pointer this is a no-op: local runs keep their
``--env-file``.
"""

import json
import os
from collections.abc import Callable, MutableMapping
from typing import Any

from app.bootstrap.secrets import SecretResolutionError, region_from_arn

POINTER_KEYS = ("AWS_SECRET_ARN", "AWS_SECRET_NAME")

SecretReader = Callable[[str], str]


def _boto3_reader(endpoint_url: str | None) -> SecretReader:
    def read(arn: str) -> str:
        import boto3  # noqa: PLC0415 - only needed when a pointer is configured

        client = boto3.client(
            "secretsmanager", region_name=region_from_arn(arn), endpoint_url=endpoint_url
        )
        value = client.get_secret_value(SecretId=arn).get("SecretString")
        if value is None:
            raise SecretResolutionError("secret has no SecretString")
        return value

    return read


def _as_env_value(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, dict | list):
        return json.dumps(value)
    return str(value)


def load_shared_secret_into_env(
    environ: MutableMapping[str, str] | None = None,
    read: SecretReader | None = None,
) -> list[str]:
    """Copy the shared secret's keys into ``environ``; return the names that were set."""
    env = os.environ if environ is None else environ
    pointer = next((env[key] for key in POINTER_KEYS if env.get(key)), None)
    if pointer is None:
        return []
    region_from_arn(pointer)  # fails loudly on a friendly name instead of a full ARN
    reader = read or _boto3_reader(env.get("AWS_ENDPOINT_URL") or None)
    try:
        data = json.loads(reader(pointer))
    except json.JSONDecodeError:
        raise SecretResolutionError("shared secret is not a JSON object") from None
    if not isinstance(data, dict):
        raise SecretResolutionError("shared secret is not a JSON object")
    loaded: list[str] = []
    if not env.get("AWS_SECRET_ARN"):
        env["AWS_SECRET_ARN"] = pointer
        loaded.append("AWS_SECRET_ARN")
    for key, value in data.items():
        if value is None or env.get(key):
            continue
        env[key] = _as_env_value(value)
        loaded.append(key)
    return loaded
