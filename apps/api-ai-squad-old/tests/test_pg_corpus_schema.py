"""Migration das 14 tabelas `crew_*` contra PostgreSQL real — T8.

Estes testes existem porque a metadata do SQLAlchemy (T7) prova o que foi DECLARADO, não
o que o banco criou. A diferença importa: uma FK composta com alvo sem índice único é
aceita pela metadata e recusada pelo Postgres.

Além de conferir a estrutura, tentam VIOLAR cada política — é a única forma de provar que
o RESTRICT e o CASCADE estão fazendo trabalho, e não apenas presentes no DDL.

Requer `AI_SQUAD_TEST_DB` (banco descartável). Nunca paralelizar: `prepared_db` faz
`DROP SCHEMA crew CASCADE`.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, text

pytestmark = pytest.mark.pg

SCHEMA_TABELAS = [
    "crew_agents", "crew_agent_dossiers", "crew_agent_methods", "crew_agent_tensions",
    "crew_dossiers", "crew_dossier_slices", "crew_ingest_runs", "crew_methods",
    "crew_recipe_phases", "crew_recipe_roles", "crew_recipes",
    "crew_squad_manifest_members", "crew_squad_manifests", "crew_visual_artifacts",
]

TABELAS_ANTIGAS = [
    "sessions", "artifacts", "chat", "experts", "expert_skills", "squads",
    "squad_members", "squad_suggestions", "triage_script_lines", "squad_edit_grants",
]

H = "0" * 64


@pytest.fixture
def engine(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    yield eng
    eng.dispose()


@pytest.fixture
def schema():
    import os

    return os.environ["CREW_DB_SCHEMA"]


def _semear_minimo(conn, schema):
    """O menor grafo válido que satisfaz todas as FKs — base dos testes de violação."""
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_visual_artifacts
            (path, filename, category, html, source_path, content_hash)
        VALUES ('library/visual-artifacts/x.html', 'x.html', 'method', '<div/>', 'p', '{H}')
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_agents
            (slug, name, archetype, source_path, content_hash)
        VALUES ('agente-a', 'Agente A', 'expert', 'p', '{H}'),
               ('agente-b', 'Agente B', 'stakeholder', 'p', '{H}')
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_methods
            (slug, name, kind, visual_artifact_path, source_path, content_hash)
        VALUES ('metodo-x', 'metodo-x', 'technique', 'library/visual-artifacts/x.html', 'p', '{H}')
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_dossiers (slug, name, source_path, content_hash)
        VALUES ('setor-y', 'setor-y', 'p', '{H}')
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_recipes (slug, name, source_path, content_hash)
        VALUES ('receita-r', 'receita-r', 'p', '{H}')
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_recipe_roles (recipe_slug, role_id, ordinal)
        VALUES ('receita-r', 'papel-p', 0)
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_recipe_phases (recipe_slug, phase_id, primitive, ordinal)
        VALUES ('receita-r', '0', 'frame-challenge', 0)
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_squad_manifests
            (slug, name, recipe_slug, source_path, content_hash)
        VALUES ('time-t', 'Time T', 'receita-r', 'p', '{H}')
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_squad_manifest_members
            (manifest_slug, ordinal, recipe_slug, role, agent_slug)
        VALUES ('time-t', 0, 'receita-r', 'papel-p', 'agente-a')
    """))
    conn.execute(text(f"""
        INSERT INTO "{schema}".crew_agent_methods
            (agent_slug, method_slug, ordinal) VALUES ('agente-a', 'metodo-x', 0)
    """))


# ── Estrutura ───────────────────────────────────────────────────────────────


def test_as_14_tabelas_existem_no_banco(engine, schema):
    with engine.connect() as conn:
        nomes = {
            r[0] for r in conn.execute(text(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = :s"
            ), {"s": schema})
        }
    assert set(SCHEMA_TABELAS) <= nomes


def test_tabelas_novas_nascem_vazias(engine, schema):
    """Sem seed na migration (D4) — quem popula é o ingestor."""
    with engine.connect() as conn:
        for t in SCHEMA_TABELAS:
            n = conn.execute(text(f'SELECT count(*) FROM "{schema}".{t}')).scalar()
            assert n == 0, f"{t} nasceu com {n} linhas"


