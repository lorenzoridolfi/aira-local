"""Integração (PG real) dos repositórios/UoW async — CRUD, isolamento, agregações.

Requer PERSONAS_QUALI_TEST_DB (banco descartável); ver conftest.py. Marca `pg`.
"""

import pytest
from sqlalchemy import text

from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as EntrevistaORM,
    EntrevistaPersonaStatus as StatusORM,
)
from personas_sinteticas_quali.domain import Entrevista, GrupoPersona, Persona

pytestmark = pytest.mark.pg


def _persona(pid, user_id, *, dados=None, grupo=None, grupo_id=None, nome="P", criado_em="2026-01-01T00:00:00"):
    return Persona(
        id=pid, nome=nome, criado_em=criado_em, dados=dados or {},
        grupo=grupo, grupo_id=grupo_id, user_id=user_id,
    )


async def test_persona_crud_and_isolation(uow, user_id, other_user_id):
    async with uow as u:
        await u.personas.criar(_persona("p1", user_id, criado_em="2026-01-01"))
        await u.personas.criar(_persona("p2", user_id, criado_em="2026-01-02"))
        await u.personas.criar(_persona("po", other_user_id))
        await u.commit()

    async with uow as u:
        minhas = await u.personas.listar(user_id)
        assert [p.id for p in minhas] == ["p2", "p1"]  # ordem desc por criado_em
        assert await u.personas.obter("po", user_id) is None  # cross-user
        assert (await u.personas.obter("p1", user_id)).id == "p1"

    async with uow as u:
        assert await u.personas.deletar("p1", other_user_id) is False  # cross-user
        assert await u.personas.deletar("p1", user_id) is True
        await u.commit()

    async with uow as u:
        assert len(await u.personas.listar(user_id)) == 1


async def test_persona_dados_roundtrip(uow, user_id):
    dados = {"demografia": {"genero": "F", "idade": 30}, "prompt_simulacao": "prompt X"}
    async with uow as u:
        await u.personas.criar(_persona("p1", user_id, dados=dados))
        await u.commit()
    async with uow as u:
        p = await u.personas.obter("p1", user_id)
        assert p.dados["demografia"]["idade"] == 30
        assert p.prompt_simulacao == "prompt X"  # derivado de dados
        assert p.detalhe()["personalidade"]["ocean"]["openness"] == 0.5


async def test_persona_com_byte_nul_persiste_saneada(uow, user_id):
    """Regressão do incidente 19/08/2026 (T3, RF-02).

    Antes do saneamento este INSERT morria com
    `asyncpg.exceptions.CharacterNotInRepertoireError: invalid byte sequence for
    encoding "UTF8": 0x00` e a persona era perdida depois de ~130 s de LLM já pagos.
    O byte chega em coluna de TEXTO PURO — `prompt_simulacao` acima de tudo.
    """
    nul = "\x00"
    async with uow as u:
        await u.personas.criar(
            _persona(
                "p-nul",
                user_id,
                nome=f"Maria{nul}na",
                grupo=f"Batalha{nul}dores",
                dados={"prompt_simulacao": f"Voce e Mariana.{nul} Responda."},
            )
        )
        await u.commit()

    async with uow as u:
        p = await u.personas.obter("p-nul", user_id)
        assert p.nome == "Mariana"
        assert p.grupo == "Batalhadores"
        assert p.prompt_simulacao == "Voce e Mariana. Responda."


async def test_bulk_delete_and_bulk_grupo(uow, user_id, other_user_id):
    async with uow as u:
        for i in range(3):
            await u.personas.criar(_persona(f"p{i}", user_id))
        await u.personas.criar(_persona("po", other_user_id))
        await u.commit()
    async with uow as u:
        n = await u.personas.bulk_grupo(["p0", "p1", "po"], "GrupoX", user_id)
        assert n == 2  # 'po' é de outro usuário → não afeta
        await u.commit()
    async with uow as u:
        n = await u.personas.bulk_delete(["p0", "p1", "p2"], user_id)
        assert n == 3
        await u.commit()


async def test_bulk_delete_cascateia_filhos_de_entrevista(uow, user_id):
    """Persona já entrevistada (respostas + status) deve ser excluída em massa
    sem violar o FK RESTRICT — as linhas-filhas caem na mesma transação."""
    async with uow as u:
        await u.personas.criar(_persona("p1", user_id))
        await u.personas.criar(_persona("p2", user_id))
        await u.entrevistas.criar(
            Entrevista(
                id="e1", nome="Ent", arquivo_path="/tmp/e1.txt", status="concluido",
                criado_em="2026-01-01T00:00:00", total_personas=1, processadas=1,
                roteiro=None, user_id=user_id, tenant_id="t1",
            )
        )
        await u.entrevistas.inserir_respostas("e1", "p1", [
            {"bloco": "B1", "pergunta": "q1", "resposta": "r1"},
        ])
        await u.entrevistas.criar_status_persona("e1", "p1", "P")
        await u.commit()

    async with uow as u:
        n = await u.personas.bulk_delete(["p1", "p2"], user_id)
        assert n == 2
        await u.commit()

    async with uow as u:
        assert await u.personas.obter("p1", user_id) is None
        assert await u.entrevistas.count_respostas("e1", user_id) == 0


