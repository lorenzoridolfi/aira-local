"""Retrato único do catálogo de triagem (hub × corpus) — `triage_catalog.build_catalog`.

Dublês das duas listas, sem banco: o objeto do teste é a regra de cruzamento (o que
entra, o que fica de fora, em que ordem), não a persistência.
"""

from __future__ import annotations

import pytest

import triage_catalog

_HUB = [
    {
        "id": "squad-innovation-v3",
        "name": "Sprint de conceito",
        "mission": "Gera e testa conceitos novos",
        "status": "live",
        "engineSlug": "innovation-crew-v3",
    },
    {
        "id": "squad-opportunity-committee",
        "name": "Ranking de oportunidades",
        "mission": "Prioriza oportunidades de negócio",
        "status": "live",
        "engineSlug": "opportunity-committee",
    },
    # Sem engineSlug: fora do universo (sem receita no motor).
    {
        "id": "squad-sem-motor",
        "name": "Time de vitrine",
        "mission": "Só aparece na feira",
        "status": "live",
        "engineSlug": None,
    },
]

_CORPUS = [
    {"slug": "innovation-crew-v3", "name": "Innovation Crew", "recipe": "innovation-v3",
     "description": "Ideação de conceitos"},
    {"slug": "opportunity-committee", "name": "Opportunity Committee", "recipe": "opportunity",
     "description": "Priorização de oportunidades"},
]


def _wire(monkeypatch, *, hub=_HUB, corpus=_CORPUS):
    """Instala dublês contáveis das duas leituras."""
    calls = {"hub": 0, "corpus": 0}

    async def _hub(status="live"):
        calls["hub"] += 1
        return list(hub)

    async def _corpus():
        calls["corpus"] += 1
        return list(corpus)

    monkeypatch.setattr(triage_catalog.store_catalog, "list_squads", _hub)
    monkeypatch.setattr(triage_catalog.corpus_source, "list_squads", _corpus)
    return calls


@pytest.mark.asyncio
async def test_universo_e_a_intersecao_hub_x_corpus(monkeypatch):
    _wire(monkeypatch)
    out = await triage_catalog.build_catalog()
    assert [t.squad_id for t in out] == [
        "squad-innovation-v3",
        "squad-opportunity-committee",
    ]


@pytest.mark.asyncio
async def test_sem_engine_slug_fica_fora(monkeypatch):
    _wire(monkeypatch)
    out = await triage_catalog.build_catalog()
    assert "squad-sem-motor" not in [t.squad_id for t in out]


@pytest.mark.asyncio
async def test_engine_slug_orfao_fica_fora_com_warning(monkeypatch, caplog):
    hub = _HUB + [
        {
            "id": "squad-fantasma",
            "name": "Fantasma",
            "mission": "Não existe no motor",
            "status": "live",
            "engineSlug": "slug-sem-manifesto",
        }
    ]
    _wire(monkeypatch, hub=hub)
    with caplog.at_level("WARNING"):
        out = await triage_catalog.build_catalog()
    assert "squad-fantasma" not in [t.squad_id for t in out]
    assert any(
        "squad-fantasma" in r.message and "slug-sem-manifesto" in r.message
        for r in caplog.records
    )


@pytest.mark.asyncio
async def test_engine_slug_duplicado_mantem_o_primeiro(monkeypatch, caplog):
    hub = list(_HUB)
    hub.append(
        {
            "id": "squad-inovacao-2",
            "name": "Sprint de conceito (dublê)",
            "mission": "Duplicata",
            "status": "live",
            "engineSlug": "innovation-crew-v3",  # mesmo slug do 1º item
        }
    )
    _wire(monkeypatch, hub=hub)
    with caplog.at_level("WARNING"):
        out = await triage_catalog.build_catalog()
    slugs = [t.engine_slug for t in out]
    assert slugs.count("innovation-crew-v3") == 1
    assert [t.squad_id for t in out if t.engine_slug == "innovation-crew-v3"] == [
        "squad-innovation-v3"
    ]
    assert any(
        "squad-innovation-v3" in r.message and "squad-inovacao-2" in r.message
        for r in caplog.records
    )


@pytest.mark.asyncio
async def test_nulos_caem_no_fallback_do_corpus(monkeypatch):
    hub = [
        {
            "id": "squad-sem-nome",
            "name": None,
            "mission": None,
            "status": "live",
            "engineSlug": "innovation-crew-v3",
        }
    ]
    _wire(monkeypatch, hub=hub)
    out = await triage_catalog.build_catalog()
    assert out[0].name == "Innovation Crew"
    assert out[0].mission == "Ideação de conceitos"


@pytest.mark.asyncio
async def test_ausencia_total_cai_em_string_vazia(monkeypatch):
    hub = [
        {
            "id": "squad-sem-nada",
            "name": None,
            "mission": None,
            "status": "live",
            "engineSlug": "sem-descricao",
        }
    ]
    corpus = [{"slug": "sem-descricao", "name": None, "recipe": "r", "description": None}]
    _wire(monkeypatch, hub=hub, corpus=corpus)
    out = await triage_catalog.build_catalog()
    assert out[0].name == ""
    assert out[0].mission == ""


@pytest.mark.asyncio
async def test_recipe_vem_sempre_do_corpus(monkeypatch):
    _wire(monkeypatch)
    out = await triage_catalog.build_catalog()
    by_slug = {t.engine_slug: t for t in out}
    assert by_slug["innovation-crew-v3"].recipe == "innovation-v3"
    assert by_slug["opportunity-committee"].recipe == "opportunity"


@pytest.mark.asyncio
async def test_intersecao_vazia_devolve_lista_vazia(monkeypatch):
    _wire(monkeypatch, hub=[_HUB[2]], corpus=[])  # só o squad sem engineSlug
    out = await triage_catalog.build_catalog()
    assert out == []


@pytest.mark.asyncio
async def test_uma_leitura_de_cada_por_chamada(monkeypatch):
    calls = _wire(monkeypatch)
    await triage_catalog.build_catalog()
    assert calls == {"hub": 1, "corpus": 1}
