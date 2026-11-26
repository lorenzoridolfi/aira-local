"""O adaptador de ARQUIVO do corpus (`CREW_CORPUS_SOURCE=files`), endurecido.

Spec `crew-corpus-fonte-configuravel`, CSRC-10/CSRC-11/CSRC-12. Este módulo era o
`engine/loader.py` pré-MR !233 e vivia em `tests/`, onde fail-soft não custava nada. Como
código de produção, custa: a flag troca a ORIGEM do corpus, não a política de erro. Os
testes daqui pinam essa mudança — dossiê ausente, manifesto inválido e slug morto passam a
LEVANTAR, em vez de devolver vazio.

Sem banco: é leitura de disco pura, com o corpus real do checkout.
"""

from __future__ import annotations

import os
import textwrap

import pytest

import config
import corpus_files
from corpus_contract import CorpusNotFound

# Corpus real do checkout: um dossiê, um time, uma receita, um agente.
DOSSIE = "setor-financeiro"
TIME = "opportunity-committee"


# ── Fail-loud: slug que não existe LEVANTA ──────────────────────────────────


@pytest.mark.parametrize(
    "fn, entidade",
    [
        (corpus_files.load_recipe, "receita"),
        (corpus_files.load_agent, "agente"),
        (corpus_files.load_squad, "time"),
        (corpus_files.load_rubric, "método"),
        (corpus_files.load_dossier_parts, "dossiê"),
    ],
)
def test_slug_inexistente_levanta_corpus_not_found(fn, entidade):
    """Mesma exceção do adaptador de banco, com a MESMA entidade — é o que permite às
    rotas terem um `except` só e devolverem 404 igual, venha o corpus de onde vier."""
    with pytest.raises(CorpusNotFound) as exc:
        fn("slug-que-nao-existe")
    assert exc.value.entidade == entidade
    assert exc.value.slug == "slug-que-nao-existe"


def test_dossie_ausente_nao_devolve_string_vazia():
    """A regressão que motivou o endurecimento: a versão anterior devolvia "" para pasta
    ausente, e o agente entrava na fase SEM a âncora factual — sem erro, sem log, sem
    ninguém saber que o grounding sumiu."""
    with pytest.raises(CorpusNotFound):
        corpus_files.load_dossier_parts("dossie-que-nao-existe")


def test_rubrica_none_devolve_none():
    """Manifesto sem rubrica é configuração válida (o verificador cai nas dimensões
    canônicas) — diferente de manifesto que PEDE uma rubrica inexistente."""
    assert corpus_files.load_rubric(None) is None


# ── Dossiê: mesmo formato do banco, sem corte ───────────────────────────────


def test_dossier_parts_devolve_lista_com_index_primeiro():
    partes = corpus_files.load_dossier_parts(DOSSIE)
    assert isinstance(partes, list) and len(partes) > 1
    assert partes[0].startswith("### INDEX.md")


def test_dossier_parts_nao_vaza_frontmatter_para_o_prompt():
    """A leitura antiga fazia `f.read()` cru: o YAML (`dossier:`, `slice:`, `sources:`)
    ia inteiro para dentro do prompt do agente, gastando janela com metadado de ingestão.
    O banco separa; aqui também."""
    partes = corpus_files.load_dossier_parts(DOSSIE)
    for parte in partes:
        assert not parte.lstrip().startswith("---")
        assert "\nslice:" not in parte
        assert "\ndossier:" not in parte


def test_dossier_parts_traz_as_fontes_como_prosa():
    """`sources` é conteúdo de GROUNDING (o agente cita a fonte), não metadado — por isso
    volta no texto, no mesmo formato do banco: `_Fontes: a; b_`."""
    partes = corpus_files.load_dossier_parts(DOSSIE)
    assert any("_Fontes: " in p for p in partes[1:])


def test_dossier_parts_nao_corta():
    """O corte é política do MOTOR (a janela do modelo é dele), aplicada em
    `engine/loader` sobre as partes. Se o adaptador cortasse, o cap seria aplicado duas
    vezes — e diferente em cada origem."""
    partes = corpus_files.load_dossier_parts(DOSSIE)
    assert not any(p.endswith("dossiê truncado p/ caber na janela do modelo)_") for p in partes)
    assert "_cap_dossier" not in dir(corpus_files)


