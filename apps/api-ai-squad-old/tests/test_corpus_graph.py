"""Grafo do corpus e validação referencial — T5.

Grafos sintéticos mínimos, um por violação: aqui interessa provar que CADA relação é
checada e que o erro nomeia arquivo, campo e slug. A validação do corpus real
(que hoje está limpo) é o teste de T6.

A allowlist de `all`/`orchestrator`/`orchestrator_auto` existe porque essas chaves
aparecem em `participants`/`tasks` sem serem papéis declarados — `orchestrator_auto`
está em 2 receitas do corpus.
"""

from __future__ import annotations

import pytest

from corpus.entities import (
    AgentDoc,
    AgentDossierBinding,
    AgentMethodBinding,
    AgentTension,
    CorpusError,
    DossierDoc,
    ManifestDoc,
    ManifestMemberDoc,
    MethodDoc,
    RecipeDoc,
    RecipePhaseDoc,
    RecipeRoleDoc,
    VisualArtifactDoc,
)
from corpus.graph import CorpusGraph

H = "0" * 64


def agente(slug="pesquisador-de-design", **o) -> AgentDoc:
    return AgentDoc(
        slug=slug, name=slug, archetype="expert", source_path=f"a/{slug}.md", content_hash=H, **o
    )


def metodo(slug="empathy-map", visual=None) -> MethodDoc:
    return MethodDoc(
        slug=slug,
        name=slug,
        kind="technique",
        visual_artifact_path=visual,
        source_path=f"m/{slug}.md",
        content_hash=H,
    )


def dossie(slug="setor-financeiro") -> DossierDoc:
    return DossierDoc(slug=slug, name=slug, source_path=f"d/{slug}/INDEX.md", content_hash=H)


def artefato(path="library/visual-artifacts/empathy-map.html") -> VisualArtifactDoc:
    return VisualArtifactDoc(
        path=path, filename=path.split("/")[-1], category="method", html="", source_path=path, content_hash=H
    )


def receita(slug="ideation-workshop", readout=None) -> RecipeDoc:
    return RecipeDoc(slug=slug, name=slug, readout_template=readout, source_path=f"r/{slug}.md", content_hash=H)


def papel(recipe="ideation-workshop", role_id="researcher") -> RecipeRoleDoc:
    return RecipeRoleDoc(recipe_slug=recipe, role_id=role_id, ordinal=0)


def fase(recipe="ideation-workshop", participants=None, tasks=None) -> RecipePhaseDoc:
    return RecipePhaseDoc(
        recipe_slug=recipe,
        phase_id="1",
        primitive="parallel-inquiry",
        participants=participants or [],
        tasks=tasks or {},
        ordinal=1,
    )


def manifesto(slug="innovation-crew-v3", recipe="ideation-workshop", **o) -> ManifestDoc:
    return ManifestDoc(
        slug=slug, name=slug, recipe_slug=recipe, source_path=f"s/{slug}.yaml", content_hash=H, **o
    )


def membro(manifest="innovation-crew-v3", recipe="ideation-workshop", role="researcher",
           agent="pesquisador-de-design", dossier=None, ordinal=0) -> ManifestMemberDoc:
    return ManifestMemberDoc(
        manifest_slug=manifest, recipe_slug=recipe, role=role, agent_slug=agent,
        dossier_slug=dossier, ordinal=ordinal,
    )


def grafo(**o) -> CorpusGraph:
    """Grafo mínimo VÁLIDO; cada teste sobrescreve uma coleção para quebrar uma relação."""
    base = dict(
        agents=[agente()],
        agent_methods=[],
        agent_dossiers=[],
        agent_tensions=[],
        methods=[metodo()],
        dossiers=[dossie()],
        dossier_slices=[],
        recipes=[receita()],
        recipe_roles=[papel()],
        recipe_phases=[fase(participants=["researcher"])],
        visual_artifacts=[artefato()],
        manifests=[manifesto()],
        manifest_members=[membro()],
        method_index={"empathy-map": {"kind": "technique", "visual_artifact": "none", "modes": []}},
    )
    base.update(o)
    return CorpusGraph(**base)


def test_grafo_minimo_valida_limpo():
    grafo().validate()


# ── Relações ────────────────────────────────────────────────────────────────


def test_instrumento_para_metodo_inexistente():
    g = grafo(agent_methods=[AgentMethodBinding(
        agent_slug="pesquisador-de-design", method_slug="metodo-fantasma", ordinal=0)])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "metodo-fantasma" in str(exc.value)


def test_instrumento_de_agente_inexistente():
    g = grafo(agent_methods=[AgentMethodBinding(
        agent_slug="agente-fantasma", method_slug="empathy-map", ordinal=0)])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "agente-fantasma" in str(exc.value)


def test_dossie_de_agente_inexistente_no_binding():
    g = grafo(agent_dossiers=[AgentDossierBinding(
        agent_slug="pesquisador-de-design", dossier_slug="setor-fantasma", ordinal=0)])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "setor-fantasma" in str(exc.value)


def test_tensao_para_agente_inexistente():
    g = grafo(agent_tensions=[AgentTension(
        agent_slug="pesquisador-de-design", tension_slug="agente-fantasma", ordinal=0)])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "agente-fantasma" in str(exc.value)


