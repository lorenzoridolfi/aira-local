"""Liveness and readiness (FONTE §10).

``/health/live`` answers while the process is up; bare ``/health`` is the same answer,
because the ALB target group of the ECS service probes ``GET /health`` (infra contract
inherited from the Crew Engine) and a 404 there keeps every new task out of rotation.
``/health/ready`` requires PostgreSQL (503 without it) and reports Redis as ``ok``,
``degraded`` or ``disabled`` without failing: Redis is never the source of truth (FONTE §9).
"""

from typing import Literal, Protocol, cast

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

router = APIRouter(prefix="/health", tags=["health"])


class HealthProbe(Protocol):
    async def check_database(self) -> bool: ...

    async def check_redis(self) -> str:
        """``ok``, ``degraded`` or ``disabled``."""
        ...


class Liveness(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{"status": "ok"}]})

    status: Literal["ok"] = "ok"


class Readiness(BaseModel):
    status: Literal["ok", "unavailable"]
    database: Literal["ok", "unavailable"]
    redis: str


@router.get("", response_model=Liveness, summary="Health check do ALB (= /health/live)")
@router.get("/live", response_model=Liveness, summary="O processo está de pé")
async def live() -> Liveness:
    return Liveness()


@router.get(
    "/ready",
    response_model=Readiness,
    summary="Pronto para receber tráfego",
    responses={
        503: {
            "model": Readiness,
            "description": "PostgreSQL indisponível",
            "content": {
                "application/json": {
                    "example": {"status": "unavailable", "database": "unavailable", "redis": "ok"}
                }
            },
        },
        200: {
            "content": {
                "application/json": {
                    "example": {"status": "ok", "database": "ok", "redis": "degraded"}
                }
            }
        },
    },
)
async def ready(request: Request) -> JSONResponse:
    probe = cast(HealthProbe, request.app.state.health)
    database_ok = await probe.check_database()
    body = Readiness(
        status="ok" if database_ok else "unavailable",
        database="ok" if database_ok else "unavailable",
        redis=str(await probe.check_redis()),
    )
    return JSONResponse(body.model_dump(), status_code=200 if database_ok else 503)
