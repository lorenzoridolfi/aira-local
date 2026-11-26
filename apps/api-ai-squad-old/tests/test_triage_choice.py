"""Prompt do Dispatcher (verbatim do legacy) + schema estruturado da triagem v2.

Paridade de texto é o contrato central deste módulo: se o prompt divergir do
`api-ai-squad-legacy` (`src/domain/dispatch/triage.py::build_triage_prompt`), a triagem
v2 deixa de replicar o PROCESSO — que é o próprio motivo desta spec.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

import triage_choice
from triage_catalog import TriageTeam

# Cópia literal de apps/api-ai-squad-legacy/src/domain/dispatch/triage.py
_LEGACY_PROMPT_TEMPLATE = (
    "Você é o Dispatcher: compare o pedido do usuário contra o catálogo de "
    "times e aponte QUAIS times poderiam atender esse pedido. Pode ser mais "
    "de um — nunca escolha um vencedor sozinho quando mais de um se encaixa, "
    "o usuário decide em caso de ambiguidade. Se nenhum time do catálogo "
    "servir, devolva uma lista vazia.\n\n"
    "Catálogo de times:\n{catalog_text}\n\n"
    "Pedido do usuário:\n{intake}"
)

_CATALOGO = [
    TriageTeam(
        squad_id="squad-innovation-v3",
        engine_slug="innovation-crew-v3",
        name="Sprint de conceito",
        mission="Gera e testa conceitos novos",
        recipe="innovation-v3",
    ),
    TriageTeam(
        squad_id="squad-crisis-risk",
        engine_slug="comite-de-crise-risco",
        name="Cenários de risco",
        mission="Antecipa cenários de risco",
        recipe="comite-de-crise-risco",
    ),
]


def test_prompt_e_identico_ao_legacy():
    catalog_text = "\n".join(
        f"- {t.engine_slug}: {t.mission} (receita: {t.recipe})" for t in _CATALOGO
    )
    esperado = _LEGACY_PROMPT_TEMPLATE.format(catalog_text=catalog_text, intake="reduzir churn")
    assert triage_choice.build_triage_prompt("reduzir churn", _CATALOGO) == esperado


def test_linha_do_catalogo_tem_o_formato_slug_missao_receita():
    prompt = triage_choice.build_triage_prompt("x", _CATALOGO)
    assert "- innovation-crew-v3: Gera e testa conceitos novos (receita: innovation-v3)" in prompt
    assert "- comite-de-crise-risco: Antecipa cenários de risco (receita: comite-de-crise-risco)" in prompt


def test_catalogo_vazio_produz_secao_vazia_sem_quebrar():
    # `catalog_text` vira "" e a f-string literal (verbatim do legacy) soma 3 quebras de
    # linha entre "Catálogo de times:" e "Pedido do usuário:" — não 2.
    prompt = triage_choice.build_triage_prompt("x", [])
    assert "Catálogo de times:\n\n\nPedido do usuário:\nx" in prompt


def test_guardrail_em_prosa_esta_no_texto():
    prompt = triage_choice.build_triage_prompt("x", _CATALOGO)
    assert "nunca escolha um vencedor sozinho quando mais de um se encaixa" in prompt
    assert "devolva uma lista vazia" in prompt


# ── Schema estruturado ───────────────────────────────────────────────────────


def test_schema_aceita_candidates_ausente_como_lista_vazia():
    matches = triage_choice.TriageMatchesModel.model_validate({})
    assert matches.candidates == []


def test_schema_valida_candidatos():
    matches = triage_choice.TriageMatchesModel.model_validate(
        {"candidates": [{"team": "innovation-crew-v3", "reason": "cabe uma rodada de conceitos"}]}
    )
    assert matches.candidates[0].team == "innovation-crew-v3"
    assert matches.candidates[0].reason == "cabe uma rodada de conceitos"


def test_schema_nao_aceita_candidato_sem_team():
    with pytest.raises(ValidationError):
        triage_choice.TriageMatchesModel.model_validate({"candidates": [{"reason": "sem id"}]})


# ── validar: filtra alucinação e deduplica ───────────────────────────────────


def _matches(*pares: tuple[str, str]) -> triage_choice.TriageMatchesModel:
    return triage_choice.TriageMatchesModel.model_validate(
        {"candidates": [{"team": t, "reason": r} for t, r in pares]}
    )


def test_validar_descarta_id_fora_do_catalogo(caplog):
    m = _matches(("time-inventado", "alucinado"), ("innovation-crew-v3", "válido"))
    with caplog.at_level("WARNING"):
        out = triage_choice.validar(m, _CATALOGO)
    assert [t.engine_slug for t, _ in out] == ["innovation-crew-v3"]
    assert any("time-inventado" in r.message for r in caplog.records)


def test_validar_deduplica_preservando_primeira_ocorrencia():
    m = _matches(
        ("innovation-crew-v3", "primeira"),
        ("innovation-crew-v3", "segunda"),
        ("comite-de-crise-risco", "outra"),
    )
    out = triage_choice.validar(m, _CATALOGO)
    assert [t.engine_slug for t, _ in out] == ["innovation-crew-v3", "comite-de-crise-risco"]
    assert out[0][1] == "primeira"


def test_validar_preserva_reason_vazio():
    m = _matches(("innovation-crew-v3", ""))
    out = triage_choice.validar(m, _CATALOGO)
    assert len(out) == 1
    assert out[0][1] == ""


def test_validar_lista_vazia_devolve_lista_vazia():
    assert triage_choice.validar(_matches(), _CATALOGO) == []


# ── resolve: o guardrail dos três casos ──────────────────────────────────────


def test_um_candidato_valido_vira_selected():
    validated = [(_CATALOGO[0], "cabe uma rodada de conceitos")]
    out = triage_choice.resolve(validated, _CATALOGO)
    assert out == {
        "selected": {
            "squadId": "squad-innovation-v3",
            "engineSlug": "innovation-crew-v3",
            "name": "Sprint de conceito",
        }
    }
    assert "options" not in out


def test_dois_candidatos_viram_options_sem_selected():
    validated = [
        (_CATALOGO[0], "razão 1"),
        (_CATALOGO[1], "razão 2"),
    ]
    out = triage_choice.resolve(validated, _CATALOGO)
    assert "selected" not in out
    assert out["prompt"] == (
        "O desafio proposto combina com mais de um time. "
        "Escolha um time para trabalhar nele."
    )
    assert out["options"] == [
        {"squadId": "squad-innovation-v3", "engineSlug": "innovation-crew-v3",
         "name": "Sprint de conceito", "reason": "razão 1"},
        {"squadId": "squad-crisis-risk", "engineSlug": "comite-de-crise-risco",
         "name": "Cenários de risco", "reason": "razão 2"},
    ]


def test_zero_candidatos_vira_catalogo_inteiro_na_ordem_da_lista():
    out = triage_choice.resolve([], _CATALOGO)
    assert "selected" not in out
    assert out["prompt"] == (
        "Nenhum time parece combinar com o desafio automaticamente. "
        "Escolha um time da lista ou solicite a criação"
    )
    assert out["options"] == [
        {"squadId": "squad-innovation-v3", "engineSlug": "innovation-crew-v3",
         "name": "Sprint de conceito", "reason": "Gera e testa conceitos novos"},
        {"squadId": "squad-crisis-risk", "engineSlug": "comite-de-crise-risco",
         "name": "Cenários de risco", "reason": "Antecipa cenários de risco"},
    ]


def test_reason_vazio_nao_descarta_o_candidato_no_caso_ambiguo():
    validated = [(_CATALOGO[0], ""), (_CATALOGO[1], "razão")]
    out = triage_choice.resolve(validated, _CATALOGO)
    assert out["options"][0]["reason"] == ""


def test_somente_alucinados_cai_no_caso_zero_catalogo_inteiro():
    """`validar` já descartou tudo — `resolve` recebe lista vazia e devolve o
    catálogo inteiro, nunca um erro."""
    m = _matches(("time-inventado-1", "a"), ("time-inventado-2", "b"))
    validated = triage_choice.validar(m, _CATALOGO)
    out = triage_choice.resolve(validated, _CATALOGO)
    assert len(out["options"]) == len(_CATALOGO)
