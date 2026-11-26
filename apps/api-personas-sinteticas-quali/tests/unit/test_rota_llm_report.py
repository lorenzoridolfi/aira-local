"""Unit de `GET /personas/grupos/{grupo_id}/llm-report` (PRL-16..20): só mjv-admin."""

from datetime import datetime, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http.auth import get_user_directory
from personas_sinteticas_quali.adapters.http.error_handlers import register_error_handlers
from personas_sinteticas_quali.adapters.http.routes import grupos
from personas_sinteticas_quali.application.llm_usage_report import ReportCall, ReportData, ReportGrupo
from personas_sinteticas_quali.application.llm_usage_report_service import LlmUsageReportService
from personas_sinteticas_quali.dependencies import get_llm_usage_report_service

GRUPO_ID = "3f2a9c1e-0000-4000-8000-000000000001"
AGORA = datetime(2026, 11, 9, 15, 0, tzinfo=timezone.utc)
ADMIN = {"x-user-sub": "u1", "x-app-roles": "mjv-admin", "x-customer-id": "cliente-1"}


def _call():
    return ReportCall(
        id="c1", tenant_id="cliente-1", correlation_id="x", operation="persona_profiles",
        purpose="Gerar os perfis das personas do grupo", model="aira-gpt-5.4",
        input=[{"role": "user", "content": "oi"}], output={"text": "ok"}, status="ok",
        error=None, input_tokens=1, output_tokens=1, latency_ms=10, user_id="u1",
        user_name="Ana", grupo_id=GRUPO_ID, persona_id=None, created_at=AGORA,
    )


class _Reader:
    def __init__(self):
        self.pedidos = []

    async def load(self, grupo_id, tenant_id):
        self.pedidos.append((grupo_id, tenant_id))
        if grupo_id != GRUPO_ID or tenant_id != "cliente-1":
            return None
        grupo = ReportGrupo(GRUPO_ID, "cliente-1", "Grupo A", None, "B2C", None)
        return ReportData(grupo, None, [_call()])


class _ReaderVazio:
    async def load(self, grupo_id, tenant_id):
        return ReportData(ReportGrupo(GRUPO_ID, "cliente-1", "Grupo A", None, None, None), None, [])


@pytest.fixture
def reader():
    return _Reader()


def _app(reader) -> FastAPI:
    api = FastAPI()
    register_error_handlers(api)
    api.include_router(grupos.router, prefix="/personas")
    api.dependency_overrides[get_llm_usage_report_service] = lambda: LlmUsageReportService(
        reader, clock=lambda: AGORA
    )
    api.dependency_overrides[get_user_directory] = lambda: object()
    return api


async def _get(api, grupo_id=GRUPO_ID, headers=None):
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://t") as c:
        return await c.get(f"/personas/grupos/{grupo_id}/llm-report", headers=headers or {})


async def test_mjv_admin_baixa_o_markdown_sem_modelo(reader):
    r = await _get(_app(reader), headers=ADMIN)
    assert r.status_code == 200
    assert r.headers["content-type"] == "text/markdown; charset=utf-8"
    assert r.headers["content-disposition"] == (
        'attachment; filename="relatorio-llm-2026-11-09-3f2a9c1e.md"'
    )
    assert r.text.startswith("# Relatório de uso da LLM — grupo «Grupo A»")
    assert "aira-gpt-5.4" not in r.text
    assert reader.pedidos == [(GRUPO_ID, "cliente-1")]  # tenant resolvido do request


@pytest.mark.parametrize("roles", ["mjv-member", "client-admin", ""])
async def test_outro_papel_403(reader, roles):
    r = await _get(_app(reader), headers={**ADMIN, "x-app-roles": roles})
    assert r.status_code == 403
    assert reader.pedidos == []


async def test_grupo_de_outro_tenant_404(reader):
    r = await _get(_app(reader), headers={**ADMIN, "x-customer-id": "outro"})
    assert r.status_code == 404


async def test_grupo_inexistente_404(reader):
    r = await _get(_app(reader), grupo_id="nao-existe", headers=ADMIN)
    assert r.status_code == 404
    assert r.json()["detail"] == "Grupo não encontrado."


async def test_grupo_sem_chamadas_404_com_o_motivo():
    r = await _get(_app(_ReaderVazio()), headers=ADMIN)
    assert r.status_code == 404
    assert r.json()["detail"] == (
        "Relatório indisponível: este grupo não tem chamadas registradas."
    )