async def test_deletar_cascateia_filhos_de_entrevista(uow, user_id):
    """Delete individual de persona entrevistada também cascateia as filhas."""
    async with uow as u:
        await u.personas.criar(_persona("p1", user_id))
        await u.entrevistas.criar(
            Entrevista(
                id="e1", nome="Ent", arquivo_path="/tmp/e1.txt", status="concluido",
                criado_em="2026-01-01T00:00:00", total_personas=1, processadas=1,
                roteiro=None, user_id=user_id, tenant_id="t1",
            )
        )
        await u.entrevistas.inserir_respostas("e1", "p1", [
            {"bloco": "B1", "pergunta": "q1", "resposta": "r1"},
        ])
        await u.entrevistas.criar_status_persona("e1", "p1", "P")
        await u.commit()

    async with uow as u:
        assert await u.personas.deletar("p1", user_id) is True
        await u.commit()

    async with uow as u:
        assert await u.personas.obter("p1", user_id) is None
        assert await u.entrevistas.count_respostas("e1", user_id) == 0


async def test_atualizar_calibracao(uow, user_id):
    async with uow as u:
        await u.personas.criar(_persona("p1", user_id, dados={"a": 1}))
        await u.commit()
    async with uow as u:
        await u.personas.atualizar_calibracao("p1", {"a": 2, "b": 3}, "novo prompt", user_id)
        await u.commit()
    async with uow as u:
        p = await u.personas.obter("p1", user_id)
        assert p.dados == {"a": 2, "b": 3}
        assert p.prompt_simulacao == "novo prompt"


async def test_grupo_listar_aggregations(uow, user_id):
    async with uow as u:
        g = await u.grupos.criar(
            GrupoPersona(id="g1", label="Grupo 1", tipo="b2c", user_id=user_id, criado_em="2026-01-01",
                         tags=["t1", "t2"], attributes={"k": "v"}, tenant_id="t1")
        )
        await u.personas.criar(_persona("p1", user_id, grupo_id="g1"))
        await u.personas.criar(_persona("p2", user_id, grupo_id="g1"))
        await u.commit()
    async with uow as u:
        grupos = await u.grupos.listar("t1")  # listagem por tenant
        assert len(grupos) == 1
        row = grupos[0]
        assert row["id"] == "g1"
        assert row["tipo"] == "b2c"
        assert row["tags"] == ["t1", "t2"]
        assert row["attributes"] == {"k": "v"}
        assert set(row["persona_ids"]) == {"p1", "p2"}
        assert row["sample_count"] == 2
        # isolamento por tenant: outro tenant não enxerga o grupo
        assert await u.grupos.listar("outro-tenant") == []


async def test_grupo_crud_and_delete_disassociates(uow, user_id):
    async with uow as u:
        await u.grupos.criar(
            GrupoPersona(id="g1", label="G", tipo="b2b", user_id=user_id,
                         criado_em="2026-01-01", tenant_id="t1")
        )
        await u.personas.criar(_persona("p1", user_id, grupo_id="g1"))
        await u.commit()
    async with uow as u:
        # Escopo por tenant: outro tenant não edita; o tenant dono edita.
        assert await u.grupos.atualizar("g1", "outro-tenant", label="X") is None
        upd = await u.grupos.atualizar("g1", "t1", label="Novo", tags=["x"])
        assert upd.label == "Novo"
        assert upd.tags == ["x"]
        assert upd.atualizado_em is not None
        await u.commit()
    async with uow as u:
        assert await u.grupos.deletar("g1", "outro-tenant") is False  # cross-tenant
        assert await u.grupos.deletar("g1", "t1") is True
        await u.commit()
    async with uow as u:
        assert await u.grupos.obter("g1", user_id) is None
        p = await u.personas.obter("p1", user_id)
        assert p.grupo_id is None  # desassociada


