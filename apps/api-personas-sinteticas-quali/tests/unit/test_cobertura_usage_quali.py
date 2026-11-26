"""Cobertura de medicao LLM na pesquisa qualitativa (RN-004, RN-006, RN-011, RN-012).

Todas as etapas da pesquisa — entrevista de cada persona e as tres sinteses —
correm sob o mesmo `correlation_id`, que e o `entrevista_id` (D-01). E isso que
permite `SUM(total_tokens) WHERE correlation_id = <entrevista_id>` dar o custo
real de uma pesquisa.

Os streams sao consumidos por `sse._wrap`, o mesmo wrapper da producao, que roda
cada `__anext__` em uma task nova.
"""

from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest

from personas_sinteticas_quali.adapters.http import sse
from personas_sinteticas_quali.adapters.http.routes.questionarios import _correlation_id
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

TENANT = "11111111-1111-1111-1111-111111111111"
USER = "22222222-2222-2222-2222-222222222222"
ENTREVISTA = "44444444-4444-4444-4444-444444444444"

PERGUNTAS = [
    {"bloco": "Aquecimento", "pergunta": "Como e sua rotina?"},
    {"bloco": "Exploracao", "pergunta": "O que te trava hoje?"},
]

# Resposta que `_parsear_respostas` aceita sem cair no caminho de erro. A entrevista
# é uma chamada por bloco (PC-09); o parse casa pelo texto da pergunta, então a mesma
# resposta serve a qualquer bloco destas perguntas.
RESPOSTA_LLM = (
    '[{"pergunta": "Como e sua rotina?", "resposta": "r1"},'
    ' {"pergunta": "O que te trava hoje?", "resposta": "r2"}]'
)


def _persona(i: int):
    """Persona minima com prompt de simulacao longo o bastante para ser usado."""
    return SimpleNamespace(
        id=f"persona-{i}",
        nome=f"Persona {i}",
        dados={"nome_completo": f"Persona {i}"},
        prompt_simulacao="P" * 200,
    )


class _FakeEntrevistasRepo:
    """Repositorio de entrevistas em memoria, so com o que os fluxos tocam."""

    def __init__(self, blocos_e_respostas: dict | None = None) -> None:
        self.criadas: list = []
        self.respostas: dict = {}
        self._blocos_e_respostas = blocos_e_respostas or {}
        # Ids que a PK ja ocupa — alimenta a 3a condicao da adocao (RN-008).
        self.existentes: set[str] = set()
        # Rascunhos vivos {id: tenant_id}: ocupam a PK, menos para o proprio tenant.
        self.rascunhos: dict[str, str] = {}

    async def criar(self, entrevista):
        self.criadas.append(entrevista)

    async def promover_ou_criar(self, entrevista):
        self.rascunhos.pop(entrevista.id, None)
        self.criadas.append(entrevista)

    async def atualizar_status(self, *_a, **_kw):
        return None

    async def criar_status_persona(self, *_a, **_kw):
        return None

    async def atualizar_status_persona(self, *_a, **_kw):
        return None

    async def inserir_respostas(self, entrevista_id, persona_id, respostas):
        self.respostas.setdefault(entrevista_id, []).append((persona_id, respostas))

    async def incrementar_processadas(self, *_a, **_kw):
        return None

    async def obter(self, entrevista_id, _user_id):
        return {"id": entrevista_id}

    async def existe(self, entrevista_id, tenant_id=None):
        if entrevista_id in self.rascunhos:
            return self.rascunhos[entrevista_id] != tenant_id
        return entrevista_id in self.existentes

    async def blocos(self, _entrevista_id):
        return list(self._blocos_e_respostas.keys())

    async def respostas_por_bloco(self, _entrevista_id, bloco):
        return self._blocos_e_respostas[bloco]

    async def respostas_por_persona(self, *_a, **_kw):
        return [{"persona_id": "persona-0", "persona_nome": "Persona 0"}]


class _FakePersonasRepo:
    """Repositorio de personas em memoria."""

    def __init__(self, personas: list) -> None:
        self.personas = personas

    async def para_entrevista(self, _tenant_id, _ids):
        return self.personas

    async def atualizar_calibracao(self, *_a, **_kw):
        return None


class _FakeSintesesRepo:
    """Repositorio de sinteses em memoria."""

    def __init__(self) -> None:
        self.blocos: dict = {}
        self.perguntas: list = []
        self.geral: dict | None = None

    async def salvar_sintese(self, _eid, bloco, sintese, _citacoes):
        self.blocos[bloco] = sintese

    async def salvar_sintese_pergunta(self, _eid, bloco, pergunta, sintese):
        self.perguntas.append((bloco, pergunta, sintese))

    async def salvar_sintese_geral(self, _eid, payload):
        self.geral = payload

    async def get_sinteses(self, _eid, _user_id):
        return [SimpleNamespace(bloco=b, sintese=s) for b, s in self.blocos.items()]

    async def get_sinteses_perguntas(self, _eid, _user_id):
        return [
            SimpleNamespace(bloco=b, pergunta=q, sintese=s) for b, q, s in self.perguntas
        ]


