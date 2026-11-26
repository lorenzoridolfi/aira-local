"""`UsageSink`: fila, retry, breaker e dreno — sem rede e sem relógio real.

⚠ NENHUM TESTE DESTE ARQUIVO DORME. `sleep`, `monotonic` e o transporte HTTP são
injetados no construtor. A regra não é estética: a suíte deste serviço já foi de
**26 s para 133 s** quando um retry passou a dormir de verdade (ver
`_sem_espera_entre_tentativas`, `conftest.py:161`). O breaker tem janela de 30 s —
testá-lo com relógio real custaria meio minuto por caso.

O dublê é um `httpx.MockTransport`, não um `post` substituído: assim o teste passa
pelo código REAL do httpx (montagem da request, serialização do JSON, tipos de
exceção) e verifica o produto, não o dublê. O transporte injetado também é ~2000×
mais barato de construir que o default (~0,1 ms contra ~0,22 s de contexto SSL) — com
um sink por caso, isso é a diferença entre 3 s e 11 s neste arquivo.

Duas formas de exercitar o sink aparecem aqui, e a diferença é deliberada:

· `sink._despachar(evento)` chamado DA THREAD DO TESTE — determinístico, é como a
  maioria dos casos verifica retry e breaker sem depender de escalonamento;
· `sink.enqueue(evento)` + `sink.close()` — exercita a thread despachante de verdade,
  que é o único jeito de verificar contrapressão e dreno.
"""

from __future__ import annotations

import inspect
import json
import logging
import queue
import threading
from datetime import datetime, timezone

import httpx
import pytest

from llm.usage import (
    BACKOFF_SEGUNDOS,
    FALHAS_PARA_ABRIR,
    JANELA_ABERTO_SEGUNDOS,
    OP_SPAWN,
    UsageEvent,
    UsageSink,
    close_usage_sink,
    get_usage_sink,
    init_usage_sink,
)

_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"
# `public.users.id` do chamador. UUID pela mesma razão do tenant: o DTO exige
# `z.string().uuid()` nos dois campos (RN-034/RN-035).
_USER = "7a2d9e40-0000-4000-8000-000000000002"


def _evento(**overrides) -> UsageEvent:
    campos = {
        "event_key": "azure:resp-1",
        "provider_response_id": "resp-1",
        "tenant_id": _TENANT,
        "user_id": _USER,
        "correlation_id": "sid-1",
        "operation": OP_SPAWN,
        "provider": "azure",
        "model": "gpt-5.4",
        "input_tokens": 100,
        "output_tokens": 30,
        "cached_tokens": None,
        "cache_write_tokens": None,
        "reasoning_tokens": None,
        "occurred_at": datetime(2026, 9, 1, 12, 0, 0, tzinfo=timezone.utc),
    }
    campos.update(overrides)
    return UsageEvent(**campos)


class _Relogio:
    """Relógio monotônico sob controle do teste."""

    def __init__(self) -> None:
        self.agora = 1000.0

    def __call__(self) -> float:
        return self.agora

    def avanca(self, segundos: float) -> None:
        self.agora += segundos


class _Transporte(httpx.MockTransport):
    """Transporte httpx dublê: grava as requests e responde pelo roteiro combinado.

    `roteiro` é consumido em ordem; cada item é um status int ou uma exceção a
    levantar. Esgotado, repete o último — assim um teste que só quer "sempre 500" não
    precisa contar tentativas de antemão.
    """

    def __init__(self, roteiro) -> None:
        self._roteiro = list(roteiro)
        self.chamadas: list[dict] = []
        super().__init__(self._responder)

    def _responder(self, request: httpx.Request) -> httpx.Response:
        self.chamadas.append(
            {"url": str(request.url), "json": json.loads(request.content or b"null")}
        )
        item = self._roteiro.pop(0) if len(self._roteiro) > 1 else self._roteiro[0]
        if isinstance(item, Exception):
            raise item
        return httpx.Response(item)


@pytest.fixture
def relogio() -> _Relogio:
    return _Relogio()


@pytest.fixture
def esperas() -> list[float]:
    """Registra os backoffs pedidos, sem dormir."""
    return []


