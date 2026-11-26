"""Integração (PG real) do EntrevistaService async.

Porta fiel do `services/entrevista.py` (api-personas-sinteticas-quali): fluxo v2
SSE (processamento paralelo + progresso), progresso, resultados/amostra (shapes
idênticos ao original — o frontend depende), ordenação de blocos e CRUD.

Requer PERSONAS_QUALI_TEST_DB (banco descartável); ver conftest.py. Marca `pg`.
"""

from __future__ import annotations

import dataclasses
import json

import pytest

from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.domain import (
    EntrevistaNaoEncontrada,
    PayloadVazio,
    Persona,
)

pytestmark = pytest.mark.pg

TENANT = "t-quali"
OUTRO_TENANT = "t-outro"

PERGUNTAS = [
    {"bloco": "Bloco A", "pergunta": "O que você acha de X?"},
    {"bloco": "Bloco B", "pergunta": "Como você usa Y?"},
]

# Respostas que o FakeLLM devolve. A entrevista é por bloco (PC-09) e casa cada
# pergunta do bloco pelo texto, então o mesmo array serve aos dois blocos.
_RESPOSTAS_LLM = [
    {"bloco": "Bloco A", "pergunta": "O que você acha de X?", "resposta": "Acho ótimo."},
    {"bloco": "Bloco B", "pergunta": "Como você usa Y?", "resposta": "Uso todo dia."},
]


class _FakeLLM:
    """Dublê do port LLMClient: chat devolve um JSON array de respostas."""

    model = "gpt-4o"

    def is_reasoning(self) -> bool:
        return False

    async def chat(self, messages, *, temperature=None, max_tokens=None,
                   json_mode=False, retries=3, exigir_completa=False) -> str:
        return json.dumps(_RESPOSTAS_LLM, ensure_ascii=False)

    async def structured(self, messages, response_model, *, temperature=None, retries=3):
        raise AssertionError("structured não deveria ser chamado neste fluxo")


def _dados(*, genero="Feminino", idade=30, escolaridade="Superior", habito="Netflix"):
    return {
        "prompt_simulacao": "S" * 150,  # >100 chars → caminho prompt calibrado
        "perfil_basico": {
            "genero": genero,
            "idade": idade,
            "escolaridade": escolaridade,
            "profissao": "Analista",
            "cidade": "São Paulo",
            "atributos_definidos": {
                "categorias": [
                    {
                        "id": "comportamentais",
                        "atributos": [{"id": "habito", "nome": "Hábito de consumo"}],
                    }
                ]
            },
            "atributos_comportamentais": [{"id": "habito", "valor": habito}],
        },
    }


def _persona(pid, user_id, *, nome, grupo, habito):
    return Persona(
        id=pid, nome=nome, criado_em="2026-01-01T00:00:00",
        dados=_dados(habito=habito), grupo=grupo, user_id=user_id, tenant_id=TENANT,
    )


def _service(uow, sessionmaker_):
    return EntrevistaService(
        uow,
        lambda: SQLAlchemyUnitOfWork(sessionmaker_),
        max_workers=4,
    )


async def _stream_eventos(svc, user_id, *, persona_ids=None, nome="Pesquisa"):
    """Consome iniciar_entrevista_v2_stream e devolve a lista de eventos (dicts)."""
    eventos = []
    async for chunk in svc.iniciar_entrevista_v2_stream(
        PERGUNTAS, nome, persona_ids, user_id, TENANT, llm=_FakeLLM()
    ):
        assert chunk.startswith("data: ") and chunk.endswith("\n\n")
        eventos.append(json.loads(chunk[len("data: "):].strip()))
    return eventos


async def _seed_personas(uow, user_id):
    async with uow as u:
        await u.personas.criar(_persona("pa", user_id, nome="Ana", grupo="Grupo Alpha", habito="Netflix"))
        await u.personas.criar(_persona("pb", user_id, nome="Bruno", grupo="Grupo Alpha", habito="Prime"))
        await u.commit()