class _FakeUoW:
    """UnitOfWork em memoria compartilhado entre a sessao unica e a factory."""

    def __init__(self, personas: list, blocos_e_respostas: dict | None = None) -> None:
        self.entrevistas = _FakeEntrevistasRepo(blocos_e_respostas)
        self.personas = _FakePersonasRepo(personas)
        self.sinteses = _FakeSintesesRepo()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_exc):
        return False

    async def commit(self):
        return None


@pytest.fixture
def spy() -> SpyUsageLLMClient:
    """Espiao que devolve respostas parseaveis por entrevista e por sintese."""
    return SpyUsageLLMClient(
        on_chat=lambda _m: RESPOSTA_LLM,
        on_structured=lambda _m, modelo: _estrutura_de(modelo),
    )


def _estrutura_de(modelo):
    """Instancia minima valida para cada schema de saida usado nos fluxos quali."""
    nome = modelo.__name__
    if nome == "SinteseBlocoOut":
        return modelo(sintese="sintese do bloco", destaques=[])
    if nome == "SinteseGeralOut":
        return modelo(
            resposta_objetivo="resposta",
            highlights=[{"texto": "h1"}, {"texto": "h2"}, {"texto": "h3"}],
        )
    if nome == "RoteiroEstruturadoInput":
        return modelo(blocos=[{"titulo_bloco": "Aquecimento", "perguntas": ["p1"]}])
    return modelo()


async def _drenar_sse(agen) -> list[str]:
    """Consome o stream pelo mesmo wrapper que a rota usa em producao."""
    return [chunk async for chunk in sse._wrap(agen, None, None)]


# --- T8: questionario --------------------------------------------------------

async def test_questionario_registra_quali_questionnaire(spy):
    """A geracao do roteiro passa a ter dono no ledger."""
    from personas_sinteticas_quali.adapters.http.schemas import RoteiroEstruturadoInput

    with generation_usage_scope(TENANT, USER, str(uuid4())):
        await QuestionarioService().gerar(
            "objetivo", None, None, llm=spy, schema=RoteiroEstruturadoInput
        )

    assert_cobertura(spy, {OP_QUALI_QUESTIONNAIRE: 1})


def test_pesquisa_id_valido_vira_correlation_id():
    """Regeneracoes do roteiro agregam sob o id da pesquisa que nascera dele."""
    pesquisa_id = str(uuid4())

    assert _correlation_id(pesquisa_id) == pesquisa_id


@pytest.mark.parametrize("entrada", [None, "", "nao-e-uuid", "12345"])
def test_pesquisa_id_ausente_ou_malformado_cai_no_uuid4(entrada):
    """Nunca levanta: um id ruim degrada a agregacao, nao a geracao do roteiro."""
    gerado = _correlation_id(entrada)

    assert UUID(gerado)  # e um UUID valido
    assert gerado != entrada


def test_tres_regeneracoes_compartilham_o_correlation_id():
    """O custo do roteiro inteiro fecha numa unidade so."""
    pesquisa_id = str(uuid4())

    assert len({_correlation_id(pesquisa_id) for _ in range(3)}) == 1


# --- T10: entrevista ---------------------------------------------------------

def _entrevista_service(personas: list) -> tuple[EntrevistaService, _FakeUoW]:
    """Service de entrevista com UoW em memoria compartilhado."""
    uow = _FakeUoW(personas)
    return EntrevistaService(uow, lambda: uow, max_workers=3), uow


async def test_v2_iniciar_mede_uma_entrevista_por_persona(spy):
    """3 personas em `asyncio.gather`, 2 blocos cada → 6 eventos (uma chamada por
    bloco, PC-09) sob o mesmo `entrevista_id`."""
    svc, _uow = _entrevista_service([_persona(i) for i in range(3)])

    await _drenar_sse(
        stream_com_escopo_de_uso(
            svc.iniciar_entrevista_v2_stream(
                PERGUNTAS, "Pesquisa", None, USER, TENANT,
                llm=spy, entrevista_id=ENTREVISTA,
            ),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=ENTREVISTA,
        )
    )

    assert_cobertura(spy, {OP_QUALI_INTERVIEW_PERSONA: 6})
    assert set(spy.correlation_ids) == {ENTREVISTA}


async def test_v1_iniciar_mede_com_o_entrevista_id_da_rota(spy):
    """O fluxo v1 (upload) nao e SSE — `with` direto na rota basta."""
    svc, uow = _entrevista_service([_persona(0), _persona(1)])
    texto = "1. Como e sua rotina?\n2. O que te trava hoje?"

    with generation_usage_scope(TENANT, USER, ENTREVISTA):
        await svc.iniciar_entrevista(
            texto, "Pesquisa", [], USER, TENANT, llm=spy, entrevista_id=ENTREVISTA
        )

    assert_cobertura(spy, {OP_QUALI_INTERVIEW_PERSONA: 2})
    assert uow.entrevistas.criadas[0].id == ENTREVISTA


