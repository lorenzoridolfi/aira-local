"""Testes do handler SQS do aira-orchestration."""

from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest

import src.handler as handler_module
from src.handler import lambda_handler

FUNCTION_NAME = "aira-persona-orchestration-test"
SECRET_ARN = "arn:aws:secretsmanager:us-east-1:000000000000:secret:orchestration-test"


def _sqs_record(message_id: str, body: str) -> dict:
    return {
        "messageId": message_id,
        "receiptHandle": f"rh-{message_id}",
        "body": body,
        "eventSource": "aws:sqs",
    }


@pytest.fixture(autouse=True)
def _orchestration_config_secret_arn(monkeypatch):
    monkeypatch.setenv("ORCHESTRATION_CONFIG_SECRET_ARN", SECRET_ARN)
    # Evita cache vazando entre testes (o handler cacheia no nível de módulo).
    monkeypatch.setattr(handler_module, "_persona_orchestration_function_name", None)


@pytest.fixture
def mock_boto_clients():
    """Mocka `boto3.client(...)` distinguindo "lambda" de "secretsmanager".

    Retorna os dois mocks (lambda, secretsmanager) para as asserções dos
    testes. O secret já vem populado com `FUNCTION_NAME` por padrão.
    """
    mock_lambda = MagicMock()
    mock_secrets = MagicMock()
    mock_secrets.get_secret_value.return_value = {
        "SecretString": json.dumps({"PERSONA_ORCHESTRATION_FUNCTION_NAME": FUNCTION_NAME})
    }

    def _client(service_name, *args, **kwargs):
        return {"lambda": mock_lambda, "secretsmanager": mock_secrets}[service_name]

    with patch("src.handler.boto3.client", side_effect=_client):
        yield mock_lambda, mock_secrets


def test_lote_vazio_retorna_sem_falhas():
    result = lambda_handler({"Records": []}, None)
    assert result == {"batchItemFailures": []}


def test_evento_sem_records_retorna_sem_falhas():
    result = lambda_handler({}, None)
    assert result == {"batchItemFailures": []}


def test_mensagem_valida_eh_sucesso(mock_boto_clients):
    event = {"Records": [_sqs_record("m1", json.dumps({"task": "ping"}))]}
    result = lambda_handler(event, None)
    assert result == {"batchItemFailures": []}


def test_json_invalido_vira_falha_da_mensagem():
    event = {"Records": [_sqs_record("m1", "{nao-eh-json")]}
    result = lambda_handler(event, None)
    assert result == {"batchItemFailures": [{"itemIdentifier": "m1"}]}


def test_falha_parcial_isola_apenas_a_mensagem_ruim(mock_boto_clients):
    event = {
        "Records": [
            _sqs_record("ok-1", json.dumps({"task": "a"})),
            _sqs_record("ruim", "<<<"),
            _sqs_record("ok-2", json.dumps({"task": "b"})),
        ]
    }
    result = lambda_handler(event, None)
    assert result == {"batchItemFailures": [{"itemIdentifier": "ruim"}]}


def test_mensagem_valida_invoca_persona_orchestration_com_payload_correto(mock_boto_clients):
    mock_lambda, mock_secrets = mock_boto_clients
    payload = {"job_id": "abc-123", "quantidade": 3}
    event = {"Records": [_sqs_record("m1", json.dumps(payload))]}

    result = lambda_handler(event, None)

    assert result == {"batchItemFailures": []}
    mock_lambda.invoke.assert_called_once_with(
        FunctionName=FUNCTION_NAME,
        InvocationType="Event",
        Payload=json.dumps(payload).encode(),
    )
    mock_secrets.get_secret_value.assert_called_once_with(SecretId=SECRET_ARN)


def test_json_invalido_nao_invoca_persona_orchestration(mock_boto_clients):
    mock_lambda, _ = mock_boto_clients
    event = {"Records": [_sqs_record("m1", "{nao-eh-json")]}

    result = lambda_handler(event, None)

    assert result == {"batchItemFailures": [{"itemIdentifier": "m1"}]}
    mock_lambda.invoke.assert_not_called()


def test_falha_no_invoke_conta_como_falha_do_item_de_lote(mock_boto_clients):
    mock_lambda, _ = mock_boto_clients
    mock_lambda.invoke.side_effect = RuntimeError("throttled")
    event = {"Records": [_sqs_record("m1", json.dumps({"task": "ping"}))]}

    result = lambda_handler(event, None)

    assert result == {"batchItemFailures": [{"itemIdentifier": "m1"}]}


def test_function_name_eh_buscado_apenas_uma_vez_por_lote(mock_boto_clients):
    """O secret é lido só na primeira mensagem do lote (cache em nível de processo)."""
    mock_lambda, mock_secrets = mock_boto_clients
    event = {
        "Records": [
            _sqs_record("m1", json.dumps({"task": "a"})),
            _sqs_record("m2", json.dumps({"task": "b"})),
        ]
    }

    result = lambda_handler(event, None)

    assert result == {"batchItemFailures": []}
    mock_secrets.get_secret_value.assert_called_once_with(SecretId=SECRET_ARN)
    assert mock_lambda.invoke.call_count == 2