def test_membro_para_agente_inexistente():
    g = grafo(manifest_members=[membro(agent="agente-fantasma")])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "agente-fantasma" in str(exc.value)


def test_membro_com_papel_que_a_receita_nao_tem():
    """A FK composta no banco impede isto; aqui o erro aparece já no parse."""
    g = grafo(manifest_members=[membro(role="papel-fantasma")])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "papel-fantasma" in str(exc.value)


def test_manifesto_para_receita_inexistente():
    g = grafo(
        manifests=[manifesto(recipe="receita-fantasma")],
        manifest_members=[],
    )
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "receita-fantasma" in str(exc.value)


def test_manifesto_com_synthesizer_inexistente():
    g = grafo(manifests=[manifesto(synthesizer_agent="agente-fantasma")])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "agente-fantasma" in str(exc.value)


def test_manifesto_com_rubrica_inexistente():
    g = grafo(manifests=[manifesto(quality_gate_enabled=True, quality_gate_rubric="rubrica-fantasma")])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "rubrica-fantasma" in str(exc.value)


def test_metodo_apontando_para_artefato_inexistente():
    g = grafo(
        methods=[metodo(visual="library/visual-artifacts/fantasma.html")],
        method_index={"empathy-map": {"kind": "technique",
                                      "visual_artifact": "library/visual-artifacts/fantasma.html",
                                      "modes": []}},
    )
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "fantasma.html" in str(exc.value)


def test_receita_apontando_para_readout_inexistente():
    g = grafo(recipes=[receita(readout="library/visual-artifacts/readout-fantasma.html")])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "readout-fantasma.html" in str(exc.value)


def test_fase_de_receita_inexistente():
    g = grafo(recipe_phases=[fase(recipe="receita-fantasma")])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "receita-fantasma" in str(exc.value)


# ── Allowlist de participantes ──────────────────────────────────────────────


@pytest.mark.parametrize("chave", ["all", "orchestrator", "orchestrator_auto"])
def test_participante_da_allowlist_e_aceito(chave):
    grafo(recipe_phases=[fase(participants=[chave])]).validate()


@pytest.mark.parametrize("chave", ["all", "orchestrator", "orchestrator_auto"])
def test_tarefa_da_allowlist_e_aceita(chave):
    grafo(recipe_phases=[fase(tasks={chave: "faça algo"})]).validate()


def test_participante_fora_dos_papeis_e_da_allowlist_falha():
    g = grafo(recipe_phases=[fase(participants=["conselheiro"])])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "conselheiro" in str(exc.value)


def test_tarefa_para_papel_inexistente_falha():
    g = grafo(recipe_phases=[fase(tasks={"conselheiro": "x"})])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "conselheiro" in str(exc.value)


# ── Oráculo methods/INDEX.md (CORPUS-13) ────────────────────────────────────


def test_index_divergente_do_card_falha():
    g = grafo(
        methods=[metodo(visual="library/visual-artifacts/empathy-map.html")],
        method_index={"empathy-map": {"kind": "technique", "visual_artifact": "none", "modes": []}},
    )
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "INDEX" in str(exc.value)


def test_metodo_ausente_do_index_falha():
    g = grafo(method_index={})
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "empathy-map" in str(exc.value)


def test_index_com_linha_sem_card_falha():
    g = grafo(method_index={
        "empathy-map": {"kind": "technique", "visual_artifact": "none", "modes": []},
        "metodo-fantasma": {"kind": "technique", "visual_artifact": "none", "modes": []},
    })
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "metodo-fantasma" in str(exc.value)


# ── Agregação de violações ──────────────────────────────────────────────────


def test_validate_reporta_todas_as_violacoes_nao_so_a_primeira():
    """Corrigir uma por execução tornaria a ingestão de um corpus quebrado insuportável."""
    g = grafo(
        agent_methods=[AgentMethodBinding(agent_slug="pesquisador-de-design", method_slug="m1", ordinal=0)],
        agent_tensions=[AgentTension(agent_slug="pesquisador-de-design", tension_slug="a1", ordinal=0)],
        manifest_members=[membro(agent="a2")],
    )
    with pytest.raises(CorpusError) as exc:
        g.validate()
    msg = str(exc.value)
    assert "m1" in msg and "a1" in msg and "a2" in msg


def test_violacao_nomeia_arquivo_de_origem():
    g = grafo(manifest_members=[membro(agent="agente-fantasma")])
    with pytest.raises(CorpusError) as exc:
        g.validate()
    assert "innovation-crew-v3.yaml" in str(exc.value)


# ── counts ──────────────────────────────────────────────────────────────────


def test_counts_cobre_as_14_colecoes():
    c = grafo().counts()
    assert set(c) == {
        "agents", "agent_methods", "agent_dossiers", "agent_tensions",
        "methods", "dossiers", "dossier_slices",
        "recipes", "recipe_roles", "recipe_phases",
        "visual_artifacts", "manifests", "manifest_members",
    }
    assert c["agents"] == 1 and c["manifest_members"] == 1 and c["agent_methods"] == 0
