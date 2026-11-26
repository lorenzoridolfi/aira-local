"""Os schemas de `GET /squad/v3/participants`, sem banco nem rota.

O que se afirma: o discriminador `kind` põe cada item no tipo certo e recusa o desconhecido,
e o JSON de cada tipo tem EXATAMENTE as chaves da spec (SSP-02, SSP-03) — nem uma a mais,
que é por onde um campo novo vazaria sem ninguém decidir.
"""

import pytest
from pydantic import TypeAdapter, ValidationError

from v3.schemas import (
    Participante,
    ParticipanteAgente,
    ParticipantePersona,
    RespostaDosParticipantes,
)

AGENTE = {
    "kind": "agent",
    "ref": "agent:12",
    "slug": "analista",
    "name": "Analista",
    "description": "lê números",
    "avatar_url": "https://x/a.png",
    "group": {"id": None, "label": "Pesquisa"},
    "tags": ["curioso"],
    "archetype": "expert",
    "tenant_id": None,
}

PERSONA = {
    "kind": "persona",
    "ref": "persona:3f2a",
    "id": "3f2a",
    "name": "Maria",
    "description": None,
    "avatar_url": None,
    "group": {"id": "g-1", "label": "Varejo", "description": "um grupo"},
    "tags": ["35 anos", "Professora"],
    "demographics": {"idade": 35, "genero": "F", "profissao": "Professora", "cidade": None},
    "tenant_id": "t-1",
}

CHAVES_COMUNS = {"kind", "ref", "name", "description", "avatar_url", "group", "tags", "tenant_id"}

_participante = TypeAdapter(Participante)


def test_o_discriminador_escolhe_o_tipo():
    assert isinstance(_participante.validate_python(AGENTE), ParticipanteAgente)
    assert isinstance(_participante.validate_python(PERSONA), ParticipantePersona)


@pytest.mark.parametrize("kind", ["expert", "stakeholder", "", None])
def test_kind_desconhecido_e_recusado(kind):
    with pytest.raises(ValidationError):
        _participante.validate_python({**AGENTE, "kind": kind})


def test_agente_serializa_exatamente_as_chaves_da_spec():
    dump = _participante.validate_python(AGENTE).model_dump()
    assert set(dump) == CHAVES_COMUNS | {"slug", "archetype"}
    assert set(dump["group"]) == {"id", "label", "description"}


def test_persona_serializa_exatamente_as_chaves_da_spec():
    dump = _participante.validate_python(PERSONA).model_dump()
    assert set(dump) == CHAVES_COMUNS | {"id", "demographics"}
    assert set(dump["demographics"]) == {"idade", "genero", "profissao", "cidade"}


def test_campo_estranho_na_entrada_nao_sai_na_resposta():
    """Segunda linha de defesa. A primeira é a view, que não tem estas colunas."""
    sujo = {**AGENTE, "model": "gpt-secreto", "persona": "prompt"}
    dump = _participante.validate_python(sujo).model_dump()
    assert "model" not in dump and "persona" not in dump


def test_campos_do_outro_tipo_sao_obrigatorios():
    sem_slug = {k: v for k, v in AGENTE.items() if k != "slug"}
    with pytest.raises(ValidationError):
        _participante.validate_python(sem_slug)
    sem_demografia = {k: v for k, v in PERSONA.items() if k != "demographics"}
    with pytest.raises(ValidationError):
        _participante.validate_python(sem_demografia)


def test_idade_nao_numerica_e_recusada():
    """O Python de `participantes.listar` converte antes; o schema não adivinha."""
    with pytest.raises(ValidationError):
        _participante.validate_python(
            {**PERSONA, "demographics": {**PERSONA["demographics"], "idade": "35 anos"}}
        )


def test_resposta_mistura_os_dois_tipos_na_ordem_recebida():
    r = RespostaDosParticipantes.model_validate({"items": [AGENTE, PERSONA]})
    assert [i.kind for i in r.items] == ["agent", "persona"]
    assert r.model_dump(mode="json")["items"][1]["demographics"]["idade"] == 35


def test_lista_vazia_e_valida():
    assert RespostaDosParticipantes.model_validate({"items": []}).items == []