# ─────────────────────────────────────────────────────────────────────────────
# Fluxo v2: iniciar_entrevista_v2_stream
# ─────────────────────────────────────────────────────────────────────────────
async def test_v2_stream_eventos_e_respostas_persistidas(uow, sessionmaker_, user_id):
    await _seed_personas(uow, user_id)
    svc = _service(uow, sessionmaker_)

    eventos = await _stream_eventos(svc, user_id)

    tipos = [e["type"] for e in eventos]
    assert tipos[0] == "iniciada"
    assert tipos.count("progress") == 2
    assert tipos[-1] == "done"

    iniciada = eventos[0]
    assert iniciada["perguntas_encontradas"] == 2
    assert iniciada["blocos"] == ["Bloco A", "Bloco B"]
    assert iniciada["total_personas"] == 2
    entrevista_id = iniciada["entrevista_id"]

    done = eventos[-1]
    assert done == {"type": "done", "total": 2, "processadas": 2}

    progress = [e for e in eventos if e["type"] == "progress"]
    assert {e["pct"] for e in progress} == {50, 100}
    assert all(e["ok"] is True for e in progress)
    assert {e["persona_nome"] for e in progress} == {"Ana", "Bruno"}

    # Respostas persistidas e consultáveis
    async with uow as u:
        total = await u.entrevistas.count_respostas(entrevista_id, user_id)
        assert total == 4  # 2 personas x 2 respostas
        prog = await u.entrevistas.progresso(entrevista_id, user_id)
        assert prog["status"] == "concluido"
        assert prog["processadas"] == 2
        assert len(prog["personas"]) == 2
        assert all(p["status"] == "concluido" for p in prog["personas"])


async def test_v2_stream_sem_personas_emite_erro(uow, sessionmaker_, user_id):
    svc = _service(uow, sessionmaker_)
    eventos = await _stream_eventos(svc, user_id)
    assert eventos[0]["type"] == "iniciada"
    assert eventos[0]["total_personas"] == 0
    assert eventos[-1] == {"type": "error", "detail": "Nenhuma persona encontrada para a entrevista."}


async def test_v2_stream_entrevista_personas_de_outro_usuario_do_mesmo_tenant(
    uow, sessionmaker_, user_id, other_user_id
):
    """A tela oferece as personas do TENANT; quem pesquisa nem sempre é quem as
    criou (outro usuário do cliente, ou um MJV atendendo-o). Filtrar pelo dono
    devolvia "Nenhuma persona encontrada" para ids visíveis na tela."""
    await _seed_personas(uow, other_user_id)
    svc = _service(uow, sessionmaker_)

    eventos = await _stream_eventos(svc, user_id, persona_ids=["pa", "pb"])

    assert eventos[0]["total_personas"] == 2
    assert eventos[-1] == {"type": "done", "total": 2, "processadas": 2}


async def test_v2_stream_ignora_persona_de_outro_tenant(uow, sessionmaker_, user_id):
    """O escopo é o tenant: id de outro cliente no body não entra na pesquisa."""
    await _seed_personas(uow, user_id)
    async with uow as u:
        intrusa = _persona("px", user_id, nome="Xis", grupo="Grupo Alpha", habito="Netflix")
        await u.personas.criar(dataclasses.replace(intrusa, tenant_id=OUTRO_TENANT))
        await u.commit()
    svc = _service(uow, sessionmaker_)

    eventos = await _stream_eventos(svc, user_id, persona_ids=["pa", "px"])

    assert eventos[0]["total_personas"] == 1
    assert {e["persona_nome"] for e in eventos if e["type"] == "progress"} == {"Ana"}


async def test_v2_stream_loga_por_que_a_persona_ficou_de_fora(
    uow, sessionmaker_, user_id, caplog
):
    """O usuário só vê "Nenhuma persona encontrada"; o log tem de dizer o tenant
    REAL da persona ao lado do resolvido — e distinguir id inexistente."""
    async with uow as u:
        intrusa = _persona("px", user_id, nome="Xis", grupo="Grupo Alpha", habito="Netflix")
        await u.personas.criar(dataclasses.replace(intrusa, tenant_id=OUTRO_TENANT))
        await u.commit()
    svc = _service(uow, sessionmaker_)

    with caplog.at_level("INFO", logger="personas_sinteticas_quali.application.entrevista_service"):
        eventos = await _stream_eventos(svc, user_id, persona_ids=["px", "nao-existe"])

    assert eventos[-1]["type"] == "error"
    msgs = [r.getMessage() for r in caplog.records]
    assert any(
        "entrevista_personas" in m and f"tenant_resolvido={TENANT}" in m
        and "pedidas=2" in m and "encontradas=0" in m
        for m in msgs
    )
    assert any(
        "persona_id=px" in m and f"tenant_da_persona={OUTRO_TENANT}" in m
        and f"dono_da_persona={user_id}" in m
        for m in msgs
    )
    assert any("persona_id=nao-existe" in m and "tenant_da_persona=INEXISTENTE" in m for m in msgs)


