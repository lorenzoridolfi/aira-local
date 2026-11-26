"""Escopo de custo na montagem do entregável: `_run_wave` e os reparos por item.

⚠ POR QUE ESTE ARQUIVO EXISTE. A síntese é a fase mais cara da sessão em tokens por
chamada — cada fragmento reenvia o prior condensado inteiro — e `_structure_fragment`
REPETE o mesmo prompt byte a byte quando o parse falha, até `_SYNTH_RETRIES + 1` vezes.
O ledger tem de ver cada tentativa: é o mesmo custo invisível que o `tentativa=` do
timing local existiu para revelar.

⚠ Onde essa granularidade REALMENTE mora, para não se atribuir mérito ao lugar errado:
em `_emit_usage`, que emite uma vez por RESPOSTA do provedor (design §7.3), não na
posição do `medindo()`. Mover o escopo para fora do laço de tentativas não reduziria a
contagem — o que ele controla é a quem se cobra, não quantas vezes. Os casos de
retentativa abaixo fixam o CONTRATO observável (N tentativas → N eventos, e um fragmento
que falha em todas ainda cobra o que gastou); quem os protege estruturalmente é
`tests/test_llm_usage_scope.py`.

O que a posição do escopo controla é o `ThreadPoolExecutor` de `_run_wave`. Como no
runner, a identidade tem de estar ativa DENTRO do callable submetido ao pool — aqui por
uma via indireta: `_structure_fragment` abre o bloco, e ele roda dentro de
`_timed_fragment`. É `usage_id` chegar até lá que faz isso ser verdade, e são os dois
casos de onda que o verificam (com pool real, porque com pool serializado o defeito
passaria verde).
"""

from __future__ import annotations

import threading

import pytest

from llm import provider as provider_module
from llm.usage import OP_SPAWN, UsageIdentity
from v2.engine import deliverable as deliverable_module
from v2.engine.deliverable import (
    _SYNTH_RETRIES,
    _Montagem,
    _run_wave,
    _structure_fragment,
)

_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"
_SESSAO = "sess-deliverable"


def _ident() -> UsageIdentity:
    # `OP_SPAWN` de propósito: é a `operation` de quem MONTA a identidade da sessão, e o
    # que se verifica abaixo é que `_structure_fragment` a deriva para `squad_synthesis`.
    # Passar a operação já certa esconderia um `com_operacao` esquecido.
    return UsageIdentity(tenant_id=_TENANT, correlation_id=_SESSAO, operation=OP_SPAWN)


class _UsageFalso:
    prompt_tokens = 30
    completion_tokens = 12


class _SynthDuble:
    """Provider de síntese que publica consumo como um de verdade e devolve o JSON
    pedido. `falhas` primeiras chamadas devolvem lixo, para exercitar a retentativa."""

    provider_name = "dublê"
    model = "synth-de-teste"

    _TODAS_AS_CHAVES = (
        '{' + ", ".join(f'"secao{i}": "conteudo"' for i in range(10))
        + ', "secao": "conteudo"}'
    )

    def __init__(self, resposta: str | None = None, falhas: int = 0):
        self._resposta = resposta or self._TODAS_AS_CHAVES
        self._falhas = falhas
        self.chamadas = 0
        self._lock = threading.Lock()

    def complete(self, _system, _user, **_kw) -> str:
        with self._lock:
            self.chamadas += 1
            n = self.chamadas
        provider_module._emit_usage(
            None, _UsageFalso(),
            provider=self.provider_name, model=self.model, response_id=f"resp-{n}",
        )
        return "isto não é json" if n <= self._falhas else self._resposta


class _SinkFalso:
    """Coletor em memória, com lock: a onda entrega de até 4 threads ao mesmo tempo."""

    def __init__(self):
        self.eventos: list = []
        self._lock = threading.Lock()

    def enqueue(self, evento) -> None:
        with self._lock:
            self.eventos.append(evento)


@pytest.fixture
def sink(monkeypatch) -> _SinkFalso:
    falso = _SinkFalso()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", False)
    return falso


@pytest.fixture(autouse=True)
def _sem_efeito_colateral(monkeypatch):
    """Silencia timing, auditoria e a gravação de prompt: este arquivo mede o evento
    REMOTO, e as três escritas em disco só adicionariam ruído em `data/`."""
    from v2.engine import audit, timing

    monkeypatch.setattr(timing, "record", lambda **_kw: None)
    monkeypatch.setattr(audit, "record", lambda *_a, **_kw: None)
    monkeypatch.setattr(audit, "enabled", lambda: False)
    monkeypatch.setattr(deliverable_module, "_grava_prompt", lambda *_a, **_kw: None)


def _montagem(synth, usage_id: UsageIdentity | None) -> _Montagem:
    return _Montagem(
        example={}, artifacts=[], capped_prior="prior",
        challenge="desafio", member_names=["Ana"], session_id=_SESSAO,
        usage_id=usage_id, synth_provider=synth, cluster_legend={},
    )


def _ops(sink: _SinkFalso) -> list[str]:
    return [e.operation for e in sink.eventos]


# ── _structure_fragment: a operação e a retentativa ───────────────────────────


def test_fragmento_publica_com_a_operacao_de_sintese(sink):
    """A `operation` é derivada DENTRO de `_structure_fragment`, e não nos quatro call
    sites — quatro derivações seriam quatro chances de carimbar a operação errada."""
    _structure_fragment(_SynthDuble(), "desafio", {"secao": "x"}, "prior",
                        sessao=_SESSAO, usage_id=_ident())

    assert _ops(sink) == ["squad_synthesis"]


