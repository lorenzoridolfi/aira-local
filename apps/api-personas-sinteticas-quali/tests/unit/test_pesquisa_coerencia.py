"""Coerência da pesquisa quali (PC-02..PC-12): a persona e a síntese sabem do que é
a pesquisa, e a entrevista não perde persona por truncamento.

Sem banco e sem rede: UoW em memória, LLM dublê e sessão SQLAlchemy dublê.
"""

import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.adapters.llm import openai_client as mod_llm
from personas_sinteticas_quali.adapters.llm.openai_client import OpenAILLMClient
from personas_sinteticas_quali.adapters.persistence.repositories import (
    SQLAlchemyEntrevistaRepository,
)
from personas_sinteticas_quali.application import roteiro
from personas_sinteticas_quali.application.contexto_pesquisa import (
    ContextoDaPesquisa,
    bloco_contexto_sintese,
)
from personas_sinteticas_quali.application.entrevista_service import (
    EntrevistaService,
    neutralizar_tema_antigo,
)
from personas_sinteticas_quali.application.geracao.camada_psicografica import (
    CamadaPsicografica,
)
from personas_sinteticas_quali.application.sintese_service import SinteseService
from personas_sinteticas_quali.domain import (
    STATUS_CONCLUIDO,
    STATUS_CONCLUIDO_COM_ERROS,
    Persona,
)
from personas_sinteticas_quali.ports import RespostaTruncada

PROMPT_LONGO = "Você é Ana, 70 anos, aposentada. " + "x" * 150
INTRODUCAO = "O Banco Sereno lança a Conta Melhor Idade: sem tarifa e com gerente por telefone."
CONTEXTO_COMPLETO = ContextoDaPesquisa.de(
    objetivo="entender a confiança de aposentados no banco digital",
    foco="proposta_valor",
    introducao=INTRODUCAO,
    guia={
        "perguntas_pesquisa": ["O que faz o aposentado confiar num banco sem agência?"],
        "topicos_chave": [{"topico": "Confiança", "descricao": "o que dá segurança"}],
    },
)
DADOS_COM_GRUPO = {
    "contexto_produto_servico": "Conta digital para aposentados do INSS",
    "resumo_grupo": "Aposentados de baixa renda que recebem o benefício pelo banco",
    "perfil_grupo": "BRIEFING DO PUBLICO QUE NAO DEVE ENTRAR",
}
PERGUNTAS = [
    {"bloco": "Aquecimento", "pergunta": "Como é o seu dia?"},
    {"bloco": "Aquecimento", "pergunta": "Onde você recebe a aposentadoria?"},
    {"bloco": "Conceito", "pergunta": "O que achou da proposta?"},
]


def _user(msgs) -> str:
    return msgs[-1]["content"]


# ── PC-02: regras sem exemplos e sem obrigação ───────────────────────────────

_PROIBIDOS = ("playlist", "nem sei o nome certo", "pelo menos uma", "pelo menos um ", "(obrigatórias)")


@pytest.mark.parametrize(
    "texto",
    [
        _user(EntrevistaService._montar_mensagens(PROMPT_LONGO, {}, PERGUNTAS[:1])),
        roteiro.montar_prompt_persona({"prompt_simulacao": PROMPT_LONGO}, PERGUNTAS[:1]),
        roteiro.montar_prompt_persona({}, PERGUNTAS[:1]),
    ],
    ids=["entrevista", "roteiro_calibrado", "roteiro_ficha"],
)
def test_regras_de_realismo_sem_exemplo_nem_obrigacao(texto):
    assert "ORIENTAÇÕES DE REALISMO" in texto
    assert "quando fizer sentido para esta persona" in texto
    for proibido in _PROIBIDOS:
        assert proibido not in texto


# ── PC-03/05: mensagem da entrevista ─────────────────────────────────────────


def test_mensagem_sem_contexto_fica_como_antes():
    msg = _user(EntrevistaService._montar_mensagens(PROMPT_LONGO, {}, PERGUNTAS[:1]))
    assert msg.startswith("Responda as perguntas abaixo como essa persona.")
    for secao in ("Foco da pesquisa", "MATERIAL APRESENTADO", "FUNDO", "ORIENTAÇÃO DE CONDUÇÃO"):
        assert secao not in msg


