"""O contrato da fase na v3 (spec `studio-salvar-fases-v3`): os campos do painel e a pausa em texto."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from ai_crew.writer import pausa_do_hitl
from v3.schemas import FaseDoSquad

BASE = {"phase_id": "abertura", "ordinal": 0}


def test_os_campos_do_painel_entram():
    f = FaseDoSquad.model_validate(
        {**BASE, "name": "Abertura", "task": "Enquadre a crise.", "participants": ["analista"],
         "hitl": "sempre", "budget": 300, "consolidate": "none", "writer": "analista"}
    )
    assert (f.task, f.hitl, f.budget, f.consolidate, f.writer) == (
        "Enquadre a crise.", "sempre", 300, "none", "analista"
    )


def test_sem_os_campos_novos_vale_o_default():
    """Um corpo anterior a eles continua válido: a fase não pausa e nada mais é declarado."""
    f = FaseDoSquad.model_validate(BASE)
    assert (f.hitl, f.task, f.budget, f.consolidate, f.writer) == ("nunca", None, None, None, None)


@pytest.mark.parametrize("pausa", ["nunca", "manual", "sempre"])
def test_as_tres_pausas(pausa):
    assert FaseDoSquad.model_validate({**BASE, "hitl": pausa}).hitl == pausa


@pytest.mark.parametrize("invalido", [True, False, "talvez", ""])
def test_hitl_fora_do_vocabulario_e_recusado(invalido):
    """O booleano antigo também é 422: o contrato mudou, e aceitá-lo esconderia um cliente velho."""
    with pytest.raises(ValidationError):
        FaseDoSquad.model_validate({**BASE, "hitl": invalido})


def test_teto_negativo_e_recusado():
    with pytest.raises(ValidationError):
        FaseDoSquad.model_validate({**BASE, "budget": -1})


def test_teto_zero_vale():
    assert FaseDoSquad.model_validate({**BASE, "budget": 0}).budget == 0


def test_pausa_do_hitl_legado():
    """O `hitl` do `RecipePhaseDoc` na coluna texto — a mesma conversão da migration."""
    assert (pausa_do_hitl(True), pausa_do_hitl(False)) == ("manual", "nunca")