@pytest.fixture
def faz_sink(relogio, esperas):
    """Fábrica de sinks com relógio, sleep e transporte dublados. Fecha tudo no fim."""
    criados: list[UsageSink] = []

    def _fabrica(roteiro=(201,), **kwargs) -> tuple[UsageSink, _Transporte]:
        transporte = _Transporte(roteiro)
        sink = UsageSink(
            "http://api-app.local",
            sleep=esperas.append,
            monotonic=relogio,
            transport=transporte,
            **kwargs,
        )
        criados.append(sink)
        return sink, transporte

    yield _fabrica

    for sink in criados:
        sink.close(timeout=1.0)


# ── URL e payload ─────────────────────────────────────────────────────────────


def test_url_recebe_o_path_interno_sem_barra_dupla(faz_sink):
    sink, transporte = faz_sink()
    sink._despachar(_evento())
    assert transporte.chamadas[0]["url"] == "http://api-app.local/internal/llm-usage"


def test_base_url_com_barra_final_nao_produz_barra_dupla():
    sink = UsageSink("http://api-app.local/", transport=_Transporte([201]))
    try:
        assert sink._url == "http://api-app.local/internal/llm-usage"
    finally:
        sink.close(timeout=1.0)


def test_post_leva_o_payload_do_evento(faz_sink):
    sink, transporte = faz_sink()
    sink._despachar(_evento(input_tokens=7, output_tokens=3))
    enviado = transporte.chamadas[0]["json"]
    assert enviado["total_tokens"] == 10
    assert enviado["user_id"] == _USER
    assert enviado["tenant_id"] == _TENANT


# ── Retry (RN-026) ────────────────────────────────────────────────────────────


@pytest.mark.parametrize("status_ok", [200, 201])
def test_2xx_publica_uma_vez_e_zera_o_contador_de_falhas(faz_sink, status_ok, esperas):
    sink, transporte = faz_sink(roteiro=[status_ok])
    sink._falhas_consecutivas = 3  # como se vinha falhando

    sink._despachar(_evento())

    assert len(transporte.chamadas) == 1
    assert sink._falhas_consecutivas == 0
    assert esperas == [], "não há backoff no caminho de sucesso"


def test_4xx_desiste_na_primeira_tentativa(faz_sink, esperas, caplog):
    """Retry não conserta contrato quebrado: reenviar o mesmo payload dá a mesma
    resposta. Três tentativas triplicariam o custo de um erro NOSSO."""
    sink, transporte = faz_sink(roteiro=[400])

    with caplog.at_level(logging.ERROR, logger="llm.usage"):
        sink._despachar(_evento())

    assert len(transporte.chamadas) == 1
    assert esperas == []
    assert "usage_publish_rejected" in caplog.text
    assert sink._falhas_consecutivas == 1


@pytest.mark.parametrize("status_4xx", [400, 401, 404, 422])
def test_nenhum_4xx_entra_no_retry(faz_sink, status_4xx):
    sink, transporte = faz_sink(roteiro=[status_4xx])
    sink._despachar(_evento())
    assert len(transporte.chamadas) == 1


def test_5xx_tenta_tres_vezes_com_o_backoff_da_spec(faz_sink, esperas, caplog):
    sink, transporte = faz_sink(roteiro=[500])

    with caplog.at_level(logging.ERROR, logger="llm.usage"):
        sink._despachar(_evento())

    assert len(transporte.chamadas) == 3
    assert esperas == list(BACKOFF_SEGUNDOS), "backoff fora da ordem ou do valor"
    assert "usage_publish_failed" in caplog.text


def test_erro_de_transporte_tenta_tres_vezes(faz_sink, esperas):
    """Timeout e erro de conexão são o caso que o retry existe para cobrir."""
    sink, transporte = faz_sink(roteiro=[httpx.ConnectError("sem rota")])
    sink._despachar(_evento())
    assert len(transporte.chamadas) == 3
    assert esperas == list(BACKOFF_SEGUNDOS)


def test_5xx_seguido_de_2xx_publica_sem_esgotar_as_tentativas(faz_sink, esperas):
    sink, transporte = faz_sink(roteiro=[500, 201])
    sink._despachar(_evento())
    assert len(transporte.chamadas) == 2
    assert esperas == [BACKOFF_SEGUNDOS[0]]
    assert sink._falhas_consecutivas == 0


def test_excecao_inesperada_do_cliente_nao_escapa(faz_sink):
    """RN-028: nada do sink chega ao motor — nem um erro que não é de HTTP."""
    sink, _ = faz_sink(roteiro=[RuntimeError("dublê pifou")])
    sink._despachar(_evento())  # não levanta
    assert sink._falhas_consecutivas == 1


