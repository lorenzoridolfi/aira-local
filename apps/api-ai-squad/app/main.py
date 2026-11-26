"""FastAPI application: lifespan, composition and router registration (FONTE §4, §11).

Run with ``uvicorn app.main:create_app --factory`` (or ``python -m app.main``). Settings are
read when the app is created, never at import time, so importing this module has no side
effects.

``APP_MODE`` decides what the process does: ``api`` serves HTTP only, ``all`` (default) also
runs the background worker inside the lifespan. ``worker`` is served by ``python -m
app.worker``, without HTTP.
"""

import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import uvicorn
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.bootstrap.auth import build_authenticator
from app.bootstrap.container import Container, build_container
from app.bootstrap.env_secret import load_shared_secret_into_env
from app.bootstrap.observability import instrument_app, instrument_engine, setup_observability
from app.bootstrap.settings import AppMode, Settings
from app.modules.admin.interfaces.http.agents_router import router as admin_agents_router
from app.modules.admin.interfaces.http.compat.router import router as studio_compat_router
from app.modules.admin.interfaces.http.dossiers_router import router as admin_dossiers_router
from app.modules.admin.interfaces.http.methods_router import router as admin_methods_router
from app.modules.admin.interfaces.http.squads_router import router as admin_squads_router
from app.modules.admin.interfaces.http.workflows_router import router as admin_workflows_router
from app.modules.dossiers.interfaces.http.rag_router import BODY_LIMIT_EXEMPT as RAG_BODY_EXEMPT
from app.modules.dossiers.interfaces.http.rag_router import router as rag_router
from app.modules.dossiers.interfaces.http.router import router as dossiers_router
from app.modules.orchestration.interfaces.http.compat_session_run_router import (
    router as session_run_router,
)
from app.modules.orchestration.interfaces.http.compat_sessions_router import (
    router as library_sessions_router,
)
from app.modules.orchestration.interfaces.http.compat_triage_router import (
    router as session_triage_router,
)
from app.modules.orchestration.interfaces.http.events_router import router as events_router
from app.modules.orchestration.interfaces.http.human_router import router as human_router
from app.modules.orchestration.interfaces.http.runs_router import router as runs_router
from app.modules.web_search.interfaces.http.router import router as web_search_router
from app.shared.interfaces.http.body_limit import BodySizeLimitMiddleware
from app.shared.interfaces.http.health import router as health_router
from app.shared.interfaces.http.problems import install_problem_handlers

logger = logging.getLogger(__name__)

type ContainerFactory = Callable[[Settings], Awaitable[Container]]

API_PREFIX = "/api/v1"


def business_routers() -> list[APIRouter]:
    """Routers of each module, mounted under ``/api/v1`` (FONTE §10).

    A new module adds its router here; nothing else in this file changes. Routes reach their
    use cases at request time through ``request.app.state`` (``orchestration``, ``dossiers``
    and ``admin``), filled by the lifespan, so the modules never import the composition root.
    """
    return [
        runs_router,
        human_router,
        events_router,
        dossiers_router,
        admin_squads_router,
        admin_agents_router,
        admin_methods_router,
        admin_dossiers_router,
        admin_workflows_router,
    ]


def compat_routers() -> list[APIRouter]:
    """Routers that speak the contract of another service, mounted at the root (no
    ``/api/v1``) and kept out of the OpenAPI document (decision A-7): the Studio of the web
    front calls ``/squad/v1/*`` and ``/squad/studio/*``, which the gateway forwards as is."""
    return [
        studio_compat_router,
        library_sessions_router,
        session_triage_router,
        session_run_router,
        rag_router,
    ]


def create_app(
    settings: Settings | None = None,
    *,
    container_factory: ContainerFactory = build_container,
) -> FastAPI:
    if settings is None:
        # `uvicorn app.main:create_app --factory` (local) never runs `main()`: the shared
        # secret has to be loaded here too, or its keys (e.g. KNOWLEDGE_BUCKET) never arrive.
        load_shared_secret_into_env()
    resolved = settings if settings is not None else Settings()
    if resolved.app_mode is AppMode.WORKER:
        raise RuntimeError("APP_MODE=worker has no HTTP server: run `python -m app.worker`")
    setup_observability(resolved)
    authenticator, close_authenticator = build_authenticator(resolved)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        container = await container_factory(resolved)
        instrument_engine(container.engine)
        app.state.container = container
        app.state.orchestration = container.orchestration
        app.state.dossiers = container.dossiers
        app.state.admin = container.admin
        app.state.health = container
        if resolved.web_search_database_secret_arn and resolved.web_search_entry_queue_url:
            app.state.web_search = container.web_search
        try:
            await container.start()
            logger.info("app_started", extra={"mode": resolved.app_mode.value})
            yield
        finally:
            await container.aclose()
            await close_authenticator()
            logger.info("app_stopped")

    app = FastAPI(
        title="API AI Squad v4 — Orquestrador de squads",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.authenticator = authenticator
    install_problem_handlers(app)
    app.add_middleware(
        BodySizeLimitMiddleware,
        max_bytes=resolved.max_request_body_bytes,
        exempt=RAG_BODY_EXEMPT,  # the attachment upload streams under its own limit
    )
    if resolved.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=resolved.cors_origins,
            allow_methods=["GET", "POST"],
            allow_headers=[
                "Authorization",
                "Content-Type",
                "Idempotency-Key",
                "Last-Event-ID",
                "x-customer-id",
            ],
            expose_headers=["Location"],
        )
    app.include_router(health_router)
    for router in business_routers():
        app.include_router(router, prefix=API_PREFIX)
    for router in compat_routers():
        app.include_router(router, include_in_schema=False)
    if resolved.web_search_database_secret_arn and resolved.web_search_entry_queue_url:
        app.include_router(web_search_router, include_in_schema=False)
    instrument_app(app)
    return app


def main() -> None:
    load_shared_secret_into_env()
    settings = Settings()
    uvicorn.run(
        create_app(settings),
        host=settings.api_host,
        port=settings.api_port,
        proxy_headers=True,
        forwarded_allow_ips="*",
        log_config=None,
    )


if __name__ == "__main__":
    main()
