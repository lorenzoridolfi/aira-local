"""Parity port of the legacy ``tests/test_v2_deliverable_coercao.py`` (W2, DLV-05).

Coercion and JSON extraction: what turns the raw model answer into the dict the template
consumes. Same cases as the legacy, imports adapted.
"""

from typing import Any

import pytest

from app.modules.orchestration.domain.deliverable.coercao import coerce, coerce_num
from app.modules.orchestration.domain.deliverable.comum import MISSING
from app.modules.orchestration.domain.deliverable.json_tolerante import extract_json

# ── coerce_num: tolerant number ──────────────────────────────────────────────


def test_coerce_num_aceita_as_formas_que_o_modelo_devolve() -> None:
    assert coerce_num(80) == 80
    assert coerce_num("80") == 80
    assert coerce_num("80%") == 80
    assert coerce_num("4,5") == 4.5
    assert coerce_num("nota 3 de 5") == 3  # the FIRST number


def test_coerce_num_recusa_o_que_nao_e_numero() -> None:
    assert coerce_num(MISSING) is None
    assert coerce_num("não disponível") is None
    assert coerce_num(None) is None
    assert coerce_num("") is None
    assert coerce_num("sem número aqui") is None


def test_coerce_num_nunca_aceita_bool() -> None:
    assert coerce_num(True) is None
    assert coerce_num(False) is None


# ── extract_json: the raw answer becomes a dict ──────────────────────────────


def test_extract_json_le_json_puro() -> None:
    assert extract_json('{"a": 1}') == {"a": 1}


def test_extract_json_le_json_em_fence() -> None:
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('```\n{"a": 1}\n```') == {"a": 1}


def test_extract_json_le_json_cercado_de_prosa() -> None:
    assert extract_json('Segue o resultado:\n{"a": 1}\nEspero ter ajudado.') == {"a": 1}


def test_extract_json_le_json_SEGUIDO_de_prosa() -> None:  # noqa: N802 (legacy name)
    """The ``except ValueError`` branch of the structured path (JSONDecodeError derives from it)."""
    assert extract_json('{"a": 1}\nEspero ter ajudado.') == {"a": 1}


def test_extract_json_LEVANTA_no_lixo_e_quem_chama_e_que_degrada() -> None:  # noqa: N802 (legacy name)
    for lixo in ("desculpe, não consegui", ""):
        with pytest.raises(ValueError, match="sem JSON"):
            extract_json(lixo)
    with pytest.raises(ValueError, match="não balanceado"):
        extract_json("{quebrado")


# ── coerce: the example is the contract ──────────────────────────────────────


def test_coerce_converte_numero_como_string_nos_campos_numericos() -> None:
    example = {
        "ranking": [{"ideia": "x", "score": 1, "vencedora": True, "impacto": 1, "viabilidade": 1}],
        "criterios": [{"nome": "x", "peso": 1}],
    }
    value = {
        "ranking": [
            {"ideia": "A", "score": "42", "vencedora": True, "impacto": "80%", "viabilidade": "65"}
        ],
        "criterios": [{"nome": "Custo", "peso": "3"}],
    }
    out = coerce(example, value)
    r = out["ranking"][0]
    assert (r["score"], r["impacto"], r["viabilidade"]) == (42, 80, 65)
    assert r["vencedora"] is True
    assert out["criterios"][0]["peso"] == 3


def test_coerce_embrulha_item_unico_em_lista() -> None:
    example = {"itens": [{"nome": "x", "ideias": ["y"]}]}
    out = coerce(example, {"itens": {"nome": "Ana", "ideias": ["z"]}})
    assert isinstance(out["itens"], list)
    assert out["itens"][0]["nome"] == "Ana"


def test_coerce_descarta_item_totalmente_vazio() -> None:
    example = {"itens": [{"nome": "x", "texto": "y"}]}
    out = coerce(example, {"itens": [{"nome": "Ana", "texto": "ok"}, {"nome": None, "texto": ""}]})
    assert len(out["itens"]) == 1
    assert out["itens"][0]["nome"] == "Ana"


def test_coerce_deixa_faltante_como_None_e_nao_confabula() -> None:  # noqa: N802 (legacy name)
    example = {"titulo": "x", "resumo": "y"}
    out = coerce(example, {"titulo": "Real"})
    assert out["titulo"] == "Real"
    assert out["resumo"] is None
    assert MISSING == "não disponível"


def test_coerce_preserva_posicao_de_celula_nula() -> None:
    example = {"matriz": [{"ideia": "x", "celulas": [5, 4], "total": 1}]}
    out = coerce(example, {"matriz": [{"ideia": "A", "celulas": ["5", None, "4"], "total": "42"}]})
    assert len(out["matriz"][0]["celulas"]) == 3
    assert out["matriz"][0]["total"] == 42


def test_coerce_aceita_valor_vazio_sem_quebrar() -> None:
    example = {"a": "x", "b": [{"c": "y"}]}
    assert coerce(example, {}) is not None
    assert coerce(example, None) is not None


@pytest.mark.parametrize("bruto", ["texto", 42, 4.5, True, None, [], {}])
def test_coerce_nunca_levanta_seja_qual_for_o_tipo(bruto: Any) -> None:
    coerce({"campo": "exemplo"}, bruto)
    coerce({"lista": ["exemplo"]}, bruto)
    coerce("exemplo", bruto)