def test_as_10_tabelas_antigas_continuam_intactas(engine, schema):
    with engine.connect() as conn:
        nomes = {
            r[0] for r in conn.execute(text(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = :s"
            ), {"s": schema})
        }
        assert set(TABELAS_ANTIGAS) <= nomes
        fks_antigas = conn.execute(text("""
            SELECT count(*) FROM information_schema.table_constraints
            WHERE table_schema = :s AND constraint_type = 'FOREIGN KEY'
              AND table_name = ANY(:t)
        """), {"s": schema, "t": TABELAS_ANTIGAS}).scalar()
    assert fks_antigas == 0, "uma FK nova apontou para as tabelas antigas"


def test_toda_tabela_nova_tem_pk_nomeada(engine, schema):
    with engine.connect() as conn:
        pks = {
            r[0]: r[1] for r in conn.execute(text("""
                SELECT table_name, constraint_name FROM information_schema.table_constraints
                WHERE table_schema = :s AND constraint_type = 'PRIMARY KEY'
                  AND table_name LIKE 'crew\\_%'
            """), {"s": schema})
        }
    assert set(pks) == set(SCHEMA_TABELAS)
    for tabela, nome in pks.items():
        assert nome == f"pk_{tabela}"


def test_fks_criadas_com_o_delete_rule_esperado(engine, schema):
    with engine.connect() as conn:
        linhas = conn.execute(text("""
            SELECT tc.table_name, tc.constraint_name, rc.delete_rule
            FROM information_schema.table_constraints tc
            JOIN information_schema.referential_constraints rc
              ON rc.constraint_name = tc.constraint_name
             AND rc.constraint_schema = tc.table_schema
            WHERE tc.table_schema = :s AND tc.constraint_type = 'FOREIGN KEY'
        """), {"s": schema}).all()

    regras = {(t, c): d for t, c, d in linhas}
    assert len(regras) == 18, f"esperado 18 FKs, encontrado {len(regras)}"

    restrict = {c for (_, c), d in regras.items() if d == "RESTRICT"}
    cascade = {c for (_, c), d in regras.items() if d == "CASCADE"}
    assert "fk_crew_agent_methods_method_slug" in restrict
    assert "fk_crew_agent_methods_agent_slug" in cascade
    assert "fk_crew_squad_manifest_members_recipe_slug_role" in restrict
    assert "fk_crew_squad_manifest_members_manifest_slug_recipe_slug" in cascade
    assert len(restrict) + len(cascade) == 18, "há FK sem ON DELETE explícito"


def test_unique_composto_do_manifesto_existe_no_banco(engine, schema):
    with engine.connect() as conn:
        n = conn.execute(text("""
            SELECT count(*) FROM information_schema.table_constraints
            WHERE table_schema = :s AND constraint_type = 'UNIQUE'
              AND constraint_name = 'uq_crew_squad_manifests_slug_recipe_slug'
        """), {"s": schema}).scalar()
    assert n == 1


def test_checks_criados(engine, schema):
    with engine.connect() as conn:
        nomes = {
            r[0] for r in conn.execute(text("""
                SELECT constraint_name FROM information_schema.table_constraints
                WHERE table_schema = :s AND constraint_type = 'CHECK'
            """), {"s": schema})
        }
    assert {"ck_crew_agents_archetype", "ck_crew_visual_artifacts_category",
            "ck_crew_methods_kind", "ck_crew_agent_tensions_no_self"} <= nomes


# ── As FKs fazendo trabalho ─────────────────────────────────────────────────


def test_membro_com_papel_inexistente_e_recusado_pelo_banco(engine, schema):
    """A prova de que a FK composta vale a pena: hoje esse erro só apareceria no meio de
    uma sessão, depois de gastar LLM."""
    from sqlalchemy.exc import IntegrityError

    with engine.begin() as conn:
        _semear_minimo(conn, schema)
    with pytest.raises(IntegrityError) as exc:
        with engine.begin() as conn:
            conn.execute(text(f"""
                INSERT INTO "{schema}".crew_squad_manifest_members
                    (manifest_slug, ordinal, recipe_slug, role, agent_slug)
                VALUES ('time-t', 1, 'receita-r', 'papel-que-nao-existe', 'agente-a')
            """))
    assert "fk_crew_squad_manifest_members_recipe_slug_role" in str(exc.value)


