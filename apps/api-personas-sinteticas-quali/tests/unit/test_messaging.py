"""Unit dos adapters de mensageria — JobStore (fake redis) e SQS (mock client)."""

import json

import pytest

from personas_sinteticas_quali.adapters.messaging.redis_job_store import (
    RedisJobStore,
    _key_meta,
    _key_persona,
)
from personas_sinteticas_quali.adapters.messaging.sqs_queue import SQSOrchestrationQueue
from personas_sinteticas_quali.domain.errors import FalhaAoPublicar, FilaNaoConfigurada


class _FakeRedis:
    def __init__(self):
        self.store: dict[str, dict] = {}

    async def exists(self, key):
        return 1 if key in self.store else 0

    async def hgetall(self, key):
        return dict(self.store.get(key, {}))

    async def hset(self, key, field, value):
        self.store.setdefault(key, {})[field] = value


# --- RedisJobStore -----------------------------------------------------------

def _seed(r: _FakeRedis, job_id="j1"):
    r.store[_key_meta(job_id)] = {"total_personas": "2", "status": "processando", "user_id": "u1"}
    r.store[_key_persona(job_id, 0)] = {"status": "concluido", "dados_completos": '{"nome": "A"}'}
    r.store[_key_persona(job_id, 1)] = {"status": "processando"}


async def test_buscar_status_none_sem_meta():
    assert await RedisJobStore(_FakeRedis()).buscar_status("nope") is None


async def test_buscar_status_completo():
    r = _FakeRedis()
    _seed(r)
    status = await RedisJobStore(r).buscar_status("j1")
    assert status["job_id"] == "j1"
    assert status["status"] == "processando"
    assert len(status["personas"]) == 2
    assert status["personas"][0]["indice"] == 0


async def test_personas_concluidas_desserializa():
    r = _FakeRedis()
    _seed(r)
    out = await RedisJobStore(r).personas_concluidas("j1")
    assert out == [{"nome": "A"}]


async def test_marcar_persistido():
    r = _FakeRedis()
    _seed(r)
    js = RedisJobStore(r)
    await js.marcar_persistido("j1")
    assert r.store[_key_meta("j1")]["status"] == "persistido"


# --- SQSOrchestrationQueue ---------------------------------------------------

class _MockSQS:
    def __init__(self):
        self.calls = []

    def send_message(self, **kw):
        self.calls.append(kw)
        return {"MessageId": "m1"}


async def test_sqs_enviar():
    mock = _MockSQS()
    queue = SQSOrchestrationQueue(mock, "https://sqs/queue")
    await queue.enviar({"job_id": "j1", "quantidade": 3})
    assert len(mock.calls) == 1
    assert mock.calls[0]["QueueUrl"] == "https://sqs/queue"
    assert json.loads(mock.calls[0]["MessageBody"])["job_id"] == "j1"


# --- SQSOrchestrationQueue: fail-loud (ROLL-06) ------------------------------

class _ClientQueRegistra:
    def __init__(self):
        self.chamadas = []

    def send_message(self, **kwargs):
        self.chamadas.append(kwargs)
        return {"MessageId": "m1"}


class _ClientQueFalha:
    def send_message(self, **kwargs):
        raise RuntimeError("SQS fora do ar")


async def test_enviar_sem_queue_url_levanta_fila_nao_configurada():
    """URL vazia é o DEFAULT do Settings — sem esta guarda o disparo respondia 202
    com um job_id que nunca seria processado."""
    fila = SQSOrchestrationQueue(_ClientQueRegistra(), "")
    try:
        await fila.enviar({"job_id": "j1"})
    except FilaNaoConfigurada:
        pass
    else:
        raise AssertionError("deveria levantar FilaNaoConfigurada")


async def test_enviar_sem_queue_url_nao_chama_o_client():
    client = _ClientQueRegistra()
    fila = SQSOrchestrationQueue(client, "")
    try:
        await fila.enviar({"job_id": "j1"})
    except FilaNaoConfigurada:
        pass
    assert client.chamadas == []


async def test_falha_do_boto_vira_falha_ao_publicar():
    fila = SQSOrchestrationQueue(_ClientQueFalha(), "https://sqs/fila")
    try:
        await fila.enviar({"job_id": "j1"})
    except FalhaAoPublicar as exc:
        assert "SQS fora do ar" in str(exc)
    else:
        raise AssertionError("deveria levantar FalhaAoPublicar")


async def test_enviar_com_url_publica_o_payload_serializado():
    client = _ClientQueRegistra()
    fila = SQSOrchestrationQueue(client, "https://sqs/fila")
    await fila.enviar({"job_id": "j1", "quantidade": 10})
    assert client.chamadas[0]["QueueUrl"] == "https://sqs/fila"
    assert json.loads(client.chamadas[0]["MessageBody"])["quantidade"] == 10


# --- Fila configurada mas INEXISTENTE (503, não 502) -------------------------

class _ErroDoSQS(Exception):
    """Dublê do `ClientError` do botocore: o que importa é o `.response`."""

    def __init__(self, codigo: str):
        super().__init__(
            f"An error occurred ({codigo}) when calling the SendMessage operation: "
            "The specified queue does not exist for this wsdl version."
        )
        self.response = {"Error": {"Code": codigo, "Message": "..."}}


class _ClientSemFila:
    def __init__(self, codigo: str):
        self._codigo = codigo

    def send_message(self, **kwargs):
        raise _ErroDoSQS(self._codigo)


@pytest.mark.parametrize(
    "codigo", ["AWS.SimpleQueueService.NonExistentQueue", "QueueDoesNotExist"]
)
async def test_fila_inexistente_vira_fila_nao_configurada(codigo):
    """URL configurada + fila ausente é problema de CONFIG (503), não de SQS (502).

    Desfecho normal no ambiente local: a ministack não persiste recursos entre
    `docker compose down/up`, e o secret continua prometendo a fila. Antes disto o
    cliente recebia 502 com a mensagem crua do serviço.
    """
    fila = SQSOrchestrationQueue(_ClientSemFila(codigo), "https://sqs/fila")
    with pytest.raises(FilaNaoConfigurada) as exc:
        await fila.enviar({"job_id": "j1"})

    # A resposta não pode carregar o vocabulário de infraestrutura do serviço.
    assert "wsdl" not in str(exc.value).lower()
    assert "SimpleQueueService" not in str(exc.value)


async def test_outros_erros_do_sqs_continuam_502():
    """Só a fila inexistente muda de faixa — indisponibilidade real segue 502."""
    fila = SQSOrchestrationQueue(_ClientSemFila("ServiceUnavailable"), "https://sqs/fila")
    with pytest.raises(FalhaAoPublicar):
        await fila.enviar({"job_id": "j1"})


async def test_excecao_sem_response_nao_confunde_o_detector():
    """`RuntimeError` puro (sem `.response`) não pode virar 503 por engano."""
    fila = SQSOrchestrationQueue(_ClientQueFalha(), "https://sqs/fila")
    with pytest.raises(FalhaAoPublicar):
        await fila.enviar({"job_id": "j1"})
