"""Nenhum módulo do motor da v2 resolve para o pacote da v1 — por AST, não por regex.

⚠ ESTE ARQUIVO NASCEU DE UM BUG EM PRODUÇÃO. A reescrita de import do port usou
`^from engine\\.` com âncora de início de linha, e o motor do demo tem imports TARDIOS
dentro de função — indentados. Quatro passaram intactos:

    engine/runner.py:1277        from engine.methods import _FRONTMATTER
    engine/verification.py:736   from engine import audit
    engine/deliverable.py:3025   from engine.verification import VERDICT_RULES
    engine/deliverable.py:3149   (idem)

Nenhum deles quebra no import do módulo, no boot ou na suíte: só dispara quando aquele
caminho específico roda. O primeiro derrubou uma sessão real no `_build_verify_fn`, com
`ModuleNotFoundError: No module named 'engine.methods'` — o pacote `engine` da v1 existe e
não tem `methods`, então o erro nem sugere qual é a causa.

Por isso a varredura é por **AST**: `ast.walk` alcança import em qualquer profundidade —
dentro de função, de método, de `try`, de `if TYPE_CHECKING`. Regex ancorada em coluna
zero, por definição, não alcança.
"""

from __future__ import annotations

import ast
import pathlib

import pytest

V2 = pathlib.Path(__file__).resolve().parents[2] / "src" / "v2"

# Nomes de topo que existem NOS DOIS lados. Num mesmo processo Python só cabe um módulo por
# nome, então um import destes dentro do motor da v2 resolve silenciosamente no da v1.
COLIDEM = {"config", "store", "events", "engine", "routes"}

# `llm` NÃO entra: por decisão D8 o motor da v2 usa o `llm/provider.py` da v1, que virou
# superconjunto. É o único compartilhamento intencional de módulo de código.

# O adaptador é a fronteira: ele importa a infraestrutura da v1 DE PROPÓSITO (store, broker,
# session_live, stream_ticket, o teto de concorrência e o `PhaseArtifact` que o store grava).
FRONTEIRA = {"routes/sessions.py"}


def _modulos_do_arquivo(caminho: pathlib.Path):
    """Todo módulo importado no arquivo, em QUALQUER profundidade, com a linha."""
    arvore = ast.parse(caminho.read_text(encoding="utf-8"))
    for no in ast.walk(arvore):
        if isinstance(no, ast.Import):
            for alias in no.names:
                yield alias.name, no.lineno
        elif isinstance(no, ast.ImportFrom) and no.level == 0 and no.module:
            yield no.module, no.lineno


ARQUIVOS = sorted(p for p in V2.rglob("*.py") if "__pycache__" not in p.parts)


def test_ha_arquivos_para_varrer():
    """Guarda contra o teste virar vacuamente verde se a árvore mudar de lugar."""
    assert len(ARQUIVOS) > 10, f"só {len(ARQUIVOS)} arquivos em src/v2 — caminho errado?"


@pytest.mark.parametrize(
    "arquivo", ARQUIVOS, ids=lambda p: p.relative_to(V2).as_posix()
)
def test_o_motor_da_v2_nao_importa_o_pacote_da_v1(arquivo):
    relativo = arquivo.relative_to(V2).as_posix()
    if relativo in FRONTEIRA:
        pytest.skip("adaptador: importa a v1 de propósito")

    vazamentos = [
        (mod, linha)
        for mod, linha in _modulos_do_arquivo(arquivo)
        if mod.split(".")[0] in COLIDEM
    ]
    assert vazamentos == [], (
        f"{relativo}: import resolve no pacote da V1 — prefixe com `v2.`: {vazamentos}"
    )


def test_a_fronteira_importa_mesmo_a_v1():
    """A `FRONTEIRA` acima é uma isenção; se ela deixar de importar a v1, virou isenção
    para nada — e a próxima regressão passa despercebida por dentro dela."""
    mods = {m for m, _ in _modulos_do_arquivo(V2 / "routes" / "sessions.py")}
    assert {"store", "events", "engine.models"} <= mods


def test_o_provider_e_o_da_v1_em_todo_o_motor():
    """D8: um provider só. Um `v2.llm.provider` que reaparecesse seria uma segunda
    construção de client lendo as mesmas envs `CREW_*`."""
    for arquivo in ARQUIVOS:
        for mod, linha in _modulos_do_arquivo(arquivo):
            assert not mod.startswith("v2.llm"), (
                f"{arquivo.relative_to(V2)}:{linha} importa {mod} — o provider é o da v1"
            )
