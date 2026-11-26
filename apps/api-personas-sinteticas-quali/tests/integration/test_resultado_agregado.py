"""Integração (PG real): paridade entre `_agregar_resultados` (v1, 5 leituras) e
`_agregar_resultados_v2` (1 round-trip via `personas.f_resultado_entrevista`).

Usa o harness `create_all` do conftest (que já cria a função). Semeia uma entrevista
com personas/respostas/sínteses e compara os dois caminhos após canonicalização
(a ordem entre empates é não-determinística em ambos, como no código original).
"""

import json

import pytest

from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as E,
    Persona as P,
    RespostaEntrevista as R,
    SinteseEntrevista as SE,
    SinteseGeralEntrevista as SG,
    SintesePergunta as SP,
)
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService

pytestmark = pytest.mark.pg

_UID = "11111111-1111-1111-1111-111111111111"
_TENANT = "22222222-2222-2222-2222-222222222222"


def _dados(nome, genero, idade, tags):
    return json.dumps({
        "demografia": {"genero": genero, "idade": idade,
                       "socioeconomico": {"ocupacao": "dev"}},
        "atributos_comportamentais": tags,
        "nome": nome,
    }, ensure_ascii=False)


async def _seed(sessionmaker_):
    async with sessionmaker_() as s:
        s.add(E(
            id="e1", nome="Pesquisa X", status="concluido", criado_em="2026-01-01",
            total_personas=2, tenant_id=_TENANT, user_id=None,
            roteiro=json.dumps({"blocos": [{"bloco": "B1"}, {"bloco": "B2"}]}),
        ))
        s.add(P(id="p1", nome="Ana", dados=_dados("Ana", "F", 30, ["a"]), user_id=None))
        s.add(P(id="p2", nome="Bruno", dados=_dados("Bruno", "M", 40, ["b"]), user_id=None))
        # respostas (2 personas × 2 blocos) + 1 com persona_id NULL (LEFT JOIN)
        s.add(R(id="r1", entrevista_id="e1", persona_id="p1", bloco="B1",
                pergunta="q1", resposta="Ana B1", criado_em="2026-01-01T01"))
        s.add(R(id="r2", entrevista_id="e1", persona_id="p1", bloco="B2",
                pergunta="q2", resposta="Ana B2", criado_em="2026-01-01T02"))
        s.add(R(id="r3", entrevista_id="e1", persona_id="p2", bloco="B1",
                pergunta="q1", resposta="Bruno B1", criado_em="2026-01-01T03"))
        s.add(R(id="r4", entrevista_id="e1", persona_id=None, bloco="B1",
                pergunta="q1", resposta="orfa", criado_em="2026-01-01T04"))
        s.add(SE(id="s1", entrevista_id="e1", bloco="B1", sintese="sint B1",
                 citacoes=json.dumps([{"texto": "cit1"}])))
        s.add(SE(id="s2", entrevista_id="e1", bloco="B2", sintese="sint B2", citacoes=None))
        s.add(SP(id="sp1", entrevista_id="e1", bloco="B1", pergunta="q1",
                 sintese="sp B1", criado_em="2026-01-01T01"))
        s.add(SG(id="g1", entrevista_id="e1", payload=json.dumps({"resumo": "geral"}),
                 criado_em="2026-01-01"))
        await s.commit()


def _canon(agg: dict) -> dict:
    """Estrutura comparável, robusta à ordem entre empates."""
    row = agg["row"]
    personas = sorted(
        (
            {
                "persona_id": p["persona_id"],
                "nome": p["nome"],
                "info": p["info"],
                "respostas": sorted(
                    (tuple(sorted(r.items())) for r in p["respostas"]),
                ),
            }
            for p in agg["personas"]
        ),
        key=lambda p: (p["persona_id"] or ""),
    )
    return {
        "row": (row.id, row.nome, row.status, row.criado_em, row.total_personas,
                row.tenant_id, row.roteiro),
        "stats": agg["stats"],
        "blocos": agg["blocos"],
        "sintese": agg["sintese"],
        "sintese_perguntas": agg["sintese_perguntas"],
        "citacoes_por_bloco": agg["citacoes_por_bloco"],
        "sintese_geral": agg["sintese_geral"],
        "personas": personas,
    }


async def test_agregar_resultados_v1_v2_paridade(uow, sessionmaker_):
    await _seed(sessionmaker_)
    svc = EntrevistaService(uow, lambda: SQLAlchemyUnitOfWork(sessionmaker_), max_workers=2)

    v1 = await svc._agregar_resultados("e1")
    v2 = await svc._agregar_resultados_v2("e1")

    assert _canon(v1) == _canon(v2)
    # sanidade: a v2 realmente trouxe os dados
    assert v2["stats"]["respostas"] == 4
    assert {p["nome"] for p in v2["personas"]} == {"Ana", "Bruno", "Persona desconhecida"}
    assert v2["sintese"] == {"B1": "sint B1", "B2": "sint B2"}
    assert v2["sintese_geral"] == {"resumo": "geral"}


async def test_resultados_entrevista_v2_autoriza_por_tenant(uow, sessionmaker_):
    await _seed(sessionmaker_)
    svc = EntrevistaService(uow, lambda: SQLAlchemyUnitOfWork(sessionmaker_), max_workers=2)

    ok = await svc.resultados_entrevista("e1", _TENANT)
    assert ok["nome"] == "Pesquisa X"
    assert ok["stats"]["respostas"] == 4

    from personas_sinteticas_quali.domain import EntrevistaNaoEncontrada
    with pytest.raises(EntrevistaNaoEncontrada):
        await svc.resultados_entrevista("e1", "99999999-9999-9999-9999-999999999999")
