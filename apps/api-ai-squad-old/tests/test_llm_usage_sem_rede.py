"""Canário da guarda de rede da coleta de consumo (`conftest._usage_sem_saida_de_rede`).

A guarda protege a suíte inteira, então ela é do tipo que ninguém percebe quando cai:
se o desvio do construtor deixar de valer, nenhum teste fica vermelho — o sink volta a
falar com o mundo, e o sintoma aparece como evento de cobrança com dados de teste em
`llm_usage_events`, uma tabela que não sabe distinguir um evento de teste de um real.

Este arquivo é o único que fica vermelho nesse dia. É também o lugar onde a guarda pode
ser exercitada de propósito: os testes daqui PROVOCAM a tentativa de POST, conferem que
ela foi barrada e limpam o registro — e a limpeza é obrigatória, porque a asserção de
`_usage_nao_publica` roda no teardown de todo teste e acusaria este mesmo.
"""

from __future__ import annotations

import httpx
import pytest

from conftest import POSTS_DE_USAGE_BARRADOS, acusar_publicacao_real
from llm import provider as provider_module
from llm import usage as usage_module
from llm.usage import (
    OP_SPAWN,
    UsageEvent,
    agora_utc,
    close_usage_sink,
    get_usage_sink,
    init_usage_sink,
)
from llm.usage import UsageSink as _SinkDeProducao  # noqa: N811

# ⚠ `_SinkDeProducao` é a classe ORIGINAL: este `import` roda na COLETA, antes de a
# fixture de sessão instalar o desvio. É o que dá ao teste abaixo as duas pontas da
# substituição para comparar. Se algum dia a coleta passar a ser preguiçosa, o `is not`
# fica vermelho — o modo de falha é visível, não silencioso.

_URL_BASE = "http://api-app.local"
_URL_INTERNA = f"{_URL_BASE}/internal/llm-usage"
_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"


def _evento() -> UsageEvent:
    """Evento válido e com tenant — as duas recusas baratas de `_despachar` passam.

    Sem tenant o evento morreria em `_despachar` antes do POST (RN-015) e o teste
    passaria sem exercitar o transporte, que é justamente o que ele mede.
    """
    return UsageEvent(
        event_key="stub:resp-1",
        provider_response_id="resp-1",
        tenant_id=_TENANT,
        # Nulo de propósito: o que este arquivo mede é o TRANSPORTE, e o autor do evento
        # não muda em nada o caminho até a rede.
        user_id=None,
        correlation_id="sid-1",
        operation=OP_SPAWN,
        provider="stub",
        model="stub",
        input_tokens=100,
        output_tokens=30,
        cached_tokens=None,
        cache_write_tokens=None,
        reasoning_tokens=None,
        occurred_at=agora_utc(),
    )


@pytest.fixture
def registro_limpo():
    """Esvazia o registro na saída, para o teste não se autoacusar no teardown."""
    yield POSTS_DE_USAGE_BARRADOS
    POSTS_DE_USAGE_BARRADOS.clear()


# ── O default: nenhum sink de pé, nenhum POST possível ────────────────────────


def test_sink_do_processo_e_nulo_num_teste_qualquer():
    """`None` é o predicado de "não medir": é o que faz um teste que não fala de custo
    não pagar nada por esta feature existir."""
    assert get_usage_sink() is None


def test_a_guarda_esta_instalada_no_construtor_e_nao_no_httpx():
    """A classe do módulo é a substituta; `httpx.Client` segue intocado.

    Trocar `httpx.Client` alcançaria todo cliente HTTP do processo — inclusive o do
    `TestClient` das rotas. A guarda tem de ser mais estreita que isso.
    """
    assert usage_module.UsageSink is not _SinkDeProducao
    assert issubclass(usage_module.UsageSink, _SinkDeProducao)
    # A guarda é estreita de propósito: o cliente HTTP do módulo é o de verdade.
    assert usage_module.httpx.Client is httpx.Client


# ── Provocando a tentativa ────────────────────────────────────────────────────


def test_sink_sem_transporte_nao_alcanca_a_rede(registro_limpo):
    """O caminho REAL de produção (`init_usage_sink` sem transporte), barrado.

    É este o teste que dá sentido à guarda: `init_usage_sink(base_url)` é exatamente a
    chamada do `lifespan`, e sem o desvio ela sobe um `httpx.Client` que resolve DNS e
    abre socket contra a URL configurada.
    """
    init_usage_sink(_URL_BASE)
    get_usage_sink().enqueue(_evento())
    close_usage_sink(timeout=2.0)  # o `close` drena: o despacho já aconteceu

    assert registro_limpo == [_URL_INTERNA]


