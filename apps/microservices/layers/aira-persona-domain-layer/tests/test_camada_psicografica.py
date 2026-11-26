"""
Testes de `CamadaPsicografica._llm_structured`/`_llm_chat` — motor de LLM
portado de `apps/api-personas-sinteticas-quali/camada_psicografica.py`.

Mesma estratégia de mocking do teste original
(`tests/test_camada_structured_output.py` da api-personas-sinteticas-quali):
simula os clients `openai`/`AzureOpenAI` com `MagicMock`, sem chamar rede.

Cobre os 3 caminhos exigidos por T3 (tasks.md):
  1. modelo normal (gpt-4o) -> chat.completions.create (com temperature)
  2. modelo gpt-5+ SEM `.responses` no client -> ainda chat.completions.create,
     mas sem temperature (reasoning model)
  2b. modelo gpt-5+ COM `.responses` no client -> client.responses.parse
  3. fallback: structured output falha em todas as tentativas -> _llm_chat
     (json_mode) + parse manual

E mais casos de erro/edge:
  - Responses API sem `output_parsed` -> cai no parse manual de `output_text`
  - refusal do modelo aciona o mesmo caminho de erro/fallback
  - fallback também falha -> exceção propaga (não é engolida)
  - `_llm_chat` esgota retries e propaga a exceção original
  - `_parse_json_response` remove cercas de markdown ```json ... ```
  - `_strict_response_format` corrige `additionalProperties` em objetos
    aninhados (regressão do bug do openai==1.58.1)
"""
from unittest.mock import MagicMock

import pytest
from pydantic import BaseModel

from camada_psicografica import CamadaPsicografica


class _Endereco(BaseModel):
    cidade: str


class _Schema(BaseModel):
    valor: str
    endereco: _Endereco


def _create_completion(content_json):
    """Imita o retorno de client.chat.completions.create(...): message.content = JSON."""
    msg = MagicMock()
    msg.refusal = None
    msg.parsed = None  # create() não preenche .parsed -> cai no model_validate(content)
    msg.content = content_json
    completion = MagicMock()
    completion.choices = [MagicMock(message=msg)]
    return completion


class _ClientSemResponses:
    """Cliente que NÃO expõe `.responses` (simula openai<1.66 / AzureOpenAI 1.58.1)."""

    def __init__(self, create_return=None, create_side_effect=None):
        self.chat = MagicMock()
        if create_side_effect is not None:
            self.chat.completions.create.side_effect = create_side_effect
        else:
            self.chat.completions.create.return_value = create_return
        self.beta = MagicMock()  # presente, mas não deve ser usado no caminho strict
    # Intencional: sem atributo `responses` -> hasattr(client, "responses") == False


# ──────────────────────────────────────────────────────────────────────
# Caminho 1: modelo normal (gpt-4o) -> chat.completions.create com temperature
# ──────────────────────────────────────────────────────────────────────
def test_modelo_normal_usa_chat_completions_create_com_temperature():
    client = _ClientSemResponses(_create_completion('{"valor": "ok", "endereco": {"cidade": "SP"}}'))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    out = cam._llm_structured([{"role": "user", "content": "x"}], _Schema, temperature=0.7)

    assert out == _Schema(valor="ok", endereco=_Endereco(cidade="SP"))
    client.chat.completions.create.assert_called_once()
    client.beta.chat.completions.parse.assert_not_called()
    kwargs = client.chat.completions.create.call_args.kwargs
    assert kwargs["model"] == "gpt-4o"
    assert kwargs.get("temperature") == 0.7
    assert kwargs["response_format"]["type"] == "json_schema"


# ──────────────────────────────────────────────────────────────────────
# Caminho 2: gpt-5+ sem `.responses` no client -> ainda chat.completions.create,
# mas SEM temperature (reasoning model)
# ──────────────────────────────────────────────────────────────────────
def test_gpt5_sem_responses_usa_chat_completions_sem_temperature():
    client = _ClientSemResponses(_create_completion('{"valor": "ok", "endereco": {"cidade": "SP"}}'))
    cam = CamadaPsicografica(client=client, model="gpt-5.4-mini")

    out = cam._llm_structured([{"role": "user", "content": "x"}], _Schema, temperature=0.8)

    assert out == _Schema(valor="ok", endereco=_Endereco(cidade="SP"))
    assert not hasattr(client, "responses")
    kwargs = client.chat.completions.create.call_args.kwargs
    assert kwargs["model"] == "gpt-5.4-mini"
    assert "temperature" not in kwargs


# ──────────────────────────────────────────────────────────────────────
# Caminho 2b: gpt-5+ COM `.responses` -> usa client.responses.parse
# ──────────────────────────────────────────────────────────────────────
def test_gpt5_com_responses_usa_responses_parse():
    parsed = _Schema(valor="r", endereco=_Endereco(cidade="Curitiba"))
    client = MagicMock()  # MagicMock expõe `.responses` automaticamente
    client.responses.parse.return_value = MagicMock(output_parsed=parsed, output_text="")
    cam = CamadaPsicografica(client=client, model="gpt-5.4")

    out = cam._llm_structured([{"role": "user", "content": "x"}], _Schema)

    assert out == parsed
    client.responses.parse.assert_called_once()
    client.chat.completions.create.assert_not_called()


