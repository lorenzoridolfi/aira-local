"""Contrato do `alembic.ini`: o `prepend_sys_path` tem de resolver IGUAL nas tres
plataformas (Linux, macOS, Windows).

Por que este teste existe. O ini ja usou `path_separator = os`, que o alembic resolve
para `os.pathsep` — `:` no POSIX, mas `;` no Windows. Com o valor `src:alembic`, o split
no Windows devolvia UM caminho chamado `src:alembic` (inexistente): `src/` nunca entrava
no `sys.path` e QUALQUER comando da CLI (`alembic current`, `upgrade head`) morria em
`alembic/env.py` com `ModuleNotFoundError: No module named 'config'`. O CI (Linux) nunca
viu o bug, e a suite tambem nao: o `pytest.ini` tem `pythonpath = src alembic` e poe
`src/` no path por conta propria, entao o `env.py` importa bem SOB TESTE — so a CLI
quebrava.

Por isso o teste afirma sobre o PARSE do ini, nao sobre a importabilidade de `config`:
sob pytest o import passa nos dois mundos e nao provaria nada. O `monkeypatch` de
`os.pathsep` roda os dois separadores em qualquer maquina — o caso Windows fica coberto
sem runner Windows no CI (o alembic le `os.pathsep` em tempo de chamada, dentro de
`Config._get_file_separator_char`, entao o patch pega).
"""

import os
from pathlib import Path

import pytest
from alembic.config import Config

RAIZ = Path(__file__).resolve().parents[1]
INI = RAIZ / "alembic.ini"

# Os dois diretorios que o `env.py` precisa no sys.path: `src/` (config, models) e
# `alembic/` (catalog_seed, que vive junto das migrations, nao em src/).
ESPERADO = ["src", "alembic"]


@pytest.mark.parametrize(
    "pathsep",
    [
        pytest.param(":", id="posix"),
        pytest.param(";", id="windows"),
    ],
)
def test_prepend_sys_path_independe_do_os_pathsep(monkeypatch, pathsep):
    monkeypatch.setattr(os, "pathsep", pathsep)

    assert Config(str(INI)).get_prepend_sys_paths_list() == ESPERADO


def test_prepend_sys_path_aponta_para_diretorios_reais():
    # Guarda o outro lado do contrato: separador certo nao adianta se o caminho nao
    # existe. `alembic` entra porque o `catalog_seed.py` mora ao lado das migrations.
    for caminho in ESPERADO:
        assert (RAIZ / caminho).is_dir(), f"{caminho}/ nao existe na raiz do app"

    assert (RAIZ / "src" / "config.py").is_file()
    assert (RAIZ / "alembic" / "catalog_seed.py").is_file()
