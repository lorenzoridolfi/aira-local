"""Ciclo de vida do sink de consumo no `lifespan`, e o que o boot diz sobre ele.

⚠ POR QUE ESTE ARQUIVO EXISTE, e não só o teste unitário do sink. Os três modos de
errar esta ligação são silenciosos:

· sink subido DEPOIS do `yield` → as sessões da janela entre o boot e o primeiro POST
  não são medidas, e nada avisa;
· `close` fora de um `finally` → a thread despachante sobrevive ao shutdown e o socket
  fica aberto, o que num Fargate que recicla task aparece como vazamento, não como bug
  de telemetria;
· `init` que levanta → o boot morre por causa da MEDIÇÃO de custo, que é o pior
  resultado possível desta feature.

Nenhum dos três produz teste vermelho em qualquer outro arquivo.

O `lifespan` é exercitado DE VERDADE (`async with main.lifespan(...)`), com só as
dependências de BANCO dubladas — os testes que sobem o app inteiro com lifespan são
`-m pg` e ficam fora do gate default. Dublar o próprio `lifespan` deixaria passar
justamente a ordem das linhas, que é o que este arquivo verifica.
"""

from __future__ import annotations

import logging

import pytest

import main
from llm.usage import close_usage_sink, get_usage_sink

_URL = "http://api-app.local:5800"


class _SettingsDublê:
    database_backend_log = "postgresql (dublê, sem banco)"


@pytest.fixture
def boot(monkeypatch: pytest.MonkeyPatch):
    """Torna o `lifespan` real rodável sem Postgres.

    Dubla SÓ o banco: `get_settings` (fail-loud sem `DATABASE_URL`, e a suíte é
    hermética), `set_app_loop` e o `with_boot_retry` que abre a primeira conexão. Tudo
    o que diz respeito a usage segue sendo o código de produção.
    """
    monkeypatch.setattr(main.config, "get_settings", _SettingsDublê)
    monkeypatch.setattr(main.db, "set_app_loop", lambda _loop: None)

    async def _reconcilia_nada(_op, **_kwargs):
        return 0

    monkeypatch.setattr(main.db, "with_boot_retry", _reconcilia_nada)


@pytest.fixture
def destino_de_usage(monkeypatch: pytest.MonkeyPatch):
    """Só o DESTINO, porque é a única coisa que sobrou configurável.

    Esta fixture chamava-se `coleta_ligada` e ligava `LLM_USAGE_ENABLED`; não há mais o
    que ligar — o sink sobe em todo boot. Fixar a URL segue valendo para as asserções
    não dependerem do default de `config`.
    """
    monkeypatch.setattr(main.config, "API_APP_INTERNAL_URL", _URL)


@pytest.fixture
def espia_ciclo(monkeypatch: pytest.MonkeyPatch) -> list:
    """Registra a SEQUÊNCIA de eventos do ciclo de vida.

    É uma lista única, e não dois contadores, porque metade dos defeitos desta task é
    de ORDEM: `init` depois do `yield` mede zero na primeira requisição, e `close`
    antes dele encerra a coleta com o app de pé.
    """
    eventos: list = []
    monkeypatch.setattr(main, "init_usage_sink", lambda url: eventos.append(("init", url)))
    monkeypatch.setattr(
        main, "close_usage_sink", lambda timeout: eventos.append(("close", timeout))
    )
    return eventos


# ── O sink de pé, e para onde ─────────────────────────────────────────────────


async def test_boot_sobe_o_sink_com_a_url_configurada(boot, destino_de_usage, espia_ciclo):
    async with main.lifespan(main.app):
        pass
    assert ("init", _URL) in espia_ciclo


async def test_o_sink_sobe_ANTES_do_yield(boot, destino_de_usage, espia_ciclo):
    """A janela entre o boot e o primeiro POST não pode ficar sem coleta — e um `init`
    depois do `yield` não dá erro nenhum, só mede zero até alguém reiniciar o processo."""
    async with main.lifespan(main.app):
        espia_ciclo.append(("app_no_ar", None))

    nomes = [nome for nome, _ in espia_ciclo]
    assert nomes == ["init", "app_no_ar", "close"]


async def test_log_de_boot_diz_ligado_e_para_onde(boot, destino_de_usage, espia_ciclo, caplog):
    """É a única superfície em que o operador lê se a coleta está de pé. Sem ela, "por
    que a sessão não apareceu no ledger?" não tem primeira pergunta."""
    with caplog.at_level(logging.INFO, logger="main"):
        async with main.lifespan(main.app):
            pass

    assert "llm_usage=on" in caplog.text
    assert _URL in caplog.text


# ── Não há mais como não medir ────────────────────────────────────────────────
#
# O que estes dois testes guardam é o inverso do que este arquivo guardava antes: ali,
# a seção "coleta desligada" provava que `ENABLED=false` não custava nada. Agora não
# existe `false` — e o modo de a decisão ser desfeita em silêncio é alguém reintroduzir
# uma condição na frente do `init`, que não deixaria teste nenhum vermelho.


async def test_boot_sobe_o_sink_sem_nenhuma_env_declarada(boot, espia_ciclo):
    """Sem `destino_de_usage`: nada monkeypatchado, config como veio do ambiente.

    É o caso do serviço num ambiente que não conhece esta feature — e ele mede assim
    mesmo, para o default do ledger nunca mais ser "vazio".
    """
    async with main.lifespan(main.app):
        pass

    assert any(nome == "init" for nome, _ in espia_ciclo)


