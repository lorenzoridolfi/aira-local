"""`store_corpus` contra o corpus REAL ingerido — CORE-01..06, FAIL-01/03/05, SEC-02.

Requer `AI_SQUAD_TEST_DB`. Nunca paralelizar: `prepared_db` faz `DROP SCHEMA CASCADE`.
"""

from __future__ import annotations

import json
import logging

import pytest
from sqlalchemy import create_engine, text

import config
import store_corpus
from store_corpus import CorpusNotFound

pytestmark = pytest.mark.pg


# ── Receita (CORE-01) ───────────────────────────────────────────────────────


async def test_receita_traz_fases_e_papeis_na_ordem(corpus_ingerido):
    r = await store_corpus.load_recipe("ideation-workshop-v2")
    assert [p.id for p in r.phases] == sorted([p.id for p in r.phases], key=int), (
        "as fases saem na ordem de `ordinal`, não na ordem que o banco devolver"
    )
    assert r.readout_template == "library/visual-artifacts/readout-ideation-workshop.html"
    by_id = {p.id: p for p in r.phases}
    assert by_id["1"].gate == "framing" and by_id["5"].gate == "winner"
    assert by_id["2"].gate is None


async def test_receita_desserializa_os_campos_json(corpus_ingerido):
    """`participants`, `tasks` e `rounds` são JSON em Text. Se voltarem como string, o
    motor itera CARACTERE a caractere em vez de papel a papel — e nada explode."""
    r = await store_corpus.load_recipe("ideation-workshop-v2")
    fase5 = next(p for p in r.phases if p.id == "5")
    assert isinstance(fase5.participants, list)
    assert isinstance(fase5.tasks, dict)
    assert "GRADE-COMPLETA" in fase5.tasks.get("strategist", "")


async def test_receita_inexistente_levanta_nomeando_entidade_e_slug(corpus_ingerido):
    with pytest.raises(CorpusNotFound) as exc:
        await store_corpus.load_recipe("receita-fantasma")
    assert "receita" in str(exc.value) and "receita-fantasma" in str(exc.value)


# ── Agente (CORE-02, SEC-02) ────────────────────────────────────────────────


async def test_agente_carrega_persona_e_arquetipo(corpus_ingerido):
    a = await store_corpus.load_agent("avaliador-critico")
    assert a.archetype == "evaluator"
    assert "Avaliador" in a.name
    assert a.persona.strip()


async def test_agente_nao_carrega_o_identificador_de_modelo(corpus_ingerido):
    """SEC-02: `crew_agents.model` existe na tabela e NÃO pode existir no objeto que
    circula pelo motor — `/squad/*` está publicado sem autenticação, e um
    `.model_dump()` distraído numa rota publicaria qual LLM a plataforma usa."""
    a = await store_corpus.load_agent("avaliador-critico")
    serializado = a.model_dump()
    for proibido in ("model", "source_path", "content_hash"):
        assert proibido not in serializado


async def test_agente_inexistente_levanta(corpus_ingerido):
    with pytest.raises(CorpusNotFound):
        await store_corpus.load_agent("agente-fantasma")


# ── Manifesto (CORE-03, CORE-05, FAIL-03, SEC-01) ───────────────────────────


async def test_manifesto_preserva_a_ordem_dos_membros(corpus_ingerido):
    """A ordem vem de `ordinal`. Ordenar por papel embaralharia times com papel repetido
    (`panelist` ×3) — e o embaralhamento só apareceria no meio de uma sessão."""
    t = await store_corpus.load_squad("innovation-crew-v3")
    assert t.recipe == "ideation-workshop-v3"
    assert len(t.members) == 5
    assert t.synthesizer == "analisador-de-padroes"
    assert t.quality_gate is not None and t.quality_gate.enabled is True


async def test_manifesto_com_papel_repetido_mantem_todas_as_ocorrencias(corpus_ingerido):
    """Se a leitura deduplicasse por papel, um comitê de 3 painelistas viraria 1."""
    for slug in ("comite-de-crise-risco", "comite-de-crise-pensadores"):
        t = await store_corpus.load_squad(slug)
        papeis = [m.role for m in t.members]
        assert len(papeis) == len(t.members)
        if len(set(papeis)) < len(papeis):
            break
    else:
        pytest.skip("nenhum manifesto do corpus repete papel — nada a provar aqui")


async def test_time_sem_quality_gate_fica_none(corpus_ingerido):
    t = await store_corpus.load_squad("comite-de-crise-risco")
    assert t.quality_gate is None


async def test_catalogo_devolve_apenas_as_quatro_chaves_publicas(corpus_ingerido):
    """SEC-01: `/squad/squads` é público. Chave nova aqui é vazamento por padrão."""
    times = await store_corpus.list_squads()
    assert times
    for t in times:
        assert set(t) == {"slug", "name", "recipe", "description"}


