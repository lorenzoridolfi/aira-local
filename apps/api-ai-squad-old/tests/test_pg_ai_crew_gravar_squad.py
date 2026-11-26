"""`writer.gravar_squad`: o squad que o painel escreve.

O que estes testes protegem, em uma frase cada:

- a **versão** é decidida por `versioning.plan()`, e não por este módulo — então "salvar
  de novo sem editar" não pode criar versão, e "salvar editado" não pode criar uma
  SEGUNDA (INV-08 proíbe dois rascunhos);
- o **dono** vem do token e nunca do documento (é o defeito que fez persona nascer no
  tenant `0000`);
- o **elenco** não alcança agente de outro cliente, e a tentativa desfaz a gravação
  inteira;
- e o **ingestor não se confunde** com um squad de cliente que use o mesmo slug de um do
  corpus — o que só passou a ser possível quando o slug virou único por dono.
"""

from __future__ import annotations

import os
import sys

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

# `scripts/` não está no `pythonpath` (`pytest.ini` declara `pythonpath = src alembic`), e
# é exatamente por isso que a mecânica de escrita foi para `src/ai_crew/writer.py`: uma
# rota HTTP não conseguiria importá-la daqui. O teste do INGESTOR ainda precisa do CLI,
# então repete o mesmo `sys.path` de `test_pg_ai_crew_publish.py`.
sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts")
)

S = AI_CREW_SCHEMA
TENANT = "tenant-A"
OUTRO = "tenant-B"
AUTOR = "user-1"
RECEITA = "squad-novo-receita"


@pytest.fixture
def conn(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.begin() as c:
        yield c
    eng.dispose()


def _expert(conn, slug: str, tenant: str | None) -> int:
    conn.execute(
        text(f"INSERT INTO {S}.expert (slug, tenant_id) VALUES (:s, :t)"), {"s": slug, "t": tenant}
    )
    eid = conn.execute(
        text(f"SELECT id FROM {S}.expert WHERE slug = :s AND tenant_id IS NOT DISTINCT FROM :t"),
        {"s": slug, "t": tenant},
    ).scalar()
    conn.execute(
        text(
            f"INSERT INTO {S}.expert_version "
            "(expert_id, version, status, content_hash, name, archetype, source_path, published_at)"
            " VALUES (:e, 1, 'published', :h, :n, 'expert', 'crew_data/x.md', now())"
        ),
        {"e": eid, "h": f"h-{slug}-{tenant}", "n": slug},
    )
    return eid


def _doc(**over):
    """Um `SquadDoc` do painel: sem arquivo, sem hash — o escritor calcula."""
    from corpus.entities import RecipeRoleDoc
    from ai_crew.entities import SquadDoc

    campos = {
        "slug": "squad-novo",
        "name": "Squad novo",
        "recipe_slug": RECEITA,
        "origin": "panel",
        "objective_decision": "Entrar ou não no mercado B2B?",
        # `recipe_slug` é obrigatório no papel: ele é a metade esquerda da FK composta
        # `(recipe_slug, role)` do corpus. No `ai_crew` a receita foi ABSORVIDA (D2) e
        # vira rastreio, mas o documento continua sendo o mesmo do parser.
        "roles": [
            RecipeRoleDoc(recipe_slug=RECEITA, role_id="analista", archetype="expert", ordinal=0)
        ],
        "phases": [],
    }
    campos.update(over)
    return SquadDoc(**campos)


def _membro(agent_slug: str, *, role: str = "analista", ordinal: int = 0):
    from corpus.entities import ManifestMemberDoc

    return ManifestMemberDoc(
        manifest_slug="squad-novo", recipe_slug=RECEITA, role=role, agent_slug=agent_slug,
        dossier_slug=None, ordinal=ordinal,
    )


def _grava(conn, doc, membros=(), *, tenant=TENANT, autor=AUTOR):
    from ai_crew import writer

    return writer.gravar_squad(conn, S, doc, list(membros), tenant_id=tenant, created_by=autor)


# ── Criação ──────────────────────────────────────────────────────────────────


def test_o_squad_nasce_rascunho_do_painel_com_dono(conn):
    r = _grava(conn, _doc())

    assert (r.acao, r.version, r.status) == ("criar_identidade", 1, "draft")
    linha = conn.execute(
        text(
            f"SELECT s.tenant_id, s.created_by, v.origin, v.objective_decision, v.source_path "
            f"FROM {S}.squad s JOIN {S}.squad_version v ON v.squad_id = s.id WHERE s.id = :i"
        ),
        {"i": r.identidade_id},
    ).one()
    assert linha.tenant_id == TENANT
    assert linha.created_by == AUTOR
    assert linha.origin == "panel"
    assert linha.objective_decision == "Entrar ou não no mercado B2B?"
    assert linha.source_path is None


def test_o_dono_vem_do_argumento_nao_do_documento(conn):
    """Aceitar dono vindo do corpo é o defeito que fez persona nascer no tenant 0000."""
    r = _grava(conn, _doc(), tenant=OUTRO, autor="user-9")

    dono = conn.execute(
        text(f"SELECT tenant_id, created_by FROM {S}.squad WHERE id = :i"), {"i": r.identidade_id}
    ).one()
    assert (dono.tenant_id, dono.created_by) == (OUTRO, "user-9")


def test_papeis_e_fases_entram_na_versao(conn):
    from corpus.entities import RecipePhaseDoc

    fase = RecipePhaseDoc(recipe_slug=RECEITA, phase_id="abertura", name="Abertura",
                          primitive="frame-challenge", ordinal=0)
    r = _grava(conn, _doc(phases=[fase]))

    papeis = conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_role WHERE squad_version_id = :v"), {"v": r.version_id}
    ).scalar()
    fases = conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_phase WHERE squad_version_id = :v"), {"v": r.version_id}
    ).scalar()
    assert (papeis, fases) == (1, 1)


