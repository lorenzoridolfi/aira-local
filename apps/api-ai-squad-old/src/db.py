"""Engine async (asyncpg) + fábrica de sessões + a ponte para os contextos síncronos.

Portado de `api-ai-squad-legacy` (`adapters/persistence/database.py` + `uow.py`), com o
acréscimo da ponte `db_call` — necessária porque este protótipo, diferente do legacy,
tem contextos SÍNCRONOS que precisam falar com o banco: o worker do pipeline roda numa
`threading.Thread` daemon e o gerador SSE (`stream_session`) é síncrono.

⚠ asyncpg é *loop-bound*: o pool pertence ao event loop que o criou e não pode ser usado
de outro loop/thread. Por isso NÃO criamos um loop/engine por thread. Mantemos UM loop
(o do ASGI), dono do pool, e os contextos síncronos marshalam suas corrotinas de volta
para ele via `asyncio.run_coroutine_threadsafe(coro, APP_LOOP).result()`.

[P1] Engine global criada UMA vez (`lru_cache`) — nunca por requisição.
[P2] Driver async (asyncpg): a query em andamento não bloqueia o event loop.
[P5] `expire_on_commit=False` — sem SELECTs silenciosos depois do commit.
Lazy de propósito: importar `db`/`store` NÃO abre conexão nem dispara a validação
fail-loud da `DATABASE_URL` (só `get_engine()`/`get_sessionmaker()` o fazem).

⚠ Driver: asyncpg NÃO aceita kwargs libpq do psycopg2 (`connect_timeout`, `options`).
A tradução (espelha personas-quali): `connect_timeout=10 -> timeout=10`;
`statement_timeout -> server_settings={"statement_timeout": "30000"}`.
"""

from __future__ import annotations

import asyncio
import logging
from functools import lru_cache
from typing import Any, Awaitable, Callable

from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from config import get_settings

# Timeouts de conexão/query (segundos / ms). Guardas contra travar o boot ou o loop.
CONNECT_TIMEOUT_S = 10
STATEMENT_TIMEOUT_MS = 30_000


def _connect_args(url: str) -> dict[str, Any]:
    """Kwargs de conexão TRADUZIDOS para o driver da URL (ver ⚠ no módulo)."""
    if "asyncpg" in url:
        return {
            "timeout": CONNECT_TIMEOUT_S,
            "server_settings": {"statement_timeout": str(STATEMENT_TIMEOUT_MS)},
        }
    return {}


def build_engine(url: str | None = None) -> AsyncEngine:
    """Constrói a engine async. `url=None` usa `settings.async_database_url`.
    Parametrizada só para o teste construir uma engine descartável fora do cache."""
    settings = get_settings()
    if url is None:
        url = settings.async_database_url
    return create_async_engine(
        url,
        echo=settings.echo_sql,
        pool_pre_ping=True,   # reconexão graciosa após failover/drop de conexão ociosa
        pool_size=settings.pool_size,
        max_overflow=settings.max_overflow,
        pool_recycle=settings.pool_recycle,
        connect_args=_connect_args(url),
    )


@lru_cache(maxsize=1)
def get_engine() -> AsyncEngine:
    """A engine do processo. [P1] — uma só, criada na primeira chamada (lifespan)."""
    return build_engine()


@lru_cache(maxsize=1)
def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    """Fábrica de sessões async ligada à engine do processo. Lazy pelo mesmo motivo
    da engine (não disparar `get_settings()` no import)."""
    return async_sessionmaker(get_engine(), expire_on_commit=False)  # [P5]


# ── Helpers de acesso: sessão + blindagem contra cancelamento ────────────────
# Centralizam o ciclo de vida da sessão E o `asyncio.shield`. O shield deixa a
# operação (curta e idempotente) terminar e devolver a conexão asyncpg ao pool mesmo
# quando a task chamadora é cancelada (cliente aborta o stream SSE / desconecta no
# meio de um `await store.*`). Sem isto, o `CancelledError` cai dentro do
# `session.execute`/`__aexit__` antes de a conexão voltar, e o GC a coleta depois
# (warning `AsyncAdaptedQueuePool ... non-checked-in connection ... asyncpg`).


async def read[T](fn: Callable[[AsyncSession], Awaitable[T]]) -> T:
    """Leitura blindada: abre sessão, roda `fn(session)`, devolve o resultado."""

    async def _op() -> T:
        async with get_sessionmaker()() as session:
            return await fn(session)

    return await asyncio.shield(_op())


async def write[T](fn: Callable[[AsyncSession], Awaitable[T]]) -> T:
    """Escrita blindada: abre sessão + transação, roda `fn(session)`, commita."""

    async def _op() -> T:
        async with get_sessionmaker()() as session, session.begin():
            return await fn(session)

    return await asyncio.shield(_op())


