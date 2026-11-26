"""Briefing do grupo na Fase 2 da geração de personas (BG-01..06, BG-09).

O relatório de LLM do grupo «Teste 3 bradesco dos velhinhos» mostrou que a Fase 2
(`_gerar_perfis_basicos`) não via o briefing, o resumo nem o contexto, que as
porcentagens dos chips viravam 1/1/1 e que a Fase 1 perdia renda/filhos/gerações/
regiões/bairros. Estes testes fixam o contrato novo, inclusive a paridade do
prompt com a cópia da layer da lambda (carregada por caminho, via importlib).
"""

from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali import dependencies as deps
from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.routes import personas as rotas_personas
from personas_sinteticas_quali.adapters.http.routes import (
    personas_gerar_stream as rota_stream,
)
from personas_sinteticas_quali.adapters.http.schemas import GeradorPayload, OrquestracaoPayload
from personas_sinteticas_quali.application.geracao import schemas_v3 as sc
from personas_sinteticas_quali.application.geracao.gerador_personas import (
    GeradorPersonas,
    _cotas_por_tag,
    montar_bloco_distribuicao,
    montar_prompt_perfis,
)
from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.application.persona_generation import PersonaGenerationService

# --- entradas ----------------------------------------------------------------

BRIEFING = (
    "QUEM SÃO: clientes Bradesco 60+, banco principal, porta de entrada pela agência. "
    "Os 80+ vivem só da aposentadoria."
)
RESUMO = "Aposentados e pré-aposentados, correntistas antigos, desconfiados do digital."
CONTEXTO = "Bradesco quer entender a visão do banco entre clientes maduros."

ATRIBUTOS_COM_PCT = {
    "tipo_publico": "B2C",
    "categorias": [
        {
            "id": "demograficos",
            "nome": "Demográficos",
            "atributos": [
                {
                    "id": "faixa_etaria",
                    "nome": "Idade Mínima/Máxima",
                    "tags": ["60 a 69 anos (56%)", "70 a 79 anos (31%)", "80 anos ou mais (13%)"],
                },
                {"id": "genero", "nome": "Gênero", "tags": ["Feminino (60%)", "Masculino (40%)"]},
                # Sem porcentagem: fica fora da distribuição-alvo.
                {"id": "classe_social", "nome": "Classe Social", "tags": ["B1", "B2", "C1"]},
                {
                    "id": "renda_familiar",
                    "nome": "Renda Familiar",
                    "tags": ["R$ 8,1 mil a R$ 15 mil", "R$ 15 mil a R$ 25,2 mil"],
                },
            ],
        },
        {
            "id": "comportamentais",
            "nome": "Comportamentais",
            "atributos": [
                {
                    "id": "canal_preferido",
                    "nome": "Canal preferido",
                    "tags": ["Agência (70%)", "App (30%)"],
                }
            ],
        },
    ],
}


def _copia(obj):
    return json.loads(json.dumps(obj))


# --- BG-03: blocos condicionais ------------------------------------------------

def test_prompt_sem_briefing_nem_contexto_nao_tem_blocos_nem_frase_do_contexto():
    _system, user = montar_prompt_perfis({"tipo_publico": "B2C"}, 3, "B2C")

    assert "PERFIL DAS PERSONAS" not in user
    assert "RESUMO DO GRUPO" not in user
    assert "CONTEXTO DO PRODUTO/SERVIÇO" not in user
    assert "COMO USAR O BRIEFING" not in user
    assert "Utilize o Contexto do Produto/Serviço" not in user
    assert "DISTRIBUIÇÃO-ALVO" not in user