def test_a_tentativa_barrada_nao_levanta_no_chamador(registro_limpo):
    """Por que o REGISTRO existe, e não só a exceção do transporte.

    O sink é fail-open por contrato: `_post_com_retry` engole qualquer exceção e loga,
    porque medir custo não pode derrubar a geração. Então o `AssertionError` do
    transporte proibido morre no `except` do produto — o teste que publicasse de verdade
    seguiria VERDE. É o registro, conferido no teardown de `_usage_nao_publica`, que
    transforma a tentativa em falha.
    """
    init_usage_sink(_URL_BASE)
    get_usage_sink().enqueue(_evento())  # não levanta
    close_usage_sink(timeout=2.0)  # nem aqui

    assert registro_limpo, "a tentativa tem de ficar registrada, ou ninguém a vê"


def test_uma_tentativa_por_evento_mesmo_com_retry(registro_limpo):
    """O `AssertionError` não é falha transitória: o retry não o repete.

    `_post_com_retry` só reenvia diante de `httpx.HTTPError` e de 5xx. Um erro
    inesperado cai no `except Exception` amplo, que desiste na hora — então um evento
    barrado gasta UMA tentativa, não três.
    """
    init_usage_sink(_URL_BASE)
    get_usage_sink().enqueue(_evento())
    close_usage_sink(timeout=2.0)

    assert len(registro_limpo) == 1


def test_a_acusacao_levanta_e_nao_contamina_o_proximo_teste():
    """A lógica que transforma o registro em teste vermelho, exercitada direto.

    Limpar ao acusar é o que evita cascata: sem isso, um único teste que publicasse
    derrubaria todos os seguintes, e a causa ficaria escondida no meio de 300 falhas.
    """
    POSTS_DE_USAGE_BARRADOS.append(_URL_INTERNA)

    with pytest.raises(AssertionError, match="publicar consumo de LLM"):
        acusar_publicacao_real()

    assert POSTS_DE_USAGE_BARRADOS == []


def test_a_acusacao_e_calada_quando_ninguem_publicou():
    """O caminho de 1800 testes por rodada: nenhum custo, nenhuma mensagem."""
    assert acusar_publicacao_real() is None


# ── O que a guarda NÃO atrapalha ──────────────────────────────────────────────


def test_transporte_do_proprio_teste_vence_a_guarda():
    """Quem passa `transport=` segue com o dele — é como `test_llm_usage_sink.py`
    exercita retry, backoff e breaker contra o código real do httpx."""
    chamadas: list[str] = []

    def _responder(request: httpx.Request) -> httpx.Response:
        chamadas.append(str(request.url))
        return httpx.Response(201)

    sink = init_usage_sink(_URL_BASE, transport=httpx.MockTransport(_responder))
    sink.enqueue(_evento())
    close_usage_sink(timeout=2.0)

    assert chamadas == [_URL_INTERNA]
    assert not POSTS_DE_USAGE_BARRADOS, "o transporte proibido não devia ter entrado"


# ── A fixture de quem quer medir ──────────────────────────────────────────────


def test_usage_sink_fake_coleta_o_que_o_produto_publica(usage_sink_fake):
    """A fixture está ligada no ponto que `_emit_usage` consulta, não num vizinho.

    Exercita o caminho inteiro — escopo aberto por `medindo()`, evento montado por
    `_emit_usage` — porque uma fixture que só devolve um objeto provaria apenas que o
    objeto existe.
    """
    ident = usage_module.UsageIdentity(
        tenant_id=_TENANT, correlation_id="sid-1", operation=OP_SPAWN
    )

    class _Usage:
        prompt_tokens = 100
        completion_tokens = 30

    with provider_module.medindo(usage_id=ident, session="sid-1", bloco="spawn"):
        provider_module._emit_usage(
            None, _Usage(), provider="stub", model="stub", response_id="resp-1"
        )

    assert usage_sink_fake.por_operacao() == {OP_SPAWN: 1}
    assert usage_sink_fake.eventos[0].tenant_id == _TENANT


def test_usage_sink_fake_e_opt_in():
    """Sem pedir a fixture, o seam do produto está intocado.

    Um dublê autouse faria `get_usage_sink()` nunca ser `None` — e os testes que provam
    que a coleta desligada sai de graça passariam sem exercitar essa decisão.
    """
    assert provider_module.get_usage_sink is usage_module.get_usage_sink
