"""Modelo `RunBundle` — PREF-01.

O bundle é lido pelas threads do `ThreadPoolExecutor` do `_spawn` (spawn paralelo de
lentes). Imutável elimina a pergunta "alguém escreveu nisso no meio da fase?" — por isso
`frozen`, e por isso este teste afirma a imutabilidade em vez de confiar na convenção.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from engine.models import (
    Agent,
    PhaseArtifact,
    Recipe,
    RecipePhase,
    RunBundle,
    Squad,
    VisualBundle,
)


def _minimo(**over) -> RunBundle:
    base = dict(
        squad=Squad(name="Time", recipe="receita"),
        recipe=Recipe(name="Receita", phases=[RecipePhase(id="1", name="Fase")]),
        agents={},
        dossiers={},
        rubric=None,
        visual=None,
    )
    base.update(over)
    return RunBundle(**base)


def test_sem_retomada_os_campos_de_resume_nascem_vazios():
    """Uma run nova não pode carregar artefato de ninguém."""
    b = _minimo()
    assert b.done_artifacts == []
    assert b.adjustments == {}


def test_bundle_e_imutavel():
    b = _minimo()
    with pytest.raises(ValidationError):
        b.rubric = "outra"


def test_carrega_o_que_a_retomada_precisa():
    art = PhaseArtifact(phase_id="1", name="Enquadramento", primitive="frame-challenge", text="t")
    b = _minimo(done_artifacts=[art], adjustments={"1": "ajuste"})
    assert [a.phase_id for a in b.done_artifacts] == ["1"]
    assert b.adjustments["1"] == "ajuste"


def test_aceita_agentes_dossies_rubrica_e_visual():
    """Os quatro que hoje custam uma travessia cada dentro da thread."""
    visual = VisualBundle(templates={"a.html": "<p></p>"}, context_schema={}, entry="a.html")
    b = _minimo(
        agents={"estrategista": Agent(slug="estrategista", name="Estrategista")},
        dossiers={"estrategista": "dossiê capado"},
        rubric="corpo da rubrica",
        visual=visual,
    )
    assert b.agents["estrategista"].name == "Estrategista"
    assert b.dossiers["estrategista"] == "dossiê capado"
    assert b.rubric == "corpo da rubrica"
    assert b.visual is visual


def test_visual_bundle_vive_no_dominio_e_o_store_o_reexporta():
    """`VisualBundle` é produzido pelo store e consumido pelo motor, como `Recipe` e
    `Squad` — mora em `engine.models`. O `store_corpus` continua expondo o nome para
    quem já o importava de lá."""
    import store_corpus

    assert store_corpus.VisualBundle is VisualBundle