def test_prompt_com_tudo_tem_os_tres_blocos_e_a_regra_de_conflito():
    _system, user = montar_prompt_perfis(
        _copia(ATRIBUTOS_COM_PCT), 3, "B2C",
        perfil_grupo=BRIEFING, resumo_grupo=RESUMO, contexto_produto=CONTEXTO,
    )

    assert f"**PERFIL DAS PERSONAS (briefing do grupo):**\n{BRIEFING}" in user
    assert f"**RESUMO DO GRUPO:**\n{RESUMO}" in user
    assert f"**CONTEXTO DO PRODUTO/SERVIÇO:**\n{CONTEXTO}" in user
    assert "em caso de conflito entre o briefing e os atributos, valem os atributos" in user
    assert "Utilize o Contexto do Produto/Serviço apenas como contexto de fundo." in user


@pytest.mark.parametrize(
    "kwargs, presentes, ausentes",
    [
        ({"perfil_grupo": BRIEFING}, ["PERFIL DAS PERSONAS", "COMO USAR O BRIEFING"],
         ["RESUMO DO GRUPO", "CONTEXTO DO PRODUTO/SERVIÇO", "Utilize o Contexto"]),
        ({"resumo_grupo": RESUMO}, ["RESUMO DO GRUPO", "COMO USAR O BRIEFING"],
         ["PERFIL DAS PERSONAS", "CONTEXTO DO PRODUTO/SERVIÇO", "Utilize o Contexto"]),
        # Só contexto: sem briefing não há regra de conflito a dar.
        ({"contexto_produto": CONTEXTO}, ["CONTEXTO DO PRODUTO/SERVIÇO", "Utilize o Contexto"],
         ["PERFIL DAS PERSONAS", "RESUMO DO GRUPO", "COMO USAR O BRIEFING"]),
        # Só espaço em branco conta como ausente.
        ({"perfil_grupo": "   ", "resumo_grupo": "", "contexto_produto": None}, [],
         ["PERFIL DAS PERSONAS", "RESUMO DO GRUPO", "CONTEXTO DO PRODUTO/SERVIÇO",
          "COMO USAR O BRIEFING", "Utilize o Contexto"]),
    ],
)
def test_cada_bloco_so_aparece_com_valor(kwargs, presentes, ausentes):
    _system, user = montar_prompt_perfis({"tipo_publico": "B2C"}, 2, "B2C", **kwargs)
    for trecho in presentes:
        assert trecho in user
    for trecho in ausentes:
        assert trecho not in user


# --- BG-05: cotas por porcentagem ----------------------------------------------

def test_cotas_por_maior_resto_56_31_13_com_3_personas():
    tags = ["60 a 69 anos (56%)", "70 a 79 anos (31%)", "80 anos ou mais (13%)"]
    assert _cotas_por_tag(tags, 3) == [
        ("60 a 69 anos", 2), ("70 a 79 anos", 1), ("80 anos ou mais", 0),
    ]


def test_cotas_sem_porcentagem_dividem_igual_como_o_round_robin():
    assert _cotas_por_tag(["A", "B", "C"], 4) == [("A", 2), ("B", 1), ("C", 1)]


def test_porcentagem_parcial_nao_vale_e_cai_no_round_robin():
    assert _cotas_por_tag(["A (90%)", "B"], 2) == [("A", 1), ("B", 1)]


def test_bloco_distribuicao_so_com_porcentagem_e_sem_os_numeros_nos_valores():
    bloco = montar_bloco_distribuicao(ATRIBUTOS_COM_PCT, 3)

    assert "- Idade Mínima/Máxima: 2× 60 a 69 anos, 1× 70 a 79 anos" in bloco
    assert "- Gênero: 2× Feminino, 1× Masculino" in bloco
    assert "- Canal preferido: 2× Agência, 1× App" in bloco
    assert "80 anos ou mais" not in bloco  # cota 0 é omitida
    assert "Classe Social" not in bloco  # sem porcentagem fica com a LLM
    assert "%)" not in bloco


