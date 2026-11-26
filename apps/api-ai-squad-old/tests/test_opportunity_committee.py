"""Comitê de Oportunidades — manifesto V1.7 e extração do entregável.

Os casos que pinavam o skill vivo (`docs/_Testes_V1.7_Times_Agentes_Claude_Code`)
foram removidos: aquele corpus era externo ao repo e deixou de existir, então as
falhas eram de ambiente, não regressão. O que sobra roda contra o corpus
vendorizado (`crew_data`), que é o default do `conftest`."""

import pytest

# O corpus destes casos é o de ARQUIVO — era o que a fixture `corpus_do_disco`
# injetava no `engine.loader` por monkeypatch. Com o loader por entidade removido
# (o motor recebe um RunBundle pronto), a origem passa a ser explícita no import.
import corpus_files as loader
from corpus_contract import CorpusNotFound
from engine.deliverable import (
    _NUMERIC_KEYS,
    _SECTION_SOURCES,
    _coerce,
    _hint_for,
)


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO para este módulo: ele testa o MOTOR, não a origem do corpus.
    O caminho real (tabelas `crew_*`) é coberto por `test_pg_store_corpus.py`."""


# ── manifesto (A5) ───────────────────────────────────────────────────────────


def test_manifest_v17_mirrors_team_md():
    squad = loader.load_squad("opportunity-committee")
    roles = {m.role for m in squad.members}
    assert roles == {
        "sector-specialist", "researcher", "market-analyst",
        "partnership-specialist", "validator", "synthesizer",
    }
    assert squad.quality_gate is not None and squad.quality_gate.enabled
    assert squad.quality_gate.rubric == "readout-workshop"
    assert squad.context  # contexto do domínio condensado do team.md
    # 3 desde a troca da pasta (T3) — o porquê do 6→3 está em
    # `test_corpus_parse_engine.py::test_parse_manifest_le_campos_e_membros`.
    assert len(squad.posture) == 3
    assert any("não recebe nota de nenhuma lente" in p for p in squad.posture)
    sector = next(m for m in squad.members if m.role == "sector-specialist")
    assert sector.dossier == "setor-financeiro"


# ── grounding: dossiê ausente é fail-loud (B4) ───────────────────────────────


def test_load_dossier_missing_is_fail_loud():
    """Era `assert loader.load_dossier(...) == ""` — fail-soft.

    A spec `crew-corpus-fonte-configuravel` (decisão D-2) inverteu isso nas DUAS origens:
    devolver "" para dossiê ausente fazia o agente entrar na fase sem a âncora factual,
    sem erro e sem log. O sintoma aparecia como resposta genérica no entregável, a dez
    passos da causa. Agora levanta, nomeando a entidade e o slug.
    """
    with pytest.raises(CorpusNotFound) as exc:
        loader.load_dossier_parts("dossie-que-nao-existe")
    assert exc.value.entidade == "dossiê"


# ── extração: hints e fontes focadas do comitê (A1) ──────────────────────────


def test_committee_sections_have_hints_and_sources():
    for key in ("brief", "conceitos", "riscos", "recomendacao"):
        assert _hint_for(key, {}), f"seção '{key}' sem hint de extração"
        assert key in _SECTION_SOURCES, f"seção '{key}' sem fases-fonte focadas"


def test_bastidores_hint_is_schema_aware():
    """O bastidores do comitê (leitura_setorial…) NÃO pode receber o hint da
    ideação (ideias_por_participante…), que instrui campos inexistentes."""
    comite = _hint_for("bastidores", {"leitura_setorial": "", "voz_cliente": ""})
    ideacao = _hint_for("bastidores", {"ideias_por_participante": []})
    assert "leitura_setorial" in comite
    assert "ideias_por_participante" not in comite
    assert "ideias_por_participante" in ideacao


def test_rank_coerced_to_number():
    """`rank` como string ("1") vira número: o Jinja compara `c.rank == 1` no
    destaque do vencedor e o front usa num() — string quebrava o destaque."""
    assert "rank" in _NUMERIC_KEYS
    example = {"conceitos": [{"nome": "x", "rank": 1, "score": 42}]}
    out = _coerce(example, {"conceitos": [{"nome": "A", "rank": "1", "score": "42"}]})
    assert out["conceitos"][0]["rank"] == 1
    assert out["conceitos"][0]["score"] == 42