def test_uma_passagem_conta_uma_falha_para_o_breaker(faz_sink):
    """Contar por TENTATIVA abriria o circuito com dois eventos 5xx — o breaker
    passaria a disparar em blip de rede, não em indisponibilidade."""
    sink, _ = faz_sink(roteiro=[500])
    sink._despachar(_evento())
    assert sink._falhas_consecutivas == 1


# ── Circuit breaker (RN-027) ──────────────────────────────────────────────────


def test_breaker_abre_na_quinta_falha_consecutiva(faz_sink, caplog):
    sink, transporte = faz_sink(roteiro=[500])

    with caplog.at_level(logging.ERROR, logger="llm.usage"):
        for _ in range(FALHAS_PARA_ABRIR):
            sink._despachar(_evento())

    assert sink._circuito_aberto()
    assert "usage_circuit_open" in caplog.text
    # 5 passagens × 3 tentativas, e nem uma a mais: a 5ª falha ABRE o circuito, ela
    # não é barrada por ele.
    assert len(transporte.chamadas) == FALHAS_PARA_ABRIR * 3


def test_circuito_aberto_descarta_sem_nenhum_io_de_rede(faz_sink, caplog):
    """O ponto do breaker: com o api-app fora, o retry sozinho transformaria cada
    evento em ~1 s de backoff + 3 RTT."""
    sink, transporte = faz_sink(roteiro=[500])
    for _ in range(FALHAS_PARA_ABRIR):
        sink._despachar(_evento())
    chamadas_ate_abrir = len(transporte.chamadas)

    with caplog.at_level(logging.WARNING, logger="llm.usage"):
        sink._despachar(_evento())

    assert len(transporte.chamadas) == chamadas_ate_abrir, "houve POST com circuito aberto"
    assert "circuito_aberto" in caplog.text


def test_breaker_fecha_quando_a_janela_expira(faz_sink, relogio):
    sink, transporte = faz_sink(roteiro=[500])
    for _ in range(FALHAS_PARA_ABRIR):
        sink._despachar(_evento())
    chamadas_ate_abrir = len(transporte.chamadas)

    relogio.avanca(JANELA_ABERTO_SEGUNDOS - 0.01)
    sink._despachar(_evento())
    assert len(transporte.chamadas) == chamadas_ate_abrir, "fechou antes da hora"

    relogio.avanca(0.02)
    sink._despachar(_evento())
    assert len(transporte.chamadas) > chamadas_ate_abrir


def test_expirada_a_janela_a_proxima_falha_reabre_na_hora(faz_sink, relogio):
    """Não há half-open explícito: `falhas` já está em 5, então uma tentativa real que
    falhe reabre imediatamente. Simplificação herdada do quali, e suficiente — o
    objetivo é não pagar RTT, não recuperar eventos."""
    sink, _ = faz_sink(roteiro=[500])
    for _ in range(FALHAS_PARA_ABRIR):
        sink._despachar(_evento())

    relogio.avanca(JANELA_ABERTO_SEGUNDOS + 1)
    sink._despachar(_evento())

    assert sink._circuito_aberto()


def test_sucesso_no_meio_impede_a_abertura(faz_sink):
    """"Consecutivas" é literal: 4 falhas, um 2xx e mais 4 falhas não abrem nada."""
    sink, _ = faz_sink(roteiro=[500])
    for _ in range(FALHAS_PARA_ABRIR - 1):
        sink._despachar(_evento())

    sink._registrar_sucesso()
    assert sink._falhas_consecutivas == 0

    for _ in range(FALHAS_PARA_ABRIR - 1):
        sink._despachar(_evento())
    assert not sink._circuito_aberto()


# ── Tenant ausente (RN-015) ───────────────────────────────────────────────────


def test_tenant_vazio_e_descartado_antes_do_post(faz_sink, caplog):
    """Publicar com tenant vazio produziria 4xx em série (`z.string().uuid()` + FK) e
    abriria o breaker por um erro NOSSO — calando a coleta de todos os tenants."""
    sink, transporte = faz_sink()

    with caplog.at_level(logging.ERROR, logger="llm.usage"):
        sink._despachar(_evento(tenant_id=""))

    assert transporte.chamadas == []
    assert "usage_tenant_ausente" in caplog.text
    assert sink._falhas_consecutivas == 0, "erro de programação não pode abrir o breaker"