async def test_persona_que_falha_nao_apaga_o_registro_das_outras():
    """Erro em uma persona degrada so ela — o custo das demais continua medido."""
    chamadas = {"n": 0}

    def _on_chat(_messages):
        chamadas["n"] += 1
        if chamadas["n"] == 2:
            raise RuntimeError("provider fora do ar")
        return RESPOSTA_LLM

    spy = SpyUsageLLMClient(on_chat=_on_chat)
    svc, _uow = _entrevista_service([_persona(i) for i in range(3)])

    await _drenar_sse(
        stream_com_escopo_de_uso(
            svc.iniciar_entrevista_v2_stream(
                PERGUNTAS, "Pesquisa", None, USER, TENANT,
                llm=spy, entrevista_id=ENTREVISTA,
            ),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=ENTREVISTA,
        )
    )

    # As seis chamadas (3 personas x 2 blocos) aconteceram e todas estavam em
    # escopo; a que levantou nao teria usage para publicar, mas o escopo nao e o que
    # falhou. Erro da LLM nao e refeito pela entrevista (o adapter ja fez retry).
    assert spy.operations == [OP_QUALI_INTERVIEW_PERSONA] * 6


async def test_sem_escopo_da_rota_a_entrevista_nao_e_medida(spy):
    """Guarda negativa do fluxo mais caro do servico."""
    svc, _uow = _entrevista_service([_persona(0)])

    await _drenar_sse(
        svc.iniciar_entrevista_v2_stream(
            PERGUNTAS, "Pesquisa", None, USER, TENANT, llm=spy, entrevista_id=ENTREVISTA
        )
    )

    assert spy.contextos == [None, None]  # um por bloco


# --- T11: sinteses -----------------------------------------------------------

BLOCOS_E_RESPOSTAS = {
    "Aquecimento": [
        {"persona_id": "persona-0", "pergunta": "Como e sua rotina?", "resposta": "r"},
        {"persona_id": "persona-1", "pergunta": "Acorda cedo?", "resposta": "r"},
    ],
    "Exploracao": [
        {"persona_id": "persona-0", "pergunta": "O que te trava?", "resposta": "r"},
        {"persona_id": "persona-1", "pergunta": "E o custo?", "resposta": "r"},
        {"persona_id": "persona-0", "pergunta": "Mudaria algo?", "resposta": "r"},
    ],
}


async def test_sintetizar_mede_bloco_e_pergunta(spy):
    """`/sintetizar` isolado: 2 blocos e 5 perguntas, nada de entrevista."""
    uow = _FakeUoW([], BLOCOS_E_RESPOSTAS)

    await _drenar_sse(
        stream_com_escopo_de_uso(
            SinteseService(lambda: uow).sintetizar_entrevista_stream(
                ENTREVISTA, USER, llm=spy
            ),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=ENTREVISTA,
        )
    )

    assert_cobertura(
        spy, {OP_QUALI_SYNTHESIS_BLOCK: 2, OP_QUALI_SYNTHESIS_QUESTION: 5}
    )
    assert set(spy.correlation_ids) == {ENTREVISTA}


async def test_sintese_geral_mede_quali_synthesis_overall(spy):
    """A sintese executiva e uma chamada por pesquisa."""
    uow = _FakeUoW([], BLOCOS_E_RESPOSTAS)
    uow.sinteses.blocos = {"Aquecimento": "s1", "Exploracao": "s2"}

    with generation_usage_scope(TENANT, USER, ENTREVISTA):
        await SinteseService(lambda: uow).gerar_sintese_geral(
            ENTREVISTA, USER, "objetivo", llm=spy
        )

    assert_cobertura(spy, {OP_QUALI_SYNTHESIS_OVERALL: 1})


async def test_bloco_que_falha_na_llm_nao_impede_os_vizinhos():
    """A degradacao de `_sintetizar_bloco` nao pode engolir o resto da medicao."""
    chamadas = {"n": 0}

    def _on_structured(_messages, modelo):
        chamadas["n"] += 1
        if chamadas["n"] == 1:
            raise RuntimeError("provider fora do ar")
        return _estrutura_de(modelo)

    spy = SpyUsageLLMClient(on_chat=lambda _m: "resumo", on_structured=_on_structured)
    uow = _FakeUoW([], BLOCOS_E_RESPOSTAS)

    await _drenar_sse(
        stream_com_escopo_de_uso(
            SinteseService(lambda: uow).sintetizar_entrevista_stream(
                ENTREVISTA, USER, llm=spy
            ),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=ENTREVISTA,
        )
    )

    assert_cobertura(
        spy, {OP_QUALI_SYNTHESIS_BLOCK: 2, OP_QUALI_SYNTHESIS_QUESTION: 5}
    )
    assert uow.sinteses.blocos["Aquecimento"].startswith("Erro ao gerar síntese")
    assert uow.sinteses.blocos["Exploracao"] == "sintese do bloco"
