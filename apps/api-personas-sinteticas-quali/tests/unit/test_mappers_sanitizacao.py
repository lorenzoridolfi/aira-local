"""Unit do saneamento de byte NUL na borda de persistência (T3, RF-02).

Defesa em profundidade do incidente de 19/08/2026: mesmo que algo escape do adapter
LLM (T2), as colunas de TEXTO PURO não podem receber `\x00` — o Postgres recusa
(`asyncpg.exceptions.CharacterNotInRepertoireError`) e o INSERT inteiro morre.

Cobre também texto que NÃO veio do LLM: `label`/`objetivo` colados pelo usuário.
"""

import json

import pytest

from personas_sinteticas_quali.adapters.persistence.mappers import (
    _dumps,
    entrevista_to_orm,
    grupo_to_orm,
    persona_to_orm,
)
from personas_sinteticas_quali.domain.entities import Entrevista, GrupoPersona, Persona

NUL = "\x00"


# --- persona: a linha exata do incidente -------------------------------------

def test_persona_to_orm_saneia_as_tres_colunas_de_texto_puro():
    p = Persona(
        id="1",
        nome=f"Maria{NUL}na Alves",
        grupo=f"Batalha{NUL}dores",
        prompt_simulacao=f"Voce e Mariana.{NUL} Responda.",
        dados={"x": 1},
    )
    orm = persona_to_orm(p)
    assert orm.nome == "Mariana Alves"
    assert orm.grupo == "Batalhadores"
    assert orm.prompt_simulacao == "Voce e Mariana. Responda."


def test_persona_to_orm_saneia_prompt_derivado_de_dados():
    """prompt_simulacao pode vir de dados[...] — o caminho do incidente."""
    p = Persona(id="1", dados={"prompt_simulacao": f"texto{NUL}sujo"})
    assert persona_to_orm(p).prompt_simulacao == "textosujo"


def test_persona_to_orm_preserva_texto_legitimo_byte_a_byte():
    nome = "Ana Paula Lima 😀 — ação/ç"
    orm = persona_to_orm(Persona(id="1", nome=nome, grupo=nome))
    assert orm.nome.encode("utf-8") == nome.encode("utf-8")
    assert orm.grupo.encode("utf-8") == nome.encode("utf-8")


def test_persona_to_orm_aceita_none_nas_colunas_opcionais():
    orm = persona_to_orm(Persona(id="1"))
    assert orm.nome is None and orm.grupo is None and orm.prompt_simulacao is None


# --- dados: NÃO é o vetor, e a coluna não pode mudar de forma ----------------

def test_dumps_reescapa_o_nul_e_por_isso_dispensa_saneamento():
    """`dados` nunca carregou o byte: json.dumps re-escapa. Não mexer em _dumps."""
    serializado = _dumps({"prompt_simulacao": f"a{NUL}b"})
    assert NUL not in serializado
    assert json.loads(serializado)["prompt_simulacao"] == f"a{NUL}b"


def test_persona_to_orm_nao_altera_a_coluna_dados():
    """Regressão: sanear `dados` mudaria o conteúdo de linhas já gravadas."""
    dados = {"prompt_simulacao": f"a{NUL}b", "n": 1}
    assert json.loads(persona_to_orm(Persona(id="1", dados=dados)).dados) == dados


# --- grupo e entrevista ------------------------------------------------------

def test_grupo_to_orm_saneia_label_e_description():
    g = GrupoPersona(
        id="1",
        label=f"Os batalha{NUL}dores",
        description=f"desc{NUL}ricao",
        tipo="quali",
        user_id="u",
        criado_em="2026-08-19T20:00:00",
    )
    orm = grupo_to_orm(g)
    assert orm.label == "Os batalhadores"
    assert orm.description == "descricao"


def test_entrevista_to_orm_saneia_nome_objetivo_e_path():
    e = Entrevista(
        id="1",
        nome=f"Pesqui{NUL}sa",
        objetivo=f"obje{NUL}tivo",
        arquivo_path=f"/tmp/a{NUL}.json",
    )
    orm = entrevista_to_orm(e)
    assert orm.nome == "Pesquisa"
    assert orm.objetivo == "objetivo"
    assert orm.arquivo_path == "/tmp/a.json"


@pytest.mark.parametrize(
    "coluna", ["nome", "grupo", "prompt_simulacao"]
)
def test_nenhuma_coluna_de_texto_puro_da_persona_escapa(coluna):
    """Trava a lista: se alguém adicionar coluna text pura, este teste não a cobre —
    mas garante que nenhuma das três atuais volte a passar o byte."""
    orm = persona_to_orm(Persona(id="1", **{coluna: f"x{NUL}y"}))
    assert NUL not in getattr(orm, coluna)
