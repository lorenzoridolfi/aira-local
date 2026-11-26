"""Parse de agentes, métodos e dossiês — T3.

Roda contra o corpus REAL (`crew_data/`), não contra fixture sintética: o valor destes
testes é provar que o parser dá conta dos 22 agentes, 42 métodos e 1 dossiê que existem
hoje, com os casos irregulares que eles trazem (stakeholder sem tabela de instrumentos,
agente com o mesmo dossiê em várias linhas, método sem artefato visual).
"""

from __future__ import annotations

import os

import pytest

from corpus.entities import CorpusError
from corpus.parser import parse_agent, parse_dossier, parse_method

CORPUS = "crew_data"
AGENTS = os.path.join(CORPUS, "library", "agents")
METHODS = os.path.join(CORPUS, "library", "knowledge", "methods")
DOSSIERS = os.path.join(CORPUS, "library", "knowledge", "dossiers")


# ── Agentes ─────────────────────────────────────────────────────────────────


def test_parse_agent_le_frontmatter_e_persona():
    agente, _, _, _ = parse_agent(os.path.join(AGENTS, "analista-de-mercado.md"), root=CORPUS)
    assert agente.slug == "analista-de-mercado"
    assert agente.name == "Analista de Mercado"          # vem do `# Título`
    assert agente.archetype == "expert"
    assert agente.model == "haiku"
    assert agente.uses_methods is True
    assert agente.uses_dossiers is True
    assert agente.uses_datasets is False
    assert agente.persona.startswith("# Analista de Mercado")
    assert agente.source_path.endswith("library/agents/analista-de-mercado.md")
    assert len(agente.content_hash) == 64


def test_parse_agent_extrai_instrumentos_com_proposito_e_modos():
    _, metodos, _, _ = parse_agent(os.path.join(AGENTS, "analista-de-mercado.md"), root=CORPUS)
    slugs = [m.method_slug for m in metodos]
    assert slugs == [
        "brainstorming",
        "market-sizing",
        "business-model-canvas",
        "guiding-criteria",
        "decision-matrix",
        "swot-analysis",
        "steep-pestel",
    ]
    ms = next(m for m in metodos if m.method_slug == "market-sizing")
    assert ms.modes == ["inquiry", "convergence"]
    assert "TAM-SAM-SOM" in ms.purpose
    assert [m.ordinal for m in metodos] == list(range(7))


def test_parse_agent_stakeholder_sem_instrumentos_nao_falha():
    """5 agentes têm `methods: false` e a seção `## Seus instrumentos` SEM tabela alguma
    (nem cabeçalho) — ausência legítima, não erro de parse."""
    agente, metodos, _, _ = parse_agent(os.path.join(AGENTS, "cliente-usuario.md"), root=CORPUS)
    assert agente.uses_methods is False
    assert metodos == []


def test_parse_agent_preserva_linhas_repetidas_do_mesmo_dossie():
    """`analista-de-mercado` declara `setor-financeiro` em 9 linhas, com grupos de
    arquivos e propósitos diferentes. Deduplicar perderia informação.

    Eram 7 até a troca da pasta (T3): as duas novas são as fatias
    `seguros-open-insurance-mercado` e `custo-e-risco-de-entrega-digital`, e elas entraram
    NO TOPO — por isso os índices das linhas antigas andaram 2 casas. O `ordinal` é a
    ordem de declaração no arquivo, não identidade estável."""
    _, _, dossies, _ = parse_agent(os.path.join(AGENTS, "analista-de-mercado.md"), root=CORPUS)
    assert len(dossies) == 9
    assert {d.dossier_slug for d in dossies} == {"setor-financeiro"}
    assert [d.ordinal for d in dossies] == list(range(9))
    assert dossies[0].files == ["seguros-open-insurance-mercado.md"]
    assert dossies[1].files == ["custo-e-risco-de-entrega-digital.md"]
    assert dossies[2].files == ["comportamento-pme.md"]
    assert dossies[3].files == ["tendencias-economicas.md", "tendencias-sociais-demograficas.md"]