# ── Catálogo: manifesto inválido não some em silêncio ───────────────────────


def test_list_squads_devolve_as_quatro_chaves_e_nada_mais(caplog):
    """A rota `GET /squad/squads` é pública e sem auth: o payload é fechado, e o
    adaptador de arquivo não pode ser a porta por onde entra um campo a mais."""
    times = corpus_files.list_squads()
    assert times
    for t in times:
        assert set(t) == {"slug", "name", "recipe", "description"}


def test_list_squads_levanta_em_manifesto_invalido(tmp_path, monkeypatch):
    """Era `except Exception: continue` — um YAML quebrado tirava o time do catálogo e a
    resposta HTTP ficava idêntica à de "não há times". O operador não tinha como
    distinguir corpus quebrado de corpus vazio."""
    (tmp_path / "quebrado.yaml").write_text("name: [sem fechar\n", encoding="utf-8")
    monkeypatch.setattr(config, "SQUADS_DIR", str(tmp_path))
    with pytest.raises(Exception) as exc:
        corpus_files.list_squads()
    assert "quebrado" in str(exc.value)


def test_list_squads_vazio_avisa_no_log(tmp_path, monkeypatch, caplog):
    """Mesma disciplina do adaptador de banco: `[]` COM warning. Sem o log, "não há times
    cadastrados" e "o corpus não está neste ambiente" são a mesma resposta HTTP — e o
    segundo é o caso que dói."""
    monkeypatch.setattr(config, "SQUADS_DIR", str(tmp_path))
    with caplog.at_level("WARNING"):
        assert corpus_files.list_squads() == []
    assert any("corpus" in r.message.lower() for r in caplog.records)


# ── Artefato visual ─────────────────────────────────────────────────────────


def test_load_visual_bundle_chaveia_por_caminho_e_por_basename():
    """As duas grafias circulam: a receita guarda o caminho, o template importa o partial
    pelo nome cru (`{% import "_readout.html" %}`). Um DictLoader com só uma delas quebra
    na hora de renderizar — não no teste do bundle."""
    recipe = corpus_files.load_recipe("opportunity-committee")
    bundle = corpus_files.load_visual_bundle(recipe.readout_template)
    assert bundle is not None
    assert bundle.entry == os.path.basename(recipe.readout_template)
    assert recipe.readout_template in bundle.templates
    assert bundle.entry in bundle.templates
    assert any(k.startswith("_") for k in bundle.templates)  # os partials vieram junto


def test_load_visual_bundle_ausente_devolve_none():
    """ÚNICA exceção ao fail-loud, deliberada e igual à do banco: o readout é o último
    passo de uma sessão que já gastou dezenas de chamadas de LLM. O chamador degrada para
    markdown; matar a sessão aqui perderia o trabalho inteiro por causa da apresentação."""
    assert corpus_files.load_visual_bundle("library/visual-artifacts/nao-existe.html") is None


# ── Segurança ───────────────────────────────────────────────────────────────


def test_agent_nao_carrega_identificador_de_llm():
    """CSRC-12: `/squad/*` é público. O `Agent` do domínio não tem `model`, e é isso que
    impede o identificador do provider de chegar a uma resposta HTTP — a origem do dado
    não pode reabrir essa porta."""
    agente = corpus_files.load_agent("analista-de-mercado")
    for campo in ("model", "source_path", "content_hash"):
        assert not hasattr(agente, campo)


# ── Paridade estrutural com o adaptador de banco ────────────────────────────


def test_expõe_a_mesma_superficie_do_adaptador_de_banco():
    """Anti-drift barato: duas implementações da mesma porta divergem em silêncio. O
    teste de contrato completo (assinaturas) é `test_corpus_contract.py`."""
    import store_corpus

    esperado = {
        "load_recipe", "load_agent", "load_squad", "list_squads",
        "load_dossier_parts", "load_rubric", "load_visual_bundle",
        "list_agent_profiles",
    }
    for nome in esperado:
        assert callable(getattr(corpus_files, nome)), f"{nome} falta no adaptador de arquivo"
        assert callable(getattr(store_corpus, nome)), f"{nome} falta no adaptador de banco"


