"""O laço de retry de `structured` vive na BASE — SQ2-01.

Antes, o laço morava só no override do `OpenAICompatProvider` e a base sequer aceitava
`retries`. Duas consequências, e a segunda é a que dói:

  1. `python:S2638` (HIGH): a assinatura do override divergia da base.
  2. O mesmo `structured(...)` fazia N tentativas num provider e UMA em outro — Anthropic
     e Stub não tinham retry nenhum, e nada no tipo avisava.

Estes testes fixam as duas propriedades. O `test_assinatura_*` é o que impede a
regressão voltar: ele reprova a divergência de assinatura sem depender do Sonar.

⚠️ A espera entre tentativas é zerada pelo fixture autouse `_sem_espera_entre_tentativas`
do `conftest.py`, que zera `LLMProvider.retry_sleep_seconds` — e NÃO o `time.sleep`, que
é do processo inteiro. Sem isso cada tentativa extra soma 1 s ao gate.
"""

from __future__ import annotations

import inspect

import pytest
from pydantic import BaseModel

import llm.provider as prov
from llm.provider import AnthropicProvider, LLMProvider, OpenAICompatProvider, StubProvider


class _Payload(BaseModel):
    veredito: str
    nota: int


class _ProviderFake(LLMProvider):
    """Herda a base: NÃO sobrescreve `structured` nem `_structured_once`. É o caminho de
    Anthropic e Stub."""

    def __init__(self, *, falhas: int = 0, resposta: str = '{"veredito": "pass", "nota": 7}'):
        self.falhas_restantes = falhas
        self.resposta = resposta
        self.chamadas: list[str] = []

    def complete(self, system, user, *, temperature=None, max_tokens=None,
                 on_delta=None, on_usage=None) -> str:
        self.chamadas.append(user)
        if self.falhas_restantes > 0:
            self.falhas_restantes -= 1
            raise RuntimeError("provider fora do ar")
        return self.resposta


# ── o laço existe na base ────────────────────────────────────────────────────

def test_base_tenta_n_vezes_e_devolve_na_tentativa_boa():
    """3 tentativas configuradas, 2 falhas: a 3ª vale, e o fallback NÃO é acionado."""
    p = _ProviderFake(falhas=2)
    out = p.structured("sys", "usr", _Payload, retries=3)
    assert (out.veredito, out.nota) == ("pass", 7)
    assert len(p.chamadas) == 3
    # nenhuma das chamadas levou o schema no prompt → não passou pelo fallback
    assert all("schema" not in c for c in p.chamadas)


def test_base_com_retries_1_faz_uma_tentativa_so():
    """`retries` governa de verdade — não é decorativo (era o risco do no-op silencioso)."""
    p = _ProviderFake(falhas=0)
    p.structured("sys", "usr", _Payload, retries=1)
    assert len(p.chamadas) == 1


def test_base_cai_no_fallback_com_o_schema_no_prompt():
    """Esgotadas as tentativas, o fallback pede JSON explicitamente — UMA vez."""
    p = _ProviderFake(falhas=2)
    out = p.structured("sys", "usr", _Payload, retries=2)
    assert out.nota == 7
    assert len(p.chamadas) == 3          # 2 tentativas + 1 fallback
    assert "schema" in p.chamadas[-1]    # e só a última leva o schema
    assert "veredito" in p.chamadas[-1]  # o schema do modelo, não um texto genérico


def test_base_usa_config_quando_retries_e_omitido(monkeypatch):
    monkeypatch.setattr(prov.config, "LLM_MAX_RETRIES", 2)
    p = _ProviderFake(falhas=99)          # falha sempre → esgota e vai ao fallback
    with pytest.raises(Exception):
        p.structured("sys", "usr", _Payload)
    assert len(p.chamadas) == 3           # 2 tentativas + 1 fallback (que também falha)


# ── a propriedade que o S2638 cobra ──────────────────────────────────────────

@pytest.mark.parametrize(
    "cls", [OpenAICompatProvider, AnthropicProvider, StubProvider], ids=lambda c: c.__name__
)
def test_assinatura_de_structured_nao_diverge_da_base(cls):
    """`python:S2638`: override com assinatura diferente da base.

    Vale para qualquer subclasse futura. Se alguém sobrescrever `structured` com outros
    parâmetros, isto reprova aqui — antes de virar achado HIGH no Sonar."""
    if "structured" not in cls.__dict__:
        pytest.skip(f"{cls.__name__} herda structured da base (o caso desejado)")
    assert inspect.signature(cls.structured) == inspect.signature(LLMProvider.structured)


def test_openai_compat_herda_o_laco_e_especializa_a_tentativa():
    """O desenho: quem sobrescreve é `_structured_once`, não `structured`."""
    assert "structured" not in OpenAICompatProvider.__dict__
    assert "_structured_once" in OpenAICompatProvider.__dict__
    assert OpenAICompatProvider.structured is LLMProvider.structured


def test_base_aceita_retries_na_assinatura():
    """O parâmetro voltou à base — e agora com laço para governar."""
    assert "retries" in inspect.signature(LLMProvider.structured).parameters


# ── a rota da Responses API, que o refactor isolou ───────────────────────────
#
# Estava a 16,7% de cobertura: as linhas viviam dentro do `structured` de complexidade 30
# e nenhum teste chegava lá. Extraí-las para `_via_responses_api` tornou a lacuna visível
# — e barata de fechar. Importa também pelo gate: com `new_code_period=PREVIOUS_VERSION`,
# linha movida conta como linha NOVA, e linha nova descoberta derruba `new_coverage`.

class _FakeResponses:
    def __init__(self, *, parsed=None, text=""):
        self._parsed = parsed
        self._text = text
        self.captured: dict = {}

    def parse(self, **kwargs):
        self.captured = kwargs
        return type("_R", (), {"output_parsed": self._parsed, "output_text": self._text})()


class _ClientComResponses:
    def __init__(self, *, parsed=None, text=""):
        self.responses = _FakeResponses(parsed=parsed, text=text)


def test_responses_api_devolve_o_output_parsed():
    payload = _Payload(veredito="pass", nota=4)
    client = _ClientComResponses(parsed=payload)
    p = OpenAICompatProvider(client, model="gpt-5", temperature=0.3, max_tokens=100)
    assert p.structured("s", "u", _Payload) == payload
    # a rota certa foi escolhida, com os parâmetros que ela exige
    assert client.responses.captured["model"] == "gpt-5"
    assert client.responses.captured["text_format"] is _Payload


def test_responses_api_cai_no_output_text_quando_nao_ha_parsed():
    client = _ClientComResponses(parsed=None, text='{"veredito": "fail", "nota": 2}')
    p = OpenAICompatProvider(client, model="gpt-5", temperature=0.3, max_tokens=100)
    out = p.structured("s", "u", _Payload)
    assert (out.veredito, out.nota) == ("fail", 2)