# ─────────────────────────────────────────────────────────────────────────────
# progresso_entrevista
# ─────────────────────────────────────────────────────────────────────────────
async def test_progresso_404_cross_user(uow, sessionmaker_, user_id, other_user_id):
    await _seed_personas(uow, user_id)
    svc = _service(uow, sessionmaker_)
    eventos = await _stream_eventos(svc, user_id)
    entrevista_id = eventos[0]["entrevista_id"]

    prog = await svc.progresso_entrevista(entrevista_id, user_id)
    assert set(prog.keys()) == {"status", "total", "processadas", "percentual", "personas"}

    with pytest.raises(EntrevistaNaoEncontrada):
        await svc.progresso_entrevista(entrevista_id, other_user_id)


# ─────────────────────────────────────────────────────────────────────────────
# resultados_entrevista / _agregar_resultados / amostra (shapes)
# ─────────────────────────────────────────────────────────────────────────────
async def test_resultados_entrevista_shape_e_amostra(uow, sessionmaker_, user_id):
    await _seed_personas(uow, user_id)
    svc = _service(uow, sessionmaker_)
    eventos = await _stream_eventos(svc, user_id)
    entrevista_id = eventos[0]["entrevista_id"]

    res = await svc.resultados_entrevista(entrevista_id, TENANT)

    # Chaves de topo idênticas ao original
    assert set(res.keys()) == {
        "nome", "stats", "blocos", "sintese", "sintese_perguntas",
        "citacoes_por_bloco", "sintese_geral", "personas", "amostra",
    }
    assert res["nome"] == "Pesquisa"
    assert set(res["stats"].keys()) == {"personas", "blocos", "perguntas", "respostas"}
    assert res["stats"] == {"personas": 2, "blocos": 2, "perguntas": 2, "respostas": 4}
    assert res["blocos"] == ["Bloco A", "Bloco B"]  # ordenado pelo roteiro
    assert res["sintese"] == {}          # síntese não gerada nesta task
    assert res["sintese_perguntas"] == []
    assert res["citacoes_por_bloco"] == {}
    assert res["sintese_geral"] is None

    # personas[]: shape por persona
    assert len(res["personas"]) == 2
    p0 = res["personas"][0]
    # Os 3 `atributos_*` são a feature de atributos custom: `entrevista_service` os monta
    # explicitamente (linhas 290-292) via `atributos_{comportamentais,demograficos,
    # firmograficos}_frontend`. A asserção aqui listava só as 4 chaves originais e ficou
    # para trás quando a feature entrou — passou despercebido porque o CI rodava com
    # `-m "not pg"` e este arquivo nunca era executado.
    assert set(p0.keys()) == {
        "persona_id", "nome", "info", "respostas",
        "atributos_demograficos", "atributos_comportamentais", "atributos_firmograficos",
    }
    assert set(p0["info"].keys()) == {
        "genero", "idade", "ocupacao", "cidade", "bairro", "classe", "escolaridade",
    }
    assert len(p0["respostas"]) == 2
    assert set(p0["respostas"][0].keys()) == {"bloco", "pergunta", "resposta"}

    # amostra: {total, attributes[]} — não vaza persona_dados cru
    amostra = res["amostra"]
    assert set(amostra.keys()) == {"total", "attributes"}
    assert amostra["total"] == 2
    chips = {a["id"]: a for a in amostra["attributes"]}
    # demográficos (gates) presentes
    for gate in ("sexo", "idade", "escolaridade"):
        assert chips[gate]["category"] == "demographic"
        assert chips[gate]["value"] == ""
        assert chips[gate]["source"] == "schema"
    # comportamental agregado: dedup por persona, distribuição em %
    habito = chips["habito"]
    assert habito["category"] == "behavioral"
    assert habito["source"] == "ai"
    assert habito["label"] == "Hábito de consumo"
    assert "Netflix (50%)" in habito["value"] and "Prime (50%)" in habito["value"]
    # cada chave do attribute
    assert set(habito.keys()) == {"id", "label", "value", "type", "category", "source"}


