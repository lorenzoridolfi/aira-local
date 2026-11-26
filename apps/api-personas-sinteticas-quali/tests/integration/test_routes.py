"""E2E das rotas de personas/grupos via ASGITransport (PG real + fakes).

Overrides: auth (user fixo), services no banco de teste, LLM fake. Cobre CRUD,
404/409 (shape do detail), grupos, preview, gerar-preview e gerar-direto (SSE —
exercita o worker real de ponta a ponta, incluindo persistência).
"""

import json
from types import SimpleNamespace

import pytest
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali import dependencies as deps
from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.schemas import CurrentUser
from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as EntrevistaORM,
    EntrevistaPersonaStatus as StatusORM,
    GrupoPersona as GrupoORM,
)
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.grupo_service import GrupoService
from personas_sinteticas_quali.application.persona_generation import PersonaGenerationService
from personas_sinteticas_quali.application.persona_service import PersonaService
from personas_sinteticas_quali.application.preview_service import PreviewService
from personas_sinteticas_quali.main import create_app

# Tenant que as rotas resolvem neste módulo (o "do request").
TENANT_DO_REQUEST = "t1"

pytestmark = pytest.mark.pg


def _fake_lista(n):
    demo = {"nome_completo": "P", "genero": "M", "idade": 30, "cidade": "SP", "estado": "SP",
            "escolaridade": "Superior completo", "classe_social": "B2", "estado_civil": "Solteiro",
            "profissao": "Dev", "cargo": "", "renda_familiar": "R$ 5.000"}

    def persona(i):
        d = dict(demo, nome_completo=f"P{i}")
        return SimpleNamespace(
            demografia=SimpleNamespace(model_dump=lambda d=d: dict(d)),
            narrativa=SimpleNamespace(frase_axioma="a", descricao="d", ganhos=[], dores=[], necessidades=[]),
            atributos_comportamentais=[], b2b=SimpleNamespace(model_dump=lambda: {}))
    return SimpleNamespace(personas=[persona(i) for i in range(n)])


class _FakeLLM:
    model = "gpt-4o"

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        return "{}"

    async def structured(self, messages, response_model, **kw):
        # ListaPersonasV3 (perfis) usa .personas; demais schemas caem no fallback.
        return _fake_lista(2)


@pytest.fixture
def app(sessionmaker_, user_id):
    application = create_app()

    def uow_factory():
        return SQLAlchemyUnitOfWork(sessionmaker_)

    application.dependency_overrides[auth.get_current_user_id] = lambda: user_id
    application.dependency_overrides[auth.get_current_user] = lambda: CurrentUser(
        sub=user_id, tenant_id=TENANT_DO_REQUEST
    )
    # As rotas de escrita exigem o tenant efetivo; sem este override a resolução
    # real roda sem headers e responde 401 antes de chegar ao serviço. É de
    # propósito que ele DIFERE do tenant do dono em public.users (conftest): a
    # escrita tem de gravar o tenant do request, não o do cadastro.
    application.dependency_overrides[auth.get_resolved_tenant_id] = lambda: TENANT_DO_REQUEST
    application.dependency_overrides[deps.get_persona_service] = lambda: PersonaService(uow_factory())
    application.dependency_overrides[deps.get_grupo_service] = lambda: GrupoService(uow_factory())
    application.dependency_overrides[deps.get_preview_service] = lambda: PreviewService(uow_factory())
    application.dependency_overrides[deps.get_persona_generation_service] = (
        lambda: PersonaGenerationService(uow_factory, concurrency=2)
    )
    application.dependency_overrides[deps.get_llm] = lambda: _FakeLLM()
    return application


def _client(app) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


# --- auth --------------------------------------------------------------------

async def test_listar_401_sem_auth():
    app = create_app()  # sem overrides de auth → get_current_user_id real
    async with _client(app) as c:
        r = await c.get("/personas")
    assert r.status_code == 401


# --- personas CRUD -----------------------------------------------------------

async def test_persona_crud(app):
    async with _client(app) as c:
        r = await c.post("/personas", json={"nome": "Ana", "dados": {"demografia": {"genero": "F", "idade": 30}}})
        assert r.status_code == 200
        pid = r.json()["id"]

        r = await c.get("/personas")
        assert r.status_code == 200 and r.json()[0]["id"] == pid

        r = await c.get(f"/personas/{pid}")
        assert r.status_code == 200 and r.json()["id"] == pid

        r = await c.get("/personas/nao-existe")
        assert r.status_code == 404

        r = await c.delete(f"/personas/{pid}")
        assert r.status_code == 200


async def test_persona_delete_409_shape(app, sessionmaker_, user_id):
    async with _client(app) as c:
        pid = (await c.post("/personas", json={"nome": "X", "dados": {}})).json()["id"]
    async with sessionmaker_() as s:
        s.add(EntrevistaORM(id="e1", status="processando", user_id=user_id, tenant_id="t"))
        s.add(StatusORM(id="s1", entrevista_id="e1", persona_id=pid))
        await s.commit()
    async with _client(app) as c:
        r = await c.request("DELETE", f"/personas/{pid}")
    assert r.status_code == 409
    detail = r.json()["detail"]
    assert detail["personas_bloqueadas"] == [pid]
    assert detail["entrevistas_ativas"] == ["e1"]
    assert "pesquisas em andamento" in detail["message"]


async def test_bulk_delete_vazio_400(app):
    async with _client(app) as c:
        r = await c.post("/personas/bulk-delete", json={"ids": []})
    assert r.status_code == 400