def test_correcao_aplica_a_cota_e_nunca_grava_a_porcentagem():
    gerador = GeradorPersonas(camada=SimpleNamespace(model="dummy"))
    # Todos fora do público: idade 30, gênero inválido, comportamental ausente.
    perfis = [
        {"nome_completo": f"P{i}", "idade": 30, "genero": "X", "classe_social": "A"}
        for i in range(3)
    ]

    gerador._validar_e_corrigir_perfis(perfis, _copia(ATRIBUTOS_COM_PCT))

    # 56/31/13 com 3 → faixas 60-69, 60-69, 70-79 (idade 30 é clampada ao mínimo).
    assert [p["idade"] for p in perfis] == [60, 60, 70]
    assert [p["genero"] for p in perfis] == ["Feminino", "Feminino", "Masculino"]
    assert [p["atributos_comportamentais"][0]["valor"] for p in perfis] == [
        "Agência", "Agência", "App",
    ]
    assert "%" not in json.dumps(perfis, ensure_ascii=False)


def test_valor_comportamental_com_porcentagem_da_llm_e_recopiado_limpo():
    gerador = GeradorPersonas(camada=SimpleNamespace(model="dummy"))
    perfis = [{"nome_completo": "P", "atributos_comportamentais": [
        {"id": "canal_preferido", "valor": "App (30%)"},
    ]}]

    gerador._validar_e_corrigir_perfis(perfis, _copia(ATRIBUTOS_COM_PCT))

    assert perfis[0]["atributos_comportamentais"][0]["valor"] == "App"


# --- BG-06: adapter leva os 5 campos, a correção não os aplica ------------------

def _v3_briefing():
    return {
        "metadata": {
            "nome_grupo": "Bradesco 60+",
            "quantidade_personas": 3,
            "resumo_grupo": RESUMO,
            "contexto_product_servico": CONTEXTO,
            "tipo_publico": "B2C",
        },
        "demografia": {
            "genero": ["Feminino (60%)", "Masculino (40%)"],
            "faixas_etarias": ["60 a 69 anos (56%)", "70 a 79 anos (31%)", "80 anos ou mais (13%)"],
            "geracoes": ["Baby Boomers"],
            "classes_sociais": ["B1", "B2"],
            "renda_familiar": ["R$ 8,1 mil a R$ 15 mil"],
            "ocupacoes": ["Aposentado"],
            "localizacoes": {
                "regioes": ["Sudeste"],
                "cidades": ["São Paulo, SP"],
                "bairros": ["Mooca", "Tatuapé"],
            },
            "escolaridade": ["Ensino Médio"],
            "estado_civil": ["Casado"],
            "presenca_de_filhos": ["Filhos adultos (80%)", "Sem filhos (20%)"],
        },
        "atributos_comportamentais": [],
        "b2b": {"setor_atividade": ["N/A"], "porte_empresa": ["N/A"], "cargos": ["N/A"],
                "autoridade_decisao": ["N/A"]},
    }


def _demo_por_id(atributos):
    cat = next(c for c in atributos["categorias"] if c["id"] == "demograficos")
    return {a["id"]: a for a in cat["atributos"]}


def test_adapter_leva_renda_filhos_geracoes_regioes_e_bairros():
    legado = GeradorPersonas._adapter_v3_to_legacy(_v3_briefing(), "B2C", 3)
    demo = _demo_por_id(legado)

    assert demo["renda_familiar"]["tags"] == ["R$ 8,1 mil a R$ 15 mil"]
    assert demo["presenca_de_filhos"]["tags"] == ["Filhos adultos (80%)", "Sem filhos (20%)"]
    assert demo["geracoes"]["tags"] == ["Baby Boomers"]
    assert demo["regioes"]["tags"] == ["Sudeste"]
    assert demo["bairros"]["tags"] == ["Mooca", "Tatuapé"]
    assert demo["presenca_de_filhos"]["nome"] == "Presença de Filhos"


def test_adapter_omite_os_informativos_vazios():
    v3 = _v3_briefing()
    v3["demografia"]["geracoes"] = []
    v3["demografia"]["localizacoes"]["bairros"] = ["  "]
    demo = _demo_por_id(GeradorPersonas._adapter_v3_to_legacy(v3, "B2C", 3))

    assert "geracoes" not in demo
    assert "bairros" not in demo