async def test_resultados_404_cross_tenant(uow, sessionmaker_, user_id):
    await _seed_personas(uow, user_id)
    svc = _service(uow, sessionmaker_)
    eventos = await _stream_eventos(svc, user_id)
    entrevista_id = eventos[0]["entrevista_id"]
    # resultados é escopado por tenant: outro tenant não enxerga a entrevista.
    with pytest.raises(EntrevistaNaoEncontrada):
        await svc.resultados_entrevista(entrevista_id, OUTRO_TENANT)


async def test_resultados_por_persona_shape(uow, sessionmaker_, user_id):
    await _seed_personas(uow, user_id)
    svc = _service(uow, sessionmaker_)
    eventos = await _stream_eventos(svc, user_id)
    entrevista_id = eventos[0]["entrevista_id"]

    res = await svc.resultados_por_persona(entrevista_id, user_id)
    assert set(res.keys()) == {
        "nome", "status", "criado_em", "stats", "blocos", "sintese",
        "sintese_perguntas", "personas",
    }
    assert res["status"] == "concluido"
    assert res["nome"] == "Pesquisa"
    assert len(res["personas"]) == 2


# ─────────────────────────────────────────────────────────────────────────────
# _ordenar_blocos_por_roteiro
# ─────────────────────────────────────────────────────────────────────────────
def test_ordenar_blocos_por_roteiro():
    roteiro_val = [
        {"bloco": "B1", "pergunta": "?"},
        {"bloco": "B2", "pergunta": "?"},
        {"bloco": "B3", "pergunta": "?"},
    ]
    # respostas fora de ordem + um bloco extra ausente do roteiro
    blocos_db = ["B3", "Extra", "B1", "B2"]
    ordenados = EntrevistaService._ordenar_blocos_por_roteiro(blocos_db, roteiro_val)
    assert ordenados == ["B1", "B2", "B3", "Extra"]

    # também aceita string JSON (compatibilidade)
    assert EntrevistaService._ordenar_blocos_por_roteiro(
        ["B2", "B1"], json.dumps(roteiro_val)
    ) == ["B1", "B2"]

    # sem roteiro → mantém ordem do banco
    assert EntrevistaService._ordenar_blocos_por_roteiro(["Z", "A"], None) == ["Z", "A"]
    assert EntrevistaService._ordenar_blocos_por_roteiro(["Z", "A"], "lixo") == ["Z", "A"]


# ─────────────────────────────────────────────────────────────────────────────
# CRUD
# ─────────────────────────────────────────────────────────────────────────────
async def _criar_entrevista_simples(uow, eid, *, user_id, tenant_id, nome="Ent"):
    from personas_sinteticas_quali.domain import Entrevista
    async with uow as u:
        await u.entrevistas.criar(Entrevista(
            id=eid, nome=nome, arquivo_path=None, status="pendente",
            criado_em="2026-01-01T00:00:00", roteiro=PERGUNTAS,
            user_id=user_id, tenant_id=tenant_id,
        ))
        await u.commit()


async def test_excluir_soft_e_404(uow, sessionmaker_, user_id):
    svc = _service(uow, sessionmaker_)
    await _criar_entrevista_simples(uow, "e-del", user_id=user_id, tenant_id=TENANT)

    out = await svc.excluir_entrevista("e-del", TENANT)
    assert out == {"status": "ok", "message": "Entrevista excluída com sucesso."}

    # idempotente: re-excluir mantém ok (paridade com o original)
    assert (await svc.excluir_entrevista("e-del", TENANT))["status"] == "ok"

    # id inexistente → 404
    with pytest.raises(EntrevistaNaoEncontrada):
        await svc.excluir_entrevista("nao-existe", TENANT)
    # tenant alheio → 404
    await _criar_entrevista_simples(uow, "e-x", user_id=user_id, tenant_id=TENANT)
    with pytest.raises(EntrevistaNaoEncontrada):
        await svc.excluir_entrevista("e-x", OUTRO_TENANT)


