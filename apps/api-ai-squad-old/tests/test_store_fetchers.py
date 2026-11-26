"""Fetchers de sessão que recebem a sessão de banco — PREF-02.

Mesma propriedade estrutural de `tests/test_store_corpus_fetchers.py`, aqui para o que a
RETOMADA lê (artefatos já concluídos + ajustes do facilitador): esses dois precisam caber
na mesma transação do prefetch do corpus, senão a retomada volta a custar travessias
extras. Sessão falsa, sem banco.
"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

import db
import store
from models import ArtifactORM, SessionORM


class FakeSession:
    def __init__(self, *, sessao=None, artefatos=(), ajustes=None) -> None:
        self._sessao = sessao
        self._artefatos = list(artefatos)
        self._ajustes = ajustes
        self.acessos = 0

    async def get(self, orm, pk):
        self.acessos += 1
        return self._sessao if orm is SessionORM else None

    async def execute(self, stmt):
        self.acessos += 1
        entidade = stmt.column_descriptions[0]["entity"]
        if entidade is ArtifactORM:
            linhas = list(self._artefatos)
            return SimpleNamespace(
                scalars=lambda: SimpleNamespace(all=lambda: linhas)
            )
        # select(SessionORM.gate_adjustments) — coluna, consumida por .first()
        linha = SimpleNamespace(gate_adjustments=self._ajustes)
        return SimpleNamespace(first=lambda: linha if self._ajustes is not None else None)


TENANT = "tenant-dos-fetchers"


def _linha_sessao(**over):
    base = dict(
        id="ab12", squad="Time", recipe="receita", challenge="desafio",
        status="awaiting", error=None, gate_kind="framing", gate_phase_id="1",
        readout="", readout_format="markdown", degraded=False, panel_ok=0,
        panel_total=0, deliverable_data=None, models_effective=None,
        # A linha dublê passou a precisar da coluna: `fetch_session` compara o tenant sobre
        # a linha carregada quando recebe um (e ignora quando não recebe, que é o caminho
        # do worker).
        tenant_id=TENANT,
    )
    base.update(over)
    return SimpleNamespace(**base)


def _linha_artefato():
    return SimpleNamespace(
        phase_id="1", name="Enquadramento", primitive="frame-challenge",
        text="texto da fase", contributors=json.dumps(["Facilitador"]),
        contributors_ok=1, contributors_total=1, phase_ok=True,
    )


@pytest.fixture
def db_read_proibido(monkeypatch):
    async def _explode(_fn):
        raise AssertionError("um fetch_* abriu a própria sessão (db.read)")

    monkeypatch.setattr(db, "read", _explode)


async def test_retomada_le_artefatos_e_ajustes_na_mesma_sessao(db_read_proibido):
    s = FakeSession(
        sessao=_linha_sessao(),
        artefatos=[_linha_artefato()],
        ajustes=json.dumps({"1": "ajuste do facilitador"}),
    )
    sessao = await store.fetch_session(s, "ab12")
    ajustes = await store.fetch_adjustments(s, "ab12")

    assert sessao is not None
    assert [a.phase_id for a in sessao.artifacts] == ["1"]
    assert sessao.artifacts[0].contributors == ["Facilitador"]
    assert sessao.paused_gate is not None and sessao.paused_gate.kind == "framing"
    assert ajustes == {"1": "ajuste do facilitador"}
    assert s.acessos >= 3, "as duas leituras têm de ter usado a MESMA sessão"


async def test_sessao_inexistente_devolve_none_sem_levantar(db_read_proibido):
    """Contrato de hoje: `None`, não exceção — as rotas traduzem para 404."""
    assert await store.fetch_session(FakeSession(sessao=None), "fantasma") is None


async def test_sem_ajustes_devolve_dicionario_vazio(db_read_proibido):
    assert await store.fetch_adjustments(FakeSession(ajustes=None), "ab12") == {}


async def test_publicos_continuam_abrindo_uma_sessao(monkeypatch):
    s = FakeSession(sessao=_linha_sessao(), artefatos=[], ajustes=None)
    chamadas = []

    async def _read(fn):
        chamadas.append(fn)
        return await fn(s)

    monkeypatch.setattr(db, "read", _read)

    assert (await store.get_session("ab12", TENANT)) is not None
    assert await store.get_adjustments("ab12") == {}
    assert len(chamadas) == 2
