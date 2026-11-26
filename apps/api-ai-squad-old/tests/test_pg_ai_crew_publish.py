"""Publicação: a transição `draft` → `published`, e o que a impede.

Três garantias distintas, com donos distintos — e o teste separa os donos de propósito,
porque confundi-los é como uma invariante vira "convenção que todo mundo respeita":

- **INV-10** (publicada é imutável) é do BANCO, por trigger. Validador não serve: ele
  percebe o UPDATE depois de feito, e a linha já foi reescrita.
- **INV-11** (publish gate) é do VALIDADOR: consulta o grafo, não cabe em constraint.
- **A transição em si** é de `versioning.publish`.
"""

from __future__ import annotations

import os
import sys

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts")
)

S = AI_CREW_SCHEMA


@pytest.fixture
def conn(prepared_db, monkeypatch):
    import ingest_ai_crew as ing
    from config import _with_driver

    url = _with_driver(prepared_db, "")
    monkeypatch.setattr(ing, "build_engine", lambda: create_engine(url))
    assert ing.main([]) == 0
    eng = create_engine(url)
    with eng.begin() as c:
        yield c
    eng.dispose()


def _versoes(conn, slug: str):
    return conn.execute(
        text(
            f"SELECT v.version, v.status FROM {S}.squad_version v "
            f"JOIN {S}.squad s ON s.id = v.squad_id WHERE s.slug = :x ORDER BY v.version"
        ),
        {"x": slug},
    ).all()


def _ponteiro(conn, slug: str):
    return conn.execute(
        text(f"SELECT published_version_id FROM {S}.squad WHERE slug = :x"), {"x": slug}
    ).scalar_one()


# ── INV-10: o banco recusa ──────────────────────────────────────────────────


def test_update_em_versao_publicada_e_recusado(conn):
    vid = conn.execute(
        text(f"SELECT id FROM {S}.expert_version WHERE status = 'published' LIMIT 1")
    ).scalar_one()
    with pytest.raises(IntegrityError, match="imutavel"):
        conn.execute(
            text(f"UPDATE {S}.expert_version SET name = 'reescrito' WHERE id = :v"), {"v": vid}
        )


def test_delete_em_versao_publicada_e_recusado(conn):
    vid = conn.execute(
        text(f"SELECT id FROM {S}.method_version WHERE status = 'published' LIMIT 1")
    ).scalar_one()
    with pytest.raises(IntegrityError, match="imutavel"):
        conn.execute(text(f"DELETE FROM {S}.method_version WHERE id = :v"), {"v": vid})


def test_rascunho_continua_editavel_e_descartavel(conn):
    """O trigger olha o valor ANTIGO: rascunho não é atingido."""
    vid = conn.execute(
        text(f"SELECT id FROM {S}.squad_version WHERE status = 'draft' LIMIT 1")
    ).scalar_one()
    conn.execute(text(f"UPDATE {S}.squad_version SET name = 'editado' WHERE id = :v"), {"v": vid})
    assert (
        conn.execute(
            text(f"SELECT name FROM {S}.squad_version WHERE id = :v"), {"v": vid}
        ).scalar_one()
        == "editado"
    )


# ── A transição ─────────────────────────────────────────────────────────────


def test_publicar_um_rascunho_promove_e_reaponta(conn):
    from ai_crew.versioning import publish

    slug = "innovation-crew-v3"  # veio de squads-inprogress/, nasceu draft
    assert [tuple(r) for r in _versoes(conn, slug)] == [(1, "draft")]
    assert _ponteiro(conn, slug) is None

    vid = publish(conn, S, "squad", slug)

    assert [tuple(r) for r in _versoes(conn, slug)] == [(1, "published")]
    assert _ponteiro(conn, slug) == vid
    assert (
        conn.execute(
            text(f"SELECT published_at IS NOT NULL FROM {S}.squad_version WHERE id = :v"),
            {"v": vid},
        ).scalar_one()
        is True
    )


def test_publicar_preserva_a_publicada_anterior(conn):
    """O histórico é a pilha de publicadas — a anterior não é sobrescrita nem apagada."""
    from ai_crew.versioning import publish

    slug = "opportunity-committee"  # nasceu published
    v1 = _ponteiro(conn, slug)
    squad_id = conn.execute(
        text(f"SELECT id FROM {S}.squad WHERE slug = :x"), {"x": slug}
    ).scalar_one()
    conn.execute(
        text(
            f"INSERT INTO {S}.squad_version (squad_id, version, status, content_hash, name, "
            "origin, source_path) VALUES (:s, 2, 'draft', 'novo-hash', 'v2', 'squads', 'm.yaml')"
        ),
        {"s": squad_id},
    )

    v2 = publish(conn, S, "squad", slug)

    assert [tuple(r) for r in _versoes(conn, slug)] == [(1, "published"), (2, "published")]
    assert _ponteiro(conn, slug) == v2 != v1


def test_publicar_sem_rascunho_levanta(conn):
    from ai_crew.versioning import publish

    with pytest.raises(ValueError, match="não tem rascunho"):
        publish(conn, S, "squad", "opportunity-committee")


# ── INV-11: o publish gate ──────────────────────────────────────────────────


def test_publish_gate_aprova_squad_cujos_alvos_estao_publicados(conn):
    from ai_crew import validators

    vid = conn.execute(
        text(
            f"SELECT v.id FROM {S}.squad_version v JOIN {S}.squad s ON s.id = v.squad_id "
            "WHERE s.slug = 'innovation-crew-v3'"
        )
    ).scalar_one()
    assert validators.publish_gate(conn, S, "squad", vid) == []


def test_publish_gate_recusa_quando_um_membro_so_tem_rascunho(conn):
    """Sem o gate, um squad publicado apontaria um expert que não está no ar."""
    from ai_crew import validators

    vid = conn.execute(
        text(
            f"SELECT v.id FROM {S}.squad_version v JOIN {S}.squad s ON s.id = v.squad_id "
            "WHERE s.slug = 'innovation-crew-v3'"
        )
    ).scalar_one()
    membro = conn.execute(
        text(f"SELECT expert_id FROM {S}.squad_expert WHERE squad_version_id = :v LIMIT 1"),
        {"v": vid},
    ).scalar_one()
    conn.execute(
        text(f"UPDATE {S}.expert SET published_version_id = NULL WHERE id = :e"), {"e": membro}
    )

    problemas = validators.publish_gate(conn, S, "squad", vid)
    assert len(problemas) == 1
    assert problemas[0].invariante == "INV-11"
    assert "não tem versão publicada" in problemas[0].detalhe