def test_mensagem_com_foco_material_guia_e_fundo_do_grupo():
    msgs = EntrevistaService._montar_mensagens(
        PROMPT_LONGO, DADOS_COM_GRUPO, PERGUNTAS[2:], contexto=CONTEXTO_COMPLETO,
    )
    msg = _user(msgs)

    assert msgs[0]["content"] == PROMPT_LONGO  # o contexto não vai no prompt da persona
    assert "Esta pesquisa quer entender: entender a confiança" in msg
    assert "Foco da pesquisa: Teste de Proposta de Valor / Conceito" in msg  # rótulo do FOCOS
    assert "Produto ou serviço em questão: Conta digital para aposentados do INSS" in msg
    assert "Sobre o grupo de que você faz parte: Aposentados de baixa renda" in msg
    assert "não precisa citar" in msg
    assert "BRIEFING DO PUBLICO" not in msg  # perfil_grupo fica de fora
    assert "O que faz o aposentado confiar num banco sem agência?" in msg
    assert "Confiança: o que dá segurança" in msg
    # O material é o que a persona "viu": vem depois do guia e antes das perguntas.
    assert msg.index("ORIENTAÇÃO DE CONDUÇÃO") < msg.index("MATERIAL APRESENTADO")
    assert msg.index(INTRODUCAO) < msg.index("Perguntas:")
    assert msg.index("MATERIAL APRESENTADO") < msg.index("Responda as perguntas abaixo")


def test_foco_desconhecido_entra_como_texto_livre():
    ctx = ContextoDaPesquisa.de(foco="Hábitos de pagamento")
    msg = _user(EntrevistaService._montar_mensagens(PROMPT_LONGO, {}, PERGUNTAS[:1], contexto=ctx))
    assert "Foco da pesquisa: Hábitos de pagamento" in msg


def test_fundo_do_grupo_tambem_dentro_do_perfil_basico():
    dados = {"perfil_basico": {"contexto_produto_servico": "Cartão consignado"}}
    msg = _user(EntrevistaService._montar_mensagens(PROMPT_LONGO, dados, PERGUNTAS[:1]))
    assert "Produto ou serviço em questão: Cartão consignado" in msg


def test_guia_do_exploratorio_traz_os_follow_ups_da_pergunta():
    guia = {
        "exploracao_principal": [{
            "topico_nome": "Conceito",
            "perguntas_amplas": [{
                "pergunta": "O que achou da proposta?",
                "follow_ups": ["O que te deixou com o pé atrás?"],
                "pergunta_de_pesquisa": "x",
            }],
        }],
    }
    ctx = ContextoDaPesquisa.de(guia=guia)
    msg = _user(EntrevistaService._montar_mensagens(PROMPT_LONGO, {}, PERGUNTAS[2:], contexto=ctx))
    assert 'Em "O que achou da proposta?": O que te deixou com o pé atrás?' in msg


def test_fallback_sem_prompt_calibrado_recebe_objetivo_e_material():
    """PC-06: o roteiro genérico (ficha montada) recebe o mesmo contexto."""
    msgs = EntrevistaService._montar_mensagens(
        None, {}, PERGUNTAS[2:], contexto=CONTEXTO_COMPLETO,
    )
    msg = _user(msgs)
    assert "Você é uma persona sintética" in msg
    assert "Esta pesquisa quer entender: entender a confiança" in msg
    assert msg.index(INTRODUCAO) < msg.index("Perguntas:")


# ── PC-12: tema antigo neutralizado ──────────────────────────────────────────


def test_neutraliza_o_tema_antigo_ancorado_no_template_mesmo_com_varias_linhas():
    prompt = (
        "INSTRUÇÕES DE COMPORTAMENTO:\n"
        "Você está participando de uma pesquisa qualitativa sobre Aposentados. Classe C.\n"
        "Moram em capitais.\n"
        "Responda como esta pessoa REAL responderia — não como uma IA \"perfeita\"."
    )
    novo = neutralizar_tema_antigo(prompt)
    assert "Você está participando de uma pesquisa qualitativa.\nResponda como esta pessoa REAL" in novo
    assert "Aposentados" not in novo and "capitais" not in novo


def test_neutraliza_sem_ancora_ate_o_fim_da_linha():
    assert neutralizar_tema_antigo("Foi uma pesquisa qualitativa sobre bancos.\nResto") == (
        "Foi uma pesquisa qualitativa.\nResto"
    )


def test_prompt_sem_tema_nao_muda():
    assert neutralizar_tema_antigo(PROMPT_LONGO) == PROMPT_LONGO


