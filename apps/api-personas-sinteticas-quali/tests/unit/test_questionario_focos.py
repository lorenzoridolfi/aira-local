"""O roteiro por foco: validação em uma chamada, exploratório em três."""

from uuid import uuid4

import pytest

from personas_sinteticas_quali.application.grupo_service import (
    GrupoService,
    _atributos_em_texto,
)
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_QUALI_QUESTIONNAIRE,
    generation_usage_scope,
)
from personas_sinteticas_quali.application.questionario_focos import FOCOS, obter_foco
from personas_sinteticas_quali.application.questionario_prompts import (
    NAO_INFORMADO,
    BlocoValidacao,
    DadosDoGrupo,
    GuiaExploratorio,
    GuiaValidacao,
    PerguntaDetalhada,
    PerguntasPesquisa,
    SecaoTopico,
    TopicoChave,
    TopicosChave,
)
from personas_sinteticas_quali.application.questionario_service import QuestionarioService
from personas_sinteticas_quali.domain import GrupoPersona
from tests.fakes import FakeLLMClient, SpyUsageLLMClient, assert_cobertura

GRUPO = DadosDoGrupo(
    nome="Jovens urbanos",
    resumo="Estudantes de 18 a 24 anos em capitais.",
    atributos="Renda: C1\nUso de app: diário",
    contexto_produto="App de delivery de mercado.",
    tipo_perfil="b2c",
)


def _pd(texto: str, ref: str = "P1") -> PerguntaDetalhada:
    return PerguntaDetalhada(pergunta=texto, follow_ups=[f"E sobre {texto}?"], pergunta_de_pesquisa=ref)


GUIA_VALIDACAO = GuiaValidacao(
    introducao="Vamos conversar sobre a marca Mercadinho.",
    blocos_perguntas=[
        BlocoValidacao(topico_nome="Saliência e Presença Mental (Identidade)", perguntas=["Quais marcas vêm à mente?"]),
        BlocoValidacao(topico_nome="Vazio", perguntas=["  "]),
    ],
)

PERGUNTAS = PerguntasPesquisa(perguntas_pesquisa=[f"Pergunta de pesquisa {i}?" for i in range(1, 6)])
TOPICOS = TopicosChave(
    topicos_chave=[TopicoChave(topico=f"Tópico {i}", descricao=f"Revela {i}.") for i in range(1, 4)]
)
GUIA_EXPLORATORIO = GuiaExploratorio(
    introducao_aquecimento=[_pd("Como é seu dia?", "aquecimento")],
    exploracao_principal=[
        SecaoTopico(
            topico_nome="Tópico 1",
            perguntas_amplas=[_pd("Como você compra hoje?")],
            mergulho_profundo=_pd("Conte a última vez que faltou algo em casa."),
            perguntas_adicionais=[_pd("Quem decide a compra?")],
        )
    ],
    encerramento=["Quer acrescentar algo?"],
)


def _respostas(mapa):
    return lambda _messages, modelo: mapa[modelo]


def _user(llm, i):
    return llm.structured_calls[i][0][1]["content"]


def test_os_quatro_focos_existem_com_o_processo_do_documento():
    assert {k: f.processo for k, f in FOCOS.items()} == {
        "percepcao_marca": "validacao",
        "proposta_valor": "validacao",
        "comportamento_consumo": "exploratorio",
        "exploracao_livre": "exploratorio",
    }
    assert obter_foco(None) is None and obter_foco("inexistente") is None


async def test_validacao_e_uma_chamada_que_adapta_o_template():
    llm = FakeLLMClient(on_structured=_respostas({GuiaValidacao: GUIA_VALIDACAO}))

    out = await QuestionarioService().gerar_por_foco(
        "entender a marca", FOCOS["percepcao_marca"], GRUPO, llm=llm
    )

    assert [m for _, m in llm.structured_calls] == [GuiaValidacao]
    prompt = _user(llm, 0)
    assert "Saliência e Presença Mental" in prompt  # o template vai no prompt
    assert "[Tipo Perfil]: B2C" in prompt
    assert "App de delivery de mercado." in prompt and "Renda: C1" in prompt
    # O bloco sem pergunta válida some; a introdução volta à parte.
    assert out["blocos"] == [
        {"titulo_bloco": "Saliência e Presença Mental (Identidade)", "perguntas": ["Quais marcas vêm à mente?"]}
    ]
    assert out["introducao"] == "Vamos conversar sobre a marca Mercadinho."


