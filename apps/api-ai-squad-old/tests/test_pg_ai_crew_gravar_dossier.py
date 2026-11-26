"""`writer.gravar_dossier` e `writer.gravar_slice`: o acervo que o Estúdio escreve.

O que estes testes protegem, em uma frase cada:

- a versão nasce **`published`**, porque a tela não tem gesto de publicar — e um `draft`
  gravado aqui seria conteúdo que ninguém mais conseguiria promover;
- a publicada ANTERIOR fica **intacta** (INV-10), o que faz do histórico uma pilha e não
  um campo que se sobrescreve;
- "salvar de novo sem editar" não escreve **nada** — e aqui isso não é economia: cada
  versão a mais é uma linha imutável que nunca mais sai do banco;
- o acervo é **compartilhado** (`context.md` D-3): `created_by` é rastro de autoria, não
  tranca, e a segunda pessoa do time consegue corrigir o dossiê da primeira;
- o dossiê vindo do **repositório do motor** não é editável pela tela, senão a próxima
  ingestão apagaria a edição em silêncio;
- o **`ordinal`** é do servidor, nunca do corpo da requisição;
- arquivar **recusa** quando algum agente usa o dossiê, e a recusa não escreve nada;
- restaurar devolve a pasta **e só as slices que saíram com ela**;
- mover preserva id, versões e arestas — é por isso que mover é gesto próprio.

Molde: `test_pg_ai_crew_gravar_squad.py`.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
AUTOR = "user-1"
COLEGA = "user-2"


@pytest.fixture
def conn(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.begin() as c:
        yield c
    eng.dispose()


def _doc(slug: str = "open-finance", **campos):
    from ai_crew.entities import DossierAutorado

    base = {
        "slug": slug,
        "name": "Open Finance",
        "description": "O que muda com a portabilidade de dados.",
        "sources": ["BCB Res. 1"],
        "index_body": "# Open Finance\n",
    }
    return DossierAutorado(**{**base, **campos})


def _slice_doc(dossier_slug: str = "open-finance", filename: str = "01-pix.md", **campos):
    from ai_crew.entities import DossierSliceAutorada

    base = {
        "dossier_slug": dossier_slug,
        "slice": "Pix",
        "filename": filename,
        "sources": [],
        "body": "# Pix\n\nArranjo de pagamentos instantâneos.",
    }
    return DossierSliceAutorada(**{**base, **campos})


def _grava(conn, doc, *, autor=AUTOR):
    from ai_crew import writer

    return writer.gravar_dossier(conn, S, doc, created_by=autor)


def _grava_slice(conn, doc):
    from ai_crew import writer

    return writer.gravar_slice(conn, S, doc)


def _ingerido(conn, slug: str) -> int:
    """Um dossiê como o INGESTOR o cria: sem `created_by`.

    `_garantir_identidade` insere só as colunas de `_identidade_de` — para `dossier`, só
    `slug`. É isso, e não uma coluna de origem, que distingue as duas procedências
    (design §3.6).
    """
    return conn.execute(
        text(f"INSERT INTO {S}.dossier (slug) VALUES (:s) RETURNING id"), {"s": slug}
    ).scalar_one()


def _versao(conn, dossier_id: int):
    return conn.execute(
        text(
            f"SELECT v.id, v.version, v.status, v.published_at, v.name, v.source_path, "
            f"v.content_hash FROM {S}.dossier_version v "
            f"JOIN {S}.dossier d ON d.published_version_id = v.id WHERE d.id = :i"
        ),
        {"i": dossier_id},
    ).one()


# ── Criação ──────────────────────────────────────────────────────────────────


def test_o_dossie_nasce_publicado_no_acervo_compartilhado(conn):
    r = _grava(conn, _doc())

    assert (r.acao, r.version, r.status) == ("criar_identidade", 1, "published")

    ident = conn.execute(
        text(f"SELECT tenant_id, created_by, archived_at FROM {S}.dossier WHERE id = :i"),
        {"i": r.identidade_id},
    ).one()
    assert ident.tenant_id is None, "D-3: o acervo de dossiês é um só, compartilhado"
    assert ident.created_by == AUTOR, "rastro de autoria"
    assert ident.archived_at is None

    v = _versao(conn, r.identidade_id)
    assert (v.version, v.status) == (1, "published")
    assert v.published_at is not None, "published sem published_at viola ck_published_at"
    assert v.source_path is None, "dossiê do painel não tem arquivo (f2b8c5a91d47)"
    assert v.content_hash, "hash calculado do payload quando o documento não traz um"


def test_o_autor_vem_do_argumento_nao_do_documento(conn):
    """Aceitar dono vindo do corpo é o defeito que fez persona nascer no tenant 0000."""
    r = _grava(conn, _doc(), autor="user-9")

    assert conn.execute(
        text(f"SELECT created_by FROM {S}.dossier WHERE id = :i"), {"i": r.identidade_id}
    ).scalar_one() == "user-9"


def test_a_slice_nasce_publicada_dentro_do_dossie(conn):
    pai = _grava(conn, _doc())
    r = _grava_slice(conn, _slice_doc())

    assert (r.acao, r.version, r.status) == ("criar_identidade", 1, "published")
    assert r.slug == "01-pix.md", "a chave natural da slice é o filename"

    linha = conn.execute(
        text(
            f"SELECT s.dossier_id, s.archived_at, v.slice, v.body, v.ordinal, v.status "
            f"FROM {S}.dossier_slice s JOIN {S}.dossier_slice_version v "
            f"ON v.id = s.published_version_id WHERE s.id = :i"
        ),
        {"i": r.identidade_id},
    ).one()
    assert linha.dossier_id == pai.identidade_id
    assert linha.archived_at is None
    assert (linha.slice, linha.ordinal, linha.status) == ("Pix", 1, "published")
    assert linha.body.startswith("# Pix")


# ── Regravação ───────────────────────────────────────────────────────────────


def test_regravar_sem_editar_nao_cria_versao(conn):
    primeiro = _grava(conn, _doc())
    antes = conn.execute(
        text(f"SELECT count(*) FROM {S}.dossier_version WHERE dossier_id = :i"),
        {"i": primeiro.identidade_id},
    ).scalar_one()

    segundo = _grava(conn, _doc())

    assert segundo.acao == "inalterado"
    assert segundo.version_id == primeiro.version_id, "o ponteiro não se moveu"
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.dossier_version WHERE dossier_id = :i"),
        {"i": primeiro.identidade_id},
    ).scalar_one() == antes


def test_regravar_editado_cria_a_versao_seguinte_tambem_publicada(conn):
    """No dossiê não existe rascunho: `plan()` diria `draft`, `_sempre_publicada` promove."""
    primeiro = _grava(conn, _doc())
    segundo = _grava(conn, _doc(name="Open Finance (revisado)"))

    assert (segundo.acao, segundo.version, segundo.status) == ("criar_rascunho", 2, "published")
    assert segundo.version_id != primeiro.version_id

    v = _versao(conn, segundo.identidade_id)
    assert (v.id, v.version, v.name) == (segundo.version_id, 2, "Open Finance (revisado)")
    assert v.published_at is not None

    sem_rascunho = conn.execute(
        text(f"SELECT count(*) FROM {S}.dossier_version WHERE dossier_id = :i AND status = 'draft'"),
        {"i": segundo.identidade_id},
    ).scalar_one()
    assert sem_rascunho == 0


def test_a_versao_publicada_anterior_fica_intacta(conn):
    """INV-10: o histórico é a pilha de publicadas, não um campo que se sobrescreve."""
    primeiro = _grava(conn, _doc())
    _grava(conn, _doc(name="Open Finance (revisado)"))

    antiga = conn.execute(
        text(f"SELECT version, status, name, published_at FROM {S}.dossier_version WHERE id = :v"),
        {"v": primeiro.version_id},
    ).one()
    assert (antiga.version, antiga.status, antiga.name) == (1, "published", "Open Finance")
    assert antiga.published_at is not None


def test_o_colega_de_time_corrige_o_dossie_de_quem_escreveu_antes(conn):
    """≠ de `gravar_squad`, que levanta `SlugEmUso`. D-3, consequência 2.

    O acervo é compartilhado e curado por um time: `created_by` é rastro, não tranca.
    Quem pode escrever é quem tem `mjv-admin`, e isso se decide na borda HTTP.
    """
    primeiro = _grava(conn, _doc(), autor=AUTOR)
    segundo = _grava(conn, _doc(name="Open Finance (corrigido)"), autor=COLEGA)

    assert segundo.identidade_id == primeiro.identidade_id
    assert segundo.acao == "criar_rascunho"
    assert conn.execute(
        text(f"SELECT created_by FROM {S}.dossier WHERE id = :i"), {"i": primeiro.identidade_id}
    ).scalar_one() == AUTOR, "o rastro é de quem CRIOU; regravar não o reescreve"


# ── A trava de origem (design §3.6) ──────────────────────────────────────────


def test_o_painel_nao_escreve_no_dossie_que_veio_do_motor(conn):
    """Sem isto, a próxima ingestão sobrescreveria a edição da tela em silêncio."""
    from ai_crew import writer

    _ingerido(conn, "setor-financeiro")

    with pytest.raises(writer.DossierDeOutraOrigem):
        _grava(conn, _doc("setor-financeiro"))


def test_o_painel_nao_escreve_slice_em_dossie_que_veio_do_motor(conn):
    from ai_crew import writer

    _ingerido(conn, "setor-financeiro")

    with pytest.raises(writer.DossierDeOutraOrigem):
        _grava_slice(conn, _slice_doc("setor-financeiro"))


def test_a_recusa_de_origem_nao_escreve_nada(conn):
    from ai_crew import writer

    did = _ingerido(conn, "setor-financeiro")

    with pytest.raises(writer.DossierDeOutraOrigem):
        _grava(conn, _doc("setor-financeiro"))

    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.dossier_version WHERE dossier_id = :i"), {"i": did}
    ).scalar_one() == 0


def test_escrever_em_dossie_arquivado_e_recusado_com_nome(conn):
    """O slug do arquivado continua reservado (`e3c6d9a15b28`): a saída é restaurar.

    Sem esta recusa a gravação tentaria um `INSERT` e morreria em `IntegrityError` — erro
    de banco onde cabe uma recusa que a rota sabe traduzir.
    """
    from ai_crew import writer

    r = _grava(conn, _doc())
    conn.execute(
        text(f"UPDATE {S}.dossier SET archived_at = now() WHERE id = :i"),
        {"i": r.identidade_id},
    )

    with pytest.raises(writer.DossierArquivado):
        _grava(conn, _doc(name="tentativa"))


def test_slice_em_dossie_que_nao_existe_e_recusada(conn):
    from ai_crew import writer

    with pytest.raises(writer.ReferenciaDesconhecida):
        _grava_slice(conn, _slice_doc("dossie-que-nao-existe"))


# ── O ordinal é do servidor ──────────────────────────────────────────────────


def test_o_ordinal_segue_a_ordem_de_criacao(conn):
    _grava(conn, _doc())

    primeira = _grava_slice(conn, _slice_doc(filename="01-pix.md"))
    segunda = _grava_slice(conn, _slice_doc(filename="02-open-banking.md", slice="Open Banking"))

    def ordinal(r):
        return conn.execute(
            text(
                f"SELECT v.ordinal FROM {S}.dossier_slice s "
                f"JOIN {S}.dossier_slice_version v ON v.id = s.published_version_id "
                "WHERE s.id = :i"
            ),
            {"i": r.identidade_id},
        ).scalar_one()

    assert (ordinal(primeira), ordinal(segunda)) == (1, 2)


def test_o_ordinal_do_corpo_e_ignorado_na_criacao(conn):
    """A tela não tem gesto de reordenar; aceitar o campo abriria estado incorrigível."""
    _grava(conn, _doc())
    _grava_slice(conn, _slice_doc(filename="01-pix.md"))

    r = _grava_slice(conn, _slice_doc(filename="02-open-banking.md", ordinal=99))

    assert conn.execute(
        text(
            f"SELECT v.ordinal FROM {S}.dossier_slice s "
            f"JOIN {S}.dossier_slice_version v ON v.id = s.published_version_id "
            "WHERE s.id = :i"
        ),
        {"i": r.identidade_id},
    ).scalar_one() == 2


def test_regravar_a_slice_preserva_o_ordinal(conn):
    _grava(conn, _doc())
    _grava_slice(conn, _slice_doc(filename="01-pix.md"))
    segunda = _grava_slice(conn, _slice_doc(filename="02-open-banking.md", slice="Open Banking"))

    r = _grava_slice(
        conn, _slice_doc(filename="02-open-banking.md", slice="Open Banking", body="# Editado")
    )

    assert (r.acao, r.version, r.status) == ("criar_rascunho", 2, "published")
    assert r.identidade_id == segunda.identidade_id
    assert conn.execute(
        text(
            f"SELECT v.ordinal FROM {S}.dossier_slice s "
            f"JOIN {S}.dossier_slice_version v ON v.id = s.published_version_id "
            "WHERE s.id = :i"
        ),
        {"i": r.identidade_id},
    ).scalar_one() == 2, "regravar não empurra a slice para o fim da lista"


def test_regravar_a_slice_sem_editar_nao_cria_versao(conn):
    """O `ordinal` entra no hash, então ele é resolvido ANTES — senão isto nunca casa."""
    _grava(conn, _doc())
    primeira = _grava_slice(conn, _slice_doc())

    segunda = _grava_slice(conn, _slice_doc())

    assert segunda.acao == "inalterado"
    assert segunda.version_id == primeira.version_id
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.dossier_slice_version WHERE dossier_slice_id = :i"),
        {"i": primeira.identidade_id},
    ).scalar_one() == 1


def test_o_mesmo_filename_em_dossies_diferentes_sao_slices_diferentes(conn):
    """A identidade da slice é `(dossier_id, filename)`, não o filename sozinho."""
    _grava(conn, _doc("open-finance"))
    _grava(conn, _doc("open-banking", name="Open Banking"))

    a = _grava_slice(conn, _slice_doc("open-finance", "01-pix.md"))
    b = _grava_slice(conn, _slice_doc("open-banking", "01-pix.md"))

    assert a.identidade_id != b.identidade_id


# ═══════════════ T4 · ARQUIVAR, RESTAURAR E MOVER ═══════════════


def _expert_com_versao(conn, slug: str, nome: str) -> int:
    """Um agente com uma versão publicada. Devolve o id da VERSÃO, que é onde as
    arestas de dossiê se penduram."""
    eid = conn.execute(
        text(f"INSERT INTO {S}.expert (slug) VALUES (:s) RETURNING id"), {"s": slug}
    ).scalar_one()
    return conn.execute(
        text(
            f"INSERT INTO {S}.expert_version "
            "(expert_id, version, status, content_hash, published_at, name, archetype, "
            "source_path) "
            "VALUES (:e, 1, 'published', 'h', now(), :n, 'expert', 'p.md') RETURNING id"
        ),
        {"e": eid, "n": nome},
    ).scalar_one()


def _estado(conn, tabela: str, ident: int):
    return conn.execute(
        text(f"SELECT archived_at, archived_by FROM {S}.{tabela} WHERE id = :i"), {"i": ident}
    ).one()


def _arquivar(conn, slug: str, *, por="sub-admin"):
    from ai_crew import writer

    return writer.arquivar_dossier(conn, S, slug, arquivado_por=por)


# ── Arquivar o dossiê ────────────────────────────────────────────────────────


def test_arquivar_tira_o_dossie_e_as_slices_dele_do_acervo(conn):
    d = _grava(conn, _doc())
    a = _grava_slice(conn, _slice_doc(filename="01-pix.md"))
    b = _grava_slice(conn, _slice_doc(filename="02-open-banking.md", slice="Open Banking"))

    assert _arquivar(conn, "open-finance") == []

    assert _estado(conn, "dossier", d.identidade_id).archived_by == "sub-admin"
    for r in (a, b):
        assert _estado(conn, "dossier_slice", r.identidade_id).archived_at is not None


def test_arquivar_nao_apaga_versao_nem_aresta(conn):
    """Arquivar muda o que as listagens enxergam; não tira linha do banco."""
    d = _grava(conn, _doc())
    sl = _grava_slice(conn, _slice_doc())
    ev = _expert_com_versao(conn, "analista-risco", "Analista de risco")
    conn.execute(
        text(f"INSERT INTO {S}.expert_dossier_slice (expert_version_id, dossier_slice_id) "
             "VALUES (:e, :s)"),
        {"e": ev, "s": sl.identidade_id},
    )

    assert _arquivar(conn, "open-finance") == []

    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.dossier_version WHERE dossier_id = :i"),
        {"i": d.identidade_id},
    ).scalar_one() == 1
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.expert_dossier_slice WHERE dossier_slice_id = :i"),
        {"i": sl.identidade_id},
    ).scalar_one() == 1


def test_arquivar_recusa_e_nomeia_o_agente_que_abre_o_dossie(conn):
    d = _grava(conn, _doc())
    ev = _expert_com_versao(conn, "analista-risco", "Analista de risco")
    conn.execute(
        text(f"INSERT INTO {S}.expert_dossier (expert_version_id, dossier_id) VALUES (:e, :d)"),
        {"e": ev, "d": d.identidade_id},
    )

    bloqueadores = _arquivar(conn, "open-finance")

    assert [(b.tipo, b.slug, b.name) for b in bloqueadores] == [
        ("expert", "analista-risco", "Analista de risco")
    ]


def test_arquivar_recusa_e_nomeia_o_squad_que_ancora_o_dossie(conn):
    """`squad_expert.dossier_id` é a segunda aresta `RESTRICT` que alcança a identidade."""
    from corpus.entities import RecipeRoleDoc
    from ai_crew.entities import SquadDoc
    from ai_crew import writer

    d = _grava(conn, _doc())
    ev = _expert_com_versao(conn, "mediador", "Mediador")
    eid = conn.execute(
        text(f"SELECT expert_id FROM {S}.expert_version WHERE id = :v"), {"v": ev}
    ).scalar_one()
    # O papel PRECISA existir: `squad_expert` tem FK composta `(squad_version_id,
    # role_id)` → `squad_role`, e é `gravar_squad` quem escreve a tabela de papéis a
    # partir de `doc.roles`. Mesmo molde de `_doc()` em `test_pg_ai_crew_gravar_squad.py`.
    receita = "comite-credito-receita"
    squad = writer.gravar_squad(
        conn, S,
        SquadDoc(
            slug="comite-credito", name="Comitê de crédito", recipe_slug=receita,
            origin="panel",
            roles=[RecipeRoleDoc(recipe_slug=receita, role_id="panelist",
                                 archetype="expert", ordinal=0)],
        ),
        [], tenant_id="tenant-A", created_by=AUTOR,
    )
    conn.execute(
        text(f"INSERT INTO {S}.squad_expert "
             "(squad_version_id, expert_id, role_id, dossier_id, ordinal) "
             "VALUES (:sv, :e, 'panelist', :d, 1)"),
        {"sv": squad.version_id, "e": eid, "d": d.identidade_id},
    )

    bloqueadores = _arquivar(conn, "open-finance")

    assert [(b.tipo, b.slug) for b in bloqueadores] == [("squad", "comite-credito")]


def test_a_recusa_de_arquivamento_nao_escreve_nada(conn):
    d = _grava(conn, _doc())
    sl = _grava_slice(conn, _slice_doc())
    ev = _expert_com_versao(conn, "analista-risco", "Analista de risco")
    conn.execute(
        text(f"INSERT INTO {S}.expert_dossier (expert_version_id, dossier_id) VALUES (:e, :d)"),
        {"e": ev, "d": d.identidade_id},
    )

    assert _arquivar(conn, "open-finance") != []

    assert _estado(conn, "dossier", d.identidade_id).archived_at is None
    assert _estado(conn, "dossier_slice", sl.identidade_id).archived_at is None


def test_arquivar_duas_vezes_e_idempotente_e_preserva_quem_arquivou(conn):
    """O rastro é de quem arquivou PRIMEIRO — garantido pelo `WHERE archived_at IS NULL`."""
    d = _grava(conn, _doc())

    assert _arquivar(conn, "open-finance", por="sub-primeiro") == []
    primeiro = _estado(conn, "dossier", d.identidade_id)
    assert _arquivar(conn, "open-finance", por="sub-segundo") == []

    depois = _estado(conn, "dossier", d.identidade_id)
    assert (depois.archived_by, depois.archived_at) == ("sub-primeiro", primeiro.archived_at)


def test_arquivar_dossie_do_motor_e_recusado(conn):
    from ai_crew import writer

    _ingerido(conn, "setor-financeiro")

    with pytest.raises(writer.DossierDeOutraOrigem):
        _arquivar(conn, "setor-financeiro")


# ── Arquivar uma slice sozinha ───────────────────────────────────────────────


def test_arquivar_slice_sozinha_nao_toca_o_dossie(conn):
    from ai_crew import writer

    d = _grava(conn, _doc())
    a = _grava_slice(conn, _slice_doc(filename="01-pix.md"))
    b = _grava_slice(conn, _slice_doc(filename="02-open-banking.md", slice="Open Banking"))

    assert writer.arquivar_slice(
        conn, S, d.identidade_id, "01-pix.md", arquivado_por="sub-admin"
    ) == []

    assert _estado(conn, "dossier_slice", a.identidade_id).archived_at is not None
    assert _estado(conn, "dossier_slice", b.identidade_id).archived_at is None
    assert _estado(conn, "dossier", d.identidade_id).archived_at is None


def test_arquivar_slice_recusa_quando_um_agente_a_cita(conn):
    from ai_crew import writer

    d = _grava(conn, _doc())
    sl = _grava_slice(conn, _slice_doc())
    ev = _expert_com_versao(conn, "analista-risco", "Analista de risco")
    conn.execute(
        text(f"INSERT INTO {S}.expert_dossier_slice (expert_version_id, dossier_slice_id) "
             "VALUES (:e, :s)"),
        {"e": ev, "s": sl.identidade_id},
    )

    bloqueadores = writer.arquivar_slice(
        conn, S, d.identidade_id, "01-pix.md", arquivado_por="sub-admin"
    )

    assert [(b.tipo, b.slug) for b in bloqueadores] == [("expert", "analista-risco")]
    assert _estado(conn, "dossier_slice", sl.identidade_id).archived_at is None


def test_a_slice_citada_nao_impede_arquivar_o_dossie_inteiro(conn):
    """Design §3.4: quem prende a slice prende por DENTRO do dossiê que está saindo."""
    d = _grava(conn, _doc())
    sl = _grava_slice(conn, _slice_doc())
    ev = _expert_com_versao(conn, "analista-risco", "Analista de risco")
    conn.execute(
        text(f"INSERT INTO {S}.expert_dossier_slice (expert_version_id, dossier_slice_id) "
             "VALUES (:e, :s)"),
        {"e": ev, "s": sl.identidade_id},
    )

    assert _arquivar(conn, "open-finance") == []


# ── Restaurar ────────────────────────────────────────────────────────────────


def test_restaurar_devolve_o_dossie_e_as_slices_que_sairam_com_ele(conn):
    from ai_crew import writer

    d = _grava(conn, _doc())
    sl = _grava_slice(conn, _slice_doc())
    _arquivar(conn, "open-finance")

    assert writer.restaurar_dossier(conn, S, "open-finance") is True

    assert _estado(conn, "dossier", d.identidade_id).archived_at is None
    assert _estado(conn, "dossier_slice", sl.identidade_id).archived_at is None


def test_restaurar_nao_ressuscita_a_slice_que_ja_estava_apagada(conn):
    """Restaurar a pasta não é desfazer todo apagamento que já houve dentro dela.

    O critério é a igualdade de `archived_at`: `now()` é o instante de início da
    TRANSAÇÃO, então o que saiu junto tem marcador idêntico e o que saiu antes, não.
    """
    from ai_crew import writer

    d = _grava(conn, _doc())
    antes = _grava_slice(conn, _slice_doc(filename="01-pix.md"))
    junto = _grava_slice(conn, _slice_doc(filename="02-open-banking.md", slice="Open Banking"))

    conn.execute(
        text(f"UPDATE {S}.dossier_slice SET archived_at = now() - interval '1 day', "
             "archived_by = 'sub-antes' WHERE id = :i"),
        {"i": antes.identidade_id},
    )
    _arquivar(conn, "open-finance")
    writer.restaurar_dossier(conn, S, "open-finance")

    assert _estado(conn, "dossier", d.identidade_id).archived_at is None
    assert _estado(conn, "dossier_slice", junto.identidade_id).archived_at is None
    assert _estado(conn, "dossier_slice", antes.identidade_id).archived_by == "sub-antes"


def test_restaurar_o_que_nao_esta_arquivado_devolve_false(conn):
    from ai_crew import writer

    _grava(conn, _doc())

    assert writer.restaurar_dossier(conn, S, "open-finance") is False


# ── Mover ────────────────────────────────────────────────────────────────────


def test_mover_preserva_id_versoes_e_arestas(conn):
    """É por isto que mover é gesto próprio, e não apagar + criar do outro lado."""
    from ai_crew import writer

    _grava(conn, _doc("open-finance"))
    destino = _grava(conn, _doc("open-banking", name="Open Banking"))
    sl = _grava_slice(conn, _slice_doc("open-finance", "01-pix.md"))
    _grava_slice(conn, _slice_doc("open-finance", "01-pix.md", body="# Pix v2"))
    ev = _expert_com_versao(conn, "analista-risco", "Analista de risco")
    conn.execute(
        text(f"INSERT INTO {S}.expert_dossier_slice (expert_version_id, dossier_slice_id) "
             "VALUES (:e, :s)"),
        {"e": ev, "s": sl.identidade_id},
    )

    writer.mover_slice(conn, S, sl.identidade_id, destino.identidade_id)

    assert conn.execute(
        text(f"SELECT dossier_id FROM {S}.dossier_slice WHERE id = :i"), {"i": sl.identidade_id}
    ).scalar_one() == destino.identidade_id
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.dossier_slice_version WHERE dossier_slice_id = :i"),
        {"i": sl.identidade_id},
    ).scalar_one() == 2, "as duas versões continuam penduradas na MESMA identidade"
    assert conn.execute(
        text(f"SELECT count(*) FROM {S}.expert_dossier_slice WHERE dossier_slice_id = :i"),
        {"i": sl.identidade_id},
    ).scalar_one() == 1


def test_mover_para_dossie_que_ja_tem_o_nome_e_recusado_sem_escrever(conn):
    from ai_crew import writer

    _grava(conn, _doc("open-finance"))
    destino = _grava(conn, _doc("open-banking", name="Open Banking"))
    sl = _grava_slice(conn, _slice_doc("open-finance", "01-pix.md"))
    _grava_slice(conn, _slice_doc("open-banking", "01-pix.md"))

    with pytest.raises(writer.FilenameEmUso):
        writer.mover_slice(conn, S, sl.identidade_id, destino.identidade_id)

    assert conn.execute(
        text(f"SELECT dossier_id FROM {S}.dossier_slice WHERE id = :i"), {"i": sl.identidade_id}
    ).scalar_one() != destino.identidade_id


def test_o_nome_ocupado_por_slice_arquivada_tambem_bloqueia_o_move(conn):
    """`uq_dossier_slice_arquivo` não enxerga `archived_at`: o nome segue ocupado."""
    from ai_crew import writer

    _grava(conn, _doc("open-finance"))
    destino = _grava(conn, _doc("open-banking", name="Open Banking"))
    sl = _grava_slice(conn, _slice_doc("open-finance", "01-pix.md"))
    ocupante = _grava_slice(conn, _slice_doc("open-banking", "01-pix.md"))
    writer.arquivar_slice(
        conn, S, destino.identidade_id, "01-pix.md", arquivado_por="sub-admin"
    )
    assert _estado(conn, "dossier_slice", ocupante.identidade_id).archived_at is not None

    with pytest.raises(writer.FilenameEmUso):
        writer.mover_slice(conn, S, sl.identidade_id, destino.identidade_id)


def test_mover_para_dentro_ou_para_fora_de_dossie_do_motor_e_recusado(conn):
    from ai_crew import writer

    _grava(conn, _doc("open-finance"))
    sl = _grava_slice(conn, _slice_doc("open-finance", "01-pix.md"))
    do_motor = _ingerido(conn, "setor-financeiro")

    with pytest.raises(writer.DossierDeOutraOrigem):
        writer.mover_slice(conn, S, sl.identidade_id, do_motor)