def test_retentativa_publica_um_evento_por_TENTATIVA(sink):
    """A retentativa reenvia o MESMO prompt, byte a byte, e cobra de novo — o ledger vê as
    duas chamadas. É o mesmo custo que o `tentativa=` do timing local existiu para
    revelar, agora do lado remoto.

    Fixa o CONTRATO, não a implementação: a granularidade vem de `_emit_usage` emitir por
    resposta, e nenhuma mudança na posição do `medindo()` a altera. O que este caso barra
    é uma dedução de eventos por prompt repetido — que pareceria uma otimização razoável
    (é o mesmo prompt!) e apagaria metade do custo de um fragmento difícil.

    O teto é lido da constante, não fixado em número: se alguém subir `_SYNTH_RETRIES`,
    é a razão de ser deste teste que muda, e ele deve continuar dizendo a verdade."""
    synth = _SynthDuble(falhas=1)

    _structure_fragment(synth, "desafio", {"secao": "x"}, "prior",
                        sessao=_SESSAO, usage_id=_ident())

    assert _SYNTH_RETRIES >= 1, "sem retentativa não há multiplicador a medir"
    assert synth.chamadas == 2
    assert _ops(sink) == ["squad_synthesis"] * 2


def test_fragmento_carimba_tenant_e_sessao(sink):
    _structure_fragment(_SynthDuble(), "desafio", {"secao": "x"}, "prior",
                        sessao=_SESSAO, usage_id=_ident())

    (evento,) = sink.eventos
    assert evento.tenant_id == _TENANT
    assert evento.correlation_id == _SESSAO


def test_sem_usage_id_nao_publica_e_nao_levanta(sink):
    """O default. Mantém intacto o comportamento de todo teste unitário de entregável e
    de qualquer chamador que ainda não propague a identidade."""
    got = _structure_fragment(_SynthDuble(), "desafio", {"secao": "x"}, "prior",
                              sessao=_SESSAO)

    assert got == {"secao": "conteudo"}
    assert sink.eventos == []


def test_fragmento_que_falha_em_todas_as_tentativas_ainda_cobra_o_que_gastou(sink):
    """As tentativas gastaram tokens mesmo sem produzir seção. Não publicar aqui faria o
    ledger perder justamente o custo que não virou entregável — o pior lugar para
    perder, porque é o que ninguém vê no resultado."""
    synth = _SynthDuble(falhas=99)

    got = _structure_fragment(synth, "desafio", {"secao": "x"}, "prior",
                              sessao=_SESSAO, usage_id=_ident())

    assert got == {}
    assert synth.chamadas == _SYNTH_RETRIES + 1
    assert _ops(sink) == ["squad_synthesis"] * synth.chamadas


# ── _run_wave: o pool ─────────────────────────────────────────────────────────


def test_onda_publica_um_evento_por_fragmento(sink):
    """A onda abre até 4 threads. N fragmentos → N eventos."""
    synth = _SynthDuble()
    m = _montagem(synth, _ident())
    wave = [{f"secao{i}": "x"} for i in range(5)]

    _run_wave(m, wave)

    assert _ops(sink) == ["squad_synthesis"] * 5


def test_onda_com_pool_real_carimba_a_mesma_sessao_em_todo_fragmento(sink):
    """⚠ As threads da onda são REUTILIZADAS entre fragmentos. Um `finally` que não
    restaurasse a identidade atribuiria o custo do fragmento seguinte à sessão anterior —
    o que não levanta e não aparece em lugar nenhum do entregável."""
    m = _montagem(_SynthDuble(), _ident())

    _run_wave(m, [{f"secao{i}": "x"} for i in range(8)])

    assert {e.correlation_id for e in sink.eventos} == {_SESSAO}
    assert {e.operation for e in sink.eventos} == {"squad_synthesis"}
    # E a thread do teste, fora da onda, segue limpa.
    assert getattr(provider_module._medicao, "identidade", None) is None


def test_onda_sem_usage_id_nao_publica_nem_levanta(sink):
    """RN-011 — `usage_id=None` mantém o comportamento atual por inteiro: zero eventos,
    zero exceções, mesmo entregável."""
    m = _montagem(_SynthDuble(), None)

    n = _run_wave(m, [{f"secao{i}": "x"} for i in range(3)])

    assert n == 3
    assert sink.eventos == []


def test_onda_vazia_nao_publica(sink):
    assert _run_wave(_montagem(_SynthDuble(), _ident()), []) == 0
    assert sink.eventos == []


# ── _Montagem: o campo é só-leitura, ao lado do session_id ────────────────────


def test_montagem_carrega_a_identidade_ao_lado_da_sessao():
    """O `usage_id` acompanha o `session_id` pelo MESMO trajeto que já existia — as ondas
    e os três reparos por item leem os dois do mesmo objeto."""
    ident = _ident()
    m = _montagem(_SynthDuble(), ident)

    assert m.session_id == _SESSAO
    assert m.usage_id is ident


def test_finaliza_nao_mexe_na_identidade():
    """`finaliza()` reescreve o estado MUTÁVEL. A identidade não está nele, e é isso que
    garante que um reparo não possa trocar de tenant no meio da montagem."""
    ident = _ident()
    m = _montagem(_SynthDuble(), ident)

    m.finaliza()

    assert m.usage_id is ident