async def test_exploratorio_encadeia_perguntas_topicos_e_guia():
    llm = FakeLLMClient(
        on_structured=_respostas(
            {PerguntasPesquisa: PERGUNTAS, TopicosChave: TOPICOS, GuiaExploratorio: GUIA_EXPLORATORIO}
        )
    )

    out = await QuestionarioService().gerar_por_foco(
        "entender hábitos", FOCOS["comportamento_consumo"], GRUPO, llm=llm
    )

    assert [m for _, m in llm.structured_calls] == [PerguntasPesquisa, TopicosChave, GuiaExploratorio]
    assert "Pergunta de pesquisa 1?" in _user(llm, 1)  # a etapa 2 lê a 1
    assert "Tópico 1: Revela 1." in _user(llm, 2)  # a etapa 3 lê a 2
    assert "Conte-me sobre a última vez que você precisou" in _user(llm, 2)  # exemplos do foco
    assert out["blocos"] == [
        {"titulo_bloco": "Aquecimento", "perguntas": ["Como é seu dia?"]},
        {
            "titulo_bloco": "Tópico 1",
            "perguntas": [
                "Como você compra hoje?",
                "Conte a última vez que faltou algo em casa.",
                "Quem decide a compra?",
            ],
        },
        {"titulo_bloco": "Encerramento", "perguntas": ["Quer acrescentar algo?"]},
    ]
    assert out["introducao"] is None
    assert out["guia"]["perguntas_pesquisa"] == PERGUNTAS.perguntas_pesquisa
    assert out["guia"]["exploracao_principal"][0]["mergulho_profundo"]["follow_ups"]


async def test_grupo_sem_dados_entra_como_nao_informado():
    llm = FakeLLMClient(on_structured=_respostas({GuiaValidacao: GUIA_VALIDACAO}))

    await QuestionarioService().gerar_por_foco(
        "obj", FOCOS["proposta_valor"], DadosDoGrupo(nome="G"), llm=llm
    )

    assert f"[Resumo do Grupo]: {NAO_INFORMADO}" in _user(llm, 0)
    assert "Problem-Solution Fit" in _user(llm, 0)


async def test_as_tres_chamadas_do_exploratorio_contam_como_roteiro():
    spy = SpyUsageLLMClient(
        on_structured=_respostas(
            {PerguntasPesquisa: PERGUNTAS, TopicosChave: TOPICOS, GuiaExploratorio: GUIA_EXPLORATORIO}
        )
    )
    with generation_usage_scope(
        "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", str(uuid4())
    ):
        await QuestionarioService().gerar_por_foco(
            "obj", FOCOS["exploracao_livre"], GRUPO, llm=spy
        )

    assert_cobertura(spy, {OP_QUALI_QUESTIONNAIRE: 3})


@pytest.mark.parametrize(
    "entrada, esperado",
    [
        (None, None),
        ([], None),
        (
            [{"label": "Renda", "value": "C1"}, {"label": "Vazio", "value": ""}, "lixo"],
            "Renda: C1",
        ),
        ({"idade": "18-24"}, "idade: 18-24"),
        # Separador " | " do chip (BG-08): várias tags, uma delas com vírgula.
        (
            [{"label": "Idade", "value": "60 a 69 anos (56%) | 70 a 79 anos, ativos (31%)"}],
            "Idade: 60 a 69 anos (56%), 70 a 79 anos, ativos (31%)",
        ),
        # Tag única com vírgula: marcada pelo "|" no fim, que some no texto.
        (
            [{"label": "Renda", "value": "R$ 3,4 mil a R$ 8,0 mil |"}],
            "Renda: R$ 3,4 mil a R$ 8,0 mil",
        ),
        # Legado (sem "|"): vírgula mantida como veio.
        (
            [{"label": "Gênero", "value": "Feminino, Masculino"}],
            "Gênero: Feminino, Masculino",
        ),
        # Só o separador: nada sobra, o chip some.
        ([{"label": "Vazio", "value": " | "}], None),
    ],
)
def test_atributos_viram_rotulo_e_valor(entrada, esperado):
    assert _atributos_em_texto(entrada) == esperado


