"""Inferência da cidade a partir dos lugares gerados pelo LLM.

Quando o perfil não traz cidade, o prompt manda o LLM escolher UMA e usá-la em
todos os lugares; `_inferir_cidade` recupera qual foi, para gravar na persona.

Esta lógica não é alcançada pelos goldens de `enriquecer_persona` — lá o LLM é um
dublê que devolve `{}`, então `ancoras_contexto` vem vazio e o caminho nunca roda.
Sem estes testes, a extração do bloco (que estava aninhado três níveis dentro de
`enriquecer_persona`) teria ficado sem prova nenhuma.
"""

import pytest

from personas_sinteticas_quali.application.geracao.camada_psicografica import (
    _cidade_do_lugar,
    _inferir_cidade,
)


def _ancoras(*lugares):
    return {"lugares_frequentes": [dict(l) for l in lugares]}


# --- precedência: nome explícito vence pista ---------------------------------

def test_nome_explicito_vence_pista_de_bairro():
    """'boa vista' é bairro de Curitiba E do Recife.

    Com o Recife nomeado no contexto, a resposta tem de ser Recife — se a busca por
    pista viesse primeiro, o desempate seria a ordem do dicionário, que lista
    Curitiba antes.
    """
    ancoras = _ancoras({"nome": "Feira da Boa Vista", "contexto": "no centro do Recife"})
    assert _inferir_cidade(ancoras) == "Recife"


def test_pista_de_bairro_sem_nome_da_cidade():
    ancoras = _ancoras({"nome": "Parque Barigui", "contexto": "corrida matinal"})
    assert _inferir_cidade(ancoras) == "Curitiba"


def test_nome_da_cidade_no_campo_nome():
    ancoras = _ancoras({"nome": "Shopping Campinas", "contexto": ""})
    assert _inferir_cidade(ancoras) == "Campinas"


# --- primeira identificada vence ---------------------------------------------

def test_devolve_a_primeira_cidade_identificada():
    """O prompt proíbe misturar cidades; qualquer lugar serve de amostra."""
    ancoras = _ancoras(
        {"nome": "Praia de Ipanema", "contexto": ""},
        {"nome": "Parque Ibirapuera", "contexto": ""},
    )
    assert _inferir_cidade(ancoras) == "Rio de Janeiro"


def test_lugar_sem_pista_e_pulado_e_o_seguinte_decide():
    ancoras = _ancoras(
        {"nome": "Padaria do seu Zé", "contexto": "esquina de casa"},
        {"nome": "Savassi", "contexto": "happy hour"},
    )
    assert _inferir_cidade(ancoras) == "Belo Horizonte"


# --- entradas degeneradas ----------------------------------------------------

@pytest.mark.parametrize(
    "ancoras",
    [
        {},
        None,
        "não é dict",
        {"lugares_frequentes": None},
        {"lugares_frequentes": []},
        {"lugares_frequentes": ["item que não é dict"]},
        _ancoras({"nome": "Lugar genérico", "contexto": "sem pista alguma"}),
        _ancoras({}),
    ],
)
def test_sem_cidade_identificavel_devolve_none(ancoras):
    assert _inferir_cidade(ancoras) is None


# --- _cidade_do_lugar isolada -------------------------------------------------

@pytest.mark.parametrize(
    "texto,esperado",
    [
        ("bar na vila madalena", "São Paulo"),
        ("caminhada na redenção", "Porto Alegre"),
        ("almoço na asa sul", "Brasília"),
        ("praia de jurerê", "Florianópolis"),
        ("nada aqui", None),
        ("", None),
    ],
)
def test_cidade_do_lugar(texto, esperado):
    assert _cidade_do_lugar(texto) == esperado
