"""Autenticação do stream da v2 — CA-6 / RN-2.

DESVIO DELIBERADO do código do demo, que abre este endpoint sem autenticação nenhuma. Na
Plataform o `EventSource` não envia `Authorization`, então o gateway isenta o path de JWT
— e um path isento é público de verdade, num serviço que o ALB publica. A barreira passa a
ser o ticket na query, validado ANTES de o stream abrir.

O módulo de ticket é o da V1, importado sem alteração: mesmo segredo, mesmo TTL, mesmo uso
único no Redis.

⚠ NOME COM PREFIXO `v2_`: `tests/` não tem `__init__.py`, então o pytest importa cada
arquivo pelo BASENAME. Um `tests/v2/test_stream_ticket.py` colidiria com o
`tests/test_stream_ticket.py` da v1, e o erro seria de COLETA — a suíte inteira aborta,
sem rodar nada, com uma mensagem que não cita nenhum dos dois arquivos.
"""


from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import stream_ticket
from v2.routes import sessions as v2s


@pytest.fixture
def cliente(monkeypatch):
    app = FastAPI()
    app.include_router(v2s.router, prefix="/squad/v2")
    return TestClient(app)


def test_stream_sem_ticket_da_401(cliente):
    r = cliente.get("/squad/v2/sessions/s1/stream")
    assert r.status_code == 401
    assert "ticket" in r.json()["detail"]


def test_stream_com_ticket_invalido_da_401(cliente):
    r = cliente.get("/squad/v2/sessions/s1/stream?ticket=nao-e-um-jwt")
    assert r.status_code == 401


def test_ticket_de_outra_sessao_nao_abre_o_stream(cliente, monkeypatch):
    """O claim carrega o `sid`. Sem esta checagem, um ticket legítimo viraria chave para
    streamar QUALQUER sessão."""
    emitido = stream_ticket.emitir("outra-sessao")["ticket"]
    monkeypatch.setattr(stream_ticket, "_redis", lambda: _RedisFake())

    r = cliente.get(f"/squad/v2/sessions/s1/stream?ticket={emitido}")
    assert r.status_code == 401


def test_a_v2_usa_o_MESMO_modulo_de_ticket_da_v1():
    """Não é um ticket paralelo: é o mesmo mecanismo, e é por isso que um ticket emitido
    por qualquer das duas versões vale nas duas (o claim tem `sid`, não prefixo de rota)."""
    assert v2s.stream_ticket is stream_ticket


class _RedisFake:
    """`set nx` que sempre concede — o uso único tem dono próprio em
    `tests/test_stream_ticket.py` (v1); aqui o que se mede é o roteamento."""

    def __init__(self):
        self.chaves = set()

    def set(self, key, _v, nx=False, ex=None):
        if nx and key in self.chaves:
            return None
        self.chaves.add(key)
        return True