class _Personas:
    def __init__(self):
        self.gravados = []

    async def atualizar_calibracao(self, persona_id, dados, prompt):
        self.gravados.append((persona_id, prompt))


class _Uow:
    def __init__(self, personas=None, entrevistas=None):
        self.personas = personas or _Personas()
        self.entrevistas = entrevistas

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def commit(self):
        pass


async def test_persona_antiga_usa_o_prompt_salvo_neutralizado_sem_gravar_de_volta():
    salvo = (
        "Você é Ana. " + "x" * 120 + "\nVocê está participando de uma pesquisa qualitativa "
        "sobre Perfil do público.\nResponda como esta pessoa REAL responderia."
    )
    personas = _Personas()
    svc = EntrevistaService(None, lambda: _Uow(personas), max_workers=1)
    dados = {"prompt_simulacao": salvo}
    persona = Persona(id="p1", dados=dados, prompt_simulacao=salvo)

    usado = await svc._resolver_prompt_simulacao(
        persona, dados, CamadaPsicografica(llm=SimpleNamespace(model="dummy"))
    )

    assert "Perfil do público" not in usado
    assert "uma pesquisa qualitativa.\nResponda" in usado
    assert dados["prompt_simulacao"] == salvo  # nada regravado
    assert personas.gravados == []


# ── PC-09/10: entrevista por bloco ───────────────────────────────────────────


class _Entrevistas:
    def __init__(self):
        self.respostas: list[tuple[str, list]] = []
        self.status: dict[str, tuple] = {}
        self.processadas = 0
        self.final: dict = {}
        self.criadas: list = []

    async def criar_status_persona(self, _eid, pid, _nome):
        self.status[pid] = ("processando", None)

    async def atualizar_status_persona(self, _eid, pid, status, erro=None):
        self.status[pid] = (status, erro)

    async def inserir_respostas(self, _eid, pid, respostas):
        self.respostas.append((pid, respostas))

    async def incrementar_processadas(self, _eid):
        self.processadas += 1

    async def promover_ou_criar(self, entrevista):
        self.criadas.append(entrevista)
        return entrevista

    async def atualizar_status(self, _eid, **kw):
        self.final.update(kw)


class _PersonasRepo(_Personas):
    def __init__(self, personas):
        super().__init__()
        self._personas = personas

    async def para_entrevista(self, *_a):
        return self._personas


def _resposta_do_bloco(messages) -> str:
    """Responde, em JSON, as perguntas listadas no fim da mensagem."""
    linhas = _user(messages).split("Perguntas:\n", 1)[1].splitlines()
    return json.dumps([
        {"bloco": l.split("] ", 1)[0][1:], "pergunta": l.split("] ", 1)[1],
         "resposta": f"resp de {l.split('] ', 1)[1]}"}
        for l in linhas if l.strip()
    ], ensure_ascii=False)


class _LLM:
    model = "fake"

    def __init__(self, roteiro_de_respostas=None):
        # Lista de callables/strings/exceções consumidas em ordem; vazia → responde certo.
        self.fila = list(roteiro_de_respostas or [])
        self.chamadas: list[list] = []
        self.kwargs: list[dict] = []

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        self.chamadas.append(messages)
        self.kwargs.append(kw)
        item = self.fila.pop(0) if self.fila else _resposta_do_bloco
        if isinstance(item, BaseException):
            raise item
        return item(messages) if callable(item) else item


def _persona(pid="p1", dados=None):
    return Persona(id=pid, nome="Ana", dados=dados or {}, prompt_simulacao=PROMPT_LONGO)


async def _processar(llm, entrevistas=None, contexto=CONTEXTO_COMPLETO, dados=None):
    entrevistas = entrevistas or _Entrevistas()
    svc = EntrevistaService(None, lambda: _Uow(entrevistas=entrevistas), max_workers=1)
    res = await svc._processar_uma_persona(
        _persona(dados=dados), "e1", PERGUNTAS, False, llm,
        CamadaPsicografica(llm=SimpleNamespace(model="dummy")), contexto=contexto,
    )
    return res, entrevistas


