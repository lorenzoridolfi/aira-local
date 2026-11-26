"""Parse de receitas, manifestos e artefatos visuais — T4.

Também roda contra o corpus real. O que estes testes protegem:

- `slots:` — existe em `ideation-workshop` fase 2 e o `engine/models.RecipePhase` NÃO tem
  o campo; o loader descarta em silêncio. Aqui é preservado.
- `participants: all` como escalar — normalizado para lista.
- papel repetido no manifesto (`panelist` ×6) — a identidade é o ordinal.
- manifesto YAML inválido — levanta, onde `loader.list_squads` engole com
  `except Exception: continue` e simplesmente omite o time do catálogo.
"""

from __future__ import annotations

import os

import pytest

from corpus.entities import CorpusError
from corpus.parser import parse_manifest, parse_recipe, parse_visual_artifacts

CORPUS = "crew_data"
RECIPES = os.path.join(CORPUS, "engine", "session-recipes")
ARTIFACTS = os.path.join(CORPUS, "library", "visual-artifacts")
SQUADS = os.path.join(CORPUS, "squads")


# ── Receitas ────────────────────────────────────────────────────────────────


def test_parse_recipe_le_frontmatter_papeis_e_fases():
    receita, papeis, fases = parse_recipe(os.path.join(RECIPES, "decision-council.md"), root=CORPUS)
    assert receita.slug == "decision-council"
    assert receita.name == "decision-council"
    assert "LLM Council" in receita.backbone
    assert receita.readout_template == "library/visual-artifacts/readout-decision-council.html"
    assert len(papeis) == 1 and papeis[0].role_id == "advisor"
    assert (papeis[0].min_count, papeis[0].max_count) == (4, 6)
    assert [f.phase_id for f in fases] == ["0", "1", "2", "3"]


def test_parse_recipe_papel_sem_cardinalidade_fica_none():
    _, papeis, _ = parse_recipe(os.path.join(RECIPES, "ideation-workshop.md"), root=CORPUS)
    researcher = next(p for p in papeis if p.role_id == "researcher")
    assert researcher.min_count is None and researcher.max_count is None


def test_parse_recipe_preserva_slots_que_o_motor_descarta():
    _, _, fases = parse_recipe(os.path.join(RECIPES, "ideation-workshop.md"), root=CORPUS)
    fase2 = next(f for f in fases if f.phase_id == "2")
    assert fase2.slots == {"provocateur": "provocateur", "critic": "critic"}


def test_parse_recipe_normaliza_participants_escalar():
    _, _, fases = parse_recipe(os.path.join(RECIPES, "ideation-workshop.md"), root=CORPUS)
    fase2 = next(f for f in fases if f.phase_id == "2")
    assert fase2.participants == ["all"]


def test_parse_recipe_le_gate_e_hitl():
    _, _, fases = parse_recipe(os.path.join(RECIPES, "decision-council.md"), root=CORPUS)
    fase0 = next(f for f in fases if f.phase_id == "0")
    assert fase0.hitl is True and fase0.gate == "framing"
    fase1 = next(f for f in fases if f.phase_id == "1")
    assert fase1.hitl is False and fase1.gate is None
    assert fase1.variant == "anonima"
    assert "advisor" in fase1.tasks


def test_parse_recipe_todas_as_9_do_corpus():
    """Eram 7 até a troca da pasta pelo corpus do demo (T3); entram
    `concept-ideation-sprint` e `ideation-workshop-v3`."""
    arquivos = [f for f in sorted(os.listdir(RECIPES)) if f.endswith(".md") and f != "INDEX.md"]
    assert len(arquivos) == 9
    total_papeis = total_fases = 0
    for f in arquivos:
        receita, papeis, fases = parse_recipe(os.path.join(RECIPES, f), root=CORPUS)
        assert receita.slug == f[:-3]
        assert receita.readout_template is not None       # 9/9 declaram
        total_papeis += len(papeis)
        total_fases += len(fases)
    assert total_papeis == 35
    assert total_fases == 53


