"""`SquadDoc` — o squad com a receita absorvida (decisão D2).

O que estes testes protegem: que a absorção não afrouxe a guarda que o `corpus` já tem.
`extra="forbid"` é o que fez o corpus parar de perder campo em silêncio (o caso do
`slots:`), e herdar de `ManifestDoc` sem verificar deixaria isso ao acaso.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from ai_crew.entities import AiCrewBundle, SquadDoc
from corpus.entities import ManifestDoc
from corpus.graph import CorpusGraph


def _squad(**extra) -> dict:
    base = {
        "slug": "simulacao-de-impactos",
        "name": "Simulação de Impactos",
        "recipe_slug": "crisis-committee",
        "origin": "squads",
        "source_path": "crew_data/squads/simulacao-de-impactos.yaml",
        "content_hash": "abc123",
    }
    base.update(extra)
    return base


def test_squad_doc_e_um_manifest_doc_com_a_receita_dentro():
    s = SquadDoc(**_squad(backbone="Sala de crise", recipe_origin="crisis-committee"))
    assert isinstance(s, ManifestDoc)
    assert s.backbone == "Sala de crise"
    assert s.recipe_origin == "crisis-committee"
    assert s.roles == [] and s.phases == []


def test_campo_desconhecido_quebra_o_parse():
    """Herdado de `_CorpusModel`. Sem isto, campo novo no YAML sumiria calado."""
    with pytest.raises(ValidationError):
        SquadDoc(**_squad(campo_que_nao_existe="x"))


@pytest.mark.parametrize("origin", ["squads", "squads-inprogress", "recipe-template"])
def test_as_tres_procedencias_sao_aceitas(origin):
    assert SquadDoc(**_squad(origin=origin)).origin == origin


def test_procedencia_fora_do_literal_levanta():
    with pytest.raises(ValidationError):
        SquadDoc(**_squad(origin="published"))


def test_origin_e_obrigatorio():
    campos = _squad()
    del campos["origin"]
    with pytest.raises(ValidationError):
        SquadDoc(**campos)


def test_o_bundle_conta_squads_papeis_e_fases():
    grafo = CorpusGraph(
        agents=[], agent_methods=[], agent_dossiers=[], agent_tensions=[], methods=[],
        dossiers=[], dossier_slices=[], recipes=[], recipe_roles=[], recipe_phases=[],
        visual_artifacts=[], manifests=[], manifest_members=[],
    )
    bundle = AiCrewBundle(graph=grafo, squads=[SquadDoc(**_squad())])
    assert bundle.counts()["squads"] == 1
    assert bundle.counts()["squad_roles"] == 0
    assert bundle.counts()["squad_phases"] == 0