async def test_uma_chamada_por_bloco_com_as_respostas_anteriores():
    llm = _LLM()
    res, entrevistas = await _processar(llm, dados=DADOS_COM_GRUPO)

    assert res["ok"] and res["blocos_com_erro"] == []
    assert len(llm.chamadas) == 2  # Aquecimento, Conceito
    primeira, segunda = _user(llm.chamadas[0]), _user(llm.chamadas[1])
    # Material, objetivo e foco em TODA chamada.
    for msg in (primeira, segunda):
        assert "MATERIAL APRESENTADO" in msg and "Esta pesquisa quer entender" in msg
        assert "Foco da pesquisa:" in msg
    assert "O QUE VOCÊ JÁ RESPONDEU" not in primeira
    assert "O QUE VOCÊ JÁ RESPONDEU NESTA ENTREVISTA" in segunda
    assert "R: resp de Onde você recebe a aposentadoria?" in segunda
    assert "Agora o bloco 2 de 2: Conceito." in segunda
    # Pede a checagem de truncamento ao cliente LLM.
    assert all(kw.get("exigir_completa") is True for kw in llm.kwargs)
    # Grava bloco a bloco, com a pergunta do roteiro.
    assert [[r["pergunta"] for r in rs] for _, rs in entrevistas.respostas] == [
        ["Como é o seu dia?", "Onde você recebe a aposentadoria?"],
        ["O que achou da proposta?"],
    ]
    assert entrevistas.status["p1"] == ("concluido", None)
    assert entrevistas.processadas == 1


def _mensagem_de_bloco_exemplo() -> str:
    """A mensagem do 2º bloco com tudo: usada no relatório da entrega."""
    anteriores = [
        {"bloco": "Aquecimento", "pergunta": "Como é o seu dia?", "resposta": "Acordo cedo."},
    ]
    return _user(EntrevistaService._montar_mensagens(
        PROMPT_LONGO, DADOS_COM_GRUPO, PERGUNTAS[2:], contexto=CONTEXTO_COMPLETO,
        anteriores=anteriores, posicao_bloco=(2, 2),
    ))


def test_mensagem_de_bloco_completa_na_ordem():
    msg = _mensagem_de_bloco_exemplo()
    ordem = [
        "Esta pesquisa quer entender", "Foco da pesquisa", "FUNDO", "ORIENTAÇÃO DE CONDUÇÃO",
        "O QUE VOCÊ JÁ RESPONDEU", "MATERIAL APRESENTADO", "Responda as perguntas abaixo",
        "Agora o bloco 2 de 2", "ORIENTAÇÕES DE REALISMO", "Perguntas:",
    ]
    posicoes = [msg.index(t) for t in ordem]
    assert posicoes == sorted(posicoes)


async def test_truncada_refaz_o_bloco_e_depois_aceita():
    llm = _LLM([RespostaTruncada('[{"resposta": "corta'), _resposta_do_bloco])
    res, entrevistas = await _processar(llm)

    assert res["ok"]
    assert len(llm.chamadas) == 3  # bloco 1 duas vezes, bloco 2 uma


async def test_truncada_persistente_vira_erro_explicito_sem_texto_cru():
    cru = "Olha, eu acho que o banco... [texto cortado"
    llm = _LLM([RespostaTruncada(cru)] * 3)
    res, entrevistas = await _processar(llm)

    assert not res["ok"]
    assert res["blocos_com_erro"] == ["Aquecimento"]
    assert len(llm.chamadas) == 4  # 3 tentativas no bloco 1 + o bloco 2
    gravadas = [r for _, rs in entrevistas.respostas for r in rs]
    assert [r["pergunta"] for r in gravadas] == ["O que achou da proposta?"]
    assert all(cru not in r["resposta"] for r in gravadas)
    status, erro = entrevistas.status["p1"]
    assert status == "erro"
    assert "1 de 2 bloco(s) sem resposta" in erro and "«Aquecimento»" in erro
    assert "truncada" in erro and "Os outros 1 bloco(s) foram gravados." in erro
    assert entrevistas.processadas == 0


async def test_texto_sem_json_nunca_vira_resposta():
    """A degradação antiga gravava o texto cru como resposta de TODAS as perguntas."""
    llm = _LLM(["Não sei responder em JSON, desculpe."] * 6)
    res, entrevistas = await _processar(llm)

    assert not res["ok"]
    assert entrevistas.respostas == []
    status, erro = entrevistas.status["p1"]
    assert status == "erro" and "JSON inválido" in erro and "Nenhum bloco foi gravado." in erro


async def test_falha_da_llm_no_bloco_nao_refaz_e_segue_para_o_proximo():
    llm = _LLM([RuntimeError("provider fora")])
    res, entrevistas = await _processar(llm)

    assert res["blocos_com_erro"] == ["Aquecimento"]
    assert len(llm.chamadas) == 2
    assert "falha da LLM: provider fora" in entrevistas.status["p1"][1]


