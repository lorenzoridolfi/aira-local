"""Unit de `GET /personas/interno/llm-usage/stats`.

A rota é a única forma de descobrir, de fora do processo, que o ledger parou de
receber. Sem ela, a detecção depende de alguém comparar `llm_usage_events` com
`personas.personas` — que foi como o defeito de 04–14/09/2026 apareceu, onze dias
depois de começar.
"""

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.routes import interno
from personas_sinteticas_quali.adapters.usage.api_app_usage_client import ApiAppUsageClient
from personas_sinteticas_quali.ports.llm import MOTIVO_REJEITADO_4XX

_TOKEN = "s3cr3t-interno"


class _SettingsFake:
    internal_orchestration_token = _TOKEN
    api_app_internal_url = "http://api-app.test:3001"


@pytest.fixture
def app(monkeypatch):
    cliente = ApiAppUsageClient(_SettingsFake.api_app_internal_url)
    cliente.registrar_descarte(MOTIVO_REJEITADO_4XX, detalhe="status=404")

    monkeypatch.setattr(auth, "get_settings", lambda: _SettingsFake())
    monkeypatch.setattr(interno, "get_settings", lambda: _SettingsFake())
    monkeypatch.setattr(interno, "get_usage_client", lambda _url: cliente)

    api = FastAPI()
    api.include_router(interno.router, prefix="/personas/interno")
    return api


async def _get(api: FastAPI, headers: dict | None = None):
    transport = ASGITransport(app=api)
    async with AsyncClient(transport=transport, base_url="http://t") as c:
        return await c.get("/personas/interno/llm-usage/stats", headers=headers or {})


@pytest.mark.asyncio
async def test_devolve_contadores_com_token(app):
    r = await _get(app, {"X-Internal-Token": _TOKEN})
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["destino"] == "http://api-app.test:3001/internal/llm-usage"
    assert corpo["publicados"] == 0
    assert corpo["deduplicados"] == 0
    assert corpo["perdidos"] == {MOTIVO_REJEITADO_4XX: 1}
    assert corpo["perdidos_total"] == 1
    assert corpo["circuito_aberto"] is False


@pytest.mark.asyncio
async def test_sem_token_401(app):
    assert (await _get(app)).status_code == 401


@pytest.mark.asyncio
async def test_token_errado_401(app):
    assert (await _get(app, {"X-Internal-Token": "outro"})).status_code == 401
