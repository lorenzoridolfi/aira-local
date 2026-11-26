"""Idempotência do drop de `setup_correlation_id` (RN-012), sem banco.

O banco dev pode já estar à frente do histórico de migrations, então tanto o
`upgrade` quanto o `downgrade` checam a coluna antes de agir. O que se testa
aqui é exatamente essa guarda: rodar duas vezes não pode explodir.

A aplicação de verdade contra Postgres vive em
`tests/integration/test_migrations.py` (`-m pg`).
"""

import importlib

import pytest

MODULO = (
    "alembic.versions.p6i7d8e9f0a1_drop_setup_correlation_id_from_entrevistas"
)


@pytest.fixture
def migration(monkeypatch):
    """Carrega a revision pelo caminho do arquivo (alembic/versions não é pacote)."""
    from pathlib import Path

    caminho = (
        Path(__file__).resolve().parents[2]
        / "alembic"
        / "versions"
        / "p6i7d8e9f0a1_drop_setup_correlation_id_from_entrevistas.py"
    )
    spec = importlib.util.spec_from_file_location(MODULO, caminho)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


class _OpFalso:
    """Registra as chamadas de DDL em vez de emiti-las."""

    def __init__(self, *, tem_coluna: bool) -> None:
        self.tem_coluna = tem_coluna
        self.drops: list[str] = []
        self.adds: list[str] = []

    def get_bind(self):
        return object()

    def drop_column(self, tabela, coluna, schema=None):
        self.drops.append(coluna)
        self.tem_coluna = False

    def add_column(self, tabela, coluna, schema=None):
        self.adds.append(coluna.name)
        self.tem_coluna = True


def _instalar(monkeypatch, migration, op_falso: _OpFalso) -> None:
    monkeypatch.setattr(migration, "op", op_falso)
    monkeypatch.setattr(
        migration,
        "_tem_coluna_setup_correlation_id",
        lambda: op_falso.tem_coluna,
    )


def test_revisao_encadeia_na_o5h6c7d8e9f0(migration):
    """A ordem importa: o drop tem de vir depois do add."""
    assert migration.revision == "p6i7d8e9f0a1"
    assert migration.down_revision == "o5h6c7d8e9f0"


def test_upgrade_duas_vezes_nao_levanta(monkeypatch, migration):
    op_falso = _OpFalso(tem_coluna=True)
    _instalar(monkeypatch, migration, op_falso)

    migration.upgrade()
    migration.upgrade()

    assert op_falso.drops == ["setup_correlation_id"]  # a segunda foi no-op


def test_upgrade_em_banco_ja_sem_a_coluna_e_no_op(monkeypatch, migration):
    op_falso = _OpFalso(tem_coluna=False)
    _instalar(monkeypatch, migration, op_falso)

    migration.upgrade()

    assert op_falso.drops == []


def test_downgrade_recria_a_coluna_uma_vez_so(monkeypatch, migration):
    op_falso = _OpFalso(tem_coluna=False)
    _instalar(monkeypatch, migration, op_falso)

    migration.downgrade()
    migration.downgrade()

    assert op_falso.adds == ["setup_correlation_id"]