# ── Regravação ───────────────────────────────────────────────────────────────


def test_regravar_sem_editar_nao_cria_versao(conn):
    """Sem isto, todo clique em Sugerir empilharia uma versão idêntica à anterior."""
    primeiro = _grava(conn, _doc())
    segundo = _grava(conn, _doc())

    assert segundo.acao == "inalterado"
    assert segundo.version_id == primeiro.version_id
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_version WHERE squad_id = :i"), {"i": primeiro.identidade_id}
    ).scalar() == 1


def test_regravar_editado_reescreve_o_rascunho_no_lugar(conn):
    """INV-08: um rascunho por identidade. Não pode virar `version=2`."""
    primeiro = _grava(conn, _doc())
    segundo = _grava(conn, _doc(name="Outro nome"))

    assert segundo.acao == "atualizar_rascunho"
    assert segundo.version_id == primeiro.version_id
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_version WHERE squad_id = :i"), {"i": primeiro.identidade_id}
    ).scalar() == 1
    assert conn.execute(
        text(f"SELECT name FROM {S}.squad_version WHERE id = :v"), {"v": segundo.version_id}
    ).scalar() == "Outro nome"


def test_trocar_so_a_mesa_reescreve_o_rascunho(conn):
    """O "Sugerir squad" grava o squad sem mesa, pede a LLM e grava DE NOVO com os agentes
    sugeridos. Até 28/09 o hash não via os membros, e a segunda gravação era `inalterado`:
    a mesa nunca chegava a `squad_expert`."""
    _expert(conn, "perito-da-casa", None)
    primeiro = _grava(conn, _doc())
    segundo = _grava(conn, _doc(), [_membro("perito-da-casa")])

    assert segundo.acao == "atualizar_rascunho"
    assert segundo.version_id == primeiro.version_id
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_expert WHERE squad_version_id = :v"),
        {"v": segundo.version_id},
    ).scalar() == 1


def test_regravar_a_mesma_mesa_continua_inalterado(conn):
    _expert(conn, "perito-da-casa", None)
    _grava(conn, _doc(), [_membro("perito-da-casa")])
    segundo = _grava(conn, _doc(), [_membro("perito-da-casa")])

    assert segundo.acao == "inalterado"