@pytest.mark.parametrize(
    "raw",
    [
        '```json\n[{"pergunta": "O que achou da proposta?", "resposta": "Gostei."}]\n```',
        'Claro! Segue: [{"pergunta": "O que achou da proposta?", "resposta": "Gostei."}] Abraço.',
        '{"respostas": [{"pergunta": "o que  ACHOU da proposta?", "resposta": "Gostei."}]}',
        '[{"bloco": "Outro", "pergunta": "Pergunta reescrita", "resposta": "Gostei."}]',
    ],
    ids=["cerca", "texto_em_volta", "objeto_e_texto_normalizado", "posicional"],
)
def test_parse_robusto_grava_a_pergunta_do_roteiro(raw):
    assert EntrevistaService._parsear_respostas(raw, PERGUNTAS[2:]) == [
        {"bloco": "Conceito", "pergunta": "O que achou da proposta?", "resposta": "Gostei."}
    ]


@pytest.mark.parametrize(
    "raw",
    [
        "texto cru",
        '[{"pergunta": "O que achou da proposta?", "resposta": "  "}]',
        '[{"pergunta": "outra", "resposta": "a"}, {"pergunta": "mais", "resposta": "b"}]',
        '[{"pergunta": "O que achou da proposta?", "resposta": "Gost',
    ],
)
def test_parse_recusa_o_que_nao_responde_todas(raw):
    from personas_sinteticas_quali.application.entrevista_service import RespostaInvalida

    with pytest.raises(RespostaInvalida):
        EntrevistaService._parsear_respostas(raw, PERGUNTAS[2:])


async def test_entrevista_com_persona_em_erro_nao_termina_concluido():
    entrevistas = _Entrevistas()
    personas = _PersonasRepo([_persona("p1"), _persona("p2")])
    uow = _Uow(personas, entrevistas)
    svc = EntrevistaService(uow, lambda: uow, max_workers=1)
    # p1 responde certo (2 blocos); p2 trunca três vezes no 1º bloco.
    llm = _LLM([_resposta_do_bloco, _resposta_do_bloco] + [RespostaTruncada("x")] * 3)

    eventos = [ev async for ev in svc._iniciar_entrevista_v2_events(
        PERGUNTAS, "P", None, "u", "t", llm=llm, entrevista_id="e1",
        objetivo="obj", foco="proposta_valor", introducao=INTRODUCAO,
    )]

    progress = {ev["persona_id"]: ev for ev in eventos if ev["type"] == "progress"}
    assert progress["p1"]["ok"] and progress["p1"]["blocos_com_erro"] == []
    assert not progress["p2"]["ok"] and progress["p2"]["blocos_com_erro"] == ["Aquecimento"]
    assert eventos[-1] == {"type": "done", "total": 2, "processadas": 1, "com_erro": 1}
    assert entrevistas.final["status"] == STATUS_CONCLUIDO_COM_ERROS
    # Foco e introdução gravados na entrevista (PC-03).
    criada = entrevistas.criadas[0]
    assert (criada.foco, criada.introducao) == ("proposta_valor", INTRODUCAO)


async def test_contexto_vem_do_rascunho_quando_o_body_nao_traz():
    """O `/v2/gerar` adota o rascunho; sem foco/introdução no body, vale o gravado."""

    class _Rascunho(_Entrevistas):
        async def promover_ou_criar(self, entrevista):
            self.criadas.append(entrevista)
            from dataclasses import replace
            return replace(entrevista, foco="percepcao_marca", introducao="Marca Mercadinho.")

    entrevistas = _Rascunho()
    uow = _Uow(_PersonasRepo([_persona("p1")]), entrevistas)
    svc = EntrevistaService(uow, lambda: uow, max_workers=1)
    llm = _LLM()

    _ = [ev async for ev in svc._iniciar_entrevista_v2_events(
        PERGUNTAS, "P", None, "u", "t", llm=llm, entrevista_id="e1", objetivo="obj",
    )]

    msg = _user(llm.chamadas[0])
    assert "Foco da pesquisa: Percepção de Marca (Brand Perception)" in msg
    assert "Marca Mercadinho." in msg
    assert entrevistas.final["status"] == STATUS_CONCLUIDO