def test_normalizacao_mantem_os_informativos_depois_dos_canonicos():
    gerador = GeradorPersonas(camada=SimpleNamespace(model="dummy"))
    legado = GeradorPersonas._adapter_v3_to_legacy(_v3_briefing(), "B2C", 3)

    normalizado = gerador._normalizar_demograficos(legado, "B2C")
    ids = [a["id"] for a in normalizado["categorias"][1]["atributos"]]

    assert ids[-5:] == ["renda_familiar", "presenca_de_filhos", "geracoes", "regioes", "bairros"]


def test_correcao_nao_sobrescreve_renda_nem_vira_custom():
    gerador = GeradorPersonas(camada=SimpleNamespace(model="dummy"))
    legado = GeradorPersonas._adapter_v3_to_legacy(_v3_briefing(), "B2C", 3)
    atributos = gerador._normalizar_demograficos(legado, "B2C")
    atributos.pop("_v3_briefing")
    perfis = [{"nome_completo": "Ana", "idade": 65, "genero": "Feminino",
               "renda_familiar": "R$ 9.800", "bairro": "Pinheiros"}]

    gerador._validar_e_corrigir_perfis(perfis, atributos)

    assert perfis[0]["renda_familiar"] == "R$ 9.800"
    assert perfis[0]["bairro"] == "Pinheiros"
    assert "atributos_demograficos" not in perfis[0]
    demo_custom, _ = GeradorPersonas._extrair_atributos_customizados(atributos)
    assert demo_custom == []


# --- BG-01/02/04: repasse pelo gerar_direto_sse ---------------------------------

def _persona_v3(nome):
    return sc.PersonaIndividualV3(
        demografia=sc.DemografiaIndividualV3(
            nome_completo=nome, idade=65, genero="Feminino", profissao="Aposentada",
            cidade="São Paulo", estado="SP", escolaridade="Ensino Médio",
            estado_civil="Casado", classe_social="B1", renda_familiar="R$ 9.800",
            bairro="Mooca", cargo="N/A", tem_filhos=True, numero_filhos=2,
        ),
        narrativa=sc.NarrativaV3(frase_axioma="a", descricao="d", ganhos=[], dores=[],
                                 necessidades=[]),
        atributos_comportamentais=[],
        b2b=sc.B2BPersonaV3(caracteristicas_empresa="N/A",
                            responsabilidades_profissionais="N/A", processo_decisao="N/A",
                            exposicao_risco="N/A", ambicao_evolucao="N/A"),
    )


class _LLMQueGuardaOPrompt:
    model = "gpt-4o"

    def __init__(self, n):
        self._n = n
        self.prompts = []

    async def structured(self, messages, response_model, **kw):
        self.prompts.append(messages)
        return sc.ListaPersonasV3(personas=[_persona_v3(f"P{i}") for i in range(self._n)])


class _ServicoQueGuardaOsPerfis(PersonaGenerationService):
    def __init__(self):
        super().__init__(lambda: None, concurrency=2)
        self.perfis = []

    async def _worker_persona(self, i, perfil, total, instrucoes, llm, grupo_final,
                              user_id, queue, **kw):
        self.perfis.append(perfil)
        await queue.put({"_interno": True, "tipo": "resultado", "id": f"p{i}", "nome": "P"})
        await queue.put(None)


