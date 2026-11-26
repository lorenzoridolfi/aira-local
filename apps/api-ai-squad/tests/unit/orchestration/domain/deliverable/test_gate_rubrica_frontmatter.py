"""Parity port of the legacy ``tests/test_gate_rubrica_frontmatter.py`` (W2, QG-01).

The rubric has two code consumers — :func:`dimensoes_da_rubrica` (the judge schema enum) and
:func:`severidade_das_dimensoes` (what fails) — and cutting the frontmatter must be INERT for
both. The legacy read the rubrics from its skill on disk; in v4 the rubric is the published
``method_version.body`` (E-4), cut by ``clean_method_body`` (the port of ``methods._read``).
The fixtures are verbatim copies of the legacy ``readout-workshop.md`` / ``readout-crisis.md``.
"""

from pathlib import Path

import pytest

from app.modules.orchestration.domain.deliverable.veredito import (
    dimensoes_da_rubrica,
    norm_dimensao,
    severidade_das_dimensoes,
)
from app.modules.orchestration.domain.session_material import clean_method_body

FIXTURES = Path(__file__).parent / "fixtures"
RUBRICAS = ("readout-workshop", "readout-crisis")


def _caminho(slug: str) -> Path:
    return FIXTURES / f"{slug}.md"


def test_as_rubricas_estao_onde_o_teste_procura() -> None:
    ausentes = [slug for slug in RUBRICAS if not _caminho(slug).exists()]
    assert not ausentes, f"rubricas não encontradas em {FIXTURES}: {ausentes}"


@pytest.mark.parametrize("slug", RUBRICAS)
def test_o_corte_e_inerte_para_os_dois_consumidores(slug: str) -> None:
    inteiro = _caminho(slug).read_text(encoding="utf-8")
    cortado = clean_method_body(inteiro)

    assert dimensoes_da_rubrica(inteiro) == dimensoes_da_rubrica(cortado)
    assert severidade_das_dimensoes(inteiro) == severidade_das_dimensoes(cortado)
    assert len(dimensoes_da_rubrica(cortado)) >= 6


@pytest.mark.parametrize("slug", RUBRICAS)
def test_o_frontmatter_realmente_sai(slug: str) -> None:
    inteiro = _caminho(slug).read_text(encoding="utf-8")
    carregada = clean_method_body(inteiro)
    assert carregada
    assert not carregada.startswith("---")
    assert inteiro.startswith("---")
    assert len(carregada) < len(inteiro)


@pytest.mark.parametrize("slug", RUBRICAS)
def test_duas_linhas_nao_podem_normalizar_no_mesmo_nome(slug: str) -> None:
    nomes = dimensoes_da_rubrica(_caminho(slug).read_text(encoding="utf-8"))
    assert len(nomes) >= 6, "sem dimensões o teste não prova nada"

    vistos: dict[str, str] = {}
    for nome in nomes:
        chave = norm_dimensao(nome)
        anterior = vistos.get(chave)
        assert anterior is None, f"{slug}: '{nome}' e '{anterior}' normalizam ambos para '{chave}'"
        vistos[chave] = nome
