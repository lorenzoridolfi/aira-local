"""Provider Singleton do cliente Redis async (fonte única do app).

`@lru_cache(maxsize=1)` garante uma instância por processo, reaproveitando o
connection pool do redis-py. Resetar entre testes com `.cache_clear()`.
"""

from __future__ import annotations

from functools import lru_cache

import redis.asyncio as redis_async

from personas_sinteticas_quali.config import get_settings


@lru_cache(maxsize=1)
def get_redis_async_client() -> redis_async.Redis:
    s = get_settings()
    return redis_async.Redis(host=s.redis_host, port=s.redis_port)


async def close_redis_clients() -> None:
    """Fecha o cliente instanciado e limpa o cache (hook de shutdown). Idempotente."""
    if get_redis_async_client.cache_info().currsize:
        await get_redis_async_client().aclose()
        get_redis_async_client.cache_clear()