async def test_o_boot_nunca_loga_a_coleta_como_desligada(boot, destino_de_usage, espia_ciclo, caplog):
    """`llm_usage=off` era um estado de operação; hoje seria um bug. As duas saídas
    possíveis desta linha são `on` (sink de pé) e `falhou` (init levantou)."""
    with caplog.at_level(logging.INFO, logger="main"):
        async with main.lifespan(main.app):
            pass

    assert "llm_usage=off" not in caplog.text
    assert "llm_usage=on" in caplog.text


# ── Shutdown ──────────────────────────────────────────────────────────────────


async def test_close_roda_no_shutdown_com_o_teto_de_tres_segundos(
    boot, destino_de_usage, espia_ciclo
):
    """O teto é o que torna isto compatível com o SIGTERM do Fargate: perder a cauda da
    fila é aceitável, esperar por ela indefinidamente não."""
    async with main.lifespan(main.app):
        pass

    assert ("close", 3.0) in espia_ciclo


async def test_close_roda_mesmo_com_excecao_no_corpo_do_app(boot, destino_de_usage, espia_ciclo):
    """`finally`, não uma linha depois do `yield`: um erro no shutdown de outro
    componente deixaria a thread despachante viva e o socket aberto."""
    with pytest.raises(RuntimeError, match="shutdown sujo"):
        async with main.lifespan(main.app):
            raise RuntimeError("shutdown sujo")

    assert any(nome == "close" for nome, _ in espia_ciclo)


async def test_close_roda_mesmo_quando_o_init_falhou(boot, destino_de_usage, monkeypatch):
    """Chamado sem guarda nenhuma porque é idempotente e no-op sem sink.

    Condicionar o `close` a "o init deu certo?" criaria um caminho em que um `init` que
    levanta DEPOIS de já ter construído o sink (URL válida, thread de pé, falha adiante)
    deixaria a thread despachante sem quem a feche.
    """
    fechou: list = []
    monkeypatch.setattr(
        main, "init_usage_sink", lambda _url: (_ for _ in ()).throw(RuntimeError("pifou"))
    )
    monkeypatch.setattr(main, "close_usage_sink", lambda timeout: fechou.append(timeout))

    async with main.lifespan(main.app):
        pass

    assert fechou == [3.0]


async def test_falha_no_close_nao_transforma_shutdown_limpo_em_erro(
    boot, destino_de_usage, monkeypatch, caplog
):
    def _close_pifado(timeout):
        raise RuntimeError("join travou")

    monkeypatch.setattr(main, "init_usage_sink", lambda _url: None)
    monkeypatch.setattr(main, "close_usage_sink", _close_pifado)

    with caplog.at_level(logging.WARNING, logger="main"):
        async with main.lifespan(main.app):
            pass  # não levanta

    assert "falha ao fechar o sink" in caplog.text


# ── Fail-soft do init ─────────────────────────────────────────────────────────


async def test_sink_que_levanta_no_init_nao_derruba_o_boot(
    boot, destino_de_usage, monkeypatch, caplog
):
    """A troca, explícita: sem coleta o serviço perde a medição de custo; sem boot ele
    perde tudo. Uma URL malformada no secret não pode tirar o motor do ar por causa da
    telemetria."""
    def _init_pifado(_url):
        raise RuntimeError("URL malformada no secret")

    monkeypatch.setattr(main, "init_usage_sink", _init_pifado)
    monkeypatch.setattr(main, "close_usage_sink", lambda timeout: None)

    with caplog.at_level(logging.INFO, logger="main"):
        async with main.lifespan(main.app):
            pass  # o boot completa

    assert "llm_usage=falhou" in caplog.text
    assert "URL malformada no secret" in caplog.text


async def test_init_que_falha_nao_loga_a_coleta_como_ligada(
    boot, destino_de_usage, monkeypatch, caplog
):
    """⚠ O log reporta o estado REAL, não o que a config pediu. Mesma disciplina do
    `corpus=%s`: um log de boot que mente é pior que nenhum, porque é a única superfície
    em que o operador lê o estado da coleta."""
    monkeypatch.setattr(main, "init_usage_sink", lambda _url: (_ for _ in ()).throw(OSError("boom")))
    monkeypatch.setattr(main, "close_usage_sink", lambda timeout: None)

    with caplog.at_level(logging.INFO, logger="main"):
        async with main.lifespan(main.app):
            pass

    assert "llm_usage=on" not in caplog.text


# ── Ponta a ponta, com o sink de verdade ──────────────────────────────────────


async def test_boot_deixa_o_sink_do_processo_disponivel(boot, destino_de_usage):
    """Sem espião nenhum: é o `init_usage_sink`/`get_usage_sink` reais. Os espiões acima
    verificam a ORDEM e os argumentos; este verifica que a ligação de fato publica o
    singleton que `_emit_usage` vai consultar em toda resposta do provedor."""
    try:
        async with main.lifespan(main.app):
            sink = get_usage_sink()
            assert sink is not None
            assert sink._url == f"{_URL}/internal/llm-usage"
        # O `close` do lifespan é o de verdade aqui: o singleton some no shutdown.
        assert get_usage_sink() is None
    finally:
        close_usage_sink(timeout=1.0)