async def test_gerar_direto_leva_briefing_ao_prompt_e_carimba_os_perfis():
    svc = _ServicoQueGuardaOsPerfis()
    llm = _LLMQueGuardaOPrompt(2)

    async for _ in svc.gerar_direto_sse(
        2, BRIEFING, llm=llm, atributos={"tipo_publico": "B2C"}, grupo="Bradesco 60+",
        resumo_grupo=RESUMO, resumo_contexto_produto=CONTEXTO,
    ):
        pass

    user = llm.prompts[0][1]["content"]
    assert BRIEFING in user and RESUMO in user
    # Sem `contexto_produto`, vale o resumo do contexto da Fase 1.
    assert f"**CONTEXTO DO PRODUTO/SERVIÇO:**\n{CONTEXTO}" in user
    assert len(svc.perfis) == 2
    for perfil in svc.perfis:
        assert perfil["perfil_grupo"] == BRIEFING
        assert perfil["resumo_grupo"] == RESUMO
        assert perfil["contexto_produto_servico"] == CONTEXTO
        # Sem `nome_grupo` no payload, cai no nome do grupo.
        assert perfil["nome_grupo"] == "Bradesco 60+"


async def test_contexto_digitado_vence_o_resumo_da_fase_1():
    svc = _ServicoQueGuardaOsPerfis()
    llm = _LLMQueGuardaOPrompt(1)

    async for _ in svc.gerar_personas_sse(
        1, BRIEFING, llm=llm, contexto_produto="digitado", nome_grupo="Nome da Fase 1",
        resumo_contexto_produto="resumo",
    ):
        pass

    assert svc.perfis[0]["contexto_produto_servico"] == "digitado"
    assert svc.perfis[0]["nome_grupo"] == "Nome da Fase 1"
    assert "**CONTEXTO DO PRODUTO/SERVIÇO:**\ndigitado" in llm.prompts[0][1]["content"]


class _UowDosPreviews:
    def __init__(self, previews):
        self.previews = SimpleNamespace(listar=self._listar, limpar=self._limpar)
        self._previews = previews

    async def _listar(self, user_id):
        return self._previews

    async def _limpar(self, user_id):
        return None

    async def commit(self):
        return None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False


async def test_confirmar_preview_carimba_o_briefing_so_se_faltar():
    previews = [
        SimpleNamespace(perfil={"nome_completo": "Antigo"}, instrucoes=BRIEFING, grupo="G"),
        SimpleNamespace(perfil={"nome_completo": "Novo", "perfil_grupo": "já tinha"},
                        instrucoes=BRIEFING, grupo="G"),
    ]
    svc = _ServicoQueGuardaOsPerfis()
    svc._uow_factory = lambda: _UowDosPreviews(previews)

    async for _ in svc.confirmar_preview_sse("u1", llm=SimpleNamespace(model="fake")):
        pass

    assert [p["perfil_grupo"] for p in svc.perfis] == [BRIEFING, "já tinha"]
    assert "perfil_grupo" not in previews[0].perfil  # não muta o preview gravado


# --- BG-01: contrato do payload e repasse pelas rotas ---------------------------

def test_payloads_aceitam_os_opcionais_novos_e_o_formato_antigo():
    antigo = GeradorPayload(quantidade=1, instrucoes="i")
    assert antigo.resumo_grupo is None and antigo.resumo_contexto_produto is None
    novo = GeradorPayload(quantidade=1, instrucoes="i", resumo_grupo="r",
                          resumo_contexto_produto="c", nome_grupo="n")
    assert (novo.resumo_grupo, novo.resumo_contexto_produto) == ("r", "c")
    orq = OrquestracaoPayload(quantidade=1, instrucoes="i", resumo_grupo="r",
                              nome_grupo="n", resumo_contexto_produto="c")
    assert (orq.resumo_grupo, orq.nome_grupo, orq.resumo_contexto_produto) == ("r", "n", "c")


class _GenFake:
    def __init__(self):
        self.kw = None

    def gerar_direto_sse(self, quantidade, instrucoes, **kw):
        self.kw = kw

        async def _vazio():
            if False:  # pragma: no cover
                yield ""
        return _vazio()


def _settings():
    from personas_sinteticas_quali.config import Settings

    return Settings(_env_file=None, database_url="postgresql://u:p@h/db",
                    api_app_internal_url="http://api-app.test:3001")


class _DirectoryVazio:
    async def mjv_atribuido(self, *_a):
        return False

    async def customer_default_mjv(self, *_a):
        return None