def test_regravar_sobre_publicada_cria_a_versao_seguinte(conn):
    """Publicada é imutável (trigger de `8b1e4c9a2d70`): editar cria `vN+1` rascunho."""
    from ai_crew import versioning

    primeiro = _grava(conn, _doc())
    versioning.publish(conn, S, "squad", "squad-novo")

    segundo = _grava(conn, _doc(name="Depois de publicar"))

    assert (segundo.acao, segundo.version, segundo.status) == ("criar_rascunho", 2, "draft")
    assert segundo.version_id != primeiro.version_id


def test_regravar_nao_duplica_papel_nem_fase(conn):
    """As filhas da versão tocada são apagadas antes de reinseridas."""
    _grava(conn, _doc())
    r = _grava(conn, _doc(name="Editado"))

    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_role WHERE squad_version_id = :v"), {"v": r.version_id}
    ).scalar() == 1


# ── Elenco e posse ───────────────────────────────────────────────────────────


def test_o_elenco_aceita_expert_compartilhado(conn):
    _expert(conn, "perito-da-casa", None)

    r = _grava(conn, _doc(), [_membro("perito-da-casa")])

    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_expert WHERE squad_version_id = :v"),
        {"v": r.version_id},
    ).scalar() == 1


def test_expert_de_outro_cliente_senta_no_squad(conn):
    """Um agente pode ser usado em squad de um ou mais tenants (D-5 da
    `studio-suggest-experts-compose`). Até 24/09 isto era 422."""
    eid = _expert(conn, "perito-do-b", OUTRO)

    r = _grava(conn, _doc(), [_membro("perito-do-b")])

    assert conn.execute(
        text(f"SELECT expert_id FROM {S}.squad_expert WHERE squad_version_id = :v"),
        {"v": r.version_id},
    ).scalars().all() == [eid]


def test_expert_do_proprio_cliente_vence_o_de_outro_com_o_mesmo_slug(conn):
    _expert(conn, "perito", OUTRO)
    do_cliente = _expert(conn, "perito", TENANT)

    r = _grava(conn, _doc(), [_membro("perito")])

    assert conn.execute(
        text(f"SELECT expert_id FROM {S}.squad_expert WHERE squad_version_id = :v"),
        {"v": r.version_id},
    ).scalar() == do_cliente


def test_expert_inexistente_desfaz_a_gravacao_inteira(prepared_db):
    """A borda que sobra na escrita: o slug não existe em dono nenhum.

    Fixture PRÓPRIA, e não o `conn` compartilhado: o que se prova aqui é que a transação
    inteira volta atrás, e para isso é preciso deixá-la de fato abortar — o que o `conn`
    não permite, porque ele já vive dentro de um `begin()` que o teste não controla.

    E a verificação acontece em conexão NOVA, de propósito. Perguntar "sobrou alguma
    linha?" à mesma conexão que acabou de desfazer não prova nada sobre o que ficou
    gravado: a resposta viria do estado local dela.
    """
    from config import _with_driver

    from ai_crew import writer
    from ai_crew.writer import ReferenciaDesconhecida

    eng = create_engine(_with_driver(prepared_db, ""))
    try:
        with pytest.raises(ReferenciaDesconhecida, match="perito-fantasma"), eng.begin() as c:
            writer.gravar_squad(
                c, S, _doc(), [_membro("perito-fantasma")], tenant_id=TENANT, created_by=AUTOR
            )

        with eng.connect() as c:
            assert c.execute(text(f"SELECT count(*) FROM {S}.squad")).scalar() == 0
    finally:
        eng.dispose()


def test_slug_do_mesmo_cliente_por_outro_autor_e_recusado(conn):
    """O slug nasce no navegador sem coordenação: sobrescrever destruiria trabalho alheio."""
    from ai_crew.writer import SlugEmUso

    _grava(conn, _doc(), autor="user-1")

    with pytest.raises(SlugEmUso) as erro:
        _grava(conn, _doc(name="Do outro autor"), autor="user-2")

    assert erro.value.criado_por == "user-1"


