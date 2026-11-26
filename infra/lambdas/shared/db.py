import json
import os

import boto3
import psycopg

_connection = None


def get_connection():
    global _connection
    if _connection and not _connection.closed:
        return _connection

    secret_arn = os.environ.get("PG_SECRET_ARN")
    if secret_arn:
        _connection = _connect_from_secret(secret_arn)
    else:
        _connection = _connect_from_env()

    _connection.autocommit = False
    return _connection


def _connect_from_env():
    return psycopg.connect(
        host=os.environ.get("PG_HOST", "localhost"),
        port=int(os.environ.get("PG_PORT", "5432")),
        dbname=os.environ.get("PG_DATABASE", "aira"),
        user=os.environ.get("PG_USER", "aira"),
        password=os.environ.get("PG_PASSWORD", ""),
    )


def _connect_from_secret(secret_arn: str):
    client = boto3.client("secretsmanager")
    response = client.get_secret_value(SecretId=secret_arn)
    secret = json.loads(response["SecretString"])
    return psycopg.connect(
        host=secret["host"],
        port=secret.get("port", 5432),
        dbname=secret["dbname"],
        user=secret["username"],
        password=secret["password"],
    )
