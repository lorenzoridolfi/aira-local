"""Unit do provider `litellm` nas settings: status no SettingsService e listagem de modelos.

O UoW é um dublê em memória — o caminho com PostgreSQL real fica em
tests/integration/test_settings_service.py (marcado `pg`).
"""

import pytest

from personas_sinteticas_quali.adapters.http.routes import settings as rotas
from personas_sinteticas_quali.application.settings_service import SettingsService
from personas_sinteticas_quali.config import Settings


class _SettingsRepo:
    def __init__(self) -> None:
        self.dados: dict[str, str] = {}

    async def get(self, key, default=None):
        return self.dados.get(key, default)

    async def set(self, key, value):
        self.dados[key] = value


class _UoW:
    def __init__(self) -> None:
        self.settings = _SettingsRepo()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def commit(self):
        pass


def _cfg(**over) -> Settings:
    base = dict(
        database_url="postgresql://u:p@h/db",
        api_app_internal_url="http://api-app.test:3001",
        llm_provider="litellm",
        llm_model="gpt-5.4",
        litellm_base_url="https://litellm.test/v1",
        litellm_api_key="sk-litellm",
    )
    base.update(over)
    return Settings(_env_file=None, **base)


async def test_provider_status_litellm_configurado():
    out = await SettingsService(_UoW(), _cfg()).get_settings()
    assert out["provider"] == "litellm" and out["model"] == "gpt-5.4"
    assert out["provider_status"]["litellm"]["configured"] is True


@pytest.mark.parametrize("over", [{"litellm_base_url": ""}, {"litellm_api_key": ""}])
async def test_provider_status_litellm_incompleto(over):
    out = await SettingsService(_UoW(), _cfg(**over)).get_settings()
    assert out["provider_status"]["litellm"]["configured"] is False


async def test_save_settings_aceita_litellm_configurado():
    uow = _UoW()
    res = await SettingsService(uow, _cfg()).save_settings(
        temperature=0.3, max_tokens=2000, top_p=0.9
    )
    assert res is not None and res["status"] == "ok"
    assert uow.settings.dados["llm_temperature"] == "0.3"


async def test_save_settings_recusa_litellm_sem_key():
    res = await SettingsService(_UoW(), _cfg(litellm_api_key="")).save_settings(
        temperature=0.3, max_tokens=2000, top_p=0.9
    )
    assert res is None  # a rota converte em 422


async def test_lista_litellm_entre_os_providers():
    out = await rotas.list_providers()
    assert "litellm" in [p["id"] for p in out["providers"]]


async def test_litellm_chat_model_vence_o_llm_model():
    out = await SettingsService(_UoW(), _cfg(litellm_chat_model="aira-gpt-5.4")).get_settings()
    assert out["model"] == "aira-gpt-5.4"


async def test_modelos_litellm_fallback_usa_litellm_chat_model(monkeypatch):
    monkeypatch.setattr(
        rotas, "get_config", lambda: _cfg(litellm_api_key="", litellm_chat_model="aira-gpt-5.4")
    )
    out = await rotas.list_provider_models("litellm")
    assert out["models"] == [{"value": "aira-gpt-5.4", "label": "aira-gpt-5.4"}]


async def test_modelos_litellm_fallback_sem_config(monkeypatch):
    monkeypatch.setattr(rotas, "get_config", lambda: _cfg(litellm_api_key=""))
    out = await rotas.list_provider_models("litellm")
    assert out["source"] == "fallback"
    assert out["models"] == [{"value": "gpt-5.4", "label": "gpt-5.4"}]


class _Resp:
    def __init__(self, payload):
        self._payload = payload

    def raise_for_status(self):
        pass

    def json(self):
        return self._payload


class _FakeAsyncClient:
    chamadas: list = []
    payload: dict = {}
    erro: Exception | None = None

    def __init__(self, *a, **kw):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def get(self, url, headers=None):
        _FakeAsyncClient.chamadas.append((url, headers))
        if _FakeAsyncClient.erro:
            raise _FakeAsyncClient.erro
        return _Resp(_FakeAsyncClient.payload)


@pytest.fixture
def fake_httpx(monkeypatch):
    _FakeAsyncClient.chamadas = []
    _FakeAsyncClient.payload = {}
    _FakeAsyncClient.erro = None
    monkeypatch.setattr(rotas.httpx, "AsyncClient", _FakeAsyncClient)
    monkeypatch.setattr(rotas, "get_config", lambda: _cfg(litellm_base_url="https://litellm.test/v1/"))
    return _FakeAsyncClient


async def test_modelos_litellm_dinamico(fake_httpx):
    fake_httpx.payload = {"data": [{"id": "gpt-5.4"}, {"id": "claude-sonnet"}]}
    out = await rotas.list_provider_models("litellm")
    assert out["source"] == "dynamic"
    assert [m["value"] for m in out["models"]] == ["claude-sonnet", "gpt-5.4"]
    url, headers = fake_httpx.chamadas[0]
    assert url == "https://litellm.test/v1/models"
    assert headers == {"Authorization": "Bearer sk-litellm"}


async def test_modelos_litellm_fallback_quando_gateway_falha(fake_httpx):
    fake_httpx.erro = RuntimeError("gateway fora")
    out = await rotas.list_provider_models("litellm")
    assert out["source"] == "fallback"
    assert out["models"] == [{"value": "gpt-5.4", "label": "gpt-5.4"}]
