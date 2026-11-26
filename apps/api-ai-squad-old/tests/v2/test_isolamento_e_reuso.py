"""O que a v2 COMPARTILHA com a v1, e por quê — CA-9 e CA-13.

Três reusos que parecem detalhe de implementação e são decisão de produto:

  · **broker** — o mesmo objeto, logo os dois streams são intercambiáveis: o da v1 entrega
    uma sessão da v2 e vice-versa. É o que faz um F5 com a flag do front trocada continuar
    funcionando, em vez de cair em keepalive mudo.
  · **teto de concorrência** — o mesmo semáforo, logo `CREW_MAX_CONCURRENT_SESSIONS`
    continua sendo o teto do PROCESSO. Um semáforo próprio dobraria o limite real sem
    ninguém pedir.
  · **store e registro vivo** — os mesmos, logo a sessão da v2 nasce nas tabelas de sempre
    e as rotas de leitura da v1 já a servem. É a decisão que fez três rotas bastarem.
"""

from __future__ import annotations

import events
import routes.sessions as v1s
import session_live
import store
import stream_ticket
from v2.routes import sessions as v2s


def test_o_broker_e_o_mesmo_objeto_da_v1():
    assert v2s.broker is events.broker


def test_o_que_a_v2_publica_chega_a_um_assinante_da_v1():
    """A prova de que os dois streams são intercambiáveis: quem assinou pelo gerador da v1
    recebe o evento publicado pelo worker da v2."""
    fila_v1 = v1s.broker.subscribe("sessao-x")
    try:
        v2s.broker.publish("sessao-x", {"type": "phase", "data": {"phase_id": "1"}})
        assert fila_v1.get_nowait() == {"type": "phase", "data": {"phase_id": "1"}}
    finally:
        v1s.broker.unsubscribe("sessao-x", fila_v1)


def test_o_teto_de_concorrencia_e_o_mesmo_semaforo():
    assert v2s._session_gate is v1s._session_gate


def test_uma_vaga_tomada_pela_v2_falta_para_a_v1():
    """Semáforos separados dariam 2N sessões simultâneas num processo dimensionado para N."""
    tomadas = []
    try:
        while v2s._session_gate.try_acquire():
            tomadas.append(1)
        assert tomadas, "o teto deveria admitir ao menos uma sessão"
        assert v1s._session_gate.try_acquire() is False
    finally:
        for _ in tomadas:
            v2s._session_gate.release()


def test_a_v2_usa_o_store_o_registro_vivo_e_o_ticket_da_v1():
    assert v2s.store is store
    assert v2s.session_live is session_live
    assert v2s.stream_ticket is stream_ticket


def test_a_v2_nao_tem_store_nem_broker_proprios():
    """Um `v2/store.py` ou `v2/events.py` significaria duas fontes de verdade para a mesma
    sessão — e o sintoma seria uma sessão que existe num stream e não no outro."""
    import pathlib

    v2_dir = pathlib.Path(__file__).resolve().parents[2] / "src" / "v2"
    assert not (v2_dir / "store.py").exists()
    assert not (v2_dir / "events.py").exists()