class _GrupoRepo:
    def __init__(self, grupo):
        self.grupo = grupo
        self.pedidos = []

    async def obter_do_tenant(self, grupo_id, tenant_id):
        self.pedidos.append((grupo_id, tenant_id))
        return self.grupo


class _UoW:
    def __init__(self, repo):
        self.grupos = repo

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


async def test_dados_para_roteiro_le_o_grupo_pelo_tenant():
    grupo = GrupoPersona(
        id="g1", label="Jovens", tipo="b2c", user_id="outro-usuario", criado_em="2026-09-25",
        description="Resumo.", attributes=[{"label": "Renda", "value": "C1"}],
        briefing={"contexto": "App de mercado."},
    )
    repo = _GrupoRepo(grupo)

    dados = await GrupoService(_UoW(repo)).dados_para_roteiro("g1", "t1", nome="nome do front")

    assert repo.pedidos == [("g1", "t1")]
    assert dados == DadosDoGrupo(
        nome="Jovens", resumo="Resumo.", atributos="Renda: C1",
        contexto_produto="App de mercado.", tipo_perfil="b2c",
    )


async def test_grupo_fora_do_tenant_fica_so_com_o_nome():
    dados = await GrupoService(_UoW(_GrupoRepo(None))).dados_para_roteiro("g1", "t1", nome="G")
    assert dados == DadosDoGrupo(nome="G")


# --- borda HTTP ---------------------------------------------------------------

from fastapi import FastAPI  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402

from personas_sinteticas_quali.adapters.http import auth  # noqa: E402
from personas_sinteticas_quali.adapters.http.routes import questionarios  # noqa: E402
from personas_sinteticas_quali.adapters.http.schemas import (  # noqa: E402
    BlocoRoteiroInput,
    RoteiroEstruturadoInput,
)
from personas_sinteticas_quali.dependencies import (  # noqa: E402
    get_entrevista_service_factory,
    get_grupo_service_factory,
    get_llm,
    get_questionario_service,
)

TENANT = "11111111-1111-1111-1111-111111111111"
HEADERS = {"x-user-sub": "22222222-2222-2222-2222-222222222222", "x-tenant-id": TENANT}


class _DirectoryVazio:
    async def mjv_atribuido(self, *_a):
        return False

    async def customer_default_mjv(self, *_a):
        return None


class _GrupoQueQuebra:
    async def obter_do_tenant(self, *_a):
        raise RuntimeError("banco fora")


class _SemRascunho:
    async def salvar_questionario_rascunho(self, *_a):
        return False


