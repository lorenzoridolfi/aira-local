"""Regressão do objetivo da feature: UM `correlation_id` cobre Q1 a Q5 (RN-019).

Substitui `test_setup_correlation_id.py`, que protegia o desenho anterior — dois
ids ligados pela coluna `entrevistas.setup_correlation_id`. Removê-lo sem este
substituto deixaria a regressão nua: nada impediria alguém de voltar a cunhar o
`entrevista_id` dentro da rota e reabrir o join entre schemas.

O que se prova aqui é a asserção que a auditoria depende: `SUM(total_tokens)
WHERE correlation_id = <pesquisa_id>` devolve o custo real da pesquisa inteira,
roteiro incluído, sem join nenhum.
"""

from uuid import uuid4

from personas_sinteticas_quali.adapters.http.routes.questionarios import _correlation_id
from personas_sinteticas_quali.adapters.http.schemas import RoteiroEstruturadoInput
from personas_sinteticas_quali.adapters.http import sse
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_QUALI_INTERVIEW_PERSONA,
    OP_QUALI_QUESTIONNAIRE,
    OP_QUALI_SYNTHESIS_BLOCK,
    OP_QUALI_SYNTHESIS_OVERALL,
    OP_QUALI_SYNTHESIS_QUESTION,
    generation_usage_scope,
    stream_com_escopo_de_uso,
)
from personas_sinteticas_quali.application.questionario_service import QuestionarioService
from personas_sinteticas_quali.application.sintese_service import SinteseService
from tests.fakes import SpyUsageLLMClient, assert_cobertura
from tests.unit.test_cobertura_usage_quali import (
    BLOCOS_E_RESPOSTAS,
    PERGUNTAS,
    RESPOSTA_LLM,
    TENANT,
    USER,
    _FakeUoW,
    _estrutura_de,
    _persona,
)

# 2 regeracoes do roteiro + 1 persona + 2 blocos + 5 perguntas + 1 sintese geral.
COBERTURA_ESPERADA = {
    OP_QUALI_QUESTIONNAIRE: 2,
    OP_QUALI_INTERVIEW_PERSONA: 2,  # 1 persona x 2 blocos (PC-09)
    OP_QUALI_SYNTHESIS_BLOCK: 2,
    OP_QUALI_SYNTHESIS_QUESTION: 5,
    OP_QUALI_SYNTHESIS_OVERALL: 1,
}


async def test_um_unico_correlation_id_cobre_as_cinco_operacoes():
    """Roda o fluxo quali inteiro na ordem real e conta os ids distintos.

    O id nasce no setup (`POST /pesquisas/setup`) e atravessa tudo: as duas
    geracoes de roteiro entram por `_correlation_id`, e a pesquisa o adota como
    `entrevista_id`. Antes desta feature Q1 caia num id e Q2..Q5 em outro.
    """
    pesquisa_id = str(uuid4())  # o que o endpoint de setup cunharia
    spy = SpyUsageLLMClient(
        on_chat=lambda _m: RESPOSTA_LLM,
        on_structured=lambda _m, modelo: _estrutura_de(modelo),
    )
    uow = _FakeUoW([_persona(0)], BLOCOS_E_RESPOSTAS)

    # Q1 — roteiro, gerado duas vezes antes de o usuario aprovar.
    for _ in range(2):
        with generation_usage_scope(TENANT, USER, _correlation_id(pesquisa_id)):
            await QuestionarioService().gerar(
                "objetivo", None, None, llm=spy, schema=RoteiroEstruturadoInput
            )

    # Q2 — a pesquisa adota o mesmo id como `entrevista_id`.
    svc = EntrevistaService(uow, lambda: uow, max_workers=2)
    async for _c in sse._wrap(
        stream_com_escopo_de_uso(
            svc.iniciar_entrevista_v2_stream(
                PERGUNTAS, "Pesquisa", None, USER, TENANT,
                llm=spy, entrevista_id=pesquisa_id,
            ),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=pesquisa_id,
        ),
        None,
        None,
    ):
        pass

    # Q3 e Q4 — sinteses por bloco e por pergunta.
    sintese = SinteseService(lambda: uow)
    async for _c in sse._wrap(
        stream_com_escopo_de_uso(
            sintese.sintetizar_entrevista_stream(pesquisa_id, USER, llm=spy),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=pesquisa_id,
        ),
        None,
        None,
    ):
        pass

    # Q5 — sintese executiva.
    with generation_usage_scope(TENANT, USER, pesquisa_id):
        await sintese.gerar_sintese_geral(pesquisa_id, USER, "objetivo", llm=spy)

    assert_cobertura(spy, COBERTURA_ESPERADA)
    assert set(spy.correlation_ids) == {pesquisa_id}


async def test_a_entrevista_criada_carrega_o_id_da_pesquisa():
    """A PK e o `correlation_id` sao a mesma coisa — e o que dispensa o join."""
    pesquisa_id = str(uuid4())
    spy = SpyUsageLLMClient(on_chat=lambda _m: RESPOSTA_LLM)
    uow = _FakeUoW([_persona(0)])
    svc = EntrevistaService(uow, lambda: uow, max_workers=2)

    async for _c in sse._wrap(
        stream_com_escopo_de_uso(
            svc.iniciar_entrevista_v2_stream(
                PERGUNTAS, "Pesquisa", None, USER, TENANT,
                llm=spy, entrevista_id=pesquisa_id,
            ),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=pesquisa_id,
        ),
        None,
        None,
    ):
        pass

    assert uow.entrevistas.criadas[0].id == pesquisa_id