def test_membro_com_receita_diferente_da_do_manifesto_e_recusado(engine, schema):
    """O UNIQUE(slug, recipe_slug) é o que amarra a coluna denormalizada ao manifesto."""
    from sqlalchemy.exc import IntegrityError

    with engine.begin() as conn:
        _semear_minimo(conn, schema)
        conn.execute(text(f"""
            INSERT INTO "{schema}".crew_recipes (slug, name, source_path, content_hash)
            VALUES ('outra-receita', 'outra', 'p', '{H}')
        """))
        conn.execute(text(f"""
            INSERT INTO "{schema}".crew_recipe_roles (recipe_slug, role_id, ordinal)
            VALUES ('outra-receita', 'papel-p', 0)
        """))
    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(text(f"""
                INSERT INTO "{schema}".crew_squad_manifest_members
                    (manifest_slug, ordinal, recipe_slug, role, agent_slug)
                VALUES ('time-t', 2, 'outra-receita', 'papel-p', 'agente-a')
            """))


def test_membro_com_agente_inexistente_e_recusado(engine, schema):
    from sqlalchemy.exc import IntegrityError

    with engine.begin() as conn:
        _semear_minimo(conn, schema)
    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(text(f"""
                INSERT INTO "{schema}".crew_squad_manifest_members
                    (manifest_slug, ordinal, recipe_slug, role, agent_slug)
                VALUES ('time-t', 3, 'receita-r', 'papel-p', 'agente-fantasma')
            """))


def test_delete_de_metodo_referenciado_e_recusado_por_restrict(engine, schema):
    from sqlalchemy.exc import IntegrityError

    with engine.begin() as conn:
        _semear_minimo(conn, schema)
    with pytest.raises(IntegrityError) as exc:
        with engine.begin() as conn:
            conn.execute(text(f"DELETE FROM \"{schema}\".crew_methods WHERE slug = 'metodo-x'"))
    assert "fk_crew_agent_methods_method_slug" in str(exc.value)


def test_delete_de_receita_cascateia_papeis_e_fases(engine, schema):
    with engine.begin() as conn:
        _semear_minimo(conn, schema)
        # O manifesto tem RESTRICT sobre a receita; remover primeiro para isolar o CASCADE.
        conn.execute(text(f"DELETE FROM \"{schema}\".crew_squad_manifests WHERE slug = 'time-t'"))
        conn.execute(text(f"DELETE FROM \"{schema}\".crew_recipes WHERE slug = 'receita-r'"))
    with engine.connect() as conn:
        papeis = conn.execute(text(f'SELECT count(*) FROM "{schema}".crew_recipe_roles')).scalar()
        fases = conn.execute(text(f'SELECT count(*) FROM "{schema}".crew_recipe_phases')).scalar()
    assert (papeis, fases) == (0, 0)


def test_delete_de_receita_com_manifesto_e_recusado_por_restrict(engine, schema):
    from sqlalchemy.exc import IntegrityError

    with engine.begin() as conn:
        _semear_minimo(conn, schema)
    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(text(f"DELETE FROM \"{schema}\".crew_recipes WHERE slug = 'receita-r'"))


def test_delete_de_agente_cascateia_instrumentos(engine, schema):
    with engine.begin() as conn:
        _semear_minimo(conn, schema)
        conn.execute(text(f"DELETE FROM \"{schema}\".crew_squad_manifest_members WHERE agent_slug = 'agente-a'"))
        conn.execute(text(f"DELETE FROM \"{schema}\".crew_agents WHERE slug = 'agente-a'"))
    with engine.connect() as conn:
        n = conn.execute(text(f'SELECT count(*) FROM "{schema}".crew_agent_methods')).scalar()
    assert n == 0


def test_check_recusa_tensao_reflexiva(engine, schema):
    from sqlalchemy.exc import IntegrityError

    with engine.begin() as conn:
        _semear_minimo(conn, schema)
    with pytest.raises(IntegrityError) as exc:
        with engine.begin() as conn:
            conn.execute(text(f"""
                INSERT INTO "{schema}".crew_agent_tensions (agent_slug, tension_slug, ordinal)
                VALUES ('agente-a', 'agente-a', 0)
            """))
    assert "ck_crew_agent_tensions_no_self" in str(exc.value)


def test_check_recusa_arquetipo_fora_do_vocabulario(engine, schema):
    from sqlalchemy.exc import IntegrityError

    with pytest.raises(IntegrityError) as exc:
        with engine.begin() as conn:
            conn.execute(text(f"""
                INSERT INTO "{schema}".crew_agents (slug, name, archetype, source_path, content_hash)
                VALUES ('x', 'X', 'orquestrador', 'p', '{H}')
            """))
    assert "ck_crew_agents_archetype" in str(exc.value)


