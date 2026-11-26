"""A entrevista leva o objetivo da pesquisa e remonta o prompt do que foi gerado.

Dois defeitos que tiravam a pesquisa do prompt da persona:

- o `objetivo` era gravado na entrevista e nunca chegava ao modelo; a persona ouvia
  "pesquisa qualitativa sobre <o briefing do público>", porque o `tema` passado na
  geração era o texto do perfil;
- o prompt salvo é uma foto do template no dia da geração, então consertos no
  template (episódio marcante, JTBD) não alcançavam as personas já criadas.
"""

import json
from types import SimpleNamespace

from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.geracao.camada_psicografica import (
    CamadaPsicografica,
)
from personas_sinteticas_quali.domain import Persona

PERGUNTAS = [{"bloco": "Uso", "pergunta": "Como você paga o mercado?"}]
PROMPT_LONGO = "P" * 150


def _dados_gerados(**extra):
    dados = {
        "prompt_simulacao": "prompt antigo sobre o briefing do público " + "x" * 120,
        "perfil_basico": {"nome_completo": "Ana Lima", "idade": 35, "genero": "Feminino"},
        "calibracao": {"perfil_voz": {}, "ancoras_contexto": {}},
        "identidade_completa": {
            "identity_core": {
                "narrative_bio": {
                    "status_atual": "Caixa de supermercado",
                    "episodio_marcante_categoria": {
                        "descricao": "Pagou a conta de luz com juros no Pix errado",
                        "resultado": "Perdeu 80 reais",
                        "impacto_no_comportamento": "Confere a chave três vezes",
                    },
                },
            }
        },
        "motivacao_jtbd": {"chave": "Controle", "descricao": "Quer saber para onde vai o dinheiro"},
        "resumo_persona": {"identity": "Ana, que desconfia de app"},
    }
    dados.update(extra)
    return dados


def _camada():
    return CamadaPsicografica(llm=SimpleNamespace(model="dummy"))


# ── objetivo na mensagem ─────────────────────────────────────────────────────


def test_objetivo_entra_na_mensagem_do_usuario():
    msgs = EntrevistaService._montar_mensagens(
        PROMPT_LONGO, {}, PERGUNTAS, "entender por que o Pix substituiu o cartão"
    )
    assert msgs[0]["content"] == PROMPT_LONGO
    assert "Esta pesquisa quer entender: entender por que o Pix substituiu o cartão" in msgs[1]["content"]
    assert "Como você paga o mercado?" in msgs[1]["content"]


def test_sem_objetivo_a_mensagem_nao_inventa_um():
    msgs = EntrevistaService._montar_mensagens(PROMPT_LONGO, {}, PERGUNTAS)
    assert "Esta pesquisa quer entender" not in msgs[1]["content"]
    assert msgs[1]["content"].startswith("Responda as perguntas abaixo")


# ── prompt remontado ─────────────────────────────────────────────────────────


def test_remonta_do_gerado_com_episodio_e_jtbd():
    prompt = EntrevistaService._remontar_do_gerado(_dados_gerados(), _camada())
    assert "Pagou a conta de luz com juros no Pix errado" in prompt
    assert "Controle — Quer saber para onde vai o dinheiro" in prompt
    assert "Ana, que desconfia de app" in prompt
    assert "briefing do público" not in prompt


def test_persona_sem_identidade_inteira_nao_remonta():
    dados = _dados_gerados()
    del dados["identidade_completa"]
    assert EntrevistaService._remontar_do_gerado(dados, _camada()) is None


class _Personas:
    def __init__(self):
        self.gravados = []

    async def atualizar_calibracao(self, persona_id, dados, prompt):
        self.gravados.append((persona_id, prompt))


class _Uow:
    def __init__(self, personas):
        self.personas = personas

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def commit(self):
        pass


async def test_resolver_troca_o_prompt_velho_pelo_remontado_e_grava():
    personas = _Personas()
    svc = EntrevistaService(None, lambda: _Uow(personas), max_workers=1)
    dados = _dados_gerados()
    persona = Persona(id="p1", dados=dados, prompt_simulacao=dados["prompt_simulacao"])

    prompt = await svc._resolver_prompt_simulacao(persona, dados, _camada())

    assert "Pagou a conta de luz" in prompt
    assert personas.gravados == [("p1", prompt)]
    assert dados["prompt_simulacao"] == prompt


async def test_resolver_sem_mudanca_nao_regrava():
    personas = _Personas()
    svc = EntrevistaService(None, lambda: _Uow(personas), max_workers=1)
    dados = _dados_gerados()
    atual = EntrevistaService._remontar_do_gerado(dados, _camada())
    dados["prompt_simulacao"] = atual
    persona = Persona(id="p1", dados=dados, prompt_simulacao=atual)

    await svc._resolver_prompt_simulacao(persona, dados, _camada())

    assert personas.gravados == []


async def test_persona_antiga_segue_pelo_prompt_salvo():
    personas = _Personas()
    svc = EntrevistaService(None, lambda: _Uow(personas), max_workers=1)
    dados = {"prompt_simulacao": PROMPT_LONGO}
    persona = Persona(id="p1", dados=dados, prompt_simulacao=PROMPT_LONGO)

    assert await svc._resolver_prompt_simulacao(persona, dados, _camada()) == PROMPT_LONGO


# ── o objetivo desce até a chamada do modelo ─────────────────────────────────


class _Entrevistas:
    async def criar_status_persona(self, *a):
        pass

    async def inserir_respostas(self, *a):
        pass

    async def incrementar_processadas(self, *a):
        pass

    async def atualizar_status_persona(self, *a, **kw):
        pass


class _UowEntrevista(_Uow):
    def __init__(self):
        super().__init__(_Personas())
        self.entrevistas = _Entrevistas()


class _LLMQueGuarda:
    model = "fake"

    def __init__(self):
        self.mensagens = None

    async def chat(self, messages, **kw):
        self.mensagens = messages
        return json.dumps([{"bloco": "Uso", "pergunta": "x", "resposta": "y"}])


async def test_processar_uma_persona_leva_o_objetivo_ao_modelo():
    svc = EntrevistaService(None, lambda: _UowEntrevista(), max_workers=1)
    llm = _LLMQueGuarda()
    persona = Persona(id="p1", nome="Ana", dados={"prompt_simulacao": PROMPT_LONGO},
                      prompt_simulacao=PROMPT_LONGO)

    res = await svc._processar_uma_persona(
        persona, "e1", PERGUNTAS, False, llm, _camada(), objetivo="medir confiança no Pix",
    )

    assert res["ok"]
    assert "Esta pesquisa quer entender: medir confiança no Pix" in llm.mensagens[1]["content"]
