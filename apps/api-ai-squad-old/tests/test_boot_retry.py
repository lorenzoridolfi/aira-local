"""Unidade do `db.with_boot_retry` — a tolerância a blip transiente no boot.

Motivação concreta (não é hipótese): em dev a task `90ada0fb` do AIRA-SQUAD-SERVICE
morreu com exit 3 porque o connect asyncpg estourou os 10s de `CONNECT_TIMEOUT_S`
dentro do lifespan; a MESMA imagem subiu íntegra 6 minutos depois. Sem retry, o preço
de um blip de rede é um ciclo inteiro de deploy.

O que estes testes fixam:
- transiente é retentado com backoff exponencial limitado por `max_delay`;
- permanente NÃO é retentado (falha na primeira, sem dormir);
- esgotadas as tentativas o boot continua fail-loud, propagando a exceção ORIGINAL
  (não uma genérica) — é ela que o operador lê no CloudWatch.

O `asyncio.sleep` é substituído por um espião: os testes verificam os atrasos
CALCULADOS sem pagar o tempo real deles.
"""

from __future__ import annotations

import pytest
from sqlalchemy.exc import OperationalError

import db


@pytest.fixture
def slept(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """Substitui `asyncio.sleep` e devolve a lista dos atrasos pedidos."""
    delays: list[float] = []

    async def _fake_sleep(seconds: float) -> None:
        delays.append(seconds)

    monkeypatch.setattr("asyncio.sleep", _fake_sleep)
    return delays


def _flaky(failures: int, exc: BaseException, result: str = "ok"):
    """Operação que falha `failures` vezes com `exc` e depois devolve `result`.
    Devolve `(op, calls)`, com `calls` acumulando uma marca por invocação."""
    calls: list[int] = []

    async def _op() -> str:
        calls.append(len(calls) + 1)
        if len(calls) <= failures:
            raise exc
        return result

    return _op, calls


async def test_sucesso_na_primeira_nao_dorme(slept: list[float]):
    op, calls = _flaky(0, TimeoutError())

    assert await db.with_boot_retry(op) == "ok"
    assert calls == [1]
    assert slept == []


async def test_transiente_e_retentado_ate_suceder(slept: list[float]):
    op, calls = _flaky(2, TimeoutError("connect timeout"))

    assert await db.with_boot_retry(op) == "ok"
    assert len(calls) == 3
    assert slept == [1.0, 2.0]  # backoff exponencial a partir de BOOT_RETRY_BASE_S


async def test_backoff_respeita_o_teto(slept: list[float]):
    op, _ = _flaky(5, ConnectionRefusedError())

    assert await db.with_boot_retry(op, attempts=6, base_delay=1.0, max_delay=4.0) == "ok"
    assert slept == [1.0, 2.0, 4.0, 4.0, 4.0]  # 8.0 e 16.0 seriam achatados em 4.0


async def test_esgotado_propaga_a_excecao_original(slept: list[float]):
    original = TimeoutError("connect timeout")
    op, calls = _flaky(99, original)

    with pytest.raises(TimeoutError) as excinfo:
        await db.with_boot_retry(op, attempts=3)

    assert excinfo.value is original  # a original, não uma genérica de "boot falhou"
    assert len(calls) == 3
    assert slept == [1.0, 2.0]  # dorme ENTRE tentativas, não depois da última


async def test_erro_da_sqlalchemy_tambem_e_transiente(slept: list[float]):
    op, calls = _flaky(1, OperationalError("SELECT 1", {}, Exception("server closed")))

    assert await db.with_boot_retry(op) == "ok"
    assert len(calls) == 2


async def test_erro_permanente_nao_e_retentado(slept: list[float]):
    op, calls = _flaky(99, RuntimeError("schema crew inexistente"))

    with pytest.raises(RuntimeError):
        await db.with_boot_retry(op)

    assert calls == [1]  # falhou de cara
    assert slept == []


async def test_attempts_invalido_falha_alto(slept: list[float]):
    op, calls = _flaky(0, TimeoutError())

    with pytest.raises(ValueError, match="attempts >= 1"):
        await db.with_boot_retry(op, attempts=0)

    assert calls == []
