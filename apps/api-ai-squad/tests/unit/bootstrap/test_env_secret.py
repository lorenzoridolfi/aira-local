import json

import pytest

from app.bootstrap.env_secret import load_shared_secret_into_env
from app.bootstrap.secrets import SecretResolutionError

ARN = "arn:aws:secretsmanager:us-east-1:123456789012:secret:dev/aira/app-AbCdEf"


def _reader(payload: object):
    calls: list[str] = []

    def read(arn: str) -> str:
        calls.append(arn)
        return payload if isinstance(payload, str) else json.dumps(payload)

    return read, calls


def test_without_pointer_nothing_is_read() -> None:
    env: dict[str, str] = {"ENV": "local"}
    read, calls = _reader({"ENV": "dev"})

    assert load_shared_secret_into_env(env, read) == []
    assert calls == []
    assert env == {"ENV": "local"}


def test_secret_keys_fill_the_environment_without_overriding_it() -> None:
    env = {"AWS_SECRET_NAME": ARN, "LOG_LEVEL": "DEBUG", "API_PORT": ""}
    read, calls = _reader(
        {
            "ENV": "dev",
            "LOG_LEVEL": "info",
            "API_PORT": 5802,
            "REDIS_TLS": False,
            "ROLE_SCOPES": {"mjv-admin": ["runs:read"]},
            "UNSET": None,
        }
    )

    loaded = load_shared_secret_into_env(env, read)

    assert calls == [ARN]
    assert env["ENV"] == "dev"
    assert env["LOG_LEVEL"] == "DEBUG"  # a direct env wins
    assert env["API_PORT"] == "5802"  # an empty env counts as unset
    assert env["REDIS_TLS"] == "false"
    assert json.loads(env["ROLE_SCOPES"]) == {"mjv-admin": ["runs:read"]}
    assert "UNSET" not in env
    assert env["AWS_SECRET_ARN"] == ARN  # the Azure client keeps reading the shared secret
    assert set(loaded) == {"AWS_SECRET_ARN", "ENV", "API_PORT", "REDIS_TLS", "ROLE_SCOPES"}


def test_aws_secret_arn_takes_precedence_and_is_kept() -> None:
    other = ARN.replace("app-AbCdEf", "other-XyZ123")
    env = {"AWS_SECRET_ARN": other, "AWS_SECRET_NAME": ARN}
    read, calls = _reader({})

    assert load_shared_secret_into_env(env, read) == []
    assert calls == [other]
    assert env["AWS_SECRET_ARN"] == other


def test_friendly_name_fails_loudly() -> None:
    read, calls = _reader({})

    with pytest.raises(SecretResolutionError, match="full Secrets Manager ARN"):
        load_shared_secret_into_env({"AWS_SECRET_NAME": "dev/aira/app"}, read)
    assert calls == []


@pytest.mark.parametrize("payload", ["not json", "[1, 2]"])
def test_non_object_secret_fails_without_echoing_it(payload: str) -> None:
    read, _ = _reader(payload)

    with pytest.raises(SecretResolutionError, match="not a JSON object") as exc:
        load_shared_secret_into_env({"AWS_SECRET_NAME": ARN}, read)
    assert payload not in str(exc.value)
