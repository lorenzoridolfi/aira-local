"""aira-interview-orchestration — entrypoint da Lambda disparada por SQS.

A função recebe lotes de mensagens da fila SQS e processa cada mensagem de forma
independente. Falhas individuais são reportadas via `ReportBatchItemFailures`,
de modo que apenas as mensagens com erro voltam para a fila (e, após exceder o
`maxReceiveCount`, seguem para a DLQ) — sem reprocessar o lote inteiro.

Runtime alvo: Python 3.13.
"""

from __future__ import annotations

import json
import logging
from typing import Any

logger = logging.getLogger()
logger.setLevel(logging.INFO)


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

    Ponto de extensão para a lógica de orquestração de entrevistas. Por enquanto
    valida e desserializa o corpo da mensagem; um corpo que não seja JSON válido é
    tratado como falha daquela mensagem (levanta exceção).
    """
    raw_body = record.get("body", "")
    try:
        payload = json.loads(raw_body)
    except (json.JSONDecodeError, TypeError) as exc:
        raise ValueError(f"Corpo da mensagem não é JSON válido: {exc}") from exc

    message_id = record.get("messageId", "<sem-messageId>")
    logger.info("Processando mensagem %s: %s", message_id, payload)

    # TODO: implementar a orquestração real de entrevistas a partir de `payload`.