def test_parse_recipe_type_errado_levanta(tmp_path):
    p = tmp_path / "x.md"
    p.write_text("---\nname: x\ntype: agent\nroles: []\nphases: []\n---\n\n# X\n", encoding="utf-8")
    with pytest.raises(CorpusError):
        parse_recipe(str(p), root=str(tmp_path))


# ── Manifestos ──────────────────────────────────────────────────────────────


def test_parse_manifest_le_campos_e_membros():
    manifesto, membros = parse_manifest(os.path.join(SQUADS, "opportunity-committee.yaml"), root=".")
    assert manifesto.slug == "opportunity-committee"
    assert manifesto.name == "Comitê de Oportunidades"
    assert manifesto.recipe_slug == "opportunity-committee"
    assert manifesto.language == "pt-BR"
    assert manifesto.orchestrator_title == "Facilitador Estratégico"
    assert manifesto.synthesizer_agent == "analisador-de-padroes"
    assert manifesto.quality_gate_enabled is True
    assert manifesto.quality_gate_rubric == "readout-workshop"
    assert "Open Finance" in manifesto.context
    # 6→3 na troca da pasta (T3). NÃO é perda de conteúdo: as três que saíram viraram
    # ESTRUTURA na receita, que é onde valem mais —
    #   · "declarar premissas" → a mecânica de tag `[premissa: …]`, cobrada em 4 fases;
    #   · "nenhum parceiro necessário" → instrução literal do `partnership-specialist`;
    #   · "readout em seções" → os `readout_block:` por fase, que fixam as 8 seções.
    # Sobra no manifesto a postura de comitê que nenhuma fase isolada carrega. Por isso a
    # asserção casa o CONTEÚDO e não só a contagem: o critério eliminatório é o que este
    # manifesto tem de único, e um corpus que o perdesse passaria num `len(...) == 3`.
    assert len(manifesto.posture) == 3
    assert any("não recebe nota de nenhuma lente" in p for p in manifesto.posture)
    assert [m.role for m in membros] == [
        "sector-specialist",
        "researcher",
        "market-analyst",
        "partnership-specialist",
        "validator",
        "synthesizer",
    ]
    assert all(m.recipe_slug == "opportunity-committee" for m in membros)


def test_parse_manifest_papel_repetido_usa_ordinal():
    """`panelist` ×6: (manifesto, papel) colidiria como identidade."""
    _, membros = parse_manifest(os.path.join(SQUADS, "simulacao-de-impactos.yaml"), root=".")
    assert [m.role for m in membros] == ["panelist"] * 6
    assert [m.ordinal for m in membros] == [0, 1, 2, 3, 4, 5]
    assert len({m.agent_slug for m in membros}) == 6


def test_parse_manifest_membro_com_dossie():
    _, membros = parse_manifest(os.path.join(SQUADS, "opportunity-committee.yaml"), root=".")
    ancorado = [m for m in membros if m.dossier_slug is not None]
    assert len(ancorado) == 1
    assert ancorado[0].dossier_slug == "setor-financeiro"


def test_parse_manifest_sem_quality_gate(tmp_path):
    """Manifesto sem `quality_gate`/`synthesizer`/`posture`: os campos ficam None/vazio.

    Sintético de propósito. Os 2 manifestos do corpus declaram gate, então não há mais
    caso real para apontar — e amarrar este teste a um squad específico é o que fez ele
    quebrar quando o corpus virou. O que ele protege é o PARSER, não um time.
    """
    p = tmp_path / "sem-gate.yaml"
    p.write_text(
        "name: Sem Gate\nrecipe: crisis-committee\nlanguage: pt-BR\n"
        "orchestrator:\n  title: Coordenador\n"
        "members:\n  - role: panelist\n    agent: analista-de-mercado\n",
        encoding="utf-8",
    )
    manifesto, _ = parse_manifest(str(p), root=str(tmp_path))
    assert manifesto.quality_gate_enabled is False
    assert manifesto.quality_gate_rubric is None
    assert manifesto.synthesizer_agent is None
    assert manifesto.posture == []