def test_metodo_com_artefato_inexistente_e_recusado(engine, schema):
    from sqlalchemy.exc import IntegrityError

    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.execute(text(f"""
                INSERT INTO "{schema}".crew_methods
                    (slug, name, kind, visual_artifact_path, source_path, content_hash)
                VALUES ('m', 'm', 'technique', 'library/visual-artifacts/fantasma.html', 'p', '{H}')
            """))


def test_metodo_sem_artefato_e_aceito_com_null(engine, schema):
    """CORPUS-19: 11 dos 42 métodos declaram `none` — precisa entrar como NULL."""
    with engine.begin() as conn:
        conn.execute(text(f"""
            INSERT INTO "{schema}".crew_methods
                (slug, name, kind, visual_artifact_path, source_path, content_hash)
            VALUES ('m-sem-visual', 'm', 'technique', NULL, 'p', '{H}')
        """))
    with engine.connect() as conn:
        n = conn.execute(text(
            f"SELECT count(*) FROM \"{schema}\".crew_methods WHERE visual_artifact_path IS NULL"
        )).scalar()
    assert n == 1


def test_pk_permite_papel_repetido_e_dossie_repetido(engine, schema):
    """As duas PKs com `ordinal` existem exatamente para isto."""
    with engine.begin() as conn:
        _semear_minimo(conn, schema)
        conn.execute(text(f"""
            INSERT INTO "{schema}".crew_squad_manifest_members
                (manifest_slug, ordinal, recipe_slug, role, agent_slug)
            VALUES ('time-t', 1, 'receita-r', 'papel-p', 'agente-b')
        """))
        conn.execute(text(f"""
            INSERT INTO "{schema}".crew_agent_dossiers
                (agent_slug, ordinal, dossier_slug, files, purpose)
            VALUES ('agente-a', 0, 'setor-y', '["a.md"]', 'primeiro grupo'),
                   ('agente-a', 1, 'setor-y', '["b.md"]', 'segundo grupo')
        """))
    with engine.connect() as conn:
        membros = conn.execute(text(
            f"SELECT count(*) FROM \"{schema}\".crew_squad_manifest_members WHERE role = 'papel-p'"
        )).scalar()
        dossies = conn.execute(text(
            f"SELECT count(*) FROM \"{schema}\".crew_agent_dossiers WHERE dossier_slug = 'setor-y'"
        )).scalar()
    assert (membros, dossies) == (2, 2)


# ── Reversibilidade ─────────────────────────────────────────────────────────


def test_downgrade_derruba_so_as_14_e_upgrade_recria(engine, schema, prepared_db):
    """`DROP` em ordem topológica inversa: nenhum bloqueado por FK pendente."""
    import os

    from alembic import command
    from alembic.config import Config

    cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))

    # Alvo ABSOLUTO, não `-1`.
    #
    # ⚠ Era `command.downgrade(cfg, "-1")`, que significava "desfaz a revisão do corpus"
    # apenas ENQUANTO ela fosse a head. A migration `e5f6a7b8c9d0`
    # (`sessions.tenant_id`) passou a ser a head, e o `-1` virou "desfaz o tenant_id" — as
    # 14 tabelas ficavam de pé e o teste falhava dizendo que o downgrade as deixou para
    # trás, sem nada de errado nem no downgrade do corpus nem no da coluna nova.
    #
    # `c3d4e5f6a7b8` é a revisão ANTERIOR à do corpus: descer até ela reverte tudo o que
    # veio depois (inclusive a coluna nova, de passagem) e é o único alvo que continua
    # significando a mesma coisa quando a próxima migration entrar.
    command.downgrade(cfg, "c3d4e5f6a7b8")
    with engine.connect() as conn:
        nomes = {
            r[0] for r in conn.execute(text(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = :s"
            ), {"s": schema})
        }
    assert not (set(SCHEMA_TABELAS) & nomes), "downgrade deixou tabela crew_* para trás"
    assert set(TABELAS_ANTIGAS) <= nomes, "downgrade derrubou tabela antiga"

    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        nomes = {
            r[0] for r in conn.execute(text(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = :s"
            ), {"s": schema})
        }
    assert set(SCHEMA_TABELAS) <= nomes