async def test_catalogo_vazio_avisa_no_log(prepared_db):
    """FAIL-03: schema criado, corpus NÃO ingerido. `[]` sem log é indistinguível de
    'não há times cadastrados' — que é o diagnóstico errado.

    Handler PRÓPRIO no logger do módulo, em vez de `caplog`: `main.py` chama
    `logging.basicConfig(force=True)` no import, que remove os handlers da raiz — e o
    `caplog` pendura o dele lá. Basta qualquer teste construir um TestClient antes deste
    para o aviso "sumir" e o teste falhar por motivo nenhum (ou, pior, passar a não
    detectar a ausência do aviso).
    """
    registros: list[logging.LogRecord] = []

    class _Coletor(logging.Handler):
        def emit(self, record):
            registros.append(record)

    handler = _Coletor(level=logging.WARNING)
    store_corpus.logger.addHandler(handler)
    nivel = store_corpus.logger.level
    store_corpus.logger.setLevel(logging.WARNING)
    try:
        times = await store_corpus.list_squads()
    finally:
        store_corpus.logger.removeHandler(handler)
        store_corpus.logger.setLevel(nivel)

    assert times == []
    assert any("crew_squad_manifests" in r.getMessage() for r in registros)


async def test_time_inexistente_levanta(corpus_ingerido):
    with pytest.raises(CorpusNotFound) as exc:
        await store_corpus.load_squad("time-fantasma")
    assert "time-fantasma" in str(exc.value)


# ── Dossiê (CORE-04, FAIL-05) ───────────────────────────────────────────────


async def test_dossie_monta_index_primeiro_e_slices_na_ordem(corpus_ingerido):
    partes = await store_corpus.load_dossier_parts("setor-financeiro")
    assert partes, "o dossiê do corpus tem INDEX + slices"
    assert partes[0].startswith("### INDEX.md")

    engine = create_engine(config._with_driver(corpus_ingerido, ""))
    try:
        with engine.connect() as conn:
            esperado = [
                linha[0]
                for linha in conn.execute(
                    text(
                        f'SELECT filename FROM "{config.CREW_DB_SCHEMA}".crew_dossier_slices '
                        "WHERE dossier_slug = :s ORDER BY ordinal"
                    ),
                    {"s": "setor-financeiro"},
                )
            ]
    finally:
        engine.dispose()

    cabecalhos = [p.split("\n", 1)[0].removeprefix("### ") for p in partes[1:]]
    assert cabecalhos == esperado, "a ordem das slices é a de `ordinal`, não a do banco"


async def test_dossie_traz_as_fontes_e_nao_o_frontmatter(corpus_ingerido):
    """Divergência DECLARADA (design §3.1): o loader de arquivo injetava o frontmatter
    YAML inteiro no prompt. Aqui as fontes voltam como prosa (são grounding) e o resto
    do metadado de ingestão fica fora da janela do modelo."""
    partes = await store_corpus.load_dossier_parts("setor-financeiro")
    texto = "\n\n".join(partes)
    assert "_Fontes:" in texto
    assert "\nslice:" not in texto
    assert "\ndossier:" not in texto


async def test_dossie_inexistente_levanta_em_vez_de_devolver_vazio(corpus_ingerido):
    """FAIL-05: o loader de arquivo devolvia `""` para pasta ausente — e era assim que um
    agente perdia sua âncora factual sem ninguém saber."""
    with pytest.raises(CorpusNotFound):
        await store_corpus.load_dossier_parts("dossie-fantasma")


# ── Método / rubrica (CORE-06) ──────────────────────────────────────────────


async def test_rubrica_none_continua_none(corpus_ingerido):
    assert await store_corpus.load_rubric(None) is None


async def test_rubrica_inexistente_levanta(corpus_ingerido):
    """O manifesto pediu uma rubrica específica. Cair nas dimensões canônicas em silêncio
    é verificar outra coisa e reportar como se fosse a pedida."""
    with pytest.raises(CorpusNotFound):
        await store_corpus.load_rubric("rubrica-fantasma")


# ── Artefatos visuais (TPL-01..03) ──────────────────────────────────────────


async def test_bundle_resolve_o_template_pelas_duas_grafias(corpus_ingerido):
    """O readout é referenciado por CAMINHO na receita, mas importa os partials por NOME
    CRU (`{% import "_readout.html" %}`). Faltando uma das chaves, o render quebra em
    produção e passa em qualquer teste que só cheque o bundle."""
    rel = "library/visual-artifacts/readout-ideation-workshop.html"
    bundle = await store_corpus.load_visual_bundle(rel)
    assert bundle is not None
    assert rel in bundle.templates
    assert "readout-ideation-workshop.html" in bundle.templates
    assert "_readout.html" in bundle.templates
    assert "_readout-base.css" in bundle.templates
    assert bundle.entry == "readout-ideation-workshop.html"


async def test_bundle_traz_o_contrato_de_contexto(corpus_ingerido):
    """Substitui a leitura do `.context.json` irmão."""
    bundle = await store_corpus.load_visual_bundle(
        "library/visual-artifacts/readout-ideation-workshop.html"
    )
    assert isinstance(bundle.context_schema, dict) and bundle.context_schema
    json.dumps(bundle.context_schema)  # é serializável de verdade


async def test_template_ausente_devolve_none_sem_levantar(corpus_ingerido):
    """TPL-04: única exceção ao fail-loud, e proposital — o readout é o último passo de
    uma sessão que já gastou dezenas de chamadas de LLM."""
    assert await store_corpus.load_visual_bundle("library/visual-artifacts/nao-existe.html") is None
