"""Unit de `GET /personas/entrevistas/{id}/llm-report` (PRP-07/08) e do 403 nas duas rotas."""

from datetime import datetime, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http.auth import get_user_directory
from personas_sinteticas_quali.adapters.http.error_handlers import register_error_handlers
from personas_sinteticas_quali.adapters.http.routes import entrevistas, grupos
from personas_sinteticas_quali.application.llm_usage_report_common import ReportCall
from personas_sinteticas_quali.application.llm_usage_report_pesquisa import (
    ReportPesquisa,
    ReportPesquisaData,
)
from personas_sinteticas_quali.application.llm_usage_report_service import (
    LlmUsageReportService,
    PesquisaLlmUsageReportService,
)
from personas_sinteticas_quali.dependencies import (
    get_entrevista_service,
    get_llm_usage_report_service,
    get_pesquisa_llm_usage_report_service,
)

EID = "7c1d2e3f-0000-4000-8000-000000000009"
AGORA = datetime(2026, 11, 9, 15, 0, tzinfo=timezone.utc)
ADMIN = {"x-user-sub": "u1", "x-app-roles": "mjv-admin", "x-customer-id": "cliente-1"}


def _call():
    return ReportCall(
        id="c1", tenant_id="cliente-1", correlation_id=EID, operation="quali_interview_persona",
        purpose="Resposta da persona na entrevista — persona 1/1 · Bia", model="aira-gpt-5.4",
        input=[{"role": "user", "content": "oi"}], output={"text": "ok"}, status="ok",
        error=None, input_tokens=1, output_tokens=1, latency_ms=10, user_id="u1",
        user_name="Ana", grupo_id=None, persona_id="p1", created_at=AGORA, entrevista_id=EID,
    )


class _Reader:
    def __init__(self, calls=None):
        self.pedidos = []
        self.calls = [_call()] if calls is None else calls

    async def load(self, entrevista_id, tenant_id):
        self.pedidos.append((entrevista_id, tenant_id))
        if entrevista_id != EID or tenant_id != "cliente-1":
            return None
        return ReportPesquisaData(ReportPesquisa(EID, "cliente-1", "Pesquisa A"), self.calls)


class _EntrevistaServiceQueNaoDeveSerChamado:
    async def obter_entrevista_para_edicao(self, *_a):
        raise AssertionError("a rota genérica /entrevistas/{id} não pode capturar o llm-report")


def _app(reader) -> FastAPI:
    api = FastAPI()
    register_error_handlers(api)
    api.include_router(entrevistas.router, prefix="/personas")
    api.include_router(grupos.router, prefix="/personas")
    api.dependency_overrides[get_pesquisa_llm_usage_report_service] = (
        lambda: PesquisaLlmUsageReportService(reader, clock=lambda: AGORA)
    )
    api.dependency_overrides[get_llm_usage_report_service] = lambda: LlmUsageReportService(
        reader, clock=lambda: AGORA
    )
    api.dependency_overrides[get_entrevista_service] = _EntrevistaServiceQueNaoDeveSerChamado
    api.dependency_overrides[get_user_directory] = lambda: object()
    return api


async def _get(api, url, headers):
    async with AsyncClient(transport=ASGITransport(app=api), base_url="http://t") as c:
        return await c.get(url, headers=headers)


URL = f"/personas/entrevistas/{EID}/llm-report"


async def test_mjv_admin_baixa_o_markdown_da_pesquisa_sem_modelo():
    reader = _Reader()
    r = await _get(_app(reader), URL, ADMIN)
    assert r.status_code == 200
    assert r.headers["content-type"] == "text/markdown; charset=utf-8"
    assert r.headers["content-disposition"] == (
        'attachment; filename="relatorio-llm-pesquisa-2026-11-09-7c1d2e3f.md"'
    )
    assert r.text.startswith("# Relatório de uso da LLM — pesquisa «Pesquisa A»")
    assert "aira-gpt-5.4" not in r.text
    assert reader.pedidos == [(EID, "cliente-1")]  # tenant resolvido do request


def _sem_papel(headers):
    return {k: v for k, v in headers.items() if k != "x-app-roles"}


@pytest.mark.parametrize(
    "url", [URL, "/personas/grupos/3f2a9c1e-0000-4000-8000-000000000001/llm-report"]
)
@pytest.mark.parametrize(
    "headers",
    [
        {**ADMIN, "x-app-roles": "mjv-member"},
        {**ADMIN, "x-app-roles": "client-admin"},
        {**ADMIN, "x-app-roles": ""},
        _sem_papel(ADMIN),
    ],
    ids=["mjv-member", "client-admin", "papel-vazio", "sem-header-de-papel"],
)
async def test_so_mjv_admin_nas_duas_rotas(url, headers):
    reader = _Reader()
    r = await _get(_app(reader), url, headers)
    assert r.status_code == 403
    assert reader.pedidos == []


async def test_pesquisa_de_outro_tenant_404():
    r = await _get(_app(_Reader()), URL, {**ADMIN, "x-customer-id": "outro"})
    assert r.status_code == 404
    assert r.json()["detail"] == "Pesquisa não encontrada."


async def test_pesquisa_inexistente_404():
    r = await _get(_app(_Reader()), "/personas/entrevistas/nao-existe/llm-report", ADMIN)
    assert r.status_code == 404
    assert r.json()["detail"] == "Pesquisa não encontrada."


async def test_pesquisa_sem_chamadas_404_com_o_motivo():
    r = await _get(_app(_Reader(calls=[])), URL, ADMIN)
    assert r.status_code == 404
    assert r.json()["detail"] == (
        "Relatório indisponível: esta pesquisa não tem chamadas registradas."
    )
