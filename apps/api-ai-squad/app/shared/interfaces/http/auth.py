"""FastAPI dependencies that authenticate the caller and enforce scopes.

The authenticator is placed in ``app.state.authenticator`` by the composition root; routes
declare ``principal: ReadPrincipal`` (or ``WritePrincipal``, ``AdminPrincipal``).
"""

from collections.abc import Awaitable, Callable
from typing import Annotated, cast

from fastapi import Depends, Request

from app.shared.application.auth import RequestAuthenticator
from app.shared.application.principal import Principal

CUSTOMER_HEADER = "x-customer-id"

SCOPE_RUNS_READ = "runs:read"
SCOPE_RUNS_WRITE = "runs:write"
SCOPE_CATALOG_ADMIN = "catalog:admin"


async def current_principal(request: Request) -> Principal:
    authenticator = cast(RequestAuthenticator, request.app.state.authenticator)
    return await authenticator.authenticate(
        request.headers.get("authorization"), request.headers.get(CUSTOMER_HEADER)
    )


def require_scopes(*scopes: str) -> Callable[[Request], Awaitable[Principal]]:
    async def dependency(request: Request) -> Principal:
        principal = await current_principal(request)
        for scope in scopes:
            principal.require_scope(scope)
        return principal

    return dependency


ReadPrincipal = Annotated[Principal, Depends(require_scopes(SCOPE_RUNS_READ))]
WritePrincipal = Annotated[Principal, Depends(require_scopes(SCOPE_RUNS_WRITE))]
AdminPrincipal = Annotated[Principal, Depends(require_scopes(SCOPE_CATALOG_ADMIN))]