async def test_preview_salvar_replaces_and_crud(uow, user_id):
    async with uow as u:
        await u.previews.salvar([{"nome": "A"}, {"nome": "B"}], instrucoes="i", grupo="g", user_id=user_id)
        await u.commit()
    async with uow as u:
        previews = await u.previews.listar(user_id)
        assert [p.perfil["nome"] for p in previews] == ["A", "B"]
        pid = previews[0].id
    async with uow as u:
        # salvar substitui os previews do usuário
        await u.previews.salvar([{"nome": "C"}], user_id=user_id)
        await u.commit()
    async with uow as u:
        previews = await u.previews.listar(user_id)
        assert [p.perfil["nome"] for p in previews] == ["C"]
        assert await u.previews.atualizar(previews[0].id, {"nome": "C2"}, user_id) is True
        await u.commit()
    async with uow as u:
        assert (await u.previews.listar(user_id))[0].perfil["nome"] == "C2"
        assert await u.previews.limpar(user_id) == 1
        await u.commit()
    async with uow as u:
        assert await u.previews.listar(user_id) == []


async def test_em_pesquisa_ativa_helpers(uow, user_id):
    async with uow as u:
        await u.personas.criar(_persona("p1", user_id, grupo_id="g1"))
        await u.personas.criar(_persona("p2", user_id))
        u._session.add(EntrevistaORM(id="e1", status="processando", user_id=user_id, tenant_id="t"))
        u._session.add(StatusORM(id="s1", entrevista_id="e1", persona_id="p1"))
        await u.commit()
    async with uow as u:
        bloqueadas = await u.personas.ids_em_pesquisa_ativa(["p1", "p2"])
        assert bloqueadas == ["p1"]
        ativas = await u.grupos.entrevistas_ativas_do_grupo("g1")
        assert ativas == ["e1"]


# --- resolução MJV (casa por public.users.id, o valor que chega em x-user-sub) --

MJV_USER_ID = "11111111-1111-1111-1111-111111111111"
CUSTOMER_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
CUSTOMER_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


async def _seed_mjv(sessionmaker_):
    """MJV user atribuído a A (antigo) e a B (recente) — B é o default esperado."""
    async with sessionmaker_() as s:
        await s.execute(
            text(
                "INSERT INTO public.users (id, email, keycloak_id, tenant_id) "
                "VALUES (CAST(:uid AS uuid), 'mjv@x.com', 'google-sub-xyz', 'tenant-mjv') "
                # O conftest já semeia os donos das fixtures (a FK real exige que
                # existam); aqui o cenário MJV reescreve os campos que lhe importam.
                "ON CONFLICT (id) DO UPDATE SET "
                "email = EXCLUDED.email, keycloak_id = EXCLUDED.keycloak_id, "
                "tenant_id = EXCLUDED.tenant_id"
            ),
            {"uid": MJV_USER_ID},
        )
        await s.execute(
            text(
                "INSERT INTO public.mjv_customer_assignments "
                "(id, mjv_user_id, customer_id, assigned_at) VALUES "
                "(gen_random_uuid(), CAST(:uid AS uuid), CAST(:a AS uuid), now() - interval '2 days'), "
                "(gen_random_uuid(), CAST(:uid AS uuid), CAST(:b AS uuid), now())"
            ),
            {"uid": MJV_USER_ID, "a": CUSTOMER_A, "b": CUSTOMER_B},
        )
        await s.commit()


async def test_mjv_atribuido_casa_por_user_id(uow, sessionmaker_):
    await _seed_mjv(sessionmaker_)
    assert await uow.users.mjv_atribuido(MJV_USER_ID, CUSTOMER_A) is True
    assert await uow.users.mjv_atribuido(MJV_USER_ID, CUSTOMER_B) is True


async def test_mjv_atribuido_falso_para_customer_alheio(uow, sessionmaker_):
    await _seed_mjv(sessionmaker_)
    outro = "cccccccc-cccc-cccc-cccc-cccccccccccc"
    assert await uow.users.mjv_atribuido(MJV_USER_ID, outro) is False


async def test_mjv_atribuido_nao_casa_pelo_keycloak_id(uow, sessionmaker_):
    # Regressão do defeito que motivou a feature: o `sub` do token é o
    # public.users.id, NÃO o keycloak_id (que guarda o sub do Google).
    await _seed_mjv(sessionmaker_)
    assert await uow.users.mjv_atribuido("google-sub-xyz", CUSTOMER_A) is False


async def test_mjv_atribuido_com_sub_nao_uuid_nao_derruba(uow, sessionmaker_):
    await _seed_mjv(sessionmaker_)
    assert await uow.users.mjv_atribuido("nao-e-uuid", CUSTOMER_A) is False


async def test_customer_default_mjv_pega_o_mais_recente(uow, sessionmaker_):
    await _seed_mjv(sessionmaker_)
    assert await uow.users.customer_default_mjv(MJV_USER_ID) == CUSTOMER_B


async def test_customer_default_mjv_sem_atribuicao(uow, sessionmaker_):
    await _seed_mjv(sessionmaker_)
    sem_atribuicao = "dddddddd-dddd-dddd-dddd-dddddddddddd"
    assert await uow.users.customer_default_mjv(sem_atribuicao) is None
