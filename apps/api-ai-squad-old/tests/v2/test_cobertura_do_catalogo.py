"""Todo squad que a UI pode acionar tem manifesto carregável pela v2.

⚠ POR QUE ISTO VIROU TESTE: o front deixou de ter flag e passou a criar sessão SEMPRE em
`/squad/v2/sessions`. O motor da v2 resolve o time por ARQUIVO (`crew_data/squads/{slug}.yaml`),
enquanto o catálogo que alimenta a UI vem do BANCO. As duas pontas se ligam pelo
`engine_slug` do catálogo — e nada, hoje, garante que elas concordem.

Se um squad `live` do catálogo não tiver manifesto, o sintoma é **404 na criação da sessão**,
depois de o usuário escrever o desafio e mandar executar. Não há erro de build, nem de boot,
nem log de aviso: o card simplesmente falha na hora do uso.

Cinco dos seis squads que já foram `live` estão hoje em `preview`, porque o manifesto deles
mora em `crew_data/squads-inprogress/` — a gaveta versionada dos que ainda não executam.
Este módulo varre só os `live`, então eles saem da varredura por consequência, e não por
exceção escrita à mão: é o `status` do seed que decide, num lugar só.

O par de testes abaixo fecha a invariante NOS DOIS SENTIDOS, que é o que impede a promoção
pela metade:

  · `live`  ⇒ tem manifesto em `crew_data/squads/`     (senão: 404 na cara do usuário)
  · gaveta  ⇒ NÃO é `live` no seed                     (senão: idem, pelo outro caminho)

O seed do Alembic é a fonte VERSIONADA do catálogo. O banco de um ambiente pode ter
divergido dele; este teste afirma o que o repositório promete, que é o que um deploy novo
instala.
"""

from __future__ import annotations

import ast
import pathlib

import pytest

RAIZ = pathlib.Path(__file__).resolve().parents[2]
SEED = RAIZ / "alembic" / "catalog_seed.py"


def _squads_do_seed() -> list[dict]:
    """Lê `SQUADS` do seed por AST, sem importar o módulo (que puxaria o Alembic inteiro)."""
    arvore = ast.parse(SEED.read_text(encoding="utf-8"))
    for node in arvore.body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", None) == "SQUADS":
            return ast.literal_eval(node.value)
    raise AssertionError("`SQUADS` não encontrado em alembic/catalog_seed.py")


SQUADS_LIVE = [s for s in _squads_do_seed() if s.get("status") == "live"]


def test_o_seed_tem_squads_live():
    """Guarda contra o teste virar vacuamente verde se o seed mudar de forma."""
    assert SQUADS_LIVE, "nenhum squad `live` no seed — os testes abaixo não afirmariam nada"


@pytest.mark.parametrize("squad", SQUADS_LIVE, ids=lambda s: s["id"])
def test_squad_live_do_catalogo_carrega_no_motor_da_v2(squad):
    from v2.engine import loader

    slug = squad["engine_slug"]
    assert slug, f"{squad['id']}: catálogo live sem `engine_slug` — a UI não teria o que enviar"

    time = loader.load_squad(slug)   # FileNotFoundError = o 404 que o usuário veria
    assert time.members, f"{slug}: manifesto sem membros"
    assert loader.load_recipe(time.recipe).phases, f"{slug}: receita sem fases"


# ── O outro sentido da invariante ────────────────────────────────────────────

GAVETA = RAIZ / "crew_data" / "squads-inprogress"


def test_a_gaveta_existe_e_tem_manifesto():
    """Guarda contra o teste abaixo virar vacuamente verde se a pasta sumir."""
    assert GAVETA.is_dir(), f"{GAVETA} não existe"
    assert list(GAVETA.glob("*.yaml")), "gaveta vazia — o teste abaixo não afirmaria nada"


def test_manifesto_na_gaveta_nao_pode_estar_live_no_seed():
    """Promoção pela metade é o modo de falha caro, e ele tem duas direções.

    O teste acima pega "virou `live` e esqueceu de mover o arquivo". Este pega o inverso:
    o arquivo foi para a gaveta e o `status` ficou `live` para trás. O sintoma é o mesmo —
    404 depois de o usuário escrever o desafio — e nada mais no repositório o denuncia,
    porque o card continua bonito na vitrine e o build passa.

    Promover é MOVER o `.yaml` para `crew_data/squads/` **e** virar o `status` para `live`
    em `alembic/catalog_seed.py`, na mesma mudança."""
    na_gaveta = {p.stem for p in GAVETA.glob("*.yaml")}
    live_slugs = {s["engine_slug"] for s in SQUADS_LIVE if s.get("engine_slug")}

    conflito = na_gaveta & live_slugs
    assert not conflito, (
        f"{sorted(conflito)}: `live` no seed mas com o manifesto em squads-inprogress/. "
        "Mova o .yaml para crew_data/squads/ ou volte o status para 'preview'."
    )
