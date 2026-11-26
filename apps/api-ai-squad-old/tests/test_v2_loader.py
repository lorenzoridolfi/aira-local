"""Caracterização do loader da v2 (`v2/engine/loader.py`) — 69% de cobertura.

O loader é o que transforma o corpus em disco (receitas, primitivas, agentes, dossiês,
manifestos de time) nos objetos que o motor executa. O que faltava cobrir eram justamente
as bordas: catálogo com manifesto inválido, dossiê ausente, os dois layouts de manifesto.

⚠️ Estes testes usam `v2.config`, não `config`. Os dois motores têm módulos de configuração
separados com nomes de constante iguais — a fixture `squads_fixture` de
`test_v2_runner_execucao.py` traz a mesma advertência, e ela custou uma investigação.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import pytest

from v2.engine import loader


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO."""


# ── catálogo de times ────────────────────────────────────────────────────────


def test_list_squads_devolve_o_catalogo_do_produto():
    catalogo = loader.list_squads()
    slugs = {t["slug"] for t in catalogo}
    assert "opportunity-committee" in slugs
    assert all({"slug", "name", "recipe", "description"} <= set(t) for t in catalogo)


def test_manifesto_invalido_nao_derruba_o_catalogo(tmp_path, monkeypatch):
    """Um YAML quebrado tira UM time da lista, não a lista inteira — senão um arquivo
    ruim deixa o produto sem catálogo nenhum."""
    from v2 import config as v2config

    (tmp_path / "bom.yaml").write_text(
        "name: Bom\nrecipe: opportunity-committee\ndescription: ok\n", encoding="utf-8")
    (tmp_path / "ruim.yaml").write_text("isto: [não fecha\n", encoding="utf-8")
    monkeypatch.setattr(v2config, "SQUADS_DIR", str(tmp_path))
    slugs = {t["slug"] for t in loader.list_squads()}
    assert "bom" in slugs
    assert "ruim" not in slugs


def test_time_oculto_sai_do_catalogo_mas_segue_carregavel(monkeypatch):
    """Oculto ≠ desinstalado: `load_squad(slug)` continua funcionando, que é o que
    permite religar um time sem reinstalar nada."""
    from v2 import config as v2config

    monkeypatch.setattr(v2config, "HIDDEN_SQUADS", ["opportunity-committee"])
    slugs = {t["slug"] for t in loader.list_squads()}
    assert "opportunity-committee" not in slugs
    assert loader.load_squad("opportunity-committee") is not None


def test_catalogo_de_diretorio_inexistente_e_vazio(monkeypatch, tmp_path):
    from v2 import config as v2config

    monkeypatch.setattr(v2config, "SQUADS_DIR", str(tmp_path / "nao-existe"))
    assert loader.list_squads() == []


def test_os_dois_layouts_de_manifesto_sao_aceitos(tmp_path, monkeypatch):
    """Flat (`<slug>.yaml`, produção) e aninhado (`<slug>/manifest.yaml`, kit de
    handoff do designer). Slug presente nos dois aparece UMA vez."""
    from v2 import config as v2config

    corpo = "name: T\nrecipe: opportunity-committee\ndescription: d\n"
    (tmp_path / "flat.yaml").write_text(corpo, encoding="utf-8")
    aninhado = tmp_path / "aninhado"
    aninhado.mkdir()
    (aninhado / "manifest.yaml").write_text(corpo, encoding="utf-8")
    (tmp_path / "sem-manifesto").mkdir()
    monkeypatch.setattr(v2config, "SQUADS_DIR", str(tmp_path))
    slugs = [t["slug"] for t in loader.list_squads()]
    assert set(slugs) == {"flat", "aninhado"}
    assert len(slugs) == len(set(slugs)), "slug duplicado entre layouts"


def test_squad_inexistente_levanta():
    with pytest.raises(FileNotFoundError):
        loader.load_squad("time-que-nao-existe")


# ── dossiês ──────────────────────────────────────────────────────────────────


def test_load_dossier_concatena_as_slices_com_o_INDEX_primeiro():
    """O INDEX é o mapa das slices: vindo depois, o modelo lê o conteúdo antes de
    saber o que existe."""
    texto = loader.load_dossier("setor-financeiro")
    assert texto
    assert texto.index("INDEX.md") < 200


def test_load_dossier_de_slug_inexistente_e_fail_soft():
    """Pasta ausente devolve "" e o spawn segue sem dossiê, declarando premissas —
    levantar aqui mataria a fase por falta de um arquivo opcional."""
    assert loader.load_dossier("dossie-que-nao-existe") == ""


def test_load_dossier_respeita_o_cap_total(monkeypatch):
    from v2 import config as v2config

    monkeypatch.setattr(v2config, "DOSSIER_MAX_CHARS", 500)
    texto = loader.load_dossier("setor-financeiro")
    assert len(texto) <= 520  # 500 + a marca de corte
    assert texto.endswith("[…]")


# ── receitas, primitivas e agentes ───────────────────────────────────────────


def test_load_recipe_le_as_fases_do_disco():
    receita = loader.load_recipe("decision-council")
    assert receita.name
    assert receita.phases, "receita sem fase é receita que não roda"


def test_load_agent_le_a_persona():
    agente = loader.load_agent("analista-de-mercado")
    assert agente.name
    assert "## Seus dossiês" in agente.persona


def test_load_primitive_le_o_contrato_da_primitiva():
    prim = loader.load_primitive("parallel-inquiry")
    assert prim is not None


def test_receita_e_agente_inexistentes_levantam():
    """Corpus incompleto falha alto no boot da sessão, em vez de produzir fase vazia
    lá na frente."""
    for fn, slug in ((loader.load_recipe, "receita-fantasma"),
                     (loader.load_agent, "agente-fantasma")):
        with pytest.raises(FileNotFoundError):
            fn(slug)


def test_primitiva_inexistente_NAO_levanta():
    """⚠️ Assimetria caracterizada, não corrigida: `load_primitive` devolve um
    `Primitive` vazio para slug que não existe, enquanto receita e agente levantam.

    Não é defeito ativo — as primitivas são citadas pelas receitas, que já falharam
    antes se o corpus estivesse incompleto —, mas quem confiar em exceção para
    detectar primitiva ausente vai esperar sentado."""
    assert loader.load_primitive("primitiva-fantasma") is not None