async def test_v1_iniciar_leva_o_objetivo():
    entrevistas = _Entrevistas()

    async def _criar(e):
        entrevistas.criadas.append(e)

    entrevistas.criar = _criar
    uow = _Uow(_PersonasRepo([_persona("p1")]), entrevistas)
    svc = EntrevistaService(uow, lambda: uow, max_workers=1)
    llm = _LLM()

    await svc.iniciar_entrevista(
        "1. Como é o seu dia?", "P", [], "u", "t", llm=llm, entrevista_id="e1",
        objetivo="medir confiança no Pix",
    )

    assert entrevistas.criadas[0].objetivo == "medir confiança no Pix"
    assert "Esta pesquisa quer entender: medir confiança no Pix" in _user(llm.chamadas[0])


# ── cliente LLM: finish_reason ───────────────────────────────────────────────


class _Choice:
    def __init__(self, content, finish_reason):
        self.message = SimpleNamespace(content=content)
        self.finish_reason = finish_reason


class _Completion:
    id = "c1"
    model = "gpt-4o"
    usage = SimpleNamespace(prompt_tokens=10, completion_tokens=4000, total_tokens=4010)

    def __init__(self, content, finish_reason):
        self.choices = [_Choice(content, finish_reason)]


class _Recorder:
    def __init__(self):
        self.entradas = []

    def schedule(self, entry):
        self.entradas.append(entry)


def _cliente(resposta, recorder):
    criadas = []

    class _CC:
        async def create(self, **kw):
            criadas.append(kw)
            return resposta

    sdk = SimpleNamespace(chat=SimpleNamespace(completions=_CC()))
    return OpenAILLMClient(sdk, "gpt-4o", call_recorder=recorder), criadas


async def test_chat_exigir_completa_levanta_truncada_e_registra_a_chamada():
    recorder = _Recorder()
    llm, criadas = _cliente(_Completion('[{"resposta": "corta', "length"), recorder)

    with pytest.raises(RespostaTruncada) as exc:
        await llm.chat([{"role": "user", "content": "oi"}], exigir_completa=True)

    assert exc.value.texto == '[{"resposta": "corta'
    assert len(criadas) == 1  # sem retry dentro do adapter
    (entrada,) = recorder.entradas
    assert entrada.status == "ok"
    assert entrada.request_meta["finish_reason"] == "length"


async def test_chat_sem_exigir_completa_devolve_o_texto_como_antes():
    recorder = _Recorder()
    llm, _ = _cliente(_Completion("texto cortado", "length"), recorder)

    assert await llm.chat([{"role": "user", "content": "oi"}]) == "texto cortado"


async def test_chat_completa_nao_marca_finish_reason():
    recorder = _Recorder()
    llm, _ = _cliente(_Completion("ok", "stop"), recorder)

    assert await llm.chat([{"role": "user", "content": "oi"}], exigir_completa=True) == "ok"
    assert "finish_reason" not in recorder.entradas[0].request_meta


def test_modulo_exporta_o_finish_reason_length():
    assert mod_llm.FINISH_REASON_LENGTH == "length"


# ── PC-07: síntese com o contexto da pesquisa ───────────────────────────────


def test_bloco_contexto_sintese():
    texto = bloco_contexto_sintese(CONTEXTO_COMPLETO)
    assert texto.startswith("CONTEXTO DA PESQUISA:\n- Objetivo: entender a confiança")
    assert "- Foco: Teste de Proposta de Valor / Conceito" in texto
    assert INTRODUCAO in texto
    assert bloco_contexto_sintese(ContextoDaPesquisa()) == ""


class _EntrevistasSintese:
    def __init__(self, entrevista, blocos):
        self._e = entrevista
        self._blocos = blocos

    async def obter(self, *_a):
        return self._e

    async def blocos(self, _eid):
        return list(self._blocos)

    async def respostas_por_bloco(self, _eid, bloco):
        return self._blocos[bloco]

    async def respostas_por_persona(self, *_a, **_kw):
        return [{"persona_id": "p1", "persona_nome": "Ana"}]


class _SintesesRepo:
    def __init__(self):
        self.perguntas = []

    async def salvar_sintese(self, *_a):
        pass

    async def salvar_sintese_pergunta(self, _eid, bloco, pergunta, sintese):
        self.perguntas.append((bloco, pergunta))

    async def salvar_sintese_geral(self, *_a):
        pass

    async def get_sinteses(self, *_a):
        return [SimpleNamespace(bloco="Conceito", sintese="s")]

    async def get_sinteses_perguntas(self, *_a):
        return []


