"""Integração (PG) do SettingsService — 'o secret manda', params no DB."""

import pytest

from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.settings_service import SettingsService
from personas_sinteticas_quali.config import Settings

pytestmark = pytest.mark.pg


def _cfg(**over):
    base = dict(
        database_url="postgresql://u:p@h/db",
        llm_provider="openai",
        llm_model="gpt-4o",
        openai_api_key="sk-x",
    )
    base.update(over)
    return Settings(_env_file=None, **base)


def _svc(sessionmaker_, cfg):
    return SettingsService(SQLAlchemyUnitOfWork(sessionmaker_), cfg)


async def test_get_settings_defaults(sessionmaker_):
    out = await _svc(sessionmaker_, _cfg()).get_settings()
    assert out["provider"] == "openai" and out["model"] == "gpt-4o"
    assert out["temperature"] == 0.8 and out["max_tokens"] == 4096 and out["top_p"] == 1.0
    assert out["provider_status"]["openai"]["configured"] is True
    assert out["provider_status"]["azure"]["configured"] is False


async def test_save_settings_persiste(sessionmaker_):
    svc = _svc(sessionmaker_, _cfg())
    res = await svc.save_settings(temperature=0.3, max_tokens=2000, top_p=0.9)
    assert res["status"] == "ok"
    out = await _svc(sessionmaker_, _cfg()).get_settings()
    assert out["temperature"] == 0.3 and out["max_tokens"] == 2000 and out["top_p"] == 0.9


async def test_save_settings_provider_nao_configurado(sessionmaker_):
    # provider efetivo = openai, mas sem key → None (rejeita)
    svc = _svc(sessionmaker_, _cfg(openai_api_key=""))
    assert await svc.save_settings(temperature=0.5, max_tokens=1, top_p=1.0) is None
