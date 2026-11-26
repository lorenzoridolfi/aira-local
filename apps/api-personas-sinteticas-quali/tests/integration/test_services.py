"""Integração (PG) dos services de aplicação — CRUD, 404/409, geração preview."""

from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.grupo_service import GrupoService
from personas_sinteticas_quali.application.persona_service import PersonaService
from personas_sinteticas_quali.application.preview_service import PreviewService
from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as EntrevistaORM,
    EntrevistaPersonaStatus as StatusORM,
    Persona as PersonaORM,
)
from personas_sinteticas_quali.domain import (
    GrupoNaoEncontrado,
    PayloadVazio,
    PersonaEmEntrevistaAtiva,
    PersonaNaoEncontrada,
    PreviewNaoEncontrado,
)

pytestmark = pytest.mark.pg


# --- PersonaService ----------------------------------------------------------

async def test_persona_salvar_listar_obter(uow, user_id):
    svc = PersonaService(uow)
    out = await svc.salvar("Ana", {"demografia": {"genero": "F", "idade": 30}}, user_id)
    assert out["nome"] == "Ana" and out["id"]

    lst = await svc.listar(user_id)
    assert lst[0]["id"] == out["id"]
    assert lst[0]["genero"] == "F"

    det = await svc.obter(out["id"], user_id)
    assert det["id"] == out["id"]
    assert det["personalidade"]["ocean"]["openness"] == 0.5


async def test_persona_obter_404(uow, user_id):
    with pytest.raises(PersonaNaoEncontrada):
        await PersonaService(uow).obter("nope", user_id)


async def test_persona_deletar_404_e_sucesso(uow, user_id):
    svc = PersonaService(uow)
    out = await svc.salvar("X", {}, user_id)
    with pytest.raises(PersonaNaoEncontrada):
        await svc.deletar(out["id"], "99999999-9999-9999-9999-999999999999")
    assert (await svc.deletar(out["id"], user_id))["status"] == "ok"


async def test_persona_deletar_409_em_pesquisa_ativa(uow, user_id):
    svc = PersonaService(uow)
    out = await svc.salvar("X", {}, user_id)
    async with uow as u:
        u._session.add(EntrevistaORM(id="e1", status="processando", user_id=user_id, tenant_id="t"))
        u._session.add(StatusORM(id="s1", entrevista_id="e1", persona_id=out["id"]))
        await u.commit()
    with pytest.raises(PersonaEmEntrevistaAtiva) as ei:
        await svc.deletar(out["id"], user_id)
    assert ei.value.personas_bloqueadas == [out["id"]]


async def test_persona_bulk(uow, user_id):
    svc = PersonaService(uow)
    ids = [(await svc.salvar(f"P{i}", {}, user_id))["id"] for i in range(3)]
    with pytest.raises(PayloadVazio):
        await svc.bulk_delete([], user_id)
    assert (await svc.bulk_grupo(ids, "G", user_id))["atualizadas"] == 3
    assert (await svc.bulk_delete(ids, user_id))["deletadas"] == 3


async def test_persona_atualizar_grupo_404(uow, user_id):
    with pytest.raises(PersonaNaoEncontrada):
        await PersonaService(uow).atualizar_grupo_persona("nope", "G", user_id)


# --- GrupoService ------------------------------------------------------------

async def test_grupo_crud(uow, user_id):
    svc = GrupoService(uow)
    tenant_id = "t1"
    g = await svc.criar(label="Grupo", tipo="b2c", user_id=user_id, tenant_id=tenant_id, tags=["t"])
    assert g["tipo"] == "b2c"

    lst = await svc.listar(tenant_id)  # listagem por tenant
    assert lst[0]["id"] == g["id"]

    upd = await svc.atualizar(g["id"], tenant_id, user_id, label="Novo")
    assert upd["label"] == "Novo"

    assert (await svc.deletar(g["id"], tenant_id, user_id))["status"] == "ok"


async def test_grupo_404(uow, user_id):
    svc = GrupoService(uow)
    with pytest.raises(GrupoNaoEncontrado):
        await svc.atualizar("nope", "t1", user_id, label="X")
    with pytest.raises(GrupoNaoEncontrado):
        await svc.deletar("nope", "t1", user_id)


async def test_grupo_deletar_409_pesquisa_ativa(uow, user_id):
    gsvc, psvc = GrupoService(uow), PersonaService(uow)
    g = await gsvc.criar(label="G", tipo="b2c", user_id=user_id, tenant_id="t1")
    async with uow as u:
        u._session.add(PersonaORM(
            id="p1", user_id=user_id, grupo_id=g["id"], tenant_id="t", criado_em="2026-01-01"))
        u._session.add(EntrevistaORM(id="e1", status="processando", user_id=user_id, tenant_id="t"))
        u._session.add(StatusORM(id="s1", entrevista_id="e1", persona_id="p1"))
        await u.commit()
    with pytest.raises(PersonaEmEntrevistaAtiva):
        await gsvc.deletar(g["id"], "t1", user_id)


# --- PreviewService ----------------------------------------------------------

def _fake_lista(n):
    demo = {
        "nome_completo": "P", "genero": "M", "idade": 30, "cidade": "SP", "estado": "SP",
        "escolaridade": "Superior completo", "classe_social": "B2", "estado_civil": "Solteiro",
        "profissao": "Dev", "cargo": "", "renda_familiar": "R$ 5.000",
    }
    def persona(i):
        d = dict(demo, nome_completo=f"P{i}")
        return SimpleNamespace(
            demografia=SimpleNamespace(model_dump=lambda d=d: dict(d)),
            narrativa=SimpleNamespace(frase_axioma="a", descricao="d", ganhos=[], dores=[], necessidades=[]),
            atributos_comportamentais=[], b2b=SimpleNamespace(model_dump=lambda: {}),
        )
    return SimpleNamespace(personas=[persona(i) for i in range(n)])


class _FakeLLM:
    model = "gpt-4o"

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        return "{}"

    async def structured(self, messages, response_model, **kw):
        return _fake_lista(2)


async def test_preview_gerar_listar_e_crud(uow, user_id):
    svc = PreviewService(uow)
    perfis = await svc.gerar_preview(
        2, "instr", llm=_FakeLLM(), atributos={"tipo_publico": "B2C"}, user_id=user_id
    )
    assert len(perfis) == 2

    previews = await svc.listar(user_id)
    assert len(previews) == 2
    pid = previews[0]["id"]

    assert (await svc.atualizar(pid, {"nome": "Z"}, user_id))["status"] == "ok"
    with pytest.raises(PreviewNaoEncontrado):
        await svc.atualizar("nope", {}, user_id)
    assert (await svc.deletar(pid, user_id))["status"] == "ok"
    with pytest.raises(PreviewNaoEncontrado):
        await svc.deletar("nope", user_id)
    assert (await svc.limpar(user_id))["status"] == "ok"
    assert await svc.listar(user_id) == []
