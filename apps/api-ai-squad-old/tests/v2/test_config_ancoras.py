"""Âncoras de caminho da v2 — design §4.

No `aira-demo-febraban` o `config.py` mora na RAIZ do backend, ao lado de `.env`,
`crew_data/` e `data/`. Aqui ele mora em `src/v2/`, e o mesmo `dirname(__file__)`
apontaria para `<app>/src/v2/crew_data`.

⚠ POR QUE ISTO PRECISA DE TESTE PRÓPRIO: nenhuma dessas âncoras estoura no import. O
`loader` só levantaria ao carregar o primeiro time (numa sessão real, em runtime) e o
`timing.record` é fail-soft — perderia toda a medição em silêncio. Um erro aqui passa
verde por toda a suíte e aparece como sessão quebrada em dev.
"""

from __future__ import annotations

import os
import pathlib

APP_ROOT = pathlib.Path(__file__).resolve().parents[2]


def test_as_ancoras_de_diretorio_resolvem_na_raiz_do_app():
    from v2 import config

    for rotulo, valor in (
        ("CREW_SKILL_DIR", config.CREW_SKILL_DIR),
        ("SQUADS_DIR", config.SQUADS_DIR),
        ("AUDIT_LOG_DIR", config.AUDIT_LOG_DIR),
    ):
        assert pathlib.Path(valor).is_relative_to(APP_ROOT), f"{rotulo} fora do app: {valor}"
        assert "src" not in pathlib.Path(valor).relative_to(APP_ROOT).parts, (
            f"{rotulo} ancorou na pasta do CÓDIGO, não na do app: {valor}"
        )


def test_o_corpus_da_v2_e_o_crew_data_do_app():
    from v2 import config

    assert pathlib.Path(config.CREW_SKILL_DIR) == APP_ROOT / "crew_data"
    assert os.path.isdir(config.CREW_SKILL_DIR)


def test_o_timing_grava_em_data_do_app():
    from v2.engine import timing

    assert pathlib.Path(timing._PATH) == APP_ROOT / "data" / "timing.jsonl"


def test_nao_ha_mais_db_path():
    """O SQLite do protótipo foi removido no port: a v2 grava pelo store da v1. Deixar a
    constante seria convite a religar o SQLite e ter duas fontes de verdade."""
    from v2 import config

    assert not hasattr(config, "DB_PATH")


def test_o_loader_da_v2_carrega_um_time_de_verdade_do_disco():
    """A prova de ponta: se a âncora estiver errada, é AQUI que aparece — e não num
    `FileNotFoundError` durante a primeira sessão de um usuário."""
    from v2.engine import loader

    squad = loader.load_squad("opportunity-committee")
    recipe = loader.load_recipe(squad.recipe)
    assert squad.members and recipe.phases