def _app(llm, repo):
    app = FastAPI()
    app.include_router(questionarios.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[get_llm] = lambda: llm
    app.dependency_overrides[get_questionario_service] = QuestionarioService
    app.dependency_overrides[get_grupo_service_factory] = lambda: lambda: GrupoService(_UoW(repo))
    # A gravação no rascunho tem teste próprio (test_questionario_no_rascunho.py).
    app.dependency_overrides[get_entrevista_service_factory] = lambda: lambda: _SemRascunho()
    return app


async def _post(app, body):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        return await c.post("/personas/questionarios/gerar", json=body, headers=HEADERS)


async def test_rota_sem_foco_mantem_o_roteiro_generico():
    legado = RoteiroEstruturadoInput(
        blocos=[BlocoRoteiroInput(titulo_bloco="Aquecimento", perguntas=["Como é seu dia?"])]
    )
    llm = FakeLLMClient(on_structured=_respostas({RoteiroEstruturadoInput: legado}))

    r = await _post(_app(llm, _GrupoRepo(None)), {"objetivo": "obj", "grupo_id": "g1"})

    assert r.status_code == 200, r.text
    assert r.json()["blocos"][0]["titulo_bloco"] == "Aquecimento"
    assert r.json()["foco"] is None
    assert [m for _, m in llm.structured_calls] == [RoteiroEstruturadoInput]


async def test_rota_com_foco_le_o_grupo_e_devolve_a_introducao():
    grupo = GrupoPersona(
        id="g1", label="Jovens", tipo="b2b", user_id="u", criado_em="x",
        briefing={"contexto": "Plataforma de frete."},
    )
    repo = _GrupoRepo(grupo)
    llm = FakeLLMClient(on_structured=_respostas({GuiaValidacao: GUIA_VALIDACAO}))

    r = await _post(
        _app(llm, repo), {"objetivo": "obj", "grupo_id": "g1", "foco": "percepcao_marca"}
    )

    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["foco"] == "percepcao_marca"
    assert corpo["introducao"] == "Vamos conversar sobre a marca Mercadinho."
    assert corpo["guia"]["blocos_perguntas"]
    assert repo.pedidos == [("g1", TENANT)]
    assert "Plataforma de frete." in _user(llm, 0) and "[Tipo Perfil]: B2B" in _user(llm, 0)


async def test_rota_com_grupo_ilegivel_gera_mesmo_assim():
    llm = FakeLLMClient(on_structured=_respostas({GuiaValidacao: GUIA_VALIDACAO}))

    r = await _post(
        _app(llm, _GrupoQueQuebra()),
        {"objetivo": "obj", "grupo_id": "g1", "grupo_nome": "Do front", "foco": "proposta_valor"},
    )

    assert r.status_code == 200, r.text
    assert "[Nome do Grupo]: Do front" in _user(llm, 0)


async def test_rota_com_texto_que_nao_e_chave_segue_o_roteiro_generico():
    """O rótulo do card, ou qualquer texto que não seja uma das quatro chaves, não
    escolhe processo: vai ao roteiro genérico como a linha FOCO DA PESQUISA."""
    legado = RoteiroEstruturadoInput(
        blocos=[BlocoRoteiroInput(titulo_bloco="Aquecimento", perguntas=["Como é seu dia?"])]
    )
    llm = FakeLLMClient(on_structured=_respostas({RoteiroEstruturadoInput: legado}))

    r = await _post(_app(llm, _GrupoRepo(None)), {"objetivo": "obj", "foco": "Percepção de marca"})

    assert r.status_code == 200, r.text
    assert r.json()["foco"] is None
    assert [m for _, m in llm.structured_calls] == [RoteiroEstruturadoInput]
    assert "FOCO DA PESQUISA: Percepção de marca" in _user(llm, 0)


async def test_rota_sem_foco_com_grupo_ilegivel_gera_mesmo_assim():
    """Sem foco, o roteiro lê o grupo (PC-11), mas a falha do banco não o impede: o
    serviço que quebra ao ser montado vira só o nome do grupo."""
    legado = RoteiroEstruturadoInput(
        blocos=[BlocoRoteiroInput(titulo_bloco="Aquecimento", perguntas=["Como é seu dia?"])]
    )
    llm = FakeLLMClient(on_structured=_respostas({RoteiroEstruturadoInput: legado}))
    app = _app(llm, _GrupoRepo(None))

    def _quebra():
        raise RuntimeError("banco fora")

    app.dependency_overrides[get_grupo_service_factory] = lambda: _quebra
    r = await _post(app, {"objetivo": "obj", "grupo_id": "g1", "grupo_nome": "Do front"})

    assert r.status_code == 200, r.text
    assert "PÚBLICO/GRUPO ENTREVISTADO: Do front" in _user(llm, 0)
    assert "DADOS DO GRUPO" not in _user(llm, 0)


async def test_rota_sem_foco_le_os_dados_do_grupo():
    """PC-11: o roteiro genérico usa resumo, tipo, atributos e contexto do grupo."""
    grupo = GrupoPersona(
        id="g1", label="Aposentados", tipo="b2c", user_id="u", criado_em="x",
        description="Aposentados que recebem pelo banco.",
        attributes={"renda": "até 2 salários"},
        briefing={"contexto": "Conta do aposentado com cartão consignado."},
    )
    legado = RoteiroEstruturadoInput(
        blocos=[BlocoRoteiroInput(titulo_bloco="Aquecimento", perguntas=["Como é seu dia?"])]
    )
    llm = FakeLLMClient(on_structured=_respostas({RoteiroEstruturadoInput: legado}))

    r = await _post(_app(llm, _GrupoRepo(grupo)), {"objetivo": "obj", "grupo_id": "g1"})

    assert r.status_code == 200, r.text
    prompt = _user(llm, 0)
    assert "PÚBLICO/GRUPO ENTREVISTADO: Aposentados" in prompt
    assert "- Resumo do grupo: Aposentados que recebem pelo banco." in prompt
    assert "- Tipo de público: B2C" in prompt
    assert "- Atributos do público:" in prompt
    assert "- Contexto do produto ou serviço: Conta do aposentado com cartão consignado." in prompt


async def test_rota_sem_foco_e_sem_grupo_nao_le_o_banco():
    legado = RoteiroEstruturadoInput(
        blocos=[BlocoRoteiroInput(titulo_bloco="Aquecimento", perguntas=["Como é seu dia?"])]
    )
    llm = FakeLLMClient(on_structured=_respostas({RoteiroEstruturadoInput: legado}))
    app = _app(llm, _GrupoRepo(None))

    def _nao_monte():
        raise AssertionError("o GrupoService não devia ser montado")

    app.dependency_overrides[get_grupo_service_factory] = lambda: _nao_monte
    r = await _post(app, {"objetivo": "obj", "grupo_nome": "Só o nome"})

    assert r.status_code == 200, r.text
    assert "DADOS DO GRUPO" not in _user(llm, 0)


# --- borda HTTP em SSE (/gerar/stream) ---------------------------------------

import asyncio  # noqa: E402
import json  # noqa: E402
from types import SimpleNamespace  # noqa: E402

PESQUISA_ID = "f6aba987-559e-4b90-9ab5-ccdd5b7f701f"


@pytest.fixture
def _heartbeat_curto(monkeypatch):
    """Ping a cada 50ms, e sem montar o Settings do ambiente."""
    monkeypatch.setattr(
        questionarios, "get_settings", lambda: SimpleNamespace(sse_heartbeat_interval_seconds=0.05)
    )


class _LLMLento(SpyUsageLLMClient):
    """Cada chamada estruturada demora: o stream tem de pingar enquanto espera."""

    async def structured(self, messages, response_model, **kw):
        await asyncio.sleep(0.12)
        return await super().structured(messages, response_model, **kw)


async def _post_stream(app, body):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        return await c.post("/personas/questionarios/gerar/stream", json=body, headers=HEADERS)


def _eventos(texto: str) -> list[dict]:
    return [json.loads(linha[5:]) for linha in texto.splitlines() if linha.startswith("data:")]


async def test_stream_do_exploratorio_pinga_e_termina_em_concluido(_heartbeat_curto):
    """O caso do 504: exploração livre são três chamadas LLM em série. Com o ping,
    a conexão nunca fica muda; o roteiro chega no evento terminal `concluido`."""
    llm = _LLMLento(
        on_structured=_respostas(
            {PerguntasPesquisa: PERGUNTAS, TopicosChave: TOPICOS, GuiaExploratorio: GUIA_EXPLORATORIO}
        )
    )

    r = await _post_stream(
        _app(llm, _GrupoRepo(None)),
        {"objetivo": "obj", "grupo_id": "g1", "foco": "exploracao_livre", "pesquisa_id": PESQUISA_ID},
    )

    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/event-stream")
    assert ": ping" in r.text
    eventos = _eventos(r.text)
    assert [e["tipo"] for e in eventos] == ["concluido"]
    roteiro = eventos[0]["roteiro"]
    assert roteiro["foco"] == "exploracao_livre"
    assert [b["titulo_bloco"] for b in roteiro["blocos"]] == ["Aquecimento", "Tópico 1", "Encerramento"]
    # O custo das três chamadas continua agregado na pesquisa do grupo.
    assert llm.correlation_ids == [PESQUISA_ID] * 3
    assert llm.operations == [OP_QUALI_QUESTIONNAIRE] * 3


async def test_stream_com_falha_do_llm_emite_erro_sem_vazar_a_causa(_heartbeat_curto):
    def _quebra(_messages, _modelo):
        raise RuntimeError("deployment gpt-x em https://provider.example falhou")

    r = await _post_stream(
        _app(FakeLLMClient(on_structured=_quebra), _GrupoRepo(None)),
        {"objetivo": "obj", "foco": "exploracao_livre"},
    )

    assert r.status_code == 200
    assert _eventos(r.text) == [{"tipo": "erro", "mensagem": "Falha ao gerar questionário."}]
    assert "provider" not in r.text and "gpt" not in r.text


async def test_rota_json_com_falha_do_llm_nao_vaza_a_causa():
    def _quebra(_messages, _modelo):
        raise RuntimeError("deployment gpt-x em https://provider.example falhou")

    r = await _post(_app(FakeLLMClient(on_structured=_quebra), _GrupoRepo(None)), {"objetivo": "obj"})

    assert r.status_code == 502
    assert r.json() == {"detail": "Falha ao gerar questionário."}
