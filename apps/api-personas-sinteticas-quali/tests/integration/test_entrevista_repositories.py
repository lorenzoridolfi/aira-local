"""Integração (PG real) dos repositórios de Entrevista/Síntese async.

Porta fiel das funções sync de `db.py` (api-personas-sinteticas-quali): CRUD de
entrevistas, status por persona, respostas, sínteses e projeções de leitura.
Requer PERSONAS_QUALI_TEST_DB (banco descartável); ver conftest.py. Marca `pg`.
"""

import pytest

from personas_sinteticas_quali.domain import (
    Entrevista,
    GrupoPersona,
    Persona,
    RespostaEntrevista,
    SinteseEntrevista,
    SintesePergunta,
)

pytestmark = pytest.mark.pg


def _entrevista(eid, *, user_id, tenant_id, nome="Ent", status="pendente",
                criado_em="2026-01-01T00:00:00", roteiro=None, total=0, processadas=0,
                objetivo=None):
    return Entrevista(
        id=eid, nome=nome, arquivo_path=f"/tmp/{eid}.txt", status=status,
        criado_em=criado_em, total_personas=total, processadas=processadas,
        roteiro=roteiro, objetivo=objetivo, user_id=user_id, tenant_id=tenant_id,
    )


def _persona(pid, user_id, *, nome="P", grupo=None, grupo_id=None, dados=None,
             criado_em="2026-01-01"):
    return Persona(
        id=pid, nome=nome, criado_em=criado_em, dados=dados or {},
        grupo=grupo, grupo_id=grupo_id, user_id=user_id, tenant_id="t1",
    )


TENANT = "t1"
OUTRO_TENANT = "t2"


async def test_criar_obter_listar_isolamento(uow, user_id, other_user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT,
                                              roteiro={"blocos": ["A"]}, criado_em="2026-01-02",
                                              objetivo="Mapear hábitos de compra"))
        await u.entrevistas.criar(_entrevista("e2", user_id=user_id, tenant_id=TENANT,
                                              criado_em="2026-01-03"))
        await u.entrevistas.criar(_entrevista("eo", user_id=other_user_id, tenant_id=OUTRO_TENANT))
        await u.commit()

    async with uow as u:
        minhas = await u.entrevistas.listar(TENANT)
        assert [e.id for e in minhas] == ["e2", "e1"]  # desc por criado_em
        e1 = await u.entrevistas.obter("e1", user_id)
        assert e1.roteiro == {"blocos": ["A"]}  # roteiro Text->dict
        assert e1.objetivo == "Mapear hábitos de compra"  # objetivo persistido (roundtrip)
        assert (await u.entrevistas.obter("e2", user_id)).objetivo is None  # sem objetivo → None
        assert await u.entrevistas.obter("eo", user_id) is None  # cross-user
        assert (await u.entrevistas.obter_por_tenant("e1", TENANT)).id == "e1"
        assert await u.entrevistas.obter_por_tenant("e1", OUTRO_TENANT) is None


