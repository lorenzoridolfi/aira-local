"""A v2 não cria tabela nenhuma — CA-4.

A decisão de gravar nas tabelas existentes (`sessions`, `artifacts`, `chat`) é o que
elimina migration, ORM próprio e store próprio do escopo. Se um dia alguém acrescentar um
`__tablename__` em `src/v2/`, ele entra na metadata compartilhada e a próxima migration
gerada por `--autogenerate` passa a criá-lo (ou a dropá-lo) sem ninguém decidir isso.
"""

from __future__ import annotations

# As tabelas do serviço na altura do port. Lista literal de propósito: derivá-la da
# própria metadata tornaria o teste tautológico.
TABELAS_ESPERADAS = {
    "sessions", "artifacts", "chat",
    "experts", "expert_skills", "squads", "squad_members", "squad_suggestions",
    "triage_script_lines", "squad_edit_grants",
    "crew_visual_artifacts", "crew_agents", "crew_methods", "crew_dossiers",
    "crew_dossier_slices", "crew_recipes", "crew_recipe_roles", "crew_recipe_phases",
    "crew_agent_tensions", "crew_agent_methods", "crew_agent_dossiers",
    "crew_squad_manifests", "crew_squad_manifest_members", "crew_ingest_runs",
}


def test_a_metadata_nao_ganhou_tabela_com_a_v2():
    import v2.routes.sessions  # noqa: F401 — importa a v2 inteira antes de medir
    from models import ORMBase

    # As chaves vêm qualificadas pelo schema do serviço (`crew.sessions`), que é
    # configurável — comparar com o prefixo faria o teste quebrar ao trocar
    # `CREW_DB_SCHEMA`, por um motivo que não tem nada a ver com o que se afirma aqui.
    nomes = {k.split(".", 1)[-1] for k in ORMBase.metadata.tables}
    assert nomes == TABELAS_ESPERADAS


def test_nenhum_modulo_da_v2_declara_tabela():
    import pathlib

    raiz = pathlib.Path(__file__).resolve().parents[2] / "src" / "v2"
    culpados = [
        p.relative_to(raiz).as_posix()
        for p in raiz.rglob("*.py")
        if "__tablename__" in p.read_text(encoding="utf-8")
    ]
    assert culpados == [], f"a v2 declarou tabela: {culpados}"