_CAMPOS_NOVOS = {"resumo_grupo": RESUMO, "nome_grupo": "Bradesco 60+",
                 "resumo_contexto_produto": CONTEXTO}


async def test_rota_gerar_direto_repassa_os_campos_novos(monkeypatch):
    monkeypatch.setattr(rotas_personas, "get_settings", _settings)
    gen = _GenFake()
    app = FastAPI()
    app.include_router(rotas_personas.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[deps.get_llm] = lambda: SimpleNamespace(model="fake")
    app.dependency_overrides[deps.get_persona_generation_service] = lambda: gen

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        r = await c.post(
            "/personas/gerar-direto",
            json={"quantidade": 1, "instrucoes": BRIEFING, **_CAMPOS_NOVOS},
            headers={"x-user-sub": "u1", "x-tenant-id": "t1"},
        )

    assert r.status_code == 200
    assert {k: gen.kw[k] for k in _CAMPOS_NOVOS} == _CAMPOS_NOVOS


@pytest.mark.parametrize("payload_extra, esperado", [
    (_CAMPOS_NOVOS, _CAMPOS_NOVOS),
    # Ticket emitido antes do deploy: sem os campos, chega `None`.
    ({}, {k: None for k in _CAMPOS_NOVOS}),
])
async def test_rota_stream_repassa_os_campos_do_ticket(monkeypatch, payload_extra, esperado):
    monkeypatch.setattr(rota_stream, "get_settings", _settings)
    gen = _GenFake()

    class _TicketFake:
        async def validar_e_carregar(self, ticket):
            return "u1", "t1", "jti", {"quantidade": 1, "instrucoes": BRIEFING, **payload_extra}

        @staticmethod
        def user_name_do_payload(payload):
            return None

    app = FastAPI()
    app.include_router(rota_stream.router, prefix="/personas")
    app.dependency_overrides[deps.get_gerar_direto_stream_service] = _TicketFake
    app.dependency_overrides[deps.get_llm] = lambda: SimpleNamespace(model="fake")
    app.dependency_overrides[deps.get_persona_generation_service] = lambda: gen

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        r = await c.get("/personas/gerar-direto/stream", params={"ticket": "x"})

    assert r.status_code == 200
    assert {k: gen.kw[k] for k in _CAMPOS_NOVOS} == esperado


async def test_orquestracao_publica_os_campos_novos_para_a_lambda():
    enviados = []

    class _Fila:
        async def enviar(self, payload):
            enviados.append(payload)

    svc = OrquestracaoService(_Fila(), object(), lambda: None)
    await svc.solicitar(quantidade=1, instrucoes=BRIEFING, grupo="G", grupo_id=None,
                        atributos=None, contexto_produto=None, user_id="u1", **_CAMPOS_NOVOS)

    assert {k: enviados[0][k] for k in _CAMPOS_NOVOS} == _CAMPOS_NOVOS


# --- BG-09: paridade do prompt API × layer da lambda ----------------------------

_LAYER = (
    Path(__file__).resolve().parents[4]
    / "apps/microservices/layers/aira-persona-domain-layer/python/gerador_personas.py"
)


@pytest.fixture(scope="module")
def layer():
    """Carrega a cópia da layer por caminho, com nome próprio (não colide com o
    `gerador_personas` da API). A layer importa os irmãos pelo nome
    (`import coerencia_perfil`), então a pasta dela entra no `sys.path` só
    durante a carga."""
    spec = importlib.util.spec_from_file_location("_layer_gerador_personas", _LAYER)
    modulo = importlib.util.module_from_spec(spec)
    sys.path.insert(0, str(_LAYER.parent))
    try:
        spec.loader.exec_module(modulo)
    finally:
        sys.path.remove(str(_LAYER.parent))
    return modulo


_CASOS_PARIDADE = [
    ({"tipo_publico": "B2C"}, 3, "B2C", {}),
    (None, 1, "B2C", {}),
    (ATRIBUTOS_COM_PCT, 3, "B2C",
     {"perfil_grupo": BRIEFING, "resumo_grupo": RESUMO, "contexto_produto": CONTEXTO}),
    (ATRIBUTOS_COM_PCT, 7, "B2B", {"contexto_produto": CONTEXTO}),
    ({"tipo_publico": "B2C", "_v3_briefing": _v3_briefing()}, 2, "B2C",
     {"resumo_grupo": RESUMO}),
]


@pytest.mark.parametrize("atributos, quantidade, tipo, kwargs", _CASOS_PARIDADE)
def test_paridade_do_prompt_da_fase2_com_a_layer(layer, atributos, quantidade, tipo, kwargs):
    api = montar_prompt_perfis(_copia(atributos), quantidade, tipo, **kwargs)
    lambda_ = layer.montar_prompt_perfis(_copia(atributos), quantidade, tipo, **kwargs)
    assert api == lambda_


def test_paridade_das_cotas_com_a_layer(layer):
    for tags in (["60 a 69 anos (56%)", "70 a 79 anos (31%)", "80 anos ou mais (13%)"],
                 ["A", "B", "C"], ["A (90%)", "B"], ["X (33,3%)", "Y (66,7%)"]):
        for n in (1, 3, 5, 10):
            assert _cotas_por_tag(tags, n) == layer._cotas_por_tag(tags, n)


def test_layer_e_api_chamam_a_llm_com_o_mesmo_prompt(layer):
    """Além da função pura: o que de fato vai à LLM nas duas versões é o mesmo."""
    kwargs = {"perfil_grupo": BRIEFING, "resumo_grupo": RESUMO, "contexto_produto": CONTEXTO}

    llm_api = _LLMQueGuardaOPrompt(3)
    gerador = GeradorPersonas(camada=SimpleNamespace(_llm=llm_api, model="x"))
    asyncio.run(gerador._gerar_perfis_basicos(3, atributos=_copia(ATRIBUTOS_COM_PCT), **kwargs))

    chamadas_layer = []

    def _structured(*, messages, response_model, temperature=None):
        chamadas_layer.append(messages)
        return layer.ListaPersonasV3.model_validate(
            {"personas": [_persona_v3(f"P{i}").model_dump() for i in range(3)]}
        )

    layer.gerar_perfis_basicos(
        3, _copia(ATRIBUTOS_COM_PCT), CONTEXTO,
        camada=SimpleNamespace(_llm_structured=_structured),
        perfil_grupo=BRIEFING, resumo_grupo=RESUMO,
    )

    assert llm_api.prompts[0] == chamadas_layer[0]


# ── faixa etária aberta ("80 anos ou mais") ──────────────────────────────────

_FAIXAS = [
    ("60 a 69 anos", (60, 69)),
    ("80 anos ou mais", (80, 120)),
    ("80+", (80, 120)),
    ("Acima de 65 anos", (65, 120)),
    ("Mais de 70", (70, 120)),
    ("35 anos", (35, 35)),
]


@pytest.mark.parametrize("tag,esperado", _FAIXAS)
def test_faixa_etaria_aberta_nao_vira_idade_exata(tag, esperado):
    from personas_sinteticas_quali.application.geracao.gerador_personas import _parse_faixa_etaria

    assert _parse_faixa_etaria(tag) == esperado


@pytest.mark.parametrize("tag,esperado", _FAIXAS)
def test_faixa_etaria_paridade_layer(layer, tag, esperado):
    assert layer._parse_faixa_etaria(tag) == esperado


def test_persona_de_82_com_tag_80_ou_mais_nao_e_corrigida():
    from personas_sinteticas_quali.application.geracao.gerador_personas import GeradorPersonas

    perfil, relatorio = {"idade": 82}, []
    GeradorPersonas._corrigir_idade(perfil, 0, ["80 anos ou mais"], relatorio, "Ana")
    assert perfil["idade"] == 82 and relatorio == []
