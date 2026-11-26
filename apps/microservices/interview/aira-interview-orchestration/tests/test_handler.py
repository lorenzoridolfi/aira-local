"""Testes do handler SQS do aira-interview-orchestration."""

from __future__ import annotations

import json

from src.handler import lambda_handler


def _sqs_record(message_id: str, body: str) -> dict:
    return {
        "messageId": message_id,
        "receiptHandle": f"rh-{message_id}",
        "body": body,
        "eventSource": "aws:sqs",
    }


def test_lote_vazio_retorna_sem_falhas():
    result = lambda_handler({"Records": []}, None)
    assert result == {"batchItemFailures": []}


def test_evento_sem_records_retorna_sem_falhas():
    result = lambda_handler({}, None)
    assert result == {"batchItemFailures": []}


def test_mensagem_valida_eh_sucesso():
    event = {"Records": [_sqs_record("m1", json.dumps({"task": "ping"}))]}
    result = lambda_handler(event, None)
    assert result == {"batchItemFailures": []}


def test_json_invalido_vira_falha_da_mensagem():
    event = {"Records": [_sqs_record("m1", "{nao-eh-json")]}
    result = lambda_handler(event, None)
    assert result == {"batchItemFailures": [{"itemIdentifier": "m1"}]}


def test_falha_parcial_isola_apenas_a_mensagem_ruim():
    event = {
        "Records": [
            _sqs_record("ok-1", json.dumps({"task": "a"})),
            _sqs_record("ruim", "<<<"),
            _sqs_record("ok-2", json.dumps({"task": "b"})),
        ]
    }
    result = lambda_handler(event, None)
    assert result == {"batchItemFailures": [{"itemIdentifier": "ruim"}]}