def test_responses_api_sem_output_parsed_faz_parse_manual_do_output_text():
    client = MagicMock()
    client.responses.parse.return_value = MagicMock(
        output_parsed=None,
        output_text='{"valor": "manual", "endereco": {"cidade": "RJ"}}',
    )
    cam = CamadaPsicografica(client=client, model="gpt-5.4")

    out = cam._llm_structured([{"role": "user", "content": "x"}], _Schema)

    assert out == _Schema(valor="manual", endereco=_Endereco(cidade="RJ"))


# ──────────────────────────────────────────────────────────────────────
# Caminho 3: fallback JSON manual quando structured output falha em
# todas as tentativas de retry
# ──────────────────────────────────────────────────────────────────────
def test_fallback_llm_chat_quando_structured_falha_persistentemente():
    def _side_effect(**kwargs):
        rf = kwargs.get("response_format")
        if isinstance(rf, dict) and rf.get("type") == "json_schema":
            raise RuntimeError("structured output indisponível")
        # fallback via _llm_chat (json_mode=True -> response_format json_object)
        return _create_completion('{"valor": "fallback-ok", "endereco": {"cidade": "BH"}}')

    client = _ClientSemResponses(create_side_effect=_side_effect)
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    # retries=1: attempt 0 já é a última tentativa -> cai direto no fallback,
    # sem precisar mockar time.sleep.
    out = cam._llm_structured([{"role": "user", "content": "x"}], _Schema, retries=1)

    assert out == _Schema(valor="fallback-ok", endereco=_Endereco(cidade="BH"))
    # 2 chamadas: 1 tentativa estruturada (falhou) + 1 fallback via _llm_chat
    assert client.chat.completions.create.call_count == 2
    fallback_kwargs = client.chat.completions.create.call_args_list[-1].kwargs
    assert fallback_kwargs["response_format"] == {"type": "json_object"}


def test_refusal_do_modelo_aciona_fallback():
    msg_refusal = MagicMock()
    msg_refusal.refusal = "conteúdo não permitido"
    msg_refusal.parsed = None
    completion_refusal = MagicMock(choices=[MagicMock(message=msg_refusal)])

    def _side_effect(**kwargs):
        rf = kwargs.get("response_format")
        if isinstance(rf, dict) and rf.get("type") == "json_schema":
            return completion_refusal
        return _create_completion('{"valor": "pos-refusal", "endereco": {"cidade": "POA"}}')

    client = _ClientSemResponses(create_side_effect=_side_effect)
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    out = cam._llm_structured([{"role": "user", "content": "x"}], _Schema, retries=1)

    assert out == _Schema(valor="pos-refusal", endereco=_Endereco(cidade="POA"))


# ──────────────────────────────────────────────────────────────────────
# Casos de erro
# ──────────────────────────────────────────────────────────────────────
def test_propaga_erro_quando_fallback_tambem_falha():
    client = _ClientSemResponses(create_side_effect=RuntimeError("tudo falhou, inclusive o fallback"))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    with pytest.raises(RuntimeError, match="tudo falhou"):
        cam._llm_structured([{"role": "user", "content": "x"}], _Schema, retries=1)


def test_llm_chat_esgota_retries_e_propaga_excecao(monkeypatch):
    monkeypatch.setattr("camada_psicografica.time.sleep", lambda *_: None)
    client = MagicMock()
    client.chat.completions.create.side_effect = RuntimeError("erro de rede")
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    with pytest.raises(RuntimeError, match="erro de rede"):
        cam._llm_chat([{"role": "user", "content": "x"}], retries=3)

    assert client.chat.completions.create.call_count == 3


# ──────────────────────────────────────────────────────────────────────
# Helpers de baixo nível
# ──────────────────────────────────────────────────────────────────────
def test_parse_json_response_remove_cercas_markdown():
    cam = CamadaPsicografica(client=MagicMock(), model="gpt-4o")

    resultado = cam._parse_json_response('```json\n{"a": 1}\n```')

    assert resultado == {"a": 1}


def test_strict_response_format_corrige_additionalProperties_em_objeto_aninhado():
    rf = CamadaPsicografica._strict_response_format(_Schema)
    assert rf is not None
    schema = rf["json_schema"]["schema"]

    faltando = []

    def _walk(node, path="root"):
        if isinstance(node, dict):
            if node.get("type") == "object" and "properties" in node and "additionalProperties" not in node:
                faltando.append(path)
            for k, v in node.items():
                _walk(v, f"{path}.{k}")
        elif isinstance(node, list):
            for i, v in enumerate(node):
                _walk(v, f"{path}[{i}]")

    _walk(schema)
    assert faltando == [], f"objetos sem additionalProperties: {faltando}"
