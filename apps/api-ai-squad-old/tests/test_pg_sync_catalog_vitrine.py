"""Reconciliação da vitrine contra PostgreSQL real (`scripts/sync_catalog_vitrine.py`).

Requer `AI_SQUAD_TEST_DB`. Nunca paralelizar: `prepared_db` faz `DROP SCHEMA crew CASCADE`.

⚠ AS ASSERÇÕES SÃO POR PROPRIEDADE, NÃO POR CONTADOR — de propósito. Os testes `pg` deste
serviço já pagaram essa conta: `test_pg_corpus_ingest.py` e irmãos cravaram "22 agentes,
6 manifestos" e viraram 59 falhas quando o corpus mudou, sem que nada de código quebrasse.
Aqui a afirmação é "todo card `live` tem manifesto", que continua verdadeira depois da
próxima troca de corpus.

O ponto de partida é o banco SEMEADO: `prepared_db` roda `alembic upgrade head`, e a
migration `b2c3d4e5f6a7` semeia os experts e os squads. É o mesmo estado de qualquer
ambiente real — que é justamente onde o seed idempotente não alcança mais.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import sync_catalog_vitrine as sync  # noqa: E402

pytestmark = pytest.mark.pg

# Campos que são CURADORIA (design/produto) e que o script nunca pode escrever numa linha
# que já existe — o corpus não tem nenhum deles.
CURADOS_SQUAD = ("name", "mission", "category", "keywords", "knowledge_ids", "lead_id")
CURADOS_EXPERT = ("name", "role", "traits", "group", "avatar_url", "sexo", "idade", "tone")


@pytest.fixture
def engine(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    yield eng
    eng.dispose()


@pytest.fixture
def grafo():
    import config

    return sync.load_corpus(config.CREW_SKILL_DIR, config.SQUADS_DIR)


def _sincroniza(engine, grafo) -> sync.Plano:
    with engine.begin() as conn:
        plano = sync.planejar(grafo, conn)
        sync.aplicar(conn, plano)
    return plano


def _squads(engine) -> dict[str, dict]:
    with engine.connect() as conn:
        return {
            r["id"]: dict(r)
            for r in conn.execute(
                text(f'SELECT * FROM "{sync.models.SquadORM.__table__.schema}".squads')
            ).mappings()
        }


def _experts(engine) -> dict[str, dict]:
    with engine.connect() as conn:
        return {
            r["id"]: dict(r)
            for r in conn.execute(
                text(f'SELECT * FROM "{sync.models.ExpertORM.__table__.schema}".experts')
            ).mappings()
        }


def _membros(engine, squad_id: str) -> list[dict]:
    with engine.connect() as conn:
        return [
            dict(r)
            for r in conn.execute(
                text(
                    f'SELECT * FROM "{sync.models.SquadMemberORM.__table__.schema}".'
                    "squad_members WHERE squad_id = :s ORDER BY ordinal"
                ),
                {"s": squad_id},
            ).mappings()
        ]


def _desejados(card: dict, grafo) -> list[str]:
    """Composição que o manifesto pede para este card: lead da PRÓPRIA linha + agentes."""
    ids = [card["lead_id"]] if card["lead_id"] else []
    for agente in sync._agentes_do_manifesto(grafo, card["engine_slug"]):
        if agente not in ids:
            ids.append(agente)
    return ids


def _card_live_com_manifesto(engine, grafo) -> dict:
    manifestos = {m.slug for m in grafo.manifests}
    return next(
        s for s in _squads(engine).values()
        if not s["deleted"] and s["status"] == "live"
        and (s["engine_slug"] or "") in manifestos
    )


# ── Regra 1: órfão desativado ───────────────────────────────────────────────


@pytest.fixture
def orfao(engine) -> str:
    """Põe o banco no estado de um ambiente JÁ SEMEADO que ficou para trás.

    Instalação nova não tem órfão: o `catalog_seed.py` do repositório já nasce com esses
    cards em `preview` (MR !335). O guard de idempotência do seed (`if experts já tem
    linhas: return`) é o que separa os dois mundos — e é a razão de este script existir.
    Esperar o órfão do seed testaria o seed, não a regra.
    """
    schema = sync.models.SquadORM.__table__.schema
    alvo = next(
        s["id"] for s in _squads(engine).values()
        if not s["deleted"] and s["status"] == "preview"
    )
    with engine.begin() as conn:
        conn.execute(
            text(
                f'UPDATE "{schema}".squads SET status = \'live\', '
                "engine_slug = 'manifesto-que-foi-para-a-gaveta' WHERE id = :i"
            ),
            {"i": alvo},
        )
    return alvo


def test_card_live_sem_manifesto_vira_preview(engine, grafo, orfao):
    _sincroniza(engine, grafo)

    depois = _squads(engine)[orfao]
    assert depois["status"] == "preview"
    assert not depois["deleted"], "desativar é status, NUNCA soft-delete"
    assert depois["engine_slug"] == "manifesto-que-foi-para-a-gaveta", (
        "o `engine_slug` é o registro de qual time o card queria — não se apaga"
    )


@pytest.mark.usefixtures("orfao")   # a fixture entra pelo efeito, não pelo valor
def test_nenhum_card_live_fica_sem_manifesto(engine, grafo):
    """A propriedade que encerra o 404: o hub não oferece o que o motor não executa."""
    _sincroniza(engine, grafo)

    manifestos = {m.slug for m in grafo.manifests}
    vivos = [
        s for s in _squads(engine).values() if not s["deleted"] and s["status"] == "live"
    ]
    assert vivos
    assert all((s["engine_slug"] or "") in manifestos for s in vivos)


def test_card_live_com_manifesto_fica_intacto(engine, grafo):
    manifestos = {m.slug for m in grafo.manifests}
    antes = _squads(engine)
    validos = [
        s["id"] for s in antes.values()
        if not s["deleted"] and s["status"] == "live" and (s["engine_slug"] or "") in manifestos
    ]
    assert validos

    _sincroniza(engine, grafo)

    depois = _squads(engine)
    for squad_id in validos:
        assert depois[squad_id] == antes[squad_id]


# ── Regra 2: card faltante ──────────────────────────────────────────────────


def test_todo_manifesto_do_corpus_ganha_card(engine, grafo):
    _sincroniza(engine, grafo)

    cobertos = {
        (s["engine_slug"] or "") for s in _squads(engine).values() if not s["deleted"]
    }
    assert {m.slug for m in grafo.manifests} <= cobertos


def test_card_novo_traz_o_lead_e_os_agentes_na_ordem_do_manifesto(engine, grafo):
    antes = {(s["engine_slug"] or "") for s in _squads(engine).values()}
    novos = [m for m in grafo.manifests if m.slug not in antes]
    assert novos, "o corpus precisa ter manifesto sem card para este teste valer"

    _sincroniza(engine, grafo)

    por_engine = {s["engine_slug"]: s for s in _squads(engine).values()}
    for manifesto in novos:
        card = por_engine[manifesto.slug]
        assert card["status"] == "live"
        assert card["name"] == manifesto.name
        assert card["lead_title"] == manifesto.orchestrator_title
        # Curadoria que o corpus não tem fica ausente — nunca preenchida com palpite.
        assert card["category"] is None
        assert card["keywords"] is None
        assert card["knowledge_ids"] is None

        membros = _membros(engine, card["id"])
        assert [m["expert_id"] for m in membros] == (
            [sync.LEAD_ID] + sync._agentes_do_manifesto(grafo, manifesto.slug)
        )
        assert [m["ordinal"] for m in membros] == list(range(len(membros)))


def test_membro_do_card_novo_sempre_resolve_num_expert(engine, grafo):
    """Membro sem expert some do card no front sem erro (`experts.find` → undefined)."""
    _sincroniza(engine, grafo)

    experts = {e["id"] for e in _experts(engine).values() if not e["deleted"]}
    squads = _squads(engine)
    for manifesto in grafo.manifests:
        card = next(s for s in squads.values() if s["engine_slug"] == manifesto.slug)
        for membro in _membros(engine, card["id"]):
            assert membro["expert_id"] in experts


# ── Regra 3: expert faltante ────────────────────────────────────────────────


def test_todo_agente_do_corpus_ganha_expert(engine, grafo):
    _sincroniza(engine, grafo)

    experts = _experts(engine)
    for agente in grafo.agents:
        assert agente.slug in experts


def test_expert_novo_nasce_minimo_e_com_kind_do_arquetipo(engine, grafo):
    antes = set(_experts(engine))
    novos = [a for a in grafo.agents if a.slug not in antes]
    assert novos, "o corpus precisa ter agente sem expert para este teste valer"

    _sincroniza(engine, grafo)

    experts = _experts(engine)
    for agente in novos:
        linha = experts[agente.slug]
        assert linha["name"] == agente.name
        assert linha["archetype"] == agente.archetype
        assert linha["kind"] == (
            "stakeholder" if agente.archetype == "stakeholder" else "expert"
        )
        assert linha["deleted"] == 0
        # O fallback determinístico do front cobre todos estes.
        for campo in ("role", "traits", "group", "avatar_url", "sexo", "idade", "tone"):
            assert linha[campo] is None


def test_nao_escreve_identificador_de_llm_nem_persona(engine, grafo):
    """`/squad/*` é servido sem auth: nada de `model`/`persona` na vitrine (RN-5)."""
    _sincroniza(engine, grafo)

    modelos = {a.model for a in grafo.agents if a.model}
    assert modelos, "o corpus precisa declarar `model` para este teste valer"
    texto = " ".join(
        str(v) for linha in _experts(engine).values() for v in linha.values() if v
    )
    assert not any(m in texto for m in modelos)
    for agente in grafo.agents:
        if agente.persona:
            assert agente.persona not in texto


# ── Não-destruição e não-sobrescrita ────────────────────────────────────────


def test_nao_remove_expert_sem_agente_no_corpus(engine, grafo):
    """Os experts do seed sustentam os membros dos cards `preview` e o lead sintético."""
    antes = _experts(engine)
    do_corpus = {a.slug for a in grafo.agents}
    sem_agente = {i for i in antes if i not in do_corpus}
    assert sem_agente

    _sincroniza(engine, grafo)

    depois = _experts(engine)
    assert sem_agente <= set(depois)
    assert all(not depois[i]["deleted"] for i in sem_agente if not antes[i]["deleted"])


def test_nao_altera_curadoria_de_linha_existente(engine, grafo):
    antes_s, antes_e = _squads(engine), _experts(engine)

    _sincroniza(engine, grafo)

    depois_s, depois_e = _squads(engine), _experts(engine)
    for squad_id, linha in antes_s.items():
        for campo in CURADOS_SQUAD:
            assert depois_s[squad_id][campo] == linha[campo], f"{squad_id}.{campo}"
    for expert_id, linha in antes_e.items():
        for campo in CURADOS_EXPERT:
            assert depois_e[expert_id][campo] == linha[campo], f"{expert_id}.{campo}"


def test_nao_mexe_nos_membros_de_card_sem_manifesto(engine, grafo):
    """A regra 4 alcança card `live` COM manifesto e mais nada.

    `preview` não tem manifesto por definição — os membros dele são os 31 experts que só
    existem no seed. Soft-deletado é decisão humana. Espelhar qualquer um dos dois
    esvaziaria a vitrine, que é o oposto do que a regra 4 corrige.
    """
    manifestos = {m.slug for m in grafo.manifests}
    fora = [
        s["id"] for s in _squads(engine).values()
        if s["deleted"] or s["status"] != "live"
        or (s["engine_slug"] or "") not in manifestos
    ]
    assert fora, "o seed precisa ter card fora da regra 4 para este teste valer"
    antes = {squad_id: _membros(engine, squad_id) for squad_id in fora}

    _sincroniza(engine, grafo)

    for squad_id, membros in antes.items():
        atuais = _membros(engine, squad_id)
        assert [m["expert_id"] for m in atuais] == [m["expert_id"] for m in membros]
        assert [m["skill_ids"] for m in atuais] == [m["skill_ids"] for m in membros]


def test_o_plano_so_remove_membros():
    """Guarda estrutural: a superfície de remoção do plano é `membros` e nada mais.

    Era `not hasattr(plano, "removidos")` enquanto o script não apagava nada. Agora que a
    regra 4 emite DELETE em `squad_members`, o conjunto de campos é fixado inteiro — um
    campo novo de remoção passa a exigir mudar este teste, que é o ponto.
    """
    assert set(vars(sync.Plano())) == {
        "desativar", "cards", "experts", "membros", "avisos"
    }


# ── Regra 4: membros de card existente fora de sincronia ────────────────────


@pytest.fixture
def card_defasado(engine, grafo) -> tuple[str, str, str]:
    """Põe um card `live` COM manifesto no estado de quem ficou para trás.

    Perde um agente que o manifesto pede e ganha um membro que ele não pede — as duas
    metades do congelamento. Plantado, e não colhido do seed, pelo mesmo motivo da fixture
    `orfao`: esperar a defasagem do `catalog_seed.py` testaria o seed, não a regra.
    """
    schema = sync.models.SquadMemberORM.__table__.schema
    alvo = _card_live_com_manifesto(engine, grafo)
    esperados = _desejados(alvo, grafo)
    membros = _membros(engine, alvo["id"])
    removido = next(
        m["expert_id"] for m in membros
        if m["expert_id"] in esperados and m["expert_id"] != alvo["lead_id"]
    )
    intruso = next(
        e["id"] for e in _experts(engine).values()
        if not e["deleted"] and e["id"] not in esperados
    )
    with engine.begin() as conn:
        conn.execute(
            text(
                f'DELETE FROM "{schema}".squad_members '
                "WHERE squad_id = :s AND expert_id = :e"
            ),
            {"s": alvo["id"], "e": removido},
        )
        conn.execute(
            text(
                f'INSERT INTO "{schema}".squad_members '
                "(squad_id, expert_id, skill_ids, ordinal) VALUES (:s, :e, NULL, :o)"
            ),
            {"s": alvo["id"], "e": intruso, "o": len(membros) + 5},
        )
    return alvo["id"], removido, intruso


def test_membro_que_faltava_entra_no_card(engine, grafo, card_defasado):
    squad_id, removido, _ = card_defasado
    assert removido not in [m["expert_id"] for m in _membros(engine, squad_id)]

    _sincroniza(engine, grafo)

    assert removido in [m["expert_id"] for m in _membros(engine, squad_id)]


def test_membro_que_saiu_do_manifesto_e_removido(engine, grafo, card_defasado):
    squad_id, _, intruso = card_defasado
    assert intruso in [m["expert_id"] for m in _membros(engine, squad_id)]

    _sincroniza(engine, grafo)

    assert intruso not in [m["expert_id"] for m in _membros(engine, squad_id)]


def test_membros_reconciliados_ficam_na_ordem_do_manifesto(engine, grafo, card_defasado):
    squad_id, _, _ = card_defasado

    _sincroniza(engine, grafo)

    membros = _membros(engine, squad_id)
    assert [m["expert_id"] for m in membros] == _desejados(_squads(engine)[squad_id], grafo)
    assert [m["ordinal"] for m in membros] == list(range(len(membros)))


def test_preserva_skill_ids_curado_de_membro_que_permanece(engine, grafo, card_defasado):
    """O espelho é do CONJUNTO e da ORDEM, nunca da curadoria de cada membro.

    O seed deu ao `facilitador` do `opportunity-committee` um `facilitacao-sessao` que NÃO
    é método do corpus. Reescrever `skill_ids` a partir do manifesto apagaria isso — e o
    card do hub exibe justamente esse campo.
    """
    squad_id, _, _ = card_defasado
    schema = sync.models.SquadMemberORM.__table__.schema
    esperados = _desejados(_squads(engine)[squad_id], grafo)
    fica = next(m["expert_id"] for m in _membros(engine, squad_id) if m["expert_id"] in esperados)
    marca = '["curadoria-que-o-corpus-nao-tem"]'
    with engine.begin() as conn:
        conn.execute(
            text(
                f'UPDATE "{schema}".squad_members SET skill_ids = :k '
                "WHERE squad_id = :s AND expert_id = :e"
            ),
            {"k": marca, "s": squad_id, "e": fica},
        )

    plano = _sincroniza(engine, grafo)

    assert any(c["squad_id"] == squad_id for c in plano.membros), "a regra 4 tem de rodar"
    atual = next(m for m in _membros(engine, squad_id) if m["expert_id"] == fica)
    assert atual["skill_ids"] == marca


def test_card_com_agente_sem_expert_utilizavel_nao_e_reconciliado(engine, grafo):
    """Espelho parcial produziria composição que não é nem a do banco nem a do manifesto,
    e apagaria membro por causa de um expert que alguém soft-deletou de propósito."""
    schema = sync.models.ExpertORM.__table__.schema
    alvo = _card_live_com_manifesto(engine, grafo)
    agente = sync._agentes_do_manifesto(grafo, alvo["engine_slug"])[0]
    with engine.begin() as conn:
        conn.execute(
            text(f'UPDATE "{schema}".experts SET deleted = 1 WHERE id = :i'), {"i": agente}
        )
    antes = _membros(engine, alvo["id"])

    plano = _sincroniza(engine, grafo)

    assert _membros(engine, alvo["id"]) == antes
    assert not any(c["squad_id"] == alvo["id"] for c in plano.membros)
    assert any(alvo["id"] in aviso and agente in aviso for aviso in plano.avisos)


@pytest.mark.parametrize("coluna,valor", [("status", "'preview'"), ("deleted", "1")])
def test_nao_reconcilia_card_com_manifesto_que_saiu_do_ar(engine, grafo, coluna, valor):
    """Card que o corpus ainda conhece mas que ninguém publica NÃO é espelhado.

    `preview` e soft-deletado são decisão humana — o segundo é o estado que o aviso
    "manifesto tem card SOFT-DELETADO" já nomeia na regra 2. Sem o filtro de status a
    regra 4 reescreveria membro de card fora do ar, e o teste irmão
    `test_nao_mexe_nos_membros_de_card_sem_manifesto` não pega: nenhum card `preview` do
    seed tem `engine_slug` de manifesto vivo, então lá a regra nunca chegaria a rodar.
    """
    schema = sync.models.SquadORM.__table__.schema
    membros_schema = sync.models.SquadMemberORM.__table__.schema
    alvo = _card_live_com_manifesto(engine, grafo)
    esperados = _desejados(alvo, grafo)
    removido = next(
        m["expert_id"] for m in _membros(engine, alvo["id"])
        if m["expert_id"] in esperados and m["expert_id"] != alvo["lead_id"]
    )
    with engine.begin() as conn:
        conn.execute(
            text(f'UPDATE "{schema}".squads SET {coluna} = {valor} WHERE id = :i'),
            {"i": alvo["id"]},
        )
        conn.execute(
            text(
                f'DELETE FROM "{membros_schema}".squad_members '
                "WHERE squad_id = :s AND expert_id = :e"
            ),
            {"s": alvo["id"], "e": removido},
        )
    antes = _membros(engine, alvo["id"])

    plano = _sincroniza(engine, grafo)

    assert not any(c["squad_id"] == alvo["id"] for c in plano.membros)
    assert _membros(engine, alvo["id"]) == antes


@pytest.mark.usefixtures("card_defasado")   # entra pelo efeito, não pelo valor
def test_reconciliar_nao_remove_card_nem_expert(engine, grafo):
    antes_s, antes_e = set(_squads(engine)), set(_experts(engine))

    _sincroniza(engine, grafo)

    assert antes_s <= set(_squads(engine))
    assert antes_e <= set(_experts(engine))


# ── Idempotência e guarda de corpus ─────────────────────────────────────────


def test_segunda_execucao_nao_altera_nada(engine, grafo):
    primeiro = _sincroniza(engine, grafo)
    assert primeiro.mudou

    with engine.connect() as conn:
        segundo = sync.planejar(grafo, conn)

    assert not segundo.mudou
    assert segundo.total == 0


def test_planejar_nao_escreve(engine, grafo):
    antes_s, antes_e = _squads(engine), _experts(engine)

    with engine.connect() as conn:
        sync.planejar(grafo, conn)

    assert _squads(engine) == antes_s
    assert _experts(engine) == antes_e


def test_corpus_vazio_recusa_sem_abrir_escrita(engine, tmp_path):
    """Corpus vazio desativaria TODOS os cards live — a guarda do parser barra antes."""
    antes_s, antes_e = _squads(engine), _experts(engine)

    codigo = sync.main(["--dry-run", "--skill-dir", str(tmp_path),
                        "--squads-dir", str(tmp_path)])

    assert codigo == 2
    assert _squads(engine) == antes_s
    assert _experts(engine) == antes_e


def test_id_de_card_ja_ocupado_falha_em_vez_de_adivinhar(engine, grafo):
    """`squad-<slug>` ocupado por outro `engine_slug` é conflito de estado, não rotina.

    Só vale para manifesto que a regra 2 iria criar: o que já tem card nem chega lá.
    """
    cobertos = {(s["engine_slug"] or "") for s in _squads(engine).values()}
    manifesto = next(m for m in grafo.manifests if m.slug not in cobertos)
    schema = sync.models.SquadORM.__table__.schema
    with engine.begin() as conn:
        conn.execute(
            text(
                f'INSERT INTO "{schema}".squads (id, name, status, engine_slug, ordinal, '
                "deleted) VALUES (:i, :n, 'preview', 'outro-motor', 999, 0)"
            ),
            {"i": f"squad-{manifesto.slug}", "n": "colisão"},
        )

    with engine.connect() as conn, pytest.raises(sync.SyncError):
        sync.planejar(grafo, conn)