def test_parse_manifest_todos_os_2_do_corpus():
    """Seguem 2, e não 7: o corpus do demo trouxe outros 5 manifestos, mas eles vivem em
    `crew_data/squads-inprogress/` — fora do catálogo até estarem prontos para execução.
    O parser varre `squads/`, então eles não contam aqui."""
    arquivos = [f for f in sorted(os.listdir(SQUADS)) if f.endswith((".yaml", ".yml"))]
    assert len(arquivos) == 2
    total = 0
    for f in arquivos:
        manifesto, membros = parse_manifest(os.path.join(SQUADS, f), root=".")
        assert manifesto.slug == f.rsplit(".", 1)[0]
        total += len(membros)
    assert total == 12


def test_parse_manifest_yaml_invalido_levanta(tmp_path):
    """`loader.list_squads` engoliria e omitiria o time do catálogo."""
    p = tmp_path / "x.yaml"
    p.write_text("name: [x\nrecipe: y\n", encoding="utf-8")
    with pytest.raises(CorpusError):
        parse_manifest(str(p), root=str(tmp_path))


def test_parse_manifest_sem_recipe_levanta(tmp_path):
    p = tmp_path / "x.yaml"
    p.write_text("name: X\nmembers: []\n", encoding="utf-8")
    with pytest.raises(CorpusError):
        parse_manifest(str(p), root=str(tmp_path))


# ── Artefatos visuais ───────────────────────────────────────────────────────


def test_parse_visual_artifacts_classifica_as_tres_categorias():
    artefatos = parse_visual_artifacts(ARTIFACTS, root=CORPUS)
    por_path = {a.path: a for a in artefatos}
    assert len(artefatos) == 40
    assert por_path["library/visual-artifacts/market-sizing.html"].category == "method"
    assert por_path["library/visual-artifacts/readout-decision-council.html"].category == "readout"
    assert por_path["library/visual-artifacts/_readout.html"].category == "partial"
    # O `.css` É template do Jinja (`{% include %}` dentro do `<style>` dos 7 readouts),
    # não asset. Enquanto ficou de fora do corpus, o motor lendo do banco não tinha como
    # renderizar readout nenhum.
    assert por_path["library/visual-artifacts/_readout-base.css"].category == "partial"


def test_parse_visual_artifacts_readout_carrega_context_schema():
    artefatos = {a.path: a for a in parse_visual_artifacts(ARTIFACTS, root=CORPUS)}
    readout = artefatos["library/visual-artifacts/readout-decision-council.html"]
    assert readout.context_schema is not None
    assert "titulo" in readout.context_schema


def test_parse_visual_artifacts_metodo_e_partial_sem_context_schema():
    artefatos = {a.path: a for a in parse_visual_artifacts(ARTIFACTS, root=CORPUS)}
    assert artefatos["library/visual-artifacts/market-sizing.html"].context_schema is None
    assert artefatos["library/visual-artifacts/_readout.html"].context_schema is None


def test_parse_visual_artifacts_conta_7_readouts():
    """O 7º é o `readout-concept-ideation-sprint.html`, que entrou com a receita de mesmo
    nome na troca da pasta (T3). Os métodos e os partials não mudaram."""
    artefatos = parse_visual_artifacts(ARTIFACTS, root=CORPUS)
    assert sum(1 for a in artefatos if a.category == "readout") == 7
    assert sum(1 for a in artefatos if a.category == "partial") == 2  # _readout.html + .css
    assert sum(1 for a in artefatos if a.category == "method") == 31


def test_parse_visual_artifacts_context_json_orfao_levanta(tmp_path):
    (tmp_path / "readout-x.context.json").write_text("{}", encoding="utf-8")
    with pytest.raises(CorpusError) as exc:
        parse_visual_artifacts(str(tmp_path), root=str(tmp_path))
    assert "readout-x" in str(exc.value)


def test_parse_visual_artifacts_readout_sem_contrato_levanta(tmp_path):
    """O par html+context.json É o contrato do readout."""
    (tmp_path / "readout-y.html").write_text("<div></div>", encoding="utf-8")
    with pytest.raises(CorpusError) as exc:
        parse_visual_artifacts(str(tmp_path), root=str(tmp_path))
    assert "readout-y" in str(exc.value)
