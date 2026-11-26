"""Integração (PG) do SinteseService — síntese bloco/pergunta/geral com FakeLLM."""

import pytest

from personas_sinteticas_quali.adapters.persistence.models import (
    Entrevista as EntrevistaORM,
    Persona as PersonaORM,
    RespostaEntrevista as RespostaORM,
)
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.sintese_schemas import (
    CitacaoBloco,
    SinteseBlocoOut,
    SinteseGeralCitacao,
    SinteseGeralHighlight,
    SinteseGeralOut,
)
from personas_sinteticas_quali.application.sintese_service import SinteseService

pytestmark = pytest.mark.pg


class _FakeLLM:
    model = "gpt-4o"

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        return "resumo analítico da pergunta"

    async def structured(self, messages, response_model, **kw):
        if response_model is SinteseBlocoOut:
            return SinteseBlocoOut(
                sintese="síntese do bloco",
                destaques=[CitacaoBloco(texto="frase marcante", persona_id="p1")],
            )
        return SinteseGeralOut(
            resposta_objetivo="objetivo respondido",
            highlights=[SinteseGeralHighlight(texto=f"h{i}") for i in range(3)],
            citacao_destaque=SinteseGeralCitacao(texto="c", persona_id="p1"),
        )


async def _seed(sessionmaker_, user_id):
    async with sessionmaker_() as s:
        s.add(EntrevistaORM(id="e1", nome="E", status="concluido", user_id=user_id,
                            tenant_id="t", criado_em="2026-01-01"))
        s.add(PersonaORM(id="p1", nome="Alice", user_id=user_id, tenant_id="t",
                         criado_em="2026-01-01", dados="{}"))
        for i, (bloco, perg) in enumerate([("B1", "q1"), ("B1", "q2")]):
            s.add(RespostaORM(id=f"r{i}", entrevista_id="e1", persona_id="p1", bloco=bloco,
                              pergunta=perg, resposta=f"resp{i}", criado_em="2026-01-01"))
        await s.commit()


def _svc(sessionmaker_):
    return SinteseService(lambda: SQLAlchemyUnitOfWork(sessionmaker_))


async def test_sintetizar_events_e_persiste(sessionmaker_, user_id):
    await _seed(sessionmaker_, user_id)
    svc = _svc(sessionmaker_)
    eventos = [ev async for ev in svc._sintetizar_events("e1", user_id, llm=_FakeLLM())]

    assert eventos[-1]["type"] == "done"
    assert eventos[-1]["sinteses"]["B1"] == "síntese do bloco"
    assert any(e.get("step") == "pergunta" for e in eventos)

    # persistido
    async with SQLAlchemyUnitOfWork(sessionmaker_) as u:
        sinteses = await u.sinteses.get_sinteses("e1", user_id)
        assert {s.bloco: s.sintese for s in sinteses} == {"B1": "síntese do bloco"}
        cit = await u.sinteses.get_citacoes("e1", user_id)
        assert cit["B1"][0]["persona_id"] == "p1"


async def test_sintetizar_events_entrevista_inexistente(sessionmaker_, user_id):
    svc = _svc(sessionmaker_)
    eventos = [ev async for ev in svc._sintetizar_events("nope", user_id, llm=_FakeLLM())]
    assert eventos == [{"type": "error", "detail": "Entrevista não encontrada"}]


async def test_gerar_sintese_geral(sessionmaker_, user_id):
    await _seed(sessionmaker_, user_id)
    svc = _svc(sessionmaker_)
    # precisa de sínteses de bloco antes
    async for _ in svc._sintetizar_events("e1", user_id, llm=_FakeLLM()):
        pass
    payload = await svc.gerar_sintese_geral("e1", user_id, "meu objetivo", llm=_FakeLLM())
    assert payload["resposta_objetivo"] == "objetivo respondido"
    assert len(payload["highlights"]) == 3

    async with SQLAlchemyUnitOfWork(sessionmaker_) as u:
        sg = await u.sinteses.get_sintese_geral("e1")
        assert sg["resposta_objetivo"] == "objetivo respondido"


async def test_gerar_sintese_geral_sem_blocos_retorna_vazio(sessionmaker_, user_id):
    await _seed(sessionmaker_, user_id)  # sem sínteses de bloco geradas
    svc = _svc(sessionmaker_)
    assert await svc.gerar_sintese_geral("e1", user_id, "obj", llm=_FakeLLM()) == {}
