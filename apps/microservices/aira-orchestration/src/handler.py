"""aira-orchestration — entrypoint da Lambda disparada por SQS.

A função recebe lotes de mensagens da fila SQS e processa cada mensagem de forma
independente. Falhas individuais são reportadas via `ReportBatchItemFailures`,
de modo que apenas as mensagens com erro voltam para a fila (e, após exceder o
`maxReceiveCount`, seguem para a DLQ) — sem reprocessar o lote inteiro.

Runtime alvo: Python 3.13.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

# Cacheado no container (cold start) para não bater no Secrets Manager a
# cada mensagem do lote — mesma invocação pode processar dezenas de
# registros SQS.
_persona_orchestration_function_name: str | None = None


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, list[dict[str, str]]]:
    """Processa um lote de mensagens SQS.

    Retorna o contrato `ReportBatchItemFailures`:
        {"batchItemFailures": [{"itemIdentifier": "<messageId>"}, ...]}

    Mensagens ausentes da lista são consideradas processadas com sucesso.
    """
    records = event.get("Records", [])
    logger.info("Lote SQS recebido: %d mensagem(ns)", len(records))

    batch_item_failures: list[dict[str, str]] = []

    for record in records:
        message_id = record.get("messageId", "<sem-messageId>")
        try:
            _process_record(record)
        except Exception:  # noqa: BLE001 — falha de uma mensagem não derruba o lote
            logger.exception("Falha ao processar mensagem %s", message_id)
            batch_item_failures.append({"itemIdentifier": message_id})

    logger.info(
        "Lote concluído: %d sucesso(s), %d falha(s)",
        len(records) - len(batch_item_failures),
        len(batch_item_failures),
    )
    return {"batchItemFailures": batch_item_failures}


def _process_record(record: dict[str, Any]) -> None:
    """Processa uma única mensagem SQS.

    Valida e desserializa o corpo da mensagem (um corpo que não seja JSON
    válido é tratado como falha daquela mensagem, levanta exceção) e repassa
    o payload para a lambda `aira-persona-orchestration`.
    """
    raw_body = record.get("body", "")
    try:
        payload = json.loads(raw_body)
    except (json.JSONDecodeError, TypeError) as exc:
        raise ValueError(f"Corpo da mensagem não é JSON válido: {exc}") from exc

    message_id = record.get("messageId", "<sem-messageId>")
    logger.info("Processando mensagem %s: %s", message_id, payload)

    _invocar_persona_orchestration(payload)


def _get_persona_orchestration_function_name() -> str:
    """Busca `PERSONA_ORCHESTRATION_FUNCTION_NAME` no Secrets Manager (cacheado no processo).

    O secret é identificado pela env var `ORCHESTRATION_CONFIG_SECRET_ARN`
    (essa sim uma referência, não um segredo) — o valor em si nunca vive
    como env var da função.
    """
    global _persona_orchestration_function_name
    if _persona_orchestration_function_name is None:
        secret_arn = os.environ["ORCHESTRATION_CONFIG_SECRET_ARN"]
        secrets_client = boto3.client("secretsmanager")
        response = secrets_client.get_secret_value(SecretId=secret_arn)
        secret = json.loads(response["SecretString"])
        _persona_orchestration_function_name = secret["PERSONA_ORCHESTRATION_FUNCTION_NAME"]
    return _persona_orchestration_function_name


def _invocar_persona_orchestration(payload: dict[str, Any]) -> None:
    """Invoca `aira-persona-orchestration-<env>` de forma assíncrona (fire-and-forget)."""
    lambda_client = boto3.client("lambda")
    lambda_client.invoke(
        FunctionName=_get_persona_orchestration_function_name(),
        InvocationType="Event",
        Payload=json.dumps(payload).encode(),
    )
