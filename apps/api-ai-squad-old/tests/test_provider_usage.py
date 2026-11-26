"""Captura de tokens por chamada (`on_usage`) — sem rede.

O caminho streaming é o difícil e o arriscado:
  · com `stream_options.include_usage` o servidor manda um chunk FINAL que carrega o
    usage e vem com `choices` VAZIO — exatamente o que o guard do laço descarta. O teste
    prova que ele não é mais perdido.
  · `stream_options` é campo extra no corpo, e servidor compat que não o conhece devolve
    400. O teste prova que a geração sai íntegra mesmo assim (reabre sem o campo) e que a
    captura se desliga para não repetir o erro a cada chamada.
  · erro REAL (contexto, auth) não pode virar segunda chamada nem desligar a captura.
"""

from __future__ import annotations

import pytest

from llm.provider import AnthropicProvider, OpenAICompatProvider, StubProvider


# ── Fakes de streaming ───────────────────────────────────────────────────────

class _Delta:
    def __init__(self, content=None):
        self.content = content
        self.reasoning_content = None
        self.reasoning = None


class _StreamChoice:
    def __init__(self, content):
        self.delta = _Delta(content)


class _Chunk:
    """Chunk de stream. `choices=[]` + `usage` é a forma do chunk final do include_usage."""

    def __init__(self, content=None, usage=None):
        self.choices = [_StreamChoice(content)] if content is not None else []
        self.usage = usage


class _U:
    def __init__(self, p, c):
        self.prompt_tokens = p
        self.completion_tokens = c


class _StreamCompletions:
    def __init__(self, parent, chunks, *, fail_on_stream_options=None):
        self._parent = parent
        self._chunks = chunks
        self._fail = fail_on_stream_options

    def create(self, **kw):
        self._parent.calls.append(kw)
        if self._fail and "stream_options" in kw:
            raise self._fail
        return iter(self._chunks)


class _Chat:
    def __init__(self, completions):
        self.completions = completions


class _FakeStreamClient:
    def __init__(self, chunks, *, fail_on_stream_options=None):
        self.calls: list[dict] = []
        self.chat = _Chat(_StreamCompletions(self, chunks, fail_on_stream_options=fail_on_stream_options))


def _collect(provider, **kw) -> tuple[str, list[dict]]:
    seen: list[dict] = []
    text = provider.complete("SYS", "USR", on_usage=seen.append, **kw)
    return text, seen


# ── Streaming: o chunk de usage não é mais descartado ────────────────────────

def test_streaming_captures_usage_from_choiceless_final_chunk():
    chunks = [_Chunk("Olá "), _Chunk("mundo"), _Chunk(usage=_U(120, 45))]
    client = _FakeStreamClient(chunks)
    p = OpenAICompatProvider(client, "gpt-4o-mini", 0.7, 500, stream_usage=True)

    text, seen = _collect(p, on_delta=lambda k, t: None)

    assert text == "Olá mundo"                       # o texto continua íntegro
    assert seen == [{"prompt_tokens": 120, "completion_tokens": 45}]
    assert client.calls[0]["stream_options"] == {"include_usage": True}


def test_streaming_without_usage_reports_none_not_zero():
    """Ausência de contagem é None. Zero seria uma medição — e mentiria na soma."""
    client = _FakeStreamClient([_Chunk("texto")])
    p = OpenAICompatProvider(client, "qwen3:8b", 0.7, 500, stream_usage=False)

    _, seen = _collect(p, on_delta=lambda k, t: None)

    assert seen == [{"prompt_tokens": None, "completion_tokens": None}]
    assert "stream_options" not in client.calls[0]   # provider fora da allowlist


# ── RK-1: telemetria nunca custa uma geração ─────────────────────────────────

def test_param_error_falls_back_without_stream_options_and_keeps_text():
    erro = TypeError("Unknown parameter: 'stream_options'")
    client = _FakeStreamClient([_Chunk("resposta viva")], fail_on_stream_options=erro)
    p = OpenAICompatProvider(client, "llama3.2:3b", 0.7, 500, stream_usage=True)

    text, seen = _collect(p, on_delta=lambda k, t: None)

    assert text == "resposta viva"                   # a geração saiu inteira
    assert seen == [{"prompt_tokens": None, "completion_tokens": None}]
    assert len(client.calls) == 2                    # 1ª com o campo, 2ª sem
    assert "stream_options" not in client.calls[1]
    assert p._stream_usage is False                  # desligado para as próximas