class _LLMSintese:
    model = "fake"

    def __init__(self):
        self.prompts: list[tuple[str, str]] = []

    async def chat(self, messages, **kw):
        self.prompts.append(("chat", _user(messages)))
        return "resumo"

    async def structured(self, messages, modelo, **kw):
        self.prompts.append((modelo.__name__, _user(messages)))
        if modelo.__name__ == "SinteseBlocoOut":
            return modelo(sintese="s", destaques=[])
        return modelo(resposta_objetivo="r", highlights=[{"texto": "h"}] * 3)


def _entrevista_gravada(**extra):
    from personas_sinteticas_quali.domain import Entrevista

    return Entrevista(
        id="e1", objetivo="entender a confiança", foco="proposta_valor",
        introducao=INTRODUCAO, roteiro=PERGUNTAS, **extra,
    )


async def test_sinteses_de_bloco_e_pergunta_recebem_o_contexto_da_entrevista_gravada():
    respostas = {
        "Conceito": [{"persona_id": "p1", "persona_nome": "Ana",
                      "pergunta": "O que achou da proposta?", "resposta": "Gostei"}],
    }
    uow = _Uow(entrevistas=_EntrevistasSintese(_entrevista_gravada(), respostas))
    uow.sinteses = _SintesesRepo()
    llm = _LLMSintese()

    _ = [ev async for ev in SinteseService(lambda: uow)._sintetizar_events("e1", "u", llm=llm)]

    assert [tipo for tipo, _ in llm.prompts] == ["SinteseBlocoOut", "chat"]
    for _, prompt in llm.prompts:
        assert prompt.startswith("CONTEXTO DA PESQUISA:")
        assert "- Foco: Teste de Proposta de Valor / Conceito" in prompt
        assert INTRODUCAO in prompt


async def test_sintese_geral_ganha_o_foco():
    uow = _Uow(entrevistas=_EntrevistasSintese(_entrevista_gravada(), {}))
    uow.sinteses = _SintesesRepo()
    llm = _LLMSintese()

    await SinteseService(lambda: uow).gerar_sintese_geral("e1", "u", "entender", llm=llm)

    (_, prompt), = llm.prompts
    assert "FOCO DA PESQUISA: Teste de Proposta de Valor / Conceito" in prompt


async def test_sintese_sem_contexto_mantem_o_prompt_antigo():
    respostas = {"B": [{"persona_id": "p1", "pergunta": "P?", "resposta": "R"}]}
    uow = _Uow(entrevistas=_EntrevistasSintese({"id": "e1"}, respostas))
    uow.sinteses = _SintesesRepo()
    llm = _LLMSintese()

    _ = [ev async for ev in SinteseService(lambda: uow)._sintetizar_events("e1", "u", llm=llm)]

    assert llm.prompts[0][1].startswith("Analise as seguintes respostas")
    assert llm.prompts[1][1].startswith("Analise as respostas de 1 persona(s)")


# ── PC-08: respostas do bloco paginadas e ordenadas ──────────────────────────


class _SessaoPaginada:
    """Sessão dublê: devolve `linhas[offset:offset+limit]` e guarda o SQL."""

    def __init__(self, linhas):
        self.linhas = linhas
        self.sqls: list[str] = []

    async def execute(self, stmt):
        compilado = stmt.compile(compile_kwargs={"literal_binds": True})
        self.sqls.append(str(compilado))
        limite = stmt._limit_clause.value
        offset = stmt._offset_clause.value if stmt._offset_clause is not None else 0
        pagina = self.linhas[offset: offset + limite]
        return SimpleNamespace(all=lambda: pagina)


def _linhas(n):
    return [
        SimpleNamespace(pergunta=f"P{i % 5}", resposta=f"r{i}", persona_id=f"p{i // 5:03d}",
                        persona_nome=None)
        for i in range(n)
    ]


async def test_respostas_por_bloco_le_as_250_paginando_ate_o_fim():
    sessao = _SessaoPaginada(_linhas(250))
    repo = SQLAlchemyEntrevistaRepository(sessao)

    saida = await repo.respostas_por_bloco("e1", "Bloco", limit=100)

    assert len(saida) == 250
    assert [r["resposta"] for r in saida] == [f"r{i}" for i in range(250)]
    assert len(sessao.sqls) == 3  # 100 + 100 + 50
    for sql in sessao.sqls:
        assert "ORDER BY personas.respostas_entrevista.persona_id, " \
               "personas.respostas_entrevista.criado_em, personas.respostas_entrevista.id" in sql
    assert saida[0]["persona_nome"] == "Persona"


