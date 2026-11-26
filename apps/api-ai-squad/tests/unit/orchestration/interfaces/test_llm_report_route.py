"""EX-01..EX-05 over HTTP: ``GET /squad/v1/session/{id}/llm-report`` on a bare FastAPI app.

The real router, problem handlers and token authenticator, with the use case over an
in-memory reader: what is checked is the HTTP contract (media type, download header, 401 →
403 → 404 and their details), not the SQL.
"""

from collections.abc import AsyncIterator
from dataclasses import replace
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI

from app.modules.orchestration.application.use_cases.llm_usage_report import (
    REPORT_UNAVAILABLE,
    ExportLlmUsageReportUseCase,
)
from app.modules.orchestration.interfaces.http.compat_session_run_router import router
from app.shared.application.auth import AuthPolicy, TokenAuthenticator
from app.shared.infrastructure.auth.verifiers import JwtExpectations, PemTokenVerifier
from app.shared.interfaces.http.problems import PROBLEM_JSON, install_problem_handlers
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer
from tests.unit.orchestration.application.reports.test_llm_usage_report import RUN_ID
from tests.unit.orchestration.application.use_cases.test_llm_usage_report import (
    DATA,
    FixedClock,
    InMemoryReportReader,
)

URL = f"/squad/v1/session/{RUN_ID}/llm-report"
POLICY = AuthPolicy(role_scopes={}, default_role_scopes=frozenset({"runs:read", "runs:write"}))


@pytest.fixture(scope="module")
def issuer() -> TokenIssuer:
    return TokenIssuer()


@pytest.fixture
def reader() -> InMemoryReportReader:
    return InMemoryReportReader(reports={RUN_ID: DATA})


@pytest.fixture
async def http(
    issuer: TokenIssuer, reader: InMemoryReportReader
) -> AsyncIterator[httpx.AsyncClient]:
    app = FastAPI()
    install_problem_handlers(app)
    app.state.authenticator = TokenAuthenticator(
        PemTokenVerifier(
            issuer.public_pem,
            JwtExpectations(issuer=ISSUER, audience=AUDIENCE, algorithms=("RS256",)),
        ),
        POLICY,
    )
    app.state.orchestration = SimpleNamespace(
        export_llm_usage_report=ExportLlmUsageReportUseCase(reader=reader, clock=FixedClock())
    )
    app.include_router(router, include_in_schema=False)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        yield client


def _admin(issuer: TokenIssuer, customer: str | None = None) -> dict[str, str]:
    headers = issuer.bearer(roles=("mjv-admin",), tenant_id="tenant-mjv")
    if customer is not None:
        headers["x-customer-id"] = customer
    return headers


async def test_downloads_the_markdown_with_its_file_name(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    response = await http.get(URL, headers=_admin(issuer, customer="tenant-a"))

    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "text/markdown; charset=utf-8"
    assert response.headers["content-disposition"] == (
        'attachment; filename="relatorio-llm-2026-10-16-0190a1b2.md"'
    )
    assert response.text.startswith("# Relatório de uso da LLM")
    assert "Modelo" not in response.text and "gpt-" not in response.text


async def test_unscoped_admin_downloads_any_tenant(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    assert (await http.get(URL, headers=_admin(issuer))).status_code == 200


async def test_without_token_is_401(http: httpx.AsyncClient) -> None:
    assert (await http.get(URL)).status_code == 401


async def test_another_role_is_403(http: httpx.AsyncClient, issuer: TokenIssuer) -> None:
    response = await http.get(URL, headers=issuer.bearer(roles=("cliente",)))
    assert response.status_code == 403
    assert response.headers["content-type"] == PROBLEM_JSON


async def test_other_tenant_unknown_and_malformed_ids_are_404(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    foreign = await http.get(URL, headers=_admin(issuer, customer="tenant-b"))
    unknown = await http.get(
        f"/squad/v1/session/{uuid4()}/llm-report", headers=_admin(issuer, customer="tenant-a")
    )
    malformed = await http.get("/squad/v1/session/abc123/llm-report", headers=_admin(issuer))

    for response in (foreign, unknown, malformed):
        assert response.status_code == 404
        assert response.json()["detail"] == "sessão não encontrada"


async def test_session_without_calls_is_404_with_the_fixed_detail(
    http: httpx.AsyncClient, issuer: TokenIssuer, reader: InMemoryReportReader
) -> None:
    reader.reports[RUN_ID] = replace(DATA, calls=[])
    response = await http.get(URL, headers=_admin(issuer))
    assert response.status_code == 404
    assert response.json()["detail"] == REPORT_UNAVAILABLE