def test_param_error_disables_capture_for_subsequent_calls():
    erro = ValueError("unrecognized request argument supplied: stream_options")
    client = _FakeStreamClient([_Chunk("x")], fail_on_stream_options=erro)
    p = OpenAICompatProvider(client, "m", 0.7, 500, stream_usage=True)

    p.complete("s", "u", on_delta=lambda k, t: None)
    p.complete("s", "u", on_delta=lambda k, t: None)

    # 2 (primeira chamada: tenta e reabre) + 1 (segunda já nasce sem o campo) = 3
    assert len(client.calls) == 3
    assert not any("stream_options" in c for c in client.calls[1:])


def test_real_error_propagates_without_second_attempt():
    """400 de contexto estourado NÃO é erro de parâmetro: propaga na hora, sem gastar
    uma segunda chamada e sem desligar a captura por um motivo errado."""
    erro = RuntimeError("maximum context length is 8192 tokens")
    client = _FakeStreamClient([_Chunk("x")], fail_on_stream_options=erro)
    p = OpenAICompatProvider(client, "m", 0.7, 500, stream_usage=True)

    with pytest.raises(RuntimeError, match="context length"):
        p.complete("s", "u", on_delta=lambda k, t: None)

    assert len(client.calls) == 1
    assert p._stream_usage is True


# ── Não-streaming: usage vem de graça ────────────────────────────────────────

class _Msg:
    def __init__(self, content):
        self.content = content


class _Choice:
    def __init__(self, content):
        self.message = _Msg(content)


class _Resp:
    def __init__(self, content, usage=None):
        self.choices = [_Choice(content)]
        self.usage = usage


class _PlainCompletions:
    def __init__(self, parent, resp):
        self._parent = parent
        self._resp = resp

    def create(self, **kw):
        self._parent.calls.append(kw)
        return self._resp


class _FakePlainClient:
    def __init__(self, content, usage=None):
        self.calls: list[dict] = []
        self.chat = _Chat(_PlainCompletions(self, _Resp(content, usage)))


def test_non_streaming_reads_usage_from_response():
    client = _FakePlainClient("pronto", usage=_U(300, 90))
    p = OpenAICompatProvider(client, "gpt-4o-mini", 0.7, 500, stream_usage=True)

    _, seen = _collect(p)

    assert seen == [{"prompt_tokens": 300, "completion_tokens": 90}]
    # sem on_delta não há stream: `stream_options` não tem por que aparecer
    assert "stream_options" not in client.calls[0]


# ── Anthropic: usage traduzido de input/output_tokens ────────────────────────

class _Block:
    def __init__(self, text):
        self.type = "text"
        self.text = text


class _AUsage:
    def __init__(self, i, o):
        self.input_tokens = i
        self.output_tokens = o


class _AMsg:
    def __init__(self, text, usage=None):
        self.content = [_Block(text)]
        self.usage = usage


class _AMessages:
    def __init__(self, msg):
        self._msg = msg

    def create(self, **kw):
        return self._msg


class _FakeAnthropic:
    def __init__(self, msg):
        self.messages = _AMessages(msg)


def test_anthropic_translates_input_output_tokens():
    p = AnthropicProvider(_FakeAnthropic(_AMsg("dito", _AUsage(70, 25))), "claude", 1000)
    _, seen = _collect(p)
    assert seen == [{"prompt_tokens": 70, "completion_tokens": 25}]


def test_anthropic_without_usage_reports_none():
    p = AnthropicProvider(_FakeAnthropic(_AMsg("dito")), "claude", 1000)
    _, seen = _collect(p)
    assert seen == [{"prompt_tokens": None, "completion_tokens": None}]


# ── Blindagem: on_usage quebrado não derruba a geração ───────────────────────

def test_broken_on_usage_callback_does_not_break_generation():
    client = _FakePlainClient("entregue", usage=_U(1, 2))
    p = OpenAICompatProvider(client, "m", 0.7, 500)

    def explode(_u):
        raise RuntimeError("consumidor de telemetria quebrado")

    assert p.complete("s", "u", on_usage=explode) == "entregue"


def test_stub_accepts_on_usage_and_reports_none():
    seen: list[dict] = []
    StubProvider().complete("SYS", "USR", on_usage=seen.append)
    assert seen == [{"prompt_tokens": None, "completion_tokens": None}]