def test_dois_clientes_podem_ter_squads_de_mesmo_slug(conn):
    a = _grava(conn, _doc(), tenant=TENANT)
    b = _grava(conn, _doc(), tenant=OUTRO)

    assert a.identidade_id != b.identidade_id


def test_a_escrita_do_painel_nao_toca_o_squad_compartilhado(conn):
    """Cair no acervo da MJV seria o pior desfecho possível deste módulo."""
    conn.execute(text(f"INSERT INTO {S}.squad (slug) VALUES ('squad-novo')"))
    compartilhado = conn.execute(
        text(f"SELECT id FROM {S}.squad WHERE slug = 'squad-novo' AND tenant_id IS NULL")
    ).scalar()

    r = _grava(conn, _doc())

    assert r.identidade_id != compartilhado
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.squad_version WHERE squad_id = :i"), {"i": compartilhado}
    ).scalar() == 0


# ── Convivência com o ingestor ───────────────────────────────────────────────


def test_o_ingestor_nao_se_confunde_com_squad_de_cliente_de_mesmo_slug(prepared_db, monkeypatch):
    """O ingestor lê de `crew_data/` e só pode tocar o acervo compartilhado.

    Este caso não existia antes de 23/09/2026: `uq_squad_slug` era global, então nenhuma
    outra linha podia usar o slug de um squad do corpus. Com o slug único POR DONO, um
    cliente pode criar `opportunity-committee` — e o `SELECT ... WHERE slug = :slug` do
    `_garantir_identidade` passaria a encontrar DUAS linhas.

    O desfecho sem a cláusula `AND tenant_id IS NULL` era um destes dois, e os dois são
    ruins: estouro em `scalar_one_or_none`, ou o corpus do git sobrescrevendo o rascunho
    do cliente. Nenhum teste existente cobria isto, porque até então era impossível.
    """
    import ingest_ai_crew as ing
    from config import _with_driver

    url = _with_driver(prepared_db, "")
    eng = create_engine(url)
    try:
        alheio = _doc(slug="opportunity-committee", name="O do cliente")
        with eng.begin() as c:
            r = writer_gravar(c, alheio)
        versao_do_cliente = r.version_id

        monkeypatch.setattr(ing, "build_engine", lambda: create_engine(url))
        assert ing.main([]) == 0

        with eng.connect() as c:
            # O do corpus nasceu, separado, e é o compartilhado.
            compartilhado = c.execute(
                text(f"SELECT id FROM {S}.squad WHERE slug = :s AND tenant_id IS NULL"),
                {"s": "opportunity-committee"},
            ).scalar()
            assert compartilhado is not None and compartilhado != r.identidade_id

            # E o do cliente ficou exatamente como estava: uma versão, a dele.
            versoes = c.execute(
                text(f"SELECT id FROM {S}.squad_version WHERE squad_id = :i"), {"i": r.identidade_id}
            ).scalars().all()
            assert versoes == [versao_do_cliente]
    finally:
        eng.dispose()


def writer_gravar(conn, doc):
    from ai_crew import writer

    return writer.gravar_squad(conn, S, doc, [], tenant_id=TENANT, created_by=AUTOR)


def test_rascunho_do_painel_pode_ter_elenco_vazio_mas_publicado_nao(conn):
    """INV-07, com a exceção estreita de 23/09/2026.

    O fluxo do Estúdio começa por um squad em branco: a pessoa responde a decisão, o
    squad é gravado, e só então ela pede a sugestão de elenco. Exigir mesa cheia na
    gravação tornaria impossível salvar antes de montar.

    Publicar é outra conversa — publicado é o que o motor roda.
    """
    from ai_crew import validators, versioning

    _grava(conn, _doc())  # sem membros

    assert [v for v in validators.check(conn, S) if v.invariante == "INV-07"] == []

    versioning.publish(conn, S, "squad", "squad-novo")

    violacoes = [v for v in validators.check(conn, S) if v.invariante == "INV-07"]
    assert len(violacoes) == 1
    assert "squad-novo" in violacoes[0].detalhe
