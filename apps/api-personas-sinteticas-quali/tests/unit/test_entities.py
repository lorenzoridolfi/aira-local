"""Unit de `domain.entities` e `domain.errors` — entidades, regras e pureza."""

import pathlib

import pytest

from personas_sinteticas_quali.domain import (
    GrupoPersona,
    Persona,
    PreviewPersona,
    validar_quantidade,
)
from personas_sinteticas_quali.domain.errors import (
    DomainError,
    PersonaEmEntrevistaAtiva,
    QuantidadeInvalida,
)


def test_persona_resumo_and_detalhe_delegate():
    dados = {"demografia": {"genero": "F", "idade": 30}}
    p = Persona(id="p1", nome="Ana", criado_em="c", dados=dados, grupo="g1")
    assert p.resumo()["id"] == "p1"
    assert p.resumo()["genero"] == "F"
    assert p.detalhe()["clusterId"] == "g1"
    assert p.detalhe()["personalidade"]["ocean"]["openness"] == 0.5


def test_persona_defaults():
    p = Persona(id="p1")
    assert p.dados == {}
    assert p.resumo()["nome"] is None


def test_grupo_and_preview_construct():
    g = GrupoPersona(id="g1", label="Grupo", tipo="b2c", user_id="u", criado_em="c")
    assert g.tipo == "b2c"
    assert g.tags is None
    pv = PreviewPersona(id="pv1", perfil={"nome": "X"}, user_id="u")
    assert pv.perfil["nome"] == "X"


@pytest.mark.parametrize("q", [1, 10, 20])
def test_validar_quantidade_ok(q):
    assert validar_quantidade(q) == q


@pytest.mark.parametrize("q", [0, -1, 21, 100])
def test_validar_quantidade_out_of_range(q):
    with pytest.raises(QuantidadeInvalida):
        validar_quantidade(q)


def test_validar_quantidade_non_int():
    with pytest.raises(QuantidadeInvalida):
        validar_quantidade("5")  # type: ignore[arg-type]


def test_persona_em_entrevista_ativa_carries_blocked():
    err = PersonaEmEntrevistaAtiva(["p1", "p2"])
    assert err.personas_bloqueadas == ["p1", "p2"]
    assert isinstance(err, DomainError)


def test_persona_em_entrevista_ativa_default_empty():
    assert PersonaEmEntrevistaAtiva().personas_bloqueadas == []


def test_entrevista_entities_construct_with_defaults():
    from personas_sinteticas_quali.domain import (
        STATUS_PROCESSANDO,
        Entrevista,
        EntrevistaPersonaStatus,
        RespostaEntrevista,
        SinteseEntrevista,
        SinteseGeral,
        SintesePergunta,
    )

    e = Entrevista(id="e1", status=STATUS_PROCESSANDO)
    assert e.total_personas == 0 and e.processadas == 0 and e.roteiro is None
    assert RespostaEntrevista(id="r1").bloco is None
    assert SinteseEntrevista(id="s1").citacoes is None
    assert SintesePergunta(id="sp1").pergunta is None
    assert SinteseGeral(id="sg1").payload is None
    assert EntrevistaPersonaStatus(id="st1").erro is None
    assert STATUS_PROCESSANDO == "processando"


def test_domain_layer_is_framework_free():
    """domain/ não pode importar framework/ORM/HTTP/LLM."""
    # __file__ = apps/api-personas-sinteticas-quali/tests/unit/test_entities.py
    # parents[2] = apps/api-personas-sinteticas-quali (raiz do app)
    app_root = pathlib.Path(__file__).resolve().parents[2]
    domain_dir = app_root / "src" / "personas_sinteticas_quali" / "domain"
    forbidden = ("import fastapi", "import sqlalchemy", "from sqlalchemy", "import openai",
                 "from fastapi", "import redis", "import boto3")
    for py in domain_dir.glob("*.py"):
        text = py.read_text(encoding="utf-8")
        for token in forbidden:
            assert token not in text, f"{py.name} contém '{token}'"