async def test_respostas_por_bloco_sem_teto_padrao():
    sessao = _SessaoPaginada(_linhas(250))
    saida = await SQLAlchemyEntrevistaRepository(sessao).respostas_por_bloco("e1", "Bloco")
    assert len(saida) == 250 and len(sessao.sqls) == 1  # página padrão de 500


async def test_sintese_recebe_as_250_respostas_na_ordem_do_roteiro():
    roteiro_bloco = [{"bloco": "B", "pergunta": f"P{i}"} for i in range(5)]
    # Ordem do repositório: persona a persona; a síntese reordena pelo roteiro.
    linhas = [
        {"persona_id": f"p{j:03d}", "persona_nome": "X", "pergunta": f"P{i}", "resposta": f"r{j}-{i}"}
        for j in range(50) for i in reversed(range(5))
    ]
    from personas_sinteticas_quali.domain import Entrevista

    uow = _Uow(entrevistas=_EntrevistasSintese(Entrevista(id="e1", roteiro=roteiro_bloco), {"B": linhas}))

    (bloco, rows, perguntas_unicas), = (await SinteseService._coletar_bloco_data(
        uow, "e1", roteiro_bloco
    ))[0]

    assert len(rows) == 250
    assert list(perguntas_unicas) == [f"P{i}" for i in range(5)]
    assert all(len(v) == 50 for v in perguntas_unicas.values())
    assert [r["pergunta"] for r in rows[:2]] == ["P0", "P0"]


# ── PC-03: migration ─────────────────────────────────────────────────────────


@pytest.fixture
def migration():
    caminho = (
        Path(__file__).resolve().parents[2] / "alembic" / "versions"
        / "a7t8u9v0w1x2_add_foco_introducao_guia_to_entrevistas.py"
    )
    spec = importlib.util.spec_from_file_location("mig_a7t8", caminho)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


class _OpFalso:
    def __init__(self, colunas):
        self.colunas = set(colunas)
        self.adds: list[str] = []
        self.drops: list[str] = []

    def get_bind(self):
        return object()

    def add_column(self, tabela, coluna, schema=None):
        assert (tabela, schema) == ("entrevistas", "personas")
        self.adds.append(coluna.name)
        self.colunas.add(coluna.name)

    def drop_column(self, tabela, nome, schema=None):
        self.drops.append(nome)
        self.colunas.discard(nome)


def _instalar(monkeypatch, migration, op):
    monkeypatch.setattr(migration, "op", op)
    monkeypatch.setattr(migration, "_colunas", lambda: set(op.colunas))


def test_migration_encadeia_na_head_anterior(migration):
    assert migration.down_revision == "z6s7t8u9v0w1"
    tipos = {c.name: type(c.type).__name__ for c in migration._colunas_novas()}
    assert tipos == {"foco": "Text", "introducao": "Text", "guia": "JSONB"}
    assert all(c.nullable for c in migration._colunas_novas())


def test_migration_upgrade_idempotente(monkeypatch, migration):
    op = _OpFalso({"id", "foco"})  # banco à frente: `foco` já existe
    _instalar(monkeypatch, migration, op)

    migration.upgrade()
    migration.upgrade()

    assert op.adds == ["introducao", "guia"]


def test_migration_downgrade_idempotente(monkeypatch, migration):
    op = _OpFalso({"id", "foco", "introducao", "guia"})
    _instalar(monkeypatch, migration, op)

    migration.downgrade()
    migration.downgrade()

    assert op.drops == ["guia", "introducao", "foco"]


# ── PC-03: rota /v2/gerar aceita os campos novos ─────────────────────────────


def test_body_aceita_foco_introducao_guia_e_o_antigo_continua_valido():
    from personas_sinteticas_quali.adapters.http.schemas import GerarEntrevistaBody

    q = {"blocos": [{"titulo_bloco": "A", "perguntas": ["P"]}]}
    antigo = GerarEntrevistaBody(questionario=q, objetivo="o")
    assert (antigo.foco, antigo.introducao, antigo.guia) == (None, None, None)
    novo = GerarEntrevistaBody(
        questionario=q, foco="qualquer texto", introducao=INTRODUCAO, guia={"a": [1]},
    )
    assert novo.foco == "qualquer texto" and novo.guia == {"a": [1]}
