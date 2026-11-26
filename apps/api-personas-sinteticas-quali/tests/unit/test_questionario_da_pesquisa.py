"""O questionário na coluna `entrevistas.questionario`, fora da borda HTTP.

- `blocos_do_roteiro` converte as duas formas antigas do `roteiro`.
- O início da pesquisa promove o rascunho e grava o questionário estruturado.
- A listagem para reaproveitar usa o `roteiro` das pesquisas antigas.
"""

from uuid import uuid4

from personas_sinteticas_quali.adapters.http import sse
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.llm_usage_context import stream_com_escopo_de_uso
from personas_sinteticas_quali.application.roteiro import blocos_do_roteiro
from personas_sinteticas_quali.domain import Entrevista
from tests.fakes import SpyUsageLLMClient
from tests.unit.test_cobertura_usage_quali import (
    PERGUNTAS,
    RESPOSTA_LLM,
    TENANT,
    USER,
    _FakeUoW,
    _persona,
)

BLOCOS = [
    {"titulo_bloco": "Aquecimento", "perguntas": ["Como é seu dia?", "E o fim de semana?"]},
    {"titulo_bloco": "Hábitos", "perguntas": ["O que você ouve?"]},
]
ACHATADO = [
    {"bloco": "Aquecimento", "pergunta": "Como é seu dia?"},
    {"bloco": "Aquecimento", "pergunta": "E o fim de semana?"},
    {"bloco": "Hábitos", "pergunta": "O que você ouve?"},
]


# --- blocos_do_roteiro --------------------------------------------------------

def test_converte_o_roteiro_achatado_da_v2_na_ordem():
    assert blocos_do_roteiro(ACHATADO) == BLOCOS


def test_aceita_o_roteiro_estruturado_do_put():
    assert blocos_do_roteiro({"blocos": BLOCOS}) == BLOCOS


def test_aceita_a_string_json():
    import json

    assert blocos_do_roteiro(json.dumps(ACHATADO)) == BLOCOS


def test_entrada_invalida_vira_lista_vazia():
    for entrada in (None, "", "{ nao e json", 42, {"outra": 1}, [1, "x", {"bloco": 1}]):
        assert blocos_do_roteiro(entrada) == []


# --- início da pesquisa -------------------------------------------------------

async def test_iniciar_promove_e_grava_o_questionario_estruturado():
    pesquisa_id = str(uuid4())
    uow = _FakeUoW([_persona(0)])
    uow.entrevistas.rascunhos[pesquisa_id] = TENANT
    svc = EntrevistaService(uow, lambda: uow, max_workers=2)
    spy = SpyUsageLLMClient(on_chat=lambda _m: RESPOSTA_LLM)

    async for _c in sse._wrap(
        stream_com_escopo_de_uso(
            svc.iniciar_entrevista_v2_stream(
                PERGUNTAS, "Pesquisa", None, USER, TENANT,
                llm=spy, entrevista_id=pesquisa_id,
            ),
            tenant_id=TENANT, user_id=USER, correlation_id=pesquisa_id,
        ),
        None,
        None,
    ):
        pass

    criada = uow.entrevistas.criadas[0]
    assert criada.id == pesquisa_id
    assert pesquisa_id not in uow.entrevistas.rascunhos  # promovido
    assert criada.questionario == blocos_do_roteiro(PERGUNTAS)


# --- listagem para reaproveitar ----------------------------------------------

async def test_lista_usa_a_coluna_ou_o_roteiro_e_pula_o_que_nao_tem_bloco():
    uow = _FakeUoW([])
    grupo = {"id": "g1", "label": "Rádio", "tipo": "B2C"}

    async def listar_com_questionario(tenant_id, limite=50):
        assert tenant_id == TENANT
        return [
            Entrevista(id="nova", nome="Nova", criado_em="2026-10-08", questionario=BLOCOS),
            Entrevista(id="antiga", nome="Antiga", criado_em="2026-01-01", roteiro=ACHATADO),
            Entrevista(id="quebrada", nome="Quebrada", criado_em="2025-01-01", roteiro={"x": 1}),
        ]

    async def grupos_das_entrevistas(ids):
        return {"nova": grupo}

    uow.entrevistas.listar_com_questionario = listar_com_questionario
    uow.entrevistas.grupos_das_entrevistas = grupos_das_entrevistas
    svc = EntrevistaService(uow, lambda: uow, max_workers=2)

    itens = await svc.listar_questionarios_de_pesquisas(TENANT)

    assert itens == [
        {"id": "nova", "nome": "Nova", "criado_em": "2026-10-08", "grupo": grupo, "blocos": BLOCOS},
        {"id": "antiga", "nome": "Antiga", "criado_em": "2026-01-01", "grupo": None, "blocos": BLOCOS},
    ]
