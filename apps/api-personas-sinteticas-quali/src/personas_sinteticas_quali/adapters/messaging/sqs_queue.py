"""Adapter OrchestrationQueue sobre SQS (boto3).

boto3 é síncrono; o `send_message` roda em executor para não bloquear o event
loop. Porta `services/request_persona_orchestration.py` (o service monta o
payload + job_id; aqui só publicamos).

Fail-loud (ROLL-06): o adapter é quem conhece a URL da fila, então é aqui que a
ausência de configuração e a falha de publicação viram erro de DOMÍNIO
(`FilaNaoConfigurada` / `FalhaAoPublicar`), traduzidos para 503/502 pelo
`error_handlers`. Antes disto, `sqs_orchestration_queue_url` vazio (o default)
fazia o disparo responder 202 com um `job_id` que nunca seria processado.

Há um TERCEIRO estado entre "sem URL" e "SQS quebrado": a URL existe e aponta
para uma fila que **não existe** no endpoint em uso. É o desfecho normal no
ambiente local — a ministack não persiste recursos entre `docker compose down/up`,
enquanto o secret continua prometendo a fila — e produzia um 502 com a mensagem
crua da AWS (`AWS.SimpleQueueService.NonExistentQueue ... for this wsdl version`)
vazando para o cliente. Para quem chama, isso é indistinguível de "SQS instável",
e a ação correta é outra: provisionar a fila. Por isso vira `FilaNaoConfigurada`
(503), como a URL ausente — a config aponta para algo que não está lá.
"""

from __future__ import annotations

import asyncio
import json
import logging

import boto3

from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.domain.errors import FalhaAoPublicar, FilaNaoConfigurada

logger = logging.getLogger(__name__)


# Códigos que o SQS usa para "essa fila não existe". São dois porque o nome
# modelado na API (`QueueDoesNotExist`) e o que vem no corpo do erro do serviço
# (`AWS.SimpleQueueService.NonExistentQueue`) não coincidem — e é o segundo que
# aparece no LocalStack/ministack. Identificamos pelo CÓDIGO e não pela classe da
# exceção: `client.exceptions.QueueDoesNotExist` só existe em clients boto3 reais,
# e os dublês dos testes (e qualquer client alternativo) não a expõem.
_CODIGOS_FILA_INEXISTENTE = frozenset(
    {"QueueDoesNotExist", "AWS.SimpleQueueService.NonExistentQueue"}
)


def _e_fila_inexistente(exc: Exception) -> bool:
    resposta = getattr(exc, "response", None)
    if not isinstance(resposta, dict):
        return False
    codigo = (resposta.get("Error") or {}).get("Code")
    return codigo in _CODIGOS_FILA_INEXISTENTE


class SQSOrchestrationQueue:
    def __init__(self, client, queue_url: str) -> None:
        self._client = client
        self._queue_url = queue_url

    async def enviar(self, payload: dict) -> None:
        if not self._queue_url:
            logger.error(
                "SQS_ORCHESTRATION_QUEUE_URL ausente — orquestração indisponível. "
                "A chave vem do Secret Manager (não é campo de bootstrap)."
            )
            raise FilaNaoConfigurada("fila de orquestração não configurada")

        loop = asyncio.get_running_loop()
        try:
            await loop.run_in_executor(
                None,
                lambda: self._client.send_message(
                    QueueUrl=self._queue_url, MessageBody=json.dumps(payload)
                ),
            )
        except Exception as exc:  # noqa: BLE001 — qualquer falha do boto vira 502
            if _e_fila_inexistente(exc):
                # A URL configurada não corresponde a nenhuma fila viva. Logamos o
                # alvo (é o dado que resolve o problema) e devolvemos 503 sem a
                # mensagem crua do serviço.
                logger.error(
                    "Fila de orquestração não existe no endpoint em uso: %s. "
                    "Em dev, rode `pnpm infra:provision-orchestration`.",
                    self._queue_url,
                )
                raise FilaNaoConfigurada(
                    "fila de orquestração indisponível"
                ) from exc
            logger.exception("Falha ao publicar na fila de orquestração")
            raise FalhaAoPublicar(str(exc)) from exc


def get_sqs_client():
    s = get_settings()
    kwargs = {"region_name": s.aws_region}
    if s.aws_endpoint_url:
        kwargs["endpoint_url"] = s.aws_endpoint_url
    return boto3.client("sqs", **kwargs)


def build_orchestration_queue() -> SQSOrchestrationQueue:
    return SQSOrchestrationQueue(get_sqs_client(), get_settings().sqs_orchestration_queue_url)