async def test_obter_para_edicao_com_e_sem_grupo_e_404(uow, sessionmaker_, user_id):
    svc = _service(uow, sessionmaker_)

    # Sem grupo (entrevista sem status/personas ligadas)
    await _criar_entrevista_simples(uow, "e-sg", user_id=user_id, tenant_id=TENANT, nome="SemGrupo")
    det = await svc.obter_entrevista_para_edicao("e-sg", TENANT)
    assert set(det.keys()) == {
        "id", "nome", "status", "criado_em", "roteiro", "objetivo",
        "total_personas", "processadas", "grupo", "tags",
    }
    assert det["nome"] == "SemGrupo"
    assert det["tags"] is None  # pesquisa nunca marcada
    assert det["grupo"] is None
    assert det["objetivo"] is None  # sem objetivo capturado nesta criação
    assert det["roteiro"] == PERGUNTAS  # roteiro desserializado pelo repo

    # Com grupo: roda o fluxo (cria status por persona → grupos_da_entrevista)
    await _seed_personas(uow, user_id)
    eventos = await _stream_eventos(svc, user_id, nome="ComGrupo")
    eid = eventos[0]["entrevista_id"]
    det2 = await svc.obter_entrevista_para_edicao(eid, TENANT)
    assert det2["grupo"] == "Grupo Alpha"

    # 404 tenant alheio
    with pytest.raises(EntrevistaNaoEncontrada):
        await svc.obter_entrevista_para_edicao("e-sg", OUTRO_TENANT)


async def test_atualizar_422_vazio_e_404_e_ok(uow, sessionmaker_, user_id):
    svc = _service(uow, sessionmaker_)
    await _criar_entrevista_simples(uow, "e-up", user_id=user_id, tenant_id=TENANT, nome="Antigo")

    # payload vazio → PayloadVazio (422)
    with pytest.raises(PayloadVazio):
        await svc.atualizar_entrevista("e-up", TENANT)

    # tenant alheio → 404
    with pytest.raises(EntrevistaNaoEncontrada):
        await svc.atualizar_entrevista("e-up", OUTRO_TENANT, nome="X")

    # ok
    novo_roteiro = [{"bloco": "Z", "pergunta": "nova?"}]
    out = await svc.atualizar_entrevista("e-up", TENANT, nome="Novo", roteiro=novo_roteiro)
    assert out["nome"] == "Novo"
    assert out["roteiro"] == novo_roteiro
    assert set(out.keys()) == {
        "id", "nome", "status", "criado_em", "roteiro",
        "total_personas", "processadas", "grupo", "tags",
    }


async def test_atualizar_so_tags_grava_e_lista_vazia_limpa(uow, sessionmaker_, user_id):
    svc = _service(uow, sessionmaker_)
    await _criar_entrevista_simples(uow, "e-tag", user_id=user_id, tenant_id=TENANT, nome="Fica")

    # só tags é payload válido e não mexe em nome nem roteiro
    out = await svc.atualizar_entrevista("e-tag", TENANT, tags=["onboarding", "cartão"])
    assert out["tags"] == ["onboarding", "cartão"]
    assert out["nome"] == "Fica"
    assert out["roteiro"] == PERGUNTAS
    det = await svc.obter_entrevista_para_edicao("e-tag", TENANT)
    assert det["tags"] == ["onboarding", "cartão"]

    # renomear sem mandar tags preserva as tags
    out = await svc.atualizar_entrevista("e-tag", TENANT, nome="Outro")
    assert out["tags"] == ["onboarding", "cartão"]

    # lista vazia é campo enviado (não 422) e limpa
    out = await svc.atualizar_entrevista("e-tag", TENANT, tags=[])
    assert out["tags"] == []
    det = await svc.obter_entrevista_para_edicao("e-tag", TENANT)
    assert not det["tags"]


async def test_listar_entrevistas_por_tenant(uow, sessionmaker_, user_id, other_user_id):
    svc = _service(uow, sessionmaker_)
    await _criar_entrevista_simples(uow, "e1", user_id=user_id, tenant_id=TENANT, nome="A")
    await _criar_entrevista_simples(uow, "e2", user_id=user_id, tenant_id=TENANT, nome="B")
    await _criar_entrevista_simples(uow, "eo", user_id=other_user_id, tenant_id=OUTRO_TENANT, nome="C")

    minhas = await svc.listar_entrevistas(TENANT)
    ids = {e["id"] for e in minhas}
    assert ids == {"e1", "e2"}
    assert set(minhas[0].keys()) == {
        "id", "nome", "status", "criado_em", "total_personas", "processadas", "tags",
        "grupo",
    }
    # sem status por persona não há de onde tirar o grupo
    assert minhas[0]["grupo"] is None

    await svc.atualizar_entrevista("e1", TENANT, tags=["piloto"])
    por_id = {e["id"]: e for e in await svc.listar_entrevistas(TENANT)}
    assert por_id["e1"]["tags"] == ["piloto"]
    assert por_id["e2"]["tags"] is None