def test_parse_agent_sem_secao_de_dossies_devolve_vazio():
    """14 dos 23 agentes não têm a seção `## Seus dossiês`."""
    _, _, dossies, _ = parse_agent(os.path.join(AGENTS, "catalisador-criativo.md"), root=CORPUS)
    assert dossies == []


def test_parse_agent_extrai_tensoes():
    _, _, _, tensoes = parse_agent(os.path.join(AGENTS, "analista-de-mercado.md"), root=CORPUS)
    assert [t.tension_slug for t in tensoes] == [
        "especialista-de-setor-financeiro",
        "pesquisador-de-design",
    ]
    assert all(t.agent_slug == "analista-de-mercado" for t in tensoes)


def test_parse_agent_todos_os_23_agentes_do_corpus():
    """O 23º é o `especialista-de-setor-telecom`, que na troca da pasta (T3) voltou a
    CONVIVER com o de setor financeiro em vez de ser substituído por ele — é ele quem puxa
    a maior parte de `total_metodos` +6 e `total_tensoes` +4."""
    arquivos = [f for f in sorted(os.listdir(AGENTS)) if f.endswith(".md") and f != "INDEX.md"]
    assert len(arquivos) == 23
    assert "especialista-de-setor-telecom.md" in arquivos
    total_metodos = total_dossies = total_tensoes = 0
    for f in arquivos:
        agente, metodos, dossies, tensoes = parse_agent(os.path.join(AGENTS, f), root=CORPUS)
        assert agente.slug == f[:-3]
        total_metodos += len(metodos)
        total_dossies += len(dossies)
        total_tensoes += len(tensoes)
    assert total_metodos == 105
    assert total_dossies == 45
    assert total_tensoes == 41


def test_parse_agent_arquivo_sem_frontmatter_levanta(tmp_path):
    p = tmp_path / "x.md"
    p.write_text("# Sem frontmatter\n", encoding="utf-8")
    with pytest.raises(CorpusError):
        parse_agent(str(p), root=str(tmp_path))


def test_parse_agent_arquetipo_invalido_levanta(tmp_path):
    p = tmp_path / "x.md"
    p.write_text(
        "---\nname: x\ntype: agent\narchetype: orquestrador\ndescription: d\ntensions: []\n---\n\n"
        "# X\n\n## Seus instrumentos\n",
        encoding="utf-8",
    )
    with pytest.raises(CorpusError) as exc:
        parse_agent(str(p), root=str(tmp_path))
    assert "archetype" in str(exc.value) or "orquestrador" in str(exc.value)


def test_parse_agent_type_errado_levanta(tmp_path):
    """`type:` é a assinatura da família — um método salvo em library/agents/ é erro."""
    p = tmp_path / "x.md"
    p.write_text(
        "---\nname: x\ntype: knowledge\narchetype: expert\ndescription: d\ntensions: []\n---\n\n"
        "# X\n\n## Seus instrumentos\n",
        encoding="utf-8",
    )
    with pytest.raises(CorpusError) as exc:
        parse_agent(str(p), root=str(tmp_path))
    assert "type" in str(exc.value)


# ── Métodos ─────────────────────────────────────────────────────────────────


def test_parse_method_le_card_completo():
    m = parse_method(os.path.join(METHODS, "market-sizing.md"), root=CORPUS)
    assert m.slug == "market-sizing"
    assert m.kind == "technique"
    assert m.visual_artifact_path == "library/visual-artifacts/market-sizing.html"
    assert m.modes == ["inquiry", "convergence"]
    assert len(m.sources) == 3
    assert m.body.startswith("# Market Sizing")


def test_parse_method_visual_artifact_none_vira_null():
    """CORPUS-19: 11 dos 42 métodos declaram `none`; a string violaria a FK."""
    m = parse_method(os.path.join(METHODS, "abstraction-laddering.md"), root=CORPUS)
    assert m.visual_artifact_path is None


def test_parse_method_rubrica():
    m = parse_method(os.path.join(METHODS, "readout-workshop.md"), root=CORPUS)
    assert m.kind == "rubric"
    assert m.visual_artifact_path is None


