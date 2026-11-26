"""
Garante o tom de voz Aira na saída do LLM: travessão (—) nunca no meio de frase
(ver aira-ux-writing/KNOWLEDGE.md, 2026-06-16). É o chokepoint por onde passa todo
output do motor — fases, consolidação e respostas do chat.
"""

import pytest

from llm.provider import (
    LLMProvider,
    _ThinkStream,
    _clean_dash,
    _sanitize,
    _strip_doc_fence,
)


@pytest.mark.parametrize(
    "raw, expected",
    [
        # travessão como separador de frase → vírgula
        ("A operação trava a diversificação — e a confiança não está dada.",
         "A operação trava a diversificação, e a confiança não está dada."),
        ("Negócios entre empresas — clientes B2B.",
         "Negócios entre empresas, clientes B2B."),
        # colado, sem espaço
        ("palavra—colada", "palavra, colada"),
        # horizontal bar (U+2015) recebe o mesmo tratamento
        ("horizontal bar ― aqui", "horizontal bar, aqui"),
    ],
)
def test_clean_dash(raw, expected):
    assert _clean_dash(raw) == expected


def test_clean_dash_handles_none_and_empty():
    assert _clean_dash("") == ""
    assert _clean_dash(None) == ""


@pytest.mark.parametrize(
    "raw, expected",
    [
        # documento inteiro embrulhado em cerca (o LLM às vezes devolve assim) →
        # sem a cerca, senão o preview vira um único code block monoespaçado
        ("```markdown\n# Priorização\n\n- item\n```", "# Priorização\n\n- item"),
        ("```\n# Doc\n```\n", "# Doc"),
        # cerca interna de código legítimo fica intacta
        ("# Doc\n\n```js\ncode\n```\n\nfim", "# Doc\n\n```js\ncode\n```\n\nfim"),
        # embrulho externo cai, cerca interna sobrevive
        ("```markdown\n# Doc\n\n```js\ncode\n```\n```", "# Doc\n\n```js\ncode\n```"),
        # sem cerca: passa intacto
        ("# Título normal\n\ntexto", "# Título normal\n\ntexto"),
        ("", ""),
    ],
)
def test_strip_doc_fence(raw, expected):
    assert _strip_doc_fence(raw) == expected


def test_sanitize_strips_doc_fence():
    out = _sanitize("<think>plano</think>```markdown\n# Fase\n\ntexto — final.\n```")
    assert out == "# Fase\n\ntexto, final."


def test_sanitize_strips_think_and_dash():
    out = _sanitize("<think>raciocínio interno</think>Resposta final — direto ao ponto.")
    assert "<think>" not in out
    assert "—" not in out
    assert out == "Resposta final, direto ao ponto."


def test_think_stream_splits_reasoning_and_content_across_chunks():
    # A tag <think> e </think> chegam partidas entre chunks (o caso que quebra um
    # parser ingênuo). O parser separa raciocínio de resposta sem perder texto.
    events: list[tuple[str, str]] = []
    p = _ThinkStream(lambda kind, text: events.append((kind, text)))
    for chunk in ["Olá <thi", "nk>pensando", " alto</th", "ink>Resp", "osta final."]:
        p.feed(chunk)
    p.finish()
    reasoning = "".join(t for k, t in events if k == "reasoning")
    content = "".join(t for k, t in events if k == "content")
    assert reasoning == "pensando alto"
    assert content == "Olá Resposta final."
    # raw acumula tudo; a sanitização final tira o bloco think, como no não-streaming.
    assert _sanitize("".join(p.raw)) == "Olá Resposta final."


# Os testes do `FallbackProvider` foram removidos junto com o mecanismo: encadear
# providers fazia o serviço responder com um modelo que ninguém escolheu, sem registrar
# qual. A garantia de que ele não voltou está em `test_no_default_provider.py`.