def test_tenant_vazio_nao_gasta_a_janela_do_breaker(faz_sink):
    """O descarte é anterior ao breaker: um lote de eventos sem tenant não pode fechar
    o circuito para os eventos legítimos que vêm atrás."""
    sink, transporte = faz_sink()
    for _ in range(FALHAS_PARA_ABRIR * 2):
        sink._despachar(_evento(tenant_id=""))

    assert not sink._circuito_aberto()
    sink._despachar(_evento())
    assert len(transporte.chamadas) == 1


# ── Contrapressão (RN-024) ────────────────────────────────────────────────────


def test_fila_cheia_descarta_o_evento_novo_sem_bloquear(faz_sink, caplog):
    """`put_nowait` e nada mais: nenhuma worker thread do motor pode esperar por
    telemetria. Descarta-se o NOVO porque o antigo já está a caminho do despachante, e
    abrir espaço competiria com ele por lock no caminho crítico."""
    sink, _ = faz_sink(maxsize=2)
    sink._encerrando.set()
    sink._thread.join(timeout=1.0)  # despachante fora: a fila fica como está

    with caplog.at_level(logging.ERROR, logger="llm.usage"):
        for i in range(10):
            sink.enqueue(_evento(event_key=f"k-{i}"))  # não levanta, não pendura

    assert sink._fila.qsize() == 2
    assert sink._descartados_fila_cheia == 8
    # Os DOIS primeiros são os que ficaram — o descarte é do novo, não do antigo.
    assert [sink._fila.get_nowait().event_key for _ in range(2)] == ["k-0", "k-1"]
    assert "usage_queue_full" in caplog.text


def test_log_de_fila_cheia_e_limitado_no_tempo(faz_sink, relogio, caplog):
    """A fila enche justamente sob pressão: um log por descarte faria o coletor de
    telemetria virar a fonte da pressão que ele reporta."""
    sink, _ = faz_sink(maxsize=1)
    sink._encerrando.set()
    sink._thread.join(timeout=1.0)
    sink.enqueue(_evento())  # ocupa o único slot

    with caplog.at_level(logging.ERROR, logger="llm.usage"):
        for _ in range(50):
            sink.enqueue(_evento())
        assert caplog.text.count("usage_queue_full") == 1

        relogio.avanca(29.0)
        sink.enqueue(_evento())
        assert caplog.text.count("usage_queue_full") == 1, "logou antes da janela"

        relogio.avanca(2.0)
        sink.enqueue(_evento())
        assert caplog.text.count("usage_queue_full") == 2


def test_enqueue_nunca_levanta_nem_com_a_fila_avariada(faz_sink):
    """A garantia é de assinatura, não de implementação: `_emit_usage` chama isto
    depois de uma geração já concluída."""
    sink, _ = faz_sink()

    class _FilaQuebrada:
        maxsize = 1

        def put_nowait(self, _):
            raise RuntimeError("fila pifou")

    sink._fila = _FilaQuebrada()  # type: ignore[assignment]
    sink.enqueue(_evento())  # não levanta


# ── Cliente HTTP compartilhado (RN-025) ───────────────────────────────────────


def test_todos_os_eventos_saem_pelo_mesmo_cliente_http(faz_sink):
    """Um `httpx.Client` por evento pagaria handshake TCP/TLS em cada publicação.

    Uma sessão grande gera 100-300 eventos: com cliente novo por POST, o keep-alive
    nunca entra em jogo e a coleta passa a custar RTT de conexão por chamada de LLM.
    """
    sink, transporte = faz_sink(roteiro=[201])
    cliente = sink._client

    for i in range(3):
        sink._despachar(_evento(event_key=f"k-{i}"))

    assert len(transporte.chamadas) == 3
    assert sink._client is cliente


