"""Unit de `application.roteiro` + DTOs de roteiro."""

import pytest
from pydantic import ValidationError

from personas_sinteticas_quali.adapters.http.schemas import (
    BlocoRoteiroInput,
    RoteiroEstruturadoInput,
)
from personas_sinteticas_quali.application.roteiro import (
    montar_prompt_persona,
    parece_roteiro_estruturado,
    parse_roteiro,
    perguntas_de_roteiro_estruturado,
)


# --- parse_roteiro (texto livre) --------------------------------------------

def test_parse_roteiro_detecta_blocos_e_perguntas():
    texto = """# Bloco A
    Qual sua opinião sobre X?
    1) Você usa Y?
    BLOCO: Bloco B
    O que acha de Z?
    linha sem pergunta
    """
    perguntas = parse_roteiro(texto)
    blocos = {p["bloco"] for p in perguntas}
    assert "Bloco A" in blocos and "Bloco B" in blocos
    textos = [p["pergunta"] for p in perguntas]
    assert "Você usa Y?" in textos  # numeração removida
    assert "linha sem pergunta" not in textos


# --- roteiro estruturado -----------------------------------------------------

def test_parece_roteiro_estruturado():
    assert parece_roteiro_estruturado({"blocos": []}) is True
    assert parece_roteiro_estruturado({"blocos": "x"}) is False
    assert parece_roteiro_estruturado([{"blocos": []}]) is False
    assert parece_roteiro_estruturado(None) is False


def test_perguntas_de_roteiro_estruturado_preserva_ordem():
    roteiro = RoteiroEstruturadoInput(
        blocos=[
            BlocoRoteiroInput(titulo_bloco="B1", perguntas=["q1", "q2"]),
            BlocoRoteiroInput(titulo_bloco="B2", perguntas=["q3"]),
        ]
    )
    out = perguntas_de_roteiro_estruturado(roteiro)
    assert out == [
        {"bloco": "B1", "pergunta": "q1"},
        {"bloco": "B1", "pergunta": "q2"},
        {"bloco": "B2", "pergunta": "q3"},
    ]


# --- DTO validators ----------------------------------------------------------

def test_bloco_descarta_perguntas_em_branco():
    b = BlocoRoteiroInput(titulo_bloco="B", perguntas=["  q1 ", "", "   "])
    assert b.perguntas == ["q1"]


def test_bloco_sem_perguntas_validas_falha():
    with pytest.raises(ValidationError):
        BlocoRoteiroInput(titulo_bloco="B", perguntas=["", "  "])


def test_roteiro_blocos_vazio_falha():
    with pytest.raises(ValidationError):
        RoteiroEstruturadoInput(blocos=[])


# --- montar_prompt_persona ---------------------------------------------------

def test_montar_prompt_usa_prompt_simulacao_calibrado():
    prompt = "X" * 150  # > 100 chars
    dados = {"prompt_simulacao": prompt}
    perguntas = [{"bloco": "B1", "pergunta": "Como vai?"}]
    out = montar_prompt_persona(dados, perguntas)
    assert out.startswith(prompt)
    assert "[B1] Como vai?" in out
    assert "INSTRUÇÕES DE RESPOSTA" in out


def test_montar_prompt_fallback_perfil_completo():
    dados = {"demografia": {"genero": "F", "idade": 30}}
    perguntas = [{"bloco": "B1", "pergunta": "Como vai?"}]
    out = montar_prompt_persona(dados, perguntas)
    assert "DADOS DEMOGRÁFICOS" in out
    assert "[B1] Como vai?" in out
