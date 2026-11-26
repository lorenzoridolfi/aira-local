"""`scoping`: a regra de desempate entre o acervo compartilhado e o do cliente.

Uma regra, um lugar. O que estes testes protegem é o caso que não aparece sozinho: o
mesmo slug existindo dos DOIS lados. É o caso normal de "personalizar um agente da MJV",
e é onde uma resolução ingênua devolve a linha errada — ou as duas.

Desde `studio-dossies-crud` há um segundo recorte no mesmo lugar: o **arquivado não
resolve e não aparece no acervo**. Ele está aqui, e não em cada chamador, porque é o
mesmo raciocínio — regra que se repete em N rotas é regra que uma delas vai esquecer.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, text

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
TENANT = "tenant-A"
OUTRO = "tenant-B"


@pytest.fixture
def conn(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.begin() as c:
        yield c
    eng.dispose()


def _expert(conn, slug: str, tenant: str | None, *, nome: str, versoes: int = 1) -> int:
    """Identidade + `versoes` versões, a última publicada e apontada pelo ponteiro."""
    conn.execute(
        text(f"INSERT INTO {S}.expert (slug, tenant_id) VALUES (:s, :t)"),
        {"s": slug, "t": tenant},
    )
    eid = conn.execute(
        text(f"SELECT id FROM {S}.expert WHERE slug = :s AND tenant_id IS NOT DISTINCT FROM :t"),
        {"s": slug, "t": tenant},
    ).scalar()
    ultima = None
    for n in range(1, versoes + 1):
        ultima = conn.execute(
            text(
                f"INSERT INTO {S}.expert_version "
                "(expert_id, version, status, content_hash, name, archetype, description, "
                " tensions, source_path, published_at) "
                "VALUES (:e, :v, 'published', :h, :n, 'expert', :d, :tn, :sp, now()) RETURNING id"
            ),
            {
                "e": eid, "v": n, "h": f"{slug}-{tenant}-v{n}",
                "n": f"{nome} v{n}", "d": f"descrição de {slug}", "tn": ["tensão"],
                # NOT NULL em `expert_version` (só o do `squad_version` virou anulável):
                # nada cria expert pelo painel ainda, então todo expert vem de arquivo.
                "sp": f"crew_data/library/agents/{slug}.md",
            },
        ).scalar()
    conn.execute(
        text(f"UPDATE {S}.expert SET published_version_id = :v WHERE id = :e"),
        {"v": ultima, "e": eid},
    )
    return eid


def test_resolver_devolve_o_do_tenant_quando_os_dois_existem(conn):
    from ai_crew import scoping

    _expert(conn, "perito", None, nome="Perito da MJV")
    do_tenant = _expert(conn, "perito", TENANT, nome="Perito do cliente")

    assert scoping.resolver(conn, S, "expert", "perito", TENANT) == do_tenant


def test_resolver_cai_no_compartilhado_quando_o_tenant_nao_tem(conn):
    from ai_crew import scoping

    compartilhado = _expert(conn, "perito", None, nome="Perito da MJV")

    assert scoping.resolver(conn, S, "expert", "perito", TENANT) == compartilhado


def test_resolver_nao_enxerga_o_de_outro_cliente(conn):
    from ai_crew import scoping

    _expert(conn, "perito", OUTRO, nome="Perito do outro")

    assert scoping.resolver(conn, S, "expert", "perito", TENANT) is None


def test_resolver_recusa_entidade_fora_da_allowlist(conn):
    """O nome da tabela entra em f-string de SQL — não pode vir de fora."""
    from ai_crew import scoping

    with pytest.raises(ValueError, match="entidade sem posse"):
        scoping.resolver(conn, S, "expert; DROP TABLE x", "perito", TENANT)


def test_versao_efetiva_prefere_a_publicada_corrente(conn):
    """E não a de maior `version`: o histórico é a pilha de publicadas."""
    from ai_crew import scoping

    eid = _expert(conn, "perito", None, nome="Perito", versoes=2)
    ponteiro = conn.execute(
        text(f"SELECT published_version_id FROM {S}.expert WHERE id = :e"), {"e": eid}
    ).scalar()
    # Uma versão MAIS NOVA, em rascunho — não publicada, logo não é a efetiva.
    conn.execute(
        text(
            f"INSERT INTO {S}.expert_version "
            "(expert_id, version, status, content_hash, name, archetype, source_path) "
            "VALUES (:e, 3, 'draft', 'h3', 'Perito v3', 'expert', 'crew_data/x.md')"
        ),
        {"e": eid},
    )

    assert scoping.versao_efetiva(conn, S, "expert", eid) == ponteiro


def test_versao_efetiva_cai_no_rascunho_quando_nada_foi_publicado(conn):
    """O caso do squad recém-escrito pelo painel: nasce `draft`, sem publicada."""
    from ai_crew import scoping

    conn.execute(text(f"INSERT INTO {S}.squad (slug, tenant_id) VALUES ('novo', :t)"), {"t": TENANT})
    sid = conn.execute(text(f"SELECT id FROM {S}.squad WHERE slug = 'novo'")).scalar()
    vid = conn.execute(
        text(
            f"INSERT INTO {S}.squad_version (squad_id, version, status, content_hash, name, origin) "
            "VALUES (:s, 1, 'draft', 'h', 'Novo', 'panel') RETURNING id"
        ),
        {"s": sid},
    ).scalar()

    assert scoping.versao_efetiva(conn, S, "squad", sid) == vid


def test_experts_visiveis_traz_compartilhados_e_os_do_tenant(conn):
    from ai_crew import scoping

    _expert(conn, "da-casa", None, nome="Da casa")
    _expert(conn, "do-cliente", TENANT, nome="Do cliente")
    _expert(conn, "do-outro", OUTRO, nome="Do outro")

    slugs = {e.slug for e in scoping.experts_visiveis(conn, S, TENANT)}

    assert slugs == {"da-casa", "do-cliente"}


def test_experts_visiveis_nao_duplica_slug_personalizado(conn):
    """Duas linhas com o mesmo slug no prompt fariam a LLM escolher sem critério."""
    from ai_crew import scoping

    _expert(conn, "perito", None, nome="Perito da MJV")
    _expert(conn, "perito", TENANT, nome="Perito do cliente")

    visiveis = [e for e in scoping.experts_visiveis(conn, S, TENANT) if e.slug == "perito"]

    assert len(visiveis) == 1
    assert visiveis[0].tenant_id == TENANT
    assert visiveis[0].name.startswith("Perito do cliente")


def test_experts_visiveis_nao_carrega_persona_nem_modelo(conn):
    """Guarda de não-vazamento: o universo vai para dentro de um prompt."""
    from ai_crew import scoping

    _expert(conn, "perito", None, nome="Perito")

    campos = scoping.experts_visiveis(conn, S, TENANT)[0].__dict__

    assert "persona" not in campos and "model" not in campos


# ═══════════════ T5 · O ACERVO DE DOSSIÊS ═══════════════


def _dossie(conn, slug: str, *, tenant=None, autor=None, nome="Dossiê", versoes=1) -> int:
    """Identidade + versões, a última publicada e apontada pelo ponteiro.

    `autor=None` é o dossiê do INGESTOR: `created_by` vazio é o que marca a origem
    `files` (design §3.6), e não uma coluna de procedência.
    """
    did = conn.execute(
        text(f"INSERT INTO {S}.dossier (slug, tenant_id, created_by) "
             "VALUES (:s, :t, :c) RETURNING id"),
        {"s": slug, "t": tenant, "c": autor},
    ).scalar_one()
    ultima = None
    for n in range(1, versoes + 1):
        ultima = conn.execute(
            text(
                f"INSERT INTO {S}.dossier_version "
                "(dossier_id, version, status, content_hash, name, description, sources, "
                " index_body, source_path, published_at) "
                "VALUES (:d, :v, 'published', :h, :n, :desc, :src, '', :sp, now()) RETURNING id"
            ),
            {
                "d": did, "v": n, "h": f"{slug}-{tenant}-v{n}", "n": f"{nome} v{n}",
                "desc": f"descrição de {slug}", "src": ["BCB"],
                "sp": None if autor else f"crew_data/library/knowledge/{slug}/INDEX.md",
            },
        ).scalar_one()
    conn.execute(
        text(f"UPDATE {S}.dossier SET published_version_id = :v WHERE id = :d"),
        {"v": ultima, "d": did},
    )
    return did


def _fatia(conn, dossier_id: int, filename: str, *, ordinal: int, body: str = "corpo") -> int:
    sid = conn.execute(
        text(f"INSERT INTO {S}.dossier_slice (dossier_id, filename) "
             "VALUES (:d, :f) RETURNING id"),
        {"d": dossier_id, "f": filename},
    ).scalar_one()
    vid = conn.execute(
        text(
            f"INSERT INTO {S}.dossier_slice_version "
            "(dossier_slice_id, version, status, content_hash, slice, sources, body, ordinal, "
            " published_at) "
            "VALUES (:s, 1, 'published', :h, :sl, :src, :b, :o, now()) RETURNING id"
        ),
        {"s": sid, "h": f"{filename}-v1", "sl": filename.removesuffix(".md"),
         "src": ["BCB Res. 1"], "b": body, "o": ordinal},
    ).scalar_one()
    conn.execute(
        text(f"UPDATE {S}.dossier_slice SET published_version_id = :v WHERE id = :s"),
        {"v": vid, "s": sid},
    )
    return sid


def _acervo(conn, tenant=TENANT):
    from ai_crew import scoping

    return {d.slug: d for d in scoping.dossiers_visiveis(conn, S, tenant)}


# ── O recorte de posse, o mesmo do expert ────────────────────────────────────


def test_o_acervo_traz_compartilhados_e_os_do_tenant(conn):
    _dossie(conn, "setor-financeiro", tenant=None)
    _dossie(conn, "so-do-cliente", tenant=TENANT)
    _dossie(conn, "de-outro", tenant=OUTRO)

    assert set(_acervo(conn)) == {"setor-financeiro", "so-do-cliente"}


def test_o_acervo_nao_duplica_slug_personalizado(conn):
    _dossie(conn, "setor-financeiro", tenant=None, nome="Compartilhado")
    do_cliente = _dossie(conn, "setor-financeiro", tenant=TENANT, nome="Do cliente")

    acervo = _acervo(conn)

    assert list(acervo) == ["setor-financeiro"]
    assert acervo["setor-financeiro"].dossier_id == do_cliente


# ── O recorte de arquivamento ────────────────────────────────────────────────


def test_o_dossie_arquivado_sai_do_acervo(conn):
    _dossie(conn, "setor-financeiro")
    did = _dossie(conn, "aposentado")
    conn.execute(
        text(f"UPDATE {S}.dossier SET archived_at = now() WHERE id = :d"), {"d": did}
    )

    assert set(_acervo(conn)) == {"setor-financeiro"}


def test_a_slice_arquivada_sai_do_dossie_que_continua(conn):
    did = _dossie(conn, "setor-financeiro")
    _fatia(conn, did, "01-pix.md", ordinal=1)
    sid = _fatia(conn, did, "02-open-banking.md", ordinal=2)
    conn.execute(
        text(f"UPDATE {S}.dossier_slice SET archived_at = now() WHERE id = :s"), {"s": sid}
    )

    assert [sl.filename for sl in _acervo(conn)["setor-financeiro"].slices] == ["01-pix.md"]


def test_o_resolver_nao_devolve_dossie_arquivado(conn):
    """Sem isto, o `PUT` do squad ainda ancoraria um membro num dossiê fora do acervo."""
    from ai_crew import scoping

    did = _dossie(conn, "setor-financeiro")
    assert scoping.resolver(conn, S, "dossier", "setor-financeiro", TENANT) == did

    conn.execute(
        text(f"UPDATE {S}.dossier SET archived_at = now() WHERE id = :d"), {"d": did}
    )

    assert scoping.resolver(conn, S, "dossier", "setor-financeiro", TENANT) is None


def test_o_resolver_nao_devolve_expert_arquivado(conn):
    """O recorte vale para as DUAS identidades arquiváveis, não só para o dossiê."""
    from ai_crew import scoping

    eid = _expert(conn, "analista-risco", None, nome="Analista de risco")
    assert scoping.resolver(conn, S, "expert", "analista-risco", TENANT) == eid

    conn.execute(text(f"UPDATE {S}.expert SET archived_at = now() WHERE id = :e"), {"e": eid})

    assert scoping.resolver(conn, S, "expert", "analista-risco", TENANT) is None


def test_o_resolver_continua_servindo_quem_nao_tem_a_coluna(conn):
    """`squad` e `method` não têm `archived_at`: a cláusula é condicional de propósito.

    Um `AND archived_at IS NULL` incondicional quebraria os dois com erro de SQL — e este
    teste é o que pega isso na hora, não em produção.
    """
    from ai_crew import scoping

    conn.execute(text(f"INSERT INTO {S}.method (slug) VALUES ('mapa-de-empatia')"))

    assert scoping.resolver(conn, S, "method", "mapa-de-empatia", TENANT) is not None
    assert scoping.resolver(conn, S, "squad", "nao-existe", TENANT) is None


# ── A forma que a tela consome ───────────────────────────────────────────────


def test_a_origem_vem_de_created_by_e_nao_de_coluna(conn):
    _dossie(conn, "setor-financeiro", autor=None)
    _dossie(conn, "open-finance", autor="user-1")

    acervo = _acervo(conn)

    assert acervo["setor-financeiro"].origin == "files"
    assert acervo["open-finance"].origin == "panel"


def test_a_slice_traz_tamanho_e_data_mas_nunca_o_corpo(conn):
    """RF-1: os corpos somam 27× o metadado, e a busca da tela nunca olha o conteúdo."""
    did = _dossie(conn, "setor-financeiro")
    _fatia(conn, did, "01-pix.md", ordinal=1, body="conteúdo")

    fatia = _acervo(conn)["setor-financeiro"].slices[0]

    assert not hasattr(fatia, "body")
    assert fatia.size == len("conteúdo".encode()), "octet_length conta BYTES, não caracteres"
    assert fatia.updated_at is not None
    assert (fatia.filename, fatia.slice, fatia.ordinal) == ("01-pix.md", "01-pix", 1)
    assert fatia.sources == ("BCB Res. 1",)


def test_as_slices_saem_na_ordem_do_ordinal(conn):
    did = _dossie(conn, "setor-financeiro")
    _fatia(conn, did, "zz-ultimo.md", ordinal=3)
    _fatia(conn, did, "aa-primeiro.md", ordinal=1)
    _fatia(conn, did, "mm-meio.md", ordinal=2)

    assert [sl.ordinal for sl in _acervo(conn)["setor-financeiro"].slices] == [1, 2, 3]


def test_a_ficha_da_pasta_nao_se_repete_por_documento(conn):
    """Duas consultas, não um JOIN: a junção repetiria a pasta N vezes e o `DISTINCT ON`
    deixaria passar UM documento por pasta."""
    did = _dossie(conn, "setor-financeiro")
    for n in range(1, 4):
        _fatia(conn, did, f"0{n}-doc.md", ordinal=n)

    acervo = _acervo(conn)

    assert len(acervo) == 1
    assert len(acervo["setor-financeiro"].slices) == 3


def test_a_versao_que_vale_e_a_publicada_corrente(conn):
    """Mesmo desempate de `experts_visiveis`: a apontada pelo ponteiro, não a maior."""
    _dossie(conn, "setor-financeiro", nome="Setor financeiro", versoes=3)

    assert _acervo(conn)["setor-financeiro"].name == "Setor financeiro v3"


def test_o_acervo_vazio_nao_consulta_slice(conn):
    assert _acervo(conn) == {}
