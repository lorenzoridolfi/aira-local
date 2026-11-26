"""Liveness e readiness (health checks), incl. disponibilidade do banco.

Porta `routes/health.py` do original para async. Montado na raiz (`/health`,
health-check do target group do ALB) e sob `/personas` (readiness agregado do
gateway alcança `/personas/health/ready`).
"""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from personas_sinteticas_quali.adapters.http.schemas import HealthStatus, ReadinessStatus
from personas_sinteticas_quali.adapters.persistence.database import get_session

router = APIRouter()

SERVICE_NAME = "api-personas"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@router.get("/health", response_model=HealthStatus)
async def health() -> HealthStatus:
    """Liveness: SEMPRE 200, não checa dependências."""
    return HealthStatus(service=SERVICE_NAME, status="ok", timestamp=_now_iso())


async def _readiness() -> tuple[ReadinessStatus, int]:
    """Readiness via SELECT 1. DB inacessível ⇒ status/checks 'down' + HTTP 503."""
    try:
        async with get_session() as session:
            await session.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    payload = ReadinessStatus(
        service=SERVICE_NAME,
        status="ok" if db_ok else "down",
        timestamp=_now_iso(),
        checks={"db": "ok" if db_ok else "down"},
    )
    return payload, (200 if db_ok else 503)


@router.get("/health/ready", response_model=ReadinessStatus)
async def health_ready():
    payload, status_code = await _readiness()
    if status_code != 200:
        return JSONResponse(status_code=status_code, content=payload.model_dump())
    return payload


@router.get("/health/db", response_model=ReadinessStatus)
async def health_db():
    """Alias compatível — reusa a lógica de readiness."""
    return await health_ready()