def test_o_post_sai_pelo_cliente_do_sink_e_nao_por_um_criado_na_hora(faz_sink, caplog):
    """Prova de que o cliente compartilhado é o que de fato publica.

    A asserção de identidade acima passaria mesmo se `_post_com_retry` abrisse um
    cliente próprio e deixasse `self._client` intocado. Aqui o cliente do sink é fechado
    ANTES do despacho: se o POST for por ele, nada sai da porta — e o httpx recusa com
    um erro que não é de HTTP, que o `except Exception` amplo absorve como falha.

    A mensagem do httpx entra na asserção de propósito: "nenhuma request chegou ao
    transporte" também seria verdade se o POST tivesse ido por um cliente NOVO (que
    falharia por outro motivo, sem transporte dublê). É o texto do erro que amarra a
    recusa ao cliente fechado do sink.
    """
    sink, transporte = faz_sink(roteiro=[201])
    sink._client.close()

    with caplog.at_level(logging.ERROR, logger="llm.usage"):
        sink._despachar(_evento())

    assert transporte.chamadas == [], "o POST não usou o cliente do sink"
    assert "closed" in caplog.text
    assert sink._falhas_consecutivas == 1


def test_timeout_default_e_de_dois_segundos_por_tentativa(faz_sink):
    """RN-025. O número é o que fecha a conta do pior caso: 3 tentativas × 2 s + 1 s de
    backoff ≈ 7 s por evento. É por caber num sink assíncrono — e não no caminho crítico
    da geração — que esse pior caso é aceitável."""
    assert inspect.signature(UsageSink.__init__).parameters["timeout"].default == 2.0

    sink, _ = faz_sink()
    assert sink._client.timeout == httpx.Timeout(2.0)


# ── Thread despachante e dreno (RN-029) ───────────────────────────────────────


def test_a_thread_despachante_e_daemon():
    """Não-daemon penduraria o processo no shutdown esperando telemetria."""
    sink = UsageSink("http://api-app.local", transport=_Transporte([201]))
    try:
        assert sink._thread.daemon
        assert sink._thread.is_alive()
    finally:
        sink.close(timeout=1.0)


def test_todos_os_eventos_sao_despachados_pela_mesma_thread():
    """RN-023: UMA thread despachante, não uma por evento.

    A asserção é sobre a IDENTIDADE da thread que executa o POST, não sobre quantas
    threads estão vivas num instante: uma thread por evento morre logo depois de
    publicar, então contar `threading.enumerate()` mediria só o instante da contagem e
    deixaria passar exatamente o defeito que este teste existe para pegar (medido — foi
    o que a primeira versão fez).

    Paralelizar a publicação uma-thread-por-evento é a forma "óbvia" de acelerar o
    sink, e é justamente o que não se quer: com o api-app lento, uma sessão grande viraria
    300 threads postando ao mesmo tempo — o coletor de telemetria como fonte da pressão
    que ele deveria reportar.
    """
    threads: list[int] = []

    def _responder(_request: httpx.Request) -> httpx.Response:
        threads.append(threading.get_ident())
        return httpx.Response(201)

    sink = UsageSink("http://api-app.local", transport=httpx.MockTransport(_responder))

    for i in range(5):
        sink.enqueue(_evento(event_key=f"k-{i}"))
    sink.close(timeout=2.0)

    assert len(threads) == 5, "algum evento não foi publicado"
    assert len(set(threads)) == 1, "os eventos saíram por threads diferentes"
    # E não é a thread do teste: o POST acontece fora do caminho de quem enfileira.
    assert threads[0] != threading.get_ident()


def test_enqueue_publica_pela_thread_e_close_drena(faz_sink):
    sink, transporte = faz_sink()
    for i in range(5):
        sink.enqueue(_evento(event_key=f"k-{i}"))

    sink.close(timeout=2.0)

    assert len(transporte.chamadas) == 5
    assert not sink._thread.is_alive()


def test_close_fecha_o_cliente_http(faz_sink):
    sink, _ = faz_sink()
    sink.close(timeout=1.0)
    assert sink._client.is_closed


def test_close_e_idempotente(faz_sink):
    sink, _ = faz_sink()
    sink.close(timeout=1.0)
    sink.close(timeout=1.0)  # não levanta