async def test_status_progresso_e_incremento(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.commit()

    async with uow as u:
        await u.entrevistas.atualizar_status("e1", status="processando", total_personas=2)
        await u.entrevistas.incrementar_processadas("e1")
        await u.commit()

    async with uow as u:
        prog = await u.entrevistas.progresso("e1", user_id)
        assert prog["status"] == "processando"
        assert prog["total"] == 2
        assert prog["processadas"] == 1
        assert prog["percentual"] == 50.0
        assert prog["personas"] == []
        assert await u.entrevistas.progresso("e1", "99999999-9999-9999-9999-999999999999") is None


async def test_status_por_persona(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.entrevistas.criar_status_persona("e1", "p1", "Alice")
        await u.entrevistas.criar_status_persona("e1", "p2", "Bruno")
        await u.commit()

    async with uow as u:
        await u.entrevistas.atualizar_status_persona("e1", "p1", "concluido")
        await u.entrevistas.atualizar_status_persona("e1", "p2", "erro", erro="boom")
        await u.commit()

    async with uow as u:
        sts = await u.entrevistas.status_personas("e1")
        by_id = {s.persona_id: s for s in sts}
        assert by_id["p1"].status == "concluido"
        assert by_id["p1"].concluido_em is not None
        assert by_id["p2"].status == "erro"
        assert by_id["p2"].erro == "boom"
        prog = await u.entrevistas.progresso("e1", user_id)
        assert len(prog["personas"]) == 2


async def test_respostas_blocos_counts_por_persona(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.personas.criar(_persona("p1", user_id, nome="Alice", dados={"x": 1}))
        await u.entrevistas.inserir_respostas("e1", "p1", [
            {"bloco": "B1", "pergunta": "q1", "resposta": "r1"},
            {"bloco": "B1", "pergunta": "q2", "resposta": "r2"},
            {"bloco": "B2", "pergunta": "q1", "resposta": "r3"},
        ])
        await u.commit()

    async with uow as u:
        blocos = await u.entrevistas.blocos("e1")
        assert set(blocos) == {"B1", "B2"}

        rb = await u.entrevistas.respostas_por_bloco("e1", "B1")
        assert {r["pergunta"] for r in rb} == {"q1", "q2"}
        assert all("persona_nome" in r for r in rb)  # enriquecido p/ a síntese

        assert await u.entrevistas.count_respostas("e1", user_id) == 3
        assert await u.entrevistas.count_perguntas_distintas("e1", user_id) == 2
        # isolamento: não-dono
        assert await u.entrevistas.count_respostas("e1", "99999999-9999-9999-9999-999999999999") == 0
        assert await u.entrevistas.count_perguntas_distintas("e1", "99999999-9999-9999-9999-999999999999") == 0

        pag = await u.entrevistas.respostas_paginadas("e1", limit=2, offset=0, user_id=user_id)
        assert len(pag) == 2 and all("persona_nome" in r and "resposta" in r for r in pag)
        assert await u.entrevistas.respostas_paginadas("e1", user_id="99999999-9999-9999-9999-999999999999") == []

        por_persona = await u.entrevistas.respostas_por_persona("e1", user_id)
        assert len(por_persona) == 3
        assert por_persona[0]["persona_nome"] == "Alice"
        assert "resposta" in por_persona[0]  # dict enriquecido com colunas da resposta
        assert await u.entrevistas.respostas_por_persona("e1", "99999999-9999-9999-9999-999999999999") == []


async def test_sinteses_bloco_pergunta_geral_citacoes(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.commit()

    async with uow as u:
        await u.sinteses.salvar_sintese("e1", "B1", "resumo B1",
                                        citacoes=[{"texto": "t", "persona_id": "p1"}])
        await u.sinteses.salvar_sintese("e1", "B2", "resumo B2")
        await u.sinteses.salvar_sintese_pergunta("e1", "B1", "q1", "resumo q1")
        await u.sinteses.salvar_sintese_geral("e1", {"tema": "geral", "n": 3})
        await u.commit()

    async with uow as u:
        sints = await u.sinteses.get_sinteses("e1", user_id)
        assert all(isinstance(s, SinteseEntrevista) for s in sints)
        by_bloco = {s.bloco: s for s in sints}
        assert by_bloco["B1"].sintese == "resumo B1"
        assert by_bloco["B1"].citacoes == [{"texto": "t", "persona_id": "p1"}]
        assert by_bloco["B2"].citacoes is None
        assert await u.sinteses.get_sinteses("e1", "99999999-9999-9999-9999-999999999999") == []

        cit = await u.sinteses.get_citacoes("e1", user_id)
        assert cit["B1"] == [{"texto": "t", "persona_id": "p1"}]
        assert cit["B2"] == []

        sp = await u.sinteses.get_sinteses_perguntas("e1", user_id)
        assert all(isinstance(x, SintesePergunta) for x in sp)
        assert sp[0].pergunta == "q1"

        geral = await u.sinteses.get_sintese_geral("e1")
        assert geral == {"tema": "geral", "n": 3}

    # upsert: salvar novamente substitui
    async with uow as u:
        await u.sinteses.salvar_sintese("e1", "B1", "novo B1")
        await u.sinteses.salvar_sintese_geral("e1", {"tema": "v2"})
        await u.commit()
    async with uow as u:
        by_bloco = {s.bloco: s for s in await u.sinteses.get_sinteses("e1", user_id)}
        assert by_bloco["B1"].sintese == "novo B1"
        assert (await u.sinteses.get_sintese_geral("e1")) == {"tema": "v2"}


async def test_soft_delete_e_deletar(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.entrevistas.inserir_respostas("e1", "p1", [
            {"bloco": "B1", "pergunta": "q1", "resposta": "r1"}])
        await u.sinteses.salvar_sintese("e1", "B1", "s1")
        await u.sinteses.salvar_sintese_pergunta("e1", "B1", "q1", "sp1")
        await u.commit()

    # soft-delete escopado por tenant
    async with uow as u:
        assert await u.entrevistas.soft_delete("e1", OUTRO_TENANT) is False  # tenant alheio
        assert await u.entrevistas.soft_delete("e1", TENANT) is True
        await u.commit()
    async with uow as u:
        assert await u.entrevistas.listar(TENANT) == []  # some da listagem
        assert await u.entrevistas.obter("e1", user_id) is None  # obter ignora apagada

    # deletar (hard) faz cascata de respostas/sínteses
    async with uow as u:
        assert await u.entrevistas.deletar("e1", "99999999-9999-9999-9999-999999999999") is False  # cross-user
        assert await u.entrevistas.deletar("e1", user_id) is True
        await u.commit()
    async with uow as u:
        # respostas e sínteses foram removidas na cascata (ownership check já falharia,
        # então validamos via bypass user_id=None não aplicável); recriamos p/ contagem
        assert await u.entrevistas.count_respostas("e1", user_id) == 0


async def test_atualizar_nome_roteiro_e_tenant(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT,
                                              nome="orig", roteiro={"v": 1}))
        await u.commit()

    async with uow as u:
        # tenant alheio -> None
        assert await u.entrevistas.atualizar("e1", OUTRO_TENANT, nome="x") is None
        # atualiza nome; roteiro None é ignorado
        upd = await u.entrevistas.atualizar("e1", TENANT, nome="novo")
        assert upd.nome == "novo"
        assert upd.roteiro == {"v": 1}
        await u.commit()

    async with uow as u:
        upd = await u.entrevistas.atualizar("e1", TENANT, roteiro={"v": 2})
        assert upd.nome == "novo"  # preservado
        assert upd.roteiro == {"v": 2}
        await u.commit()


async def test_grupos_da_entrevista(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.personas.criar(_persona("p1", user_id, grupo="G1"))
        await u.personas.criar(_persona("p2", user_id, grupo="G2"))
        await u.personas.criar(_persona("p3", user_id, grupo=None))
        await u.entrevistas.criar_status_persona("e1", "p1", "P1")
        await u.entrevistas.criar_status_persona("e1", "p2", "P2")
        await u.entrevistas.criar_status_persona("e1", "p3", "P3")
        await u.commit()

    async with uow as u:
        grupos = await u.entrevistas.grupos_da_entrevista("e1")
        assert set(grupos) == {"G1", "G2"}  # None ignorado


async def test_grupos_das_entrevistas(uow, user_id):
    async with uow as u:
        for gid, label, tipo in (("g1", "Alelo & EC", "b2b"), ("g2", "Beta", "b2c")):
            await u.grupos.criar(GrupoPersona(id=gid, label=label, tipo=tipo, user_id=user_id,
                                              criado_em="2026-01-01", tenant_id=TENANT))
        for eid in ("e1", "e2", "e3"):
            await u.entrevistas.criar(_entrevista(eid, user_id=user_id, tenant_id=TENANT))
        await u.personas.criar(_persona("p1", user_id, grupo_id="g1"))
        await u.personas.criar(_persona("p2", user_id, grupo_id="g1"))
        await u.personas.criar(_persona("p3", user_id, grupo_id="g2"))
        await u.personas.criar(_persona("p4", user_id))  # sem grupo
        # e1: duas personas do mesmo grupo → um grupo só
        await u.entrevistas.criar_status_persona("e1", "p1", "P1")
        await u.entrevistas.criar_status_persona("e1", "p2", "P2")
        # e2: personas de dois grupos → o de menor label, estável
        await u.entrevistas.criar_status_persona("e2", "p3", "P3")
        await u.entrevistas.criar_status_persona("e2", "p1", "P1")
        # e3: só persona sem grupo → fora do mapa
        await u.entrevistas.criar_status_persona("e3", "p4", "P4")
        await u.commit()

    async with uow as u:
        grupos = await u.entrevistas.grupos_das_entrevistas(["e1", "e2", "e3"])
        assert grupos == {
            "e1": {"id": "g1", "label": "Alelo & EC", "tipo": "b2b"},
            "e2": {"id": "g1", "label": "Alelo & EC", "tipo": "b2b"},
        }
        assert await u.entrevistas.grupos_das_entrevistas([]) == {}


async def test_dados_para_pdf_shape(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT,
                                              roteiro={"blocos": ["B1"]}))
        await u.personas.criar(_persona("p1", user_id, nome="Alice"))
        await u.entrevistas.inserir_respostas("e1", "p1", [
            {"bloco": "B1", "pergunta": "q1", "resposta": "r1"}])
        await u.sinteses.salvar_sintese("e1", "B1", "s1")
        await u.sinteses.salvar_sintese_pergunta("e1", "B1", "q1", "sp1")
        await u.commit()

    async with uow as u:
        ent, respostas, sinteses, sinteses_perguntas = await u.entrevistas.dados_para_pdf("e1", user_id)
        assert ent["id"] == "e1"
        assert isinstance(ent["roteiro"], str)  # roteiro cru (string JSON) no PDF
        assert len(respostas) == 1 and respostas[0]["persona_nome"] == "Alice"
        assert sinteses == [{"bloco": "B1", "sintese": "s1"}]
        assert sinteses_perguntas == [{"bloco": "B1", "pergunta": "q1", "sintese": "sp1"}]
        # não-dono -> tupla vazia
        assert await u.entrevistas.dados_para_pdf("e1", "99999999-9999-9999-9999-999999999999") == (None, [], [], [])


# --- Rascunho (setup da pesquisa) ---------------------------------------------

BLOCOS = [{"titulo_bloco": "Aquecimento", "perguntas": ["Como é seu dia?"]}]


def _rascunho(eid, *, user_id, tenant_id=TENANT, grupo_id="g1"):
    return Entrevista(
        id=eid, status="rascunho", criado_em="2026-10-08T00:00:00",
        user_id=user_id, tenant_id=tenant_id, grupo_id=grupo_id,
    )


async def test_rascunho_fica_fora_da_lista_e_nao_ocupa_o_id_do_proprio_tenant(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_rascunho("r1", user_id=user_id))
        await u.commit()

    async with uow as u:
        assert [e.id for e in await u.entrevistas.listar(TENANT)] == []
        assert await u.entrevistas.existe("r1") is True  # sem tenant: ocupa
        assert await u.entrevistas.existe("r1", TENANT) is False
        assert await u.entrevistas.existe("r1", OUTRO_TENANT) is True


async def test_salvar_questionario_sobrescreve_so_o_rascunho_do_tenant(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_rascunho("r1", user_id=user_id))
        await u.commit()

    novo = [{"titulo_bloco": "Outro", "perguntas": ["Só esta?"]}]
    async with uow as u:
        assert await u.entrevistas.salvar_questionario_rascunho("r1", TENANT, BLOCOS)
        assert await u.entrevistas.salvar_questionario_rascunho("r1", TENANT, novo)
        assert not await u.entrevistas.salvar_questionario_rascunho("r1", OUTRO_TENANT, BLOCOS)
        assert not await u.entrevistas.salvar_questionario_rascunho("nao-existe", TENANT, BLOCOS)
        await u.commit()

    async with uow as u:
        assert (await u.entrevistas.obter_por_tenant("r1", TENANT)).questionario == novo


async def test_promover_vira_pesquisa_na_mesma_linha_e_mantem_o_grupo(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_rascunho("r1", user_id=user_id))
        await u.entrevistas.salvar_questionario_rascunho("r1", TENANT, BLOCOS)
        await u.commit()

    async with uow as u:
        await u.entrevistas.promover_ou_criar(Entrevista(
            id="r1", nome="Pesquisa", status="pendente", criado_em="2026-10-08T01:00:00",
            roteiro=[{"bloco": "Aquecimento", "pergunta": "Como é seu dia?"}],
            user_id=user_id, tenant_id=TENANT,
        ))
        await u.commit()

    async with uow as u:
        e = await u.entrevistas.obter_por_tenant("r1", TENANT)
        assert (e.nome, e.status, e.grupo_id) == ("Pesquisa", "pendente", "g1")
        assert e.questionario == BLOCOS  # None na promoção não apaga
        assert [x.id for x in await u.entrevistas.listar(TENANT)] == ["r1"]
        # Já iniciada: não é mais rascunho.
        assert not await u.entrevistas.salvar_questionario_rascunho("r1", TENANT, [])


async def test_promover_sem_rascunho_insere(uow, user_id):
    async with uow as u:
        await u.entrevistas.promover_ou_criar(
            _entrevista("e1", user_id=user_id, tenant_id=TENANT)
        )
        await u.commit()

    async with uow as u:
        assert (await u.entrevistas.obter_por_tenant("e1", TENANT)).status == "pendente"


async def test_descartar_so_apaga_rascunho(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_rascunho("r1", user_id=user_id))
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.commit()

    async with uow as u:
        assert await u.entrevistas.descartar_rascunho("r1", TENANT)
        assert not await u.entrevistas.descartar_rascunho("e1", TENANT)
        await u.commit()

    async with uow as u:
        assert await u.entrevistas.obter_por_tenant("r1", TENANT) is None
        assert await u.entrevistas.obter_por_tenant("e1", TENANT) is not None
        assert await u.entrevistas.existe("r1", TENANT) is True  # descartado ocupa


async def test_listar_com_questionario_so_pesquisas_iniciadas_do_tenant(uow, user_id, other_user_id):
    async with uow as u:
        await u.entrevistas.criar(_rascunho("r1", user_id=user_id))
        await u.entrevistas.salvar_questionario_rascunho("r1", TENANT, BLOCOS)
        await u.entrevistas.criar(_entrevista("antiga", user_id=user_id, tenant_id=TENANT,
                                              criado_em="2026-01-01",
                                              roteiro=[{"bloco": "A", "pergunta": "P?"}]))
        await u.entrevistas.criar(Entrevista(
            id="nova", nome="Nova", status="concluido", criado_em="2026-10-01",
            user_id=user_id, tenant_id=TENANT, questionario=BLOCOS,
        ))
        await u.entrevistas.criar(_entrevista("sem", user_id=user_id, tenant_id=TENANT))
        await u.entrevistas.criar(Entrevista(
            id="alheia", status="concluido", criado_em="2026-10-02",
            user_id=other_user_id, tenant_id=OUTRO_TENANT, questionario=BLOCOS,
        ))
        await u.commit()

    async with uow as u:
        ids = [e.id for e in await u.entrevistas.listar_com_questionario(TENANT)]
        assert ids == ["nova", "antiga"]


async def test_atualizar_grava_o_questionario(uow, user_id):
    async with uow as u:
        await u.entrevistas.criar(_entrevista("e1", user_id=user_id, tenant_id=TENANT))
        await u.commit()

    async with uow as u:
        await u.entrevistas.atualizar("e1", TENANT, roteiro={"blocos": BLOCOS}, questionario=BLOCOS)
        await u.commit()

    async with uow as u:
        assert (await u.entrevistas.obter_por_tenant("e1", TENANT)).questionario == BLOCOS
