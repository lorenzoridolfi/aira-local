"""Ponto de entrada: monta a aplicação e conecta as pontas.

Rodar:
    uvicorn personas_sinteticas_quali.main:app --reload --port 5802

O health é montado na raiz (/health, health-check do ALB) E sob /personas
(readiness agregado do gateway alcança /personas/health/ready). Os routers
protegidos de personas/grupos/entrevistas/etc. são adicionados nas fases P1–P3.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.gzip import GZipMiddleware

from personas_sinteticas_quali.adapters.http.error_handlers import register_error_handlers
from personas_sinteticas_quali.adapters.http.routes import (
    entrevistas,
    grupos,
    health,
    interno,
    orquestracao,
    personas,
    personas_gerar_stream,
    personas_grupos_stream,
    pesquisas,
    questionarios,
    settings as settings_routes,
)
from personas_sinteticas_quali.adapters.persistence import database

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    force=True,
)

_log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        from personas_sinteticas_quali.config import get_settings

        settings = get_settings()
        _log.info("[Config] Source: %s", settings.config_source_log)
        _log.info("[DB] Backend: %s", settings.database_backend_log)
        _log.info("[Config] LLM_PROVIDER: %s", settings.llm_provider or "AUSENTE")
        _log.info(
            "[Config] AZURE_OPENAI_API_KEY: %s",
            "OK" if settings.azure_openai_api_key else "AUSENTE",
        )
        if (settings.llm_provider or "").strip().lower() == "litellm":
            _log.info(
                "[Config] LITELLM_BASE_URL: %s / LITELLM_API_KEY: %s / modelo: %s",
                "OK" if settings.litellm_base_url else "AUSENTE",
                "OK" if settings.litellm_api_key else "AUSENTE",
                settings.litellm_model or "AUSENTE",
            )
        _log.info("[Config] LLM_MODEL: %s", settings.llm_model or "AUSENTE")
    except Exception:  # config incompleta não deve impedir o boot (ex.: testes)
        _log.warning("[Config] settings indisponíveis no startup", exc_info=True)

    yield

    # Drena o log de chamadas da LLM ANTES de fechar o pool: as gravações
    # pendentes usam a engine. Só se o singleton chegou a ser criado.
    try:
        from personas_sinteticas_quali.dependencies import get_llm_call_recorder

        if get_llm_call_recorder.cache_info().currsize:
            await get_llm_call_recorder().drain()
    except Exception:  # pragma: no cover - shutdown best-effort
        _log.warning("[shutdown] falha ao drenar o log de chamadas da LLM", exc_info=True)

    # Descarta o pool no shutdown apenas se a engine chegou a ser criada.
    if database.get_engine.cache_info().currsize:
        await database.get_engine().dispose()
    # Fecha os singletons de Redis (idempotente).
    try:
        from personas_sinteticas_quali.adapters.messaging import close_redis_clients

        await close_redis_clients()
    except Exception:  # pragma: no cover - shutdown best-effort
        _log.warning("[shutdown] falha ao fechar Redis", exc_info=True)
    # Fecha a conexao HTTP compartilhada do sink de consumo LLM (idempotente).
    try:
        from personas_sinteticas_quali.adapters.usage import close_usage_client

        await close_usage_client()
    except Exception:  # pragma: no cover - shutdown best-effort
        _log.warning("[shutdown] falha ao fechar o cliente de usage", exc_info=True)


# Prefixo sob o qual TODOS os routers deste serviço são montados.
# ⚠️ Este valor é contratual com o gateway, que faz `rewritePrefix: '/personas'`.
# Uma barra a mais ou a menos aqui não quebra o boot — produz 404, ou o 307 em
# hairpin que já custou um diagnóstico neste serviço.
PREFIXO_PERSONAS = "/personas"


def create_app() -> FastAPI:
    app = FastAPI(title="Persona MJV - Camada Psicográfica", version="2.0", lifespan=lifespan)
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    register_error_handlers(app)

    # Health na raiz e sob /personas (ver docstring do módulo).
    app.include_router(health.router)
    app.include_router(health.router, prefix=PREFIXO_PERSONAS)

    # grupos ANTES de personas: o router de personas tem a rota curinga
    # /{persona_id}, que sombrearia /grupos se registrada antes (Starlette
    # resolve por ordem de registro).
    app.include_router(grupos.router, prefix=PREFIXO_PERSONAS)
    app.include_router(entrevistas.router, prefix=PREFIXO_PERSONAS)
    app.include_router(orquestracao.router, prefix=f"{PREFIXO_PERSONAS}/orquestracao")
    app.include_router(interno.router, prefix=f"{PREFIXO_PERSONAS}/interno")
    app.include_router(questionarios.router, prefix=PREFIXO_PERSONAS)
    app.include_router(pesquisas.router, prefix=PREFIXO_PERSONAS)
    app.include_router(settings_routes.router, prefix=PREFIXO_PERSONAS)
    # SSE SEM guard (auth por ticket na query) — antes do router curinga de personas.
    app.include_router(personas_grupos_stream.router, prefix=PREFIXO_PERSONAS)
    app.include_router(personas_gerar_stream.router, prefix=PREFIXO_PERSONAS)
    app.include_router(personas.router, prefix=PREFIXO_PERSONAS)

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    from personas_sinteticas_quali.config import get_settings

    _settings = get_settings()
    uvicorn.run(app, host=_settings.api_host, port=_settings.api_port)