@pytest.fixture
def sink_travado():
    """Sink com a fila cheia e o despachante PRESO dentro de um POST.

    É a topologia do shutdown ruim: o api-app aceitou a conexão e não responde, a fila
    encheu atrás, e o SIGTERM chegou. Os dois testes abaixo medem partes diferentes do
    mesmo `close` nessa situação, e por isso a montagem é compartilhada.
    """
    liberado = threading.Event()
    travado = threading.Event()

    def _responder(_request: httpx.Request) -> httpx.Response:
        travado.set()
        liberado.wait(timeout=5.0)
        return httpx.Response(201)

    sink = UsageSink(
        "http://api-app.local", maxsize=3, transport=httpx.MockTransport(_responder)
    )
    for i in range(20):
        sink.enqueue(_evento(event_key=f"k-{i}"))
    assert travado.wait(timeout=2.0), "o despachante não chegou a postar"

    yield sink
    # Solta o despachante SÓ no teardown: preso, ele mantém a condição que o teste mede.
    liberado.set()


def test_close_com_fila_cheia_e_despachante_travado_nao_pendura(sink_travado, caplog):
    """SIGTERM no Fargate conta segundos. A cauda pode ser perdida — o que não pode é
    o `close` esperar por ela indefinidamente."""
    with caplog.at_level(logging.WARNING, logger="llm.usage"):
        sink_travado.close(timeout=0.05)

    assert "usage_close_incompleto" in caplog.text


def test_close_incompleto_ainda_fecha_o_cliente_http(sink_travado):
    """O `finally` do `close`: dreno incompleto não deixa socket aberto.

    Sem ele, o caminho de shutdown mais provável em produção — o que acontece quando o
    api-app está lento, que é exatamente quando a fila está cheia — seria o único que
    vaza conexão. Um processo que está morrendo com socket aberto é pior que um POST
    abortado em voo, e o POST em voo a thread daemon absorve no `except` do laço.
    """
    sink_travado.close(timeout=0.05)

    assert sink_travado._client.is_closed


def test_uma_falha_de_despacho_nao_mata_a_thread(faz_sink):
    """Thread morta faria a coleta parar em silêncio pelo resto do processo — pior que
    perder o evento que a matou."""
    sink, transporte = faz_sink(roteiro=[RuntimeError("primeiro pifa"), 201])

    sink.enqueue(_evento(event_key="k-0"))
    sink.enqueue(_evento(event_key="k-1"))
    sink.close(timeout=2.0)

    assert len(transporte.chamadas) == 2


# ── Singleton do processo ─────────────────────────────────────────────────────


# O singleton é estado de PROCESSO, e quem o zera em volta de cada teste é a
# `_usage_nao_publica` do `conftest.py` — de lá, ela cobre a suíte inteira, e não só os
# quatro casos abaixo. Os testes daqui podem deixar o sink de pé; o teardown o fecha.


def test_sem_init_o_sink_do_processo_e_nulo():
    """`None` é o predicado de 'não medir' em toda a feature — é o que faz um processo
    que nunca chamou `init_usage_sink` (todo teste de unidade) sair de graça."""
    assert get_usage_sink() is None


def test_init_publica_o_sink_do_processo():
    sink = init_usage_sink("http://api-app.local", transport=_Transporte([201]))
    assert get_usage_sink() is sink


def test_init_repetido_fecha_o_anterior():
    """Sem isso, a thread órfã seguiria despachando para a URL antiga pelo resto do
    processo — e o breaker do sink novo não veria as falhas dela."""
    primeiro = init_usage_sink("http://api-app.local", transport=_Transporte([201]))
    segundo = init_usage_sink("http://outro.local", transport=_Transporte([201]))

    assert get_usage_sink() is segundo
    assert not primeiro._thread.is_alive()
    assert primeiro._client.is_closed


def test_close_do_processo_e_idempotente():
    init_usage_sink("http://api-app.local", transport=_Transporte([201]))
    close_usage_sink(timeout=1.0)
    close_usage_sink(timeout=1.0)
    assert get_usage_sink() is None


def test_o_breaker_e_estado_compartilhado_do_processo():
    """Um sink por sessão reiniciaria o contador de falhas a cada geração e o circuito
    nunca abriria — o breaker só protege se o estado for único."""
    sink = init_usage_sink("http://api-app.local", transport=_Transporte([201]))
    assert get_usage_sink() is sink
    sink._falhas_consecutivas = 4
    assert get_usage_sink()._falhas_consecutivas == 4


def test_fila_e_queue_com_teto(faz_sink):
    """Fila ilimitada trocaria descarte por crescimento de heap: com o api-app fora, o
    processo do motor morreria de memória em vez de perder telemetria."""
    sink, _ = faz_sink()
    assert isinstance(sink._fila, queue.Queue)
    assert sink._fila.maxsize == 1000