# ── Retry do boot: tolerância a blip TRANSIENTE de conexão ──────────────────
# O connect tem teto de CONNECT_TIMEOUT_S; um blip de rede/DNS dentro dessa janela
# levantava `TimeoutError` DENTRO do lifespan e matava a task (exit 3, "Application
# startup failed"). Foi o que derrubou a task 90ada0fb em dev — a MESMA imagem subiu
# íntegra 6 minutos depois, com RDS ocioso e SG/NACL liberados. Sem retry, o preço de
# um blip é um ciclo inteiro de deploy.
#
# Só o que é transiente entra no retry. Erro permanente (URL ausente/inválida) é
# validado antes, no fail-loud de `get_settings()`, e nunca chega aqui; e ao esgotar as
# tentativas propagamos a exceção ORIGINAL — o boot continua fail-loud, sem mascarar
# credencial errada de "banco lento".
BOOT_RETRY_ATTEMPTS = 5
BOOT_RETRY_BASE_S = 1.0
BOOT_RETRY_MAX_S = 8.0

# `TimeoutError` (= `asyncio.TimeoutError` desde o 3.11) e `ConnectionError` já são
# subclasses de `OSError`, mas ficam explícitos porque são O caso observado em dev.
# As duas da SQLAlchemy cobrem o que o driver levanta como `asyncpg.Error` e é
# empacotado pelo dialeto (o `TimeoutError` do connect NÃO é — vem cru).
_TRANSIENT_DB_ERRORS = (TimeoutError, ConnectionError, OSError, OperationalError, InterfaceError)


async def with_boot_retry[T](
    op: Callable[[], Awaitable[T]],
    *,
    attempts: int = BOOT_RETRY_ATTEMPTS,
    base_delay: float = BOOT_RETRY_BASE_S,
    max_delay: float = BOOT_RETRY_MAX_S,
) -> T:
    """Roda `op()` retentando falha transiente de conexão com backoff exponencial
    (limitado por `max_delay`). Devolve o resultado na primeira tentativa que suceder;
    esgotadas as tentativas, propaga a exceção original."""
    log = logging.getLogger(__name__)
    for attempt in range(1, attempts + 1):
        try:
            return await op()
        except _TRANSIENT_DB_ERRORS as exc:
            if attempt >= attempts:
                log.error(
                    "[Crew] banco inacessível após %d tentativa(s) — abortando o boot "
                    "(%s: %s)",
                    attempts,
                    type(exc).__name__,
                    exc,
                )
                raise
            delay = min(base_delay * 2 ** (attempt - 1), max_delay)
            log.warning(
                "[Crew] tentativa %d/%d de acesso ao banco falhou (%s: %s); "
                "nova tentativa em %.1fs",
                attempt,
                attempts,
                type(exc).__name__,
                exc,
                delay,
            )
            await asyncio.sleep(delay)
    # Inalcançável: o laço ou retorna, ou propaga na última tentativa. Guarda contra
    # alguém passar `attempts=0` e receber `None` silenciosamente.
    raise ValueError(f"with_boot_retry exige attempts >= 1 (recebeu {attempts})")


# ── Ponte sync → async (worker em thread; gerador SSE síncrono) ──────────────
APP_LOOP: asyncio.AbstractEventLoop | None = None


def set_app_loop(loop: asyncio.AbstractEventLoop) -> None:
    """Registra o event loop do ASGI (dono do pool). Chamado no lifespan do boot."""
    global APP_LOOP
    APP_LOOP = loop


def db_call[T](coro: Awaitable[T]) -> T:
    """Executa uma corrotina do `store` a partir de um contexto SÍNCRONO (thread do
    worker / gerador SSE), marshalando-a para o loop do app e bloqueando até o
    resultado. É o ÚNICO caminho de banco fora das rotas `async def`."""
    if APP_LOOP is None:
        # Fecha antes de levantar: uma corrotina abandonada vira "coroutine was never
        # awaited" no gc, um segundo aviso que aparece longe da causa e desvia o
        # diagnóstico do erro real.
        coro.close()  # type: ignore[union-attr]
        raise RuntimeError(
            "db_call() chamado antes de set_app_loop(): o event loop do app ainda "
            "não foi registrado (o lifespan do boot faz isso)."
        )
    # Guarda contra o deadlock silencioso: `run_coroutine_threadsafe(...).result()`
    # BLOQUEIA a thread chamadora até o loop executar a corrotina. Se a thread chamadora
    # É o loop, ele nunca chega a executá-la — o processo inteiro trava, sem exceção,
    # sem log, sem timeout. Falhar aqui é a diferença entre um erro de programação e um
    # serviço pendurado em produção.
    try:
        atual = asyncio.get_running_loop()
    except RuntimeError:
        atual = None
    if atual is not None:
        coro.close()  # type: ignore[union-attr]
        raise RuntimeError(
            "db_call() chamado de dentro de um event loop — isso causaria deadlock. "
            "Em contexto async, use `await` direto no store (ex.: "
            "`await store_corpus.load_squad(slug)`); `db_call` é só para thread "
            "síncrona (worker de sessão, gerador SSE)."
        )
    return asyncio.run_coroutine_threadsafe(coro, APP_LOOP).result()  # type: ignore[arg-type]