def test_manifesto_invalido_cita_o_arquivo(tmp_path, monkeypatch):
    """Mensagem acionável: sem o nome do arquivo, o operador tem 6 manifestos para abrir."""
    (tmp_path / "time-a.yaml").write_text(
        textwrap.dedent("""
            name: Time A
            recipe: ideation-workshop-v3
            members: "isto deveria ser uma lista"
        """).strip(),
        encoding="utf-8",
    )
    monkeypatch.setattr(config, "SQUADS_DIR", str(tmp_path))
    with pytest.raises(Exception) as exc:
        corpus_files.list_squads()
    assert "time-a" in str(exc.value)


# ── Perfis da biblioteca (spec library-perfis-do-crew-data) ────────────────


def test_list_agent_profiles_conta_e_ordem():
    """23 agentes no corpus real do checkout (INDEX.md excluído), em ordem alfabética
    de arquivo — a mesma convenção de `list_squads`.

    Eram 22 até a troca da pasta pelo corpus do demo (T3): o 23º é o
    `especialista-de-setor-telecom`, que voltou a conviver com o de setor financeiro."""
    perfis = corpus_files.list_agent_profiles()
    assert len(perfis) == 23
    assert "especialista-de-setor-telecom" in {p.slug for p in perfis}
    assert [p.slug for p in perfis] == sorted(p.slug for p in perfis)


def test_list_agent_profiles_design_thinker_tem_onze_metodos():
    perfis = corpus_files.list_agent_profiles()
    dt = next(p for p in perfis if p.slug == "design-thinker")
    assert len(dt.methods) == 11
    assert dt.methods[0].slug == "frame-challenge"
    assert dt.methods[0].name == "frame-challenge"  # sem `name:` no frontmatter → cai no slug
    assert dt.methods[0].purpose == "Reenquadrar o desafio bruto em perguntas mais ricas que abrem espaço de solução centrado no humano"


def test_list_agent_profiles_stakeholder_sem_metodo_fica_vazio():
    """`cliente-usuario` declara `methods: false` no frontmatter e não tem tabela de
    instrumentos — a lista vazia é ausência LEGÍTIMA, não erro."""
    perfis = corpus_files.list_agent_profiles()
    cliente = next(p for p in perfis if p.slug == "cliente-usuario")
    assert cliente.archetype == "stakeholder"
    assert cliente.methods == []


def test_list_agent_profiles_nao_carrega_campo_sensivel():
    """Mesma garantia estrutural de `test_agent_nao_carrega_identificador_de_llm`, agora
    para o perfil da biblioteca."""
    perfis = corpus_files.list_agent_profiles()
    for p in perfis:
        for campo in ("persona", "model", "source_path", "content_hash"):
            assert not hasattr(p, campo)


def test_list_agent_profiles_pasta_ausente_levanta(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CREW_SKILL_DIR", str(tmp_path / "nao-existe"))
    with pytest.raises(Exception):
        corpus_files.list_agent_profiles()


def test_list_agent_profiles_vazio_avisa_no_log(tmp_path, monkeypatch, caplog):
    (tmp_path / "library" / "agents").mkdir(parents=True)
    monkeypatch.setattr(config, "CREW_SKILL_DIR", str(tmp_path))
    with caplog.at_level("WARNING"):
        assert corpus_files.list_agent_profiles() == []
    assert any("corpus" in r.message.lower() for r in caplog.records)


def test_list_agent_profiles_metodo_inexistente_e_omitido(tmp_path, monkeypatch, caplog):
    """Vínculo para um método que não existe no disco (`crew_data/` editado à mão, sem
    a garantia de FK que o banco tem): a habilidade some, o perfil sobrevive."""
    agentes_dir = tmp_path / "library" / "agents"
    agentes_dir.mkdir(parents=True)
    (tmp_path / "library" / "knowledge" / "methods").mkdir(parents=True)
    (agentes_dir / "agente-teste.md").write_text(
        textwrap.dedent("""
            ---
            type: agent
            archetype: expert
            methods: true
            ---
            # Agente Teste

            ## Seus instrumentos

            | Método | Para que serve | Modos |
            | --- | --- | --- |
            | `metodo-fantasma` | Não existe | inquiry |
        """).strip(),
        encoding="utf-8",
    )
    monkeypatch.setattr(config, "CREW_SKILL_DIR", str(tmp_path))
    with caplog.at_level("WARNING"):
        perfis = corpus_files.list_agent_profiles()
    assert perfis[0].methods == []
    assert any("metodo-fantasma" in r.message for r in caplog.records)
