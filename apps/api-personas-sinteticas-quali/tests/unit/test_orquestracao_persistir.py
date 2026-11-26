"""Persistência do job assíncrono: strings vazias do Redis viram NULL.

Regressão real, encontrada rodando a cadeia de verdade na ministack (o gate unitário
passava): `redis_job_store.criar_plano` grava `grupo_id or ""` porque o hash do Redis não
tem NULL, e o INSERT com `grupo_id=''` viola a FK de `grupos_persona`. O job ficava preso em
`concluido` com as personas prontas no Redis e ZERO linhas no Postgres.
"""

import pytest

from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService


class _JobStoreFake:
    def __init__(self, status):
        self._status = status
        self.persistido = False

    async def buscar_status(self, job_id):
        return self._status

    async def personas_concluidas(self, job_id):
        return [{"perfil_basico": {"nome_completo": "Ana"}}]

    async def marcar_persistido(self, job_id):
        self.persistido = True


class _PersonasRepoFake:
    def __init__(self):
        self.inseridas = []

    async def inserir(self, persona):
        self.inseridas.append(persona)


class _UowFake:
    def __init__(self, repo):
        self.personas = repo
        self.comitou = False

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def commit(self):
        self.comitou = True


def _svc(status):
    repo = _PersonasRepoFake()
    uow = _UowFake(repo)
    store = _JobStoreFake(status)
    return OrquestracaoService(object(), store, lambda: uow), repo, store


def _meta(**over):
    base = {
        "status": "concluido",
        "grupo": "Grupo X",
        "grupo_id": "uuid-do-grupo",
        "user_id": "user-1",
        "personas": [],
    }
    base.update(over)
    return base


async def test_grupo_id_vazio_vira_none():
    """`''` no INSERT viola a FK; `None` grava NULL, que a FK aceita."""
    svc, repo, _ = _svc(_meta(grupo_id="", grupo="", user_id=""))

    total = await svc.persistir("j1")

    assert total == 1
    persona = repo.inseridas[0]
    assert persona.grupo_id is None
    assert persona.grupo is None
    assert persona.user_id is None


async def test_valores_preenchidos_sao_preservados():
    svc, repo, _ = _svc(_meta())

    await svc.persistir("j1")

    persona = repo.inseridas[0]
    assert persona.grupo_id == "uuid-do-grupo"
    assert persona.grupo == "Grupo X"
    assert persona.user_id == "user-1"


async def test_job_ja_persistido_e_noop():
    svc, repo, store = _svc(_meta(status="persistido"))

    assert await svc.persistir("j1") == 0
    assert repo.inseridas == []
    assert store.persistido is False