def test_parse_method_todos_os_43_do_corpus():
    arquivos = [f for f in sorted(os.listdir(METHODS)) if f.endswith(".md") and f != "INDEX.md"]
    assert len(arquivos) == 43
    metodos = [parse_method(os.path.join(METHODS, f), root=CORPUS) for f in arquivos]
    assert sum(1 for m in metodos if m.visual_artifact_path is not None) == 31
    assert sum(1 for m in metodos if m.visual_artifact_path is None) == 12
    assert sum(1 for m in metodos if m.kind == "rubric") == 2   # readout-workshop + readout-crisis


# ── Dossiês ─────────────────────────────────────────────────────────────────


def test_parse_dossier_le_index_e_slices():
    dossie, slices = parse_dossier(os.path.join(DOSSIERS, "setor-financeiro"), root=CORPUS)
    assert dossie.slug == "setor-financeiro"
    assert "financeiro" in dossie.description.lower()
    assert len(dossie.sources) == 9
    assert dossie.index_body.startswith("# Dossiê")
    # 24→26 na troca da pasta (T3): entram `seguros-open-insurance-mercado` e
    # `custo-e-risco-de-entrega-digital`, as duas fatias que o `analista-de-mercado`
    # passou a declarar.
    assert len(slices) == 26
    assert all(s.dossier_slug == "setor-financeiro" for s in slices)
    assert [s.ordinal for s in slices] == list(range(26))


def test_parse_dossier_slice_carrega_frontmatter_proprio():
    _, slices = parse_dossier(os.path.join(DOSSIERS, "setor-financeiro"), root=CORPUS)
    pme = next(s for s in slices if s.slice == "comportamento-pme")
    assert pme.filename == "comportamento-pme.md"
    assert pme.sources  # a slice declara a própria fonte
    assert pme.body.startswith("# Setor Financeiro")


def test_parse_dossier_sem_index_levanta(tmp_path):
    """Sem INDEX.md não há entidade-pai para as slices — o loader devolveria ""."""
    pasta = tmp_path / "setor-x"
    pasta.mkdir()
    (pasta / "uma-slice.md").write_text("---\ndossier: setor-x\nslice: uma-slice\n---\n\n# S\n", encoding="utf-8")
    with pytest.raises(CorpusError) as exc:
        parse_dossier(str(pasta), root=str(tmp_path))
    assert "INDEX.md" in str(exc.value)


# ── Índice de métodos (oráculo de CORPUS-13) ────────────────────────────────


def test_parse_methods_index_le_as_43_linhas():
    from corpus.parser import parse_methods_index

    indice = parse_methods_index(os.path.join(METHODS, "INDEX.md"), root=CORPUS)
    assert len(indice) == 43
    assert indice["market-sizing"] == {
        "kind": "technique",
        "visual_artifact": "library/visual-artifacts/market-sizing.html",
        "modes": ["inquiry", "convergence"],
    }
    assert indice["abstraction-laddering"]["visual_artifact"] == "none"


def test_parse_methods_index_bate_com_os_cards():
    """O índice e os cards precisam cobrir exatamente o mesmo conjunto de slugs."""
    from corpus.parser import parse_methods_index

    indice = parse_methods_index(os.path.join(METHODS, "INDEX.md"), root=CORPUS)
    cards = {f[:-3] for f in os.listdir(METHODS) if f.endswith(".md") and f != "INDEX.md"}
    assert set(indice) == cards


def test_parse_methods_index_slug_repetido_levanta(tmp_path):
    from corpus.parser import parse_methods_index

    p = tmp_path / "INDEX.md"
    p.write_text(
        "---\nname: methods-index\ntype: index\n---\n\n"
        "| slug | kind | visual-artifact | modes |\n|---|---|---|---|\n"
        "| x | technique | none | inquiry |\n| x | technique | none | inquiry |\n",
        encoding="utf-8",
    )
    with pytest.raises(CorpusError) as exc:
        parse_methods_index(str(p), root=str(tmp_path))
    assert "repetido" in str(exc.value)
