"""Integração do endpoint GET /personas/grupos/{grupo_id}/personas (PG real).

Reproduz o cenário reportado: existe UMA persona no banco com `grupo_id` setado
e o front (via gateway) não a exibe. Estes testes atacam o app DIRETO (ASGITransport,
sem passar pelo api-gateway) para isolar o backend do caminho de auth/proxy.

Achado que os testes fixam como contrato:
- A rota NÃO tem dependência de auth nem filtro por `user_id` (só filtra por
  `grupo_id`), logo retorna a persona independentemente do usuário autenticado.
"""

import json

import pytest
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali import dependencies as deps
from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.persistence.models import (
    DEV_TENANT_ID,
    GrupoPersona as GrupoORM,
    Persona as PersonaORM,
)
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.grupo_service import GrupoService
from personas_sinteticas_quali.main import create_app

pytestmark = pytest.mark.pg

GRUPO_ID = "b9014c84-eb59-4b0f-8326-348218a4b9de"


@pytest.fixture
def app(sessionmaker_, user_id):
    application = create_app()

    def uow_factory():
        return SQLAlchemyUnitOfWork(sessionmaker_)

    application.dependency_overrides[auth.get_current_user_id] = lambda: user_id
    application.dependency_overrides[deps.get_grupo_service] = lambda: GrupoService(uow_factory())
    return application


def _client(app) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def _seed_grupo(sessionmaker_, *, grupo_id: str, owner_id: str) -> None:
    async with sessionmaker_() as s:
        s.add(
            GrupoORM(
                id=grupo_id,
                label="Profissionais Sêniors 110",
                tipo="b2c",
                user_id=owner_id,
                tenant_id=DEV_TENANT_ID,
                criado_em="2026-07-05T00:00:00",
            )
        )
        await s.commit()


async def _seed_persona(
    sessionmaker_, *, persona_id: str, grupo_id: str | None, owner_id: str
) -> None:
    async with sessionmaker_() as s:
        s.add(
            PersonaORM(
                id=persona_id,
                nome="Carlos Menezes",
                grupo_id=grupo_id,
                user_id=owner_id,
                tenant_id=DEV_TENANT_ID,
                criado_em="2026-07-05T00:00:00",
                dados=json.dumps({"demografia": {"genero": "M", "idade": 58}}),
            )
        )
        await s.commit()


async def test_lista_persona_do_grupo(app, sessionmaker_, user_id):
    """Cenário reportado: 1 persona com grupo_id setado deve retornar na lista."""
    await _seed_grupo(sessionmaker_, grupo_id=GRUPO_ID, owner_id=user_id)
    await _seed_persona(sessionmaker_, persona_id="p1", grupo_id=GRUPO_ID, owner_id=user_id)

    async with _client(app) as c:
        r = await c.get(f"/personas/grupos/{GRUPO_ID}/personas")

    assert r.status_code == 200
    body = r.json()
    assert len(body) == 1
    assert body[0]["id"] == "p1"
    assert body[0]["nome"] == "Carlos Menezes"


async def test_lista_independe_do_usuario_autenticado(
    app, sessionmaker_, user_id, other_user_id
):
    """A rota não é escopada por user_id: persona de OUTRO dono ainda aparece.

    Fixa que uma divergência de usuário (owner da persona != usuário logado) NÃO
    é causa de lista vazia neste endpoint — o filtro é só por grupo_id.
    """
    await _seed_grupo(sessionmaker_, grupo_id=GRUPO_ID, owner_id=other_user_id)
    await _seed_persona(
        sessionmaker_, persona_id="p-outro", grupo_id=GRUPO_ID, owner_id=other_user_id
    )

    async with _client(app) as c:  # autenticado como `user_id` (dono diferente)
        r = await c.get(f"/personas/grupos/{GRUPO_ID}/personas")

    assert r.status_code == 200
    assert [p["id"] for p in r.json()] == ["p-outro"]


async def test_persona_sem_grupo_nao_aparece(app, sessionmaker_, user_id):
    """Persona com grupo_id NULL (não associada) não deve entrar na lista do grupo."""
    await _seed_grupo(sessionmaker_, grupo_id=GRUPO_ID, owner_id=user_id)
    await _seed_persona(sessionmaker_, persona_id="orfa", grupo_id=None, owner_id=user_id)

    async with _client(app) as c:
        r = await c.get(f"/personas/grupos/{GRUPO_ID}/personas")

    assert r.status_code == 200
    assert r.json() == []
