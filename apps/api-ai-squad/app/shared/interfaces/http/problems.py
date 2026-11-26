"""RFC 9457 problem details: one central translation of errors into HTTP responses.

Every error leaving the API is ``application/problem+json`` with ``type``, ``title``,
``status``, ``detail`` and a stable ``code``. Domain error messages are written to be safe
for clients; anything unexpected becomes an opaque 500 (the details go to the log only).
Request validation errors list *where* and *why* a field was rejected, never the value sent.
"""

import logging
from http import HTTPStatus
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.shared.domain.errors import (
    BadRequestError,
    ConflictError,
    DomainError,
    ForbiddenError,
    NotFoundError,
    PayloadTooLargeError,
    ServiceUnavailableError,
    UnauthorizedError,
    UnsupportedMediaTypeError,
    UpstreamError,
    ValidationError,
)

logger = logging.getLogger(__name__)

PROBLEM_JSON = "application/problem+json"
PROBLEM_TYPE_PREFIX = "urn:aira:problem:"

_STATUS_BY_ERROR: tuple[tuple[type[DomainError], int], ...] = (
    (NotFoundError, 404),
    (ConflictError, 409),  # also InvalidTransition, ConcurrentModification, LeaseLost
    (ValidationError, 422),
    (ForbiddenError, 403),
    (UnauthorizedError, 401),
    (PayloadTooLargeError, 413),
    (UnsupportedMediaTypeError, 415),
    (BadRequestError, 400),
    (UpstreamError, 502),
    (ServiceUnavailableError, 503),
)


class InvalidParam(BaseModel):
    loc: list[str | int]
    msg: str
    type: str


class Problem(BaseModel):
    """RFC 9457 body. ``code`` is the stable machine-readable error identifier."""

    type: str = Field(examples=["urn:aira:problem:not_found"])
    title: str = Field(examples=["Not Found"])
    status: int = Field(examples=[404])
    detail: str = Field(examples=["run not found"])
    code: str = Field(examples=["not_found"])
    errors: list[InvalidParam] | None = None


def status_for(error: DomainError) -> int:
    for error_type, status in _STATUS_BY_ERROR:
        if isinstance(error, error_type):
            return status
    return 400


def problem_response(
    status: int,
    code: str,
    detail: str,
    *,
    errors: list[dict[str, Any]] | None = None,
    headers: dict[str, str] | None = None,
    extensions: dict[str, object] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {
        # Extensions first: the standard members below can never be overwritten by them.
        **(extensions or {}),
        "type": f"{PROBLEM_TYPE_PREFIX}{code}",
        "title": HTTPStatus(status).phrase,
        "status": status,
        "detail": detail,
        "code": code,
    }
    if errors is not None:
        body["errors"] = errors
    return JSONResponse(body, status_code=status, media_type=PROBLEM_JSON, headers=headers)


def problem_example(status: int, code: str, detail: str) -> dict[str, Any]:
    """Entry for a route's ``responses=`` documenting a problem+json answer."""
    return {
        "model": Problem,
        "description": HTTPStatus(status).phrase,
        "content": {
            PROBLEM_JSON: {
                "example": {
                    "type": f"{PROBLEM_TYPE_PREFIX}{code}",
                    "title": HTTPStatus(status).phrase,
                    "status": status,
                    "detail": detail,
                    "code": code,
                }
            }
        },
    }


COMMON_PROBLEMS: dict[int | str, dict[str, Any]] = {
    401: problem_example(401, "unauthorized", "missing bearer token"),
    403: problem_example(403, "forbidden", "missing scope runs:read"),
    503: problem_example(503, "service_unavailable", "signing keys are unavailable"),
}


async def _domain_error(_: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, DomainError):  # registered only for this type
        raise exc
    status = status_for(exc)
    headers = {"WWW-Authenticate": "Bearer"} if status == 401 else None
    return problem_response(
        status, exc.code, exc.message, headers=headers, extensions=exc.extensions()
    )


async def _request_validation(_: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, RequestValidationError):  # registered only for this type
        raise exc
    errors = [
        {
            "loc": list(error.get("loc", ())),
            "msg": str(error.get("msg", "")),
            "type": str(error.get("type", "")),
        }
        for error in exc.errors()
    ]
    return problem_response(422, "validation_error", "request is invalid", errors=errors)


async def _http_exception(_: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, StarletteHTTPException):  # registered only for this type
        raise exc
    code = HTTPStatus(exc.status_code).phrase.lower().replace(" ", "_")
    detail = exc.detail if isinstance(exc.detail, str) else HTTPStatus(exc.status_code).phrase
    return problem_response(
        exc.status_code, code, detail, headers=dict(exc.headers) if exc.headers else None
    )


async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
    logger.error("unhandled_error", extra={"error": type(exc).__name__}, exc_info=exc)
    return problem_response(500, "internal_error", "unexpected error")


def install_problem_handlers(app: FastAPI) -> None:
    app.add_exception_handler(DomainError, _domain_error)
    app.add_exception_handler(RequestValidationError, _request_validation)
    app.add_exception_handler(StarletteHTTPException, _http_exception)
    app.add_exception_handler(Exception, _unexpected)
