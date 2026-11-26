"""O pós-processamento de `ai_crew.participantes`, sem banco.

A consulta tem os seus casos em `test_pg_ai_crew_participantes.py`. Aqui fica o que é regra de
apresentação: `ref`, `idade` como número, `tags` da persona, `group` do agente e a ordem.
"""

import pytest

from ai_crew import participantes as p
from v3.schemas import RespostaDosParticipantes


def _linha(**kw):
    base = {
        "kind": "agent", "ref_id": "1", "slug": "analista", "name": "Analista",
        "description": "d", "avatar_url": None, "group_id": None, "group_label": None,
        "group_description": None, "traits": ["curioso"], "archetype": "expert",
        "tenant_id": None, "idade": None, "genero": None, "profissao": None, "cidade": None,
    }
    return {**base, **kw}


def _persona(**kw):
    base = {
        "kind": "persona", "ref_id": "3f2a", "slug": None, "name": "Maria",
        "description": None, "group_id": "g-1", "group_label": "Varejo",
        "group_description": "um grupo", "traits": [], "archetype": None, "tenant_id": "t-1",
    }
    return _linha(**{**base, **kw})


@pytest.mark.parametrize(
    "valor, esperado",
    [("35", 35), (" 7 ", 7), ("35 anos", None), ("35.5", None), ("trinta", None),
     ("", None), (None, None), ("1234", None)],
)
def test_idade_so_vira_numero_quando_e_inteiro(valor, esperado):
    assert p.idade_de(valor) == esperado


def test_tags_da_persona_omitem_o_que_falta():
    assert p.tags_da_persona(35, "Professora", "Recife") == ["35 anos", "Professora", "Recife"]
    assert p.tags_da_persona(None, "  ", None) == []
    assert p.tags_da_persona(0, None, "Natal") == ["0 anos", "Natal"]


def test_item_de_agente():
    item = p.item_da_linha(_linha(ref_id="12", group_label="Pesquisa"))
    assert item["ref"] == "agent:12"
    assert item["group"] == {"id": None, "label": "Pesquisa", "description": None}
    assert item["tags"] == ["curioso"]
    assert "demographics" not in item


def test_agente_sem_rotulo_nao_tem_grupo():
    assert p.item_da_linha(_linha(group_label=None))["group"] is None


def test_item_de_persona():
    item = p.item_da_linha(_persona(idade="35", genero="F", profissao="Professora"))
    assert item["ref"] == "persona:3f2a"
    assert item["id"] == "3f2a"
    assert item["group"] == {"id": "g-1", "label": "Varejo", "description": "um grupo"}
    assert item["demographics"] == {
        "idade": 35, "genero": "F", "profissao": "Professora", "cidade": None,
    }
    assert item["tags"] == ["35 anos", "Professora"]
    assert "slug" not in item


def test_persona_sem_nome_nao_quebra_o_schema():
    """`personas.nome` é anulável; o schema pede `str`."""
    item = p.item_da_linha(_persona(name=None))
    assert item["name"] == ""


def test_os_itens_passam_no_schema_da_resposta():
    itens = [p.item_da_linha(_linha()), p.item_da_linha(_persona(idade="41"))]
    RespostaDosParticipantes.model_validate({"items": itens})


def test_ordem_agentes_primeiro_depois_nome_e_ref():
    itens = [
        {"kind": "persona", "name": "ana", "ref": "persona:1"},
        {"kind": "agent", "name": "Zeca", "ref": "agent:2"},
        {"kind": "agent", "name": "Beto", "ref": "agent:9"},
        {"kind": "agent", "name": "beto", "ref": "agent:3"},
        {"kind": "persona", "name": "Ana", "ref": "persona:0"},
    ]
    assert [i["ref"] for i in p.ordenar(itens)] == [
        "agent:3", "agent:9", "agent:2", "persona:0", "persona:1",
    ]


def test_kind_desconhecido_e_recusado_antes_do_banco():
    with pytest.raises(ValueError):
        p.listar(conn=None, escopo=None, kind="expert")