# --- grupos ------------------------------------------------------------------

async def test_grupos_crud(app):
    async with _client(app) as c:
        r = await c.post("/personas/grupos", json={"label": "G", "tipo": "b2c", "tags": ["t"]})
        assert r.status_code == 201
        gid = r.json()["id"]

        r = await c.get("/personas/grupos")
        assert r.status_code == 200 and r.json()[0]["id"] == gid

        r = await c.patch(f"/personas/grupos/{gid}", json={"label": "Novo"})
        assert r.status_code == 200 and r.json()["label"] == "Novo"

        r = await c.request("DELETE", f"/personas/grupos/{gid}")
        assert r.status_code == 204

        r = await c.patch("/personas/grupos/nope", json={"label": "x"})
        assert r.status_code == 404


async def test_grupos_criar_e_deletar_com_sub_divergente_do_user_id(app, user_id):
    """Regressão: em prod o Keycloak `sub` != `public.users.id` (resolvido por
    email). O grupo deve ser criado/deletado pela MESMA identidade (user_id), não
    pelo sub — senão o POST grava dono=sub e o DELETE (filtra por user_id) dá 404.
    """
    # Diverge sub de user_id, como no gateway real (o fixture padrão os iguala).
    # O sub do Keycloak é um UUID válido — só que != public.users.id —, então o
    # INSERT passa mas o DELETE (filtra por user_id) não acha o dono.
    sub_keycloak = "11111111-2222-3333-4444-555555555555"
    assert sub_keycloak != user_id
    app.dependency_overrides[auth.get_current_user] = lambda: CurrentUser(
        sub=sub_keycloak, tenant_id="t1"
    )
    async with _client(app) as c:
        gid = (
            await c.post("/personas/grupos", json={"label": "G", "tipo": "b2c"})
        ).json()["id"]

        # O grupo pertence a user_id (public.users.id), então o DELETE o encontra.
        r = await c.request("DELETE", f"/personas/grupos/{gid}")
        assert r.status_code == 204

        r = await c.request("DELETE", f"/personas/grupos/{gid}")
        assert r.status_code == 404  # já removido


async def _seed_grupo_orm(sessionmaker_, *, gid, owner_id, tenant_id):
    async with sessionmaker_() as s:
        s.add(GrupoORM(id=gid, label="G", tipo="b2c", user_id=owner_id,
                       tenant_id=tenant_id, criado_em="2026-07-05T00:00:00"))
        await s.commit()


async def test_grupo_gerenciado_por_outro_membro_do_tenant(app, sessionmaker_, user_id, other_user_id):
    """Grupo é recurso do tenant: outro membro (não o criador) edita e exclui.

    O fixture autentica como `user_id` no tenant "t1"; o grupo é criado por
    `other_user_id` no MESMO tenant. Antes do escopo por tenant, o filtro por
    user_id dava 404 aqui.
    """
    await _seed_grupo_orm(sessionmaker_, gid="g-editar", owner_id=other_user_id, tenant_id="t1")
    await _seed_grupo_orm(sessionmaker_, gid="g-excluir", owner_id=other_user_id, tenant_id="t1")

    async with _client(app) as c:
        r = await c.patch("/personas/grupos/g-editar", json={"label": "Renomeado"})
        assert r.status_code == 200 and r.json()["label"] == "Renomeado"

        r = await c.request("DELETE", "/personas/grupos/g-excluir")
        assert r.status_code == 204


async def test_grupo_de_outro_tenant_nao_e_gerenciavel(app, sessionmaker_, other_user_id):
    """Isolamento de tenant preservado: membro do tenant "t1" não mexe em grupo de "t2"."""
    await _seed_grupo_orm(sessionmaker_, gid="g-t2", owner_id=other_user_id, tenant_id="t2")

    async with _client(app) as c:  # autenticado no tenant "t1"
        r = await c.patch("/personas/grupos/g-t2", json={"label": "x"})
        assert r.status_code == 404

        r = await c.request("DELETE", "/personas/grupos/g-t2")
        assert r.status_code == 404


# --- preview + geração -------------------------------------------------------

async def test_gerar_preview_e_listar(app):
    async with _client(app) as c:
        r = await c.post("/personas/gerar-preview", json={"quantidade": 2, "instrucoes": "i", "atributos": {"tipo_publico": "B2C"}})
        assert r.status_code == 200
        body = r.json()
        assert body["total"] == 2 and len(body["perfis"]) == 2

        r = await c.get("/personas/preview")
        assert len(r.json()) == 2


async def test_gerar_preview_quantidade_invalida_400(app):
    async with _client(app) as c:
        r = await c.post("/personas/gerar-preview", json={"quantidade": 99, "instrucoes": "i"})
    assert r.status_code == 400


async def test_gerar_direto_sse_persiste(app):
    """gerar-direto SSE exercita o worker real de ponta a ponta + persistência."""
    async with _client(app) as c:
        r = await c.post(
            "/personas/gerar-direto",
            json={"quantidade": 2, "instrucoes": "i", "atributos": {"tipo_publico": "B2C"}},
        )
        assert r.status_code == 200
        eventos = [json.loads(ln[len("data: "):]) for ln in r.text.splitlines()
                   if ln.startswith("data: ")]
        assert eventos[-1]["tipo"] == "concluido"
        assert eventos[-1]["quantidade"] == 2

        r = await c.get("/personas")
        assert len(r.json()) == 2  # personas persistidas pelo worker
