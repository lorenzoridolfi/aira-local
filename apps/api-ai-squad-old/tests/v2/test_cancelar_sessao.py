"""Cancelamento cooperativo da sessão da v2 — spec `squad-v2-cancelar-sessao`.

A thread do runner é daemon e não pode ser morta de fora sem derrubar o processo (e junto
as OUTRAS sessões, inclusive as de outros tenants). Por isso a rota apenas MARCA e o runner
checa a marca nos seus pontos de parada. São quatro peças, e este arquivo cobre as quatro:

    registro (`v2/engine/cancel.py`) → worker passa `should_cancel` → runner levanta
    `SessionCancelled` → worker encerra como `interrupted` e o SSE reconhece o estado.

⚠ METADE DISSO JÁ ESTAVA NO REPO E ESTAVA MORTA: `v2/engine/cancel.py` e os checkpoints do
runner vieram no port do `aira-demo-febraban`, mas `should_cancel` chegava `None`, então
`_raise_if_cancelled()` nunca disparava. Os testes de CA-1 e CA-3 são o que impede a peça de
voltar a se soltar — CA-1 afirma o WIRING (que o worker passa o callable) e CA-3 afirma o
EFEITO (que o runner de fato para no meio). Um sem o outro passaria com a feature quebrada.

⚠ NOME COM PREFIXO... não: `tests/` não tem `__init__.py` e o pytest importa cada arquivo
pelo BASENAME, então um `tests/v2/test_x.py` colide com `tests/test_x.py` da v1. Não há
`tests/test_cancelar_sessao.py` (a v1 não tem cancelamento — decisão de escopo da spec), por
isso este nome pode ficar sem prefixo.
"""

from __future__ import annotations

import json
from queue import Empty

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import session_live
from conftest import SUB_DE_TESTE, TENANT_DE_TESTE
from engine.models import SessionResult
from llm.provider import StubProvider
from tenant import get_current_user_id, get_resolved_tenant_id
from v2.engine import cancel
from v2.routes import sessions as v2s

SQUAD_DO_DEMO = "opportunity-committee"


@pytest.fixture(autouse=True)
def _estado_global_limpo():
    """O registro de cancelamento é GLOBAL do processo (é essa a natureza dele: um `set`
    protegido por lock, vivo enquanto o serviço vive). Sem esta limpeza, uma marca vazada
    de um teste faria o seguinte nascer cancelado, e a ORDEM DE COLETA viraria parte do
    resultado — a classe de flake mais cara de diagnosticar que existe."""
    cancel._requested.clear()
    session_live.reset()
    yield
    cancel._requested.clear()
    session_live.reset()


def _sessao(status="running"):
    return SessionResult(
        session_id="s1", squad="Time", recipe="Receita", challenge="d", status=status,
    )


# ── O registro em memória (CA-2) ──────────────────────────────────────────────


def test_marca_de_uma_sessao_nao_afeta_outra():
    """Cancelar é por SESSÃO. Um registro global que parasse tudo seria pior que não ter."""
    cancel.request("s1")

    assert cancel.is_requested("s1") is True
    assert cancel.is_requested("s2") is False


def test_pedir_de_novo_e_limpar_sem_marca_sao_no_op():
    """`request` é `set.add` e `clear` é `set.discard`: é daí que sai a idempotência da
    rota (RN-4) — não de uma guarda escrita nela."""
    cancel.request("s1")
    cancel.request("s1")
    assert cancel.is_requested("s1") is True

    cancel.clear("s1")
    assert cancel.is_requested("s1") is False
    cancel.clear("s1")  # limpar o que não estava marcado não levanta
    assert cancel.is_requested("s1") is False


# ── O worker (CA-1, CA-8, CA-9) ───────────────────────────────────────────────


class _RunnerEspiao:
    """Captura os kwargs de `run()` e encena o desfecho pedido, sem rodar LLM nenhuma."""

    chamada: dict = {}
    desfecho: BaseException | None = None

    def __init__(self, **_kw):
        # O construtor passou a receber `tenant_id` (coleta de consumo de LLM). Aceitar e
        # ignorar mantém este espião indiferente a parâmetros novos: o que ele afirma é o
        # desfecho de `run()`, não a construção.
        pass

    def run(self, **kw):
        _RunnerEspiao.chamada = kw
        if _RunnerEspiao.desfecho is not None:
            raise _RunnerEspiao.desfecho
        return SessionResult(
            session_id="s1", squad="Time", recipe="Receita", challenge="d", status="done",
        )


def _store_falso(registro, nome):
    """Dublê de função do store que registra na CHAMADA, não no await.

    ⚠ O detalhe que faz este dublê funcionar: o worker embrulha tudo em
    `db.db_call(store.x(...))`, e o `db_call` da suíte só faz `coro.close()`. O corpo de uma
    corrotina que nunca foi awaitada NÃO RODA, então gravar o registro lá dentro produziria
    uma lista vazia e um teste que afirma nada. Por isso o registro é síncrono e a corrotina
    devolvida é um invólucro descartável."""
    def _chamada(*args, **kwargs):
        registro.append((nome, args, kwargs))

        async def _nada():
            return None

        return _nada()

    return _chamada


@pytest.fixture
def worker(monkeypatch):
    estado = {"store": [], "publicados": []}
    _RunnerEspiao.chamada = {}
    _RunnerEspiao.desfecho = None

    for nome in ("set_status", "set_readout", "set_deliverable"):
        monkeypatch.setattr(v2s.store, nome, _store_falso(estado["store"], nome))
    monkeypatch.setattr(v2s.db, "db_call", lambda coro: coro.close())
    monkeypatch.setattr(v2s.broker, "publish", lambda _sid, ev: estado["publicados"].append(ev))
    monkeypatch.setattr(v2s.session_live, "set_plan", lambda *a, **k: None)
    monkeypatch.setattr(v2s.session_live, "set_progress", lambda *a, **k: None)
    monkeypatch.setattr(v2s.session_live, "end", lambda *a, **k: None)
    # A vaga nunca foi adquirida neste teste; soltá-la de verdade estouraria o semáforo.
    monkeypatch.setattr(v2s._session_gate, "release", lambda: None)
    monkeypatch.setattr(v2s, "CrewRunner", _RunnerEspiao)
    return estado


@pytest.mark.usefixtures("worker")
def test_o_worker_passa_um_should_cancel_ligado_ao_sid():
    """CA-1 — e o que se afirma é que ele RE-LÊ o registro, não que existe.

    Um `should_cancel=cancel.is_requested(sid)` (sem o `lambda`) passaria por qualquer
    asserção de presença e congelaria o `False` do instante da criação: a sessão nunca
    pararia, e o defeito só apareceria em produção, na primeira tentativa de cancelar."""
    v2s._run_session_v2("sid-a", SQUAD_DO_DEMO, "desafio", TENANT_DE_TESTE)
    should_cancel = _RunnerEspiao.chamada["should_cancel"]

    assert callable(should_cancel)
    assert should_cancel() is False
    cancel.request("sid-a")
    assert should_cancel() is True
    # e é do PRÓPRIO sid: a marca de outra sessão não vaza para este callable
    cancel.clear("sid-a")
    cancel.request("outra-sessao")
    assert should_cancel() is False


def test_cancelada_encerra_como_interrupted_sem_entregavel(worker):
    """CA-8 — `interrupted`, não `error`, e sem readout nem entregável.

    O entregável só é construído ao concluir a receita inteira; publicá-lo aqui seria
    publicar o vazio. E se o `except` genérico pegasse esta exceção, a sessão terminaria
    como `error` e o card ofereceria reexecutar um fracasso que nunca houve."""
    _RunnerEspiao.desfecho = cancel.SessionCancelled()

    v2s._run_session_v2("s1", SQUAD_DO_DEMO, "desafio", TENANT_DE_TESTE)

    assert ("set_status", ("s1", "interrupted", "sessão interrompida pelo usuário"), {}) \
        in worker["store"]
    escritos = [nome for nome, _a, _k in worker["store"]]
    assert "set_readout" not in escritos
    assert "set_deliverable" not in escritos
    assert worker["publicados"][-1] == {"type": "ended", "data": {"status": "interrupted"}}


def test_cancelada_nao_e_registrada_como_erro(worker):
    """A ordem dos `except` é o que separa 'o usuário parou' de 'a sessão falhou'. Se a
    `SessionCancelled` descesse até o genérico, esta asserção pegaria o `set_status` com
    `'error'` e o texto da exceção no lugar do motivo."""
    _RunnerEspiao.desfecho = cancel.SessionCancelled()

    v2s._run_session_v2("s1", SQUAD_DO_DEMO, "desafio", TENANT_DE_TESTE)

    status = [args[1] for nome, args, _k in worker["store"] if nome == "set_status"]
    assert status == ["interrupted"]


@pytest.mark.parametrize(
    "desfecho",
    [None, cancel.SessionCancelled(), RuntimeError("estourou")],
    ids=["concluida", "cancelada", "erro"],
)
@pytest.mark.usefixtures("worker")
def test_a_marca_e_limpa_em_qualquer_desfecho(desfecho):
    """CA-9 — o `clear` mora no `finally` por isto.

    Uma marca que sobrevivesse ao fim da sessão faria o mesmo `sid` nascer já cancelado se
    voltasse a rodar. O caso `concluida` é o que mais importa: cancelar tarde demais (a
    marca entra e a sessão termina sozinha antes do próximo checkpoint) não pode envenenar
    nada depois."""
    _RunnerEspiao.desfecho = desfecho
    cancel.request("s1")

    v2s._run_session_v2("s1", SQUAD_DO_DEMO, "desafio", TENANT_DE_TESTE)

    assert cancel.is_requested("s1") is False


# ── A rota (CA-4, CA-5, CA-6, CA-7) ───────────────────────────────────────────


@pytest.fixture
def cliente(monkeypatch):
    """App só com o router da v2 — sem lifespan, sem banco, sem thread de verdade.

    O `get_session` do store é o dublê: é ELE quem devolve `None` para sessão inexistente
    **e** para sessão de outro tenant (o escopo é aplicado dentro da query). Os dois casos
    são indistinguíveis aqui de propósito, porque são indistinguíveis na rota — é o que
    impede a rota de virar oráculo de ids."""
    estado = {"sessao": None}

    async def _get_session(*_a, **_k):
        return estado["sessao"]

    monkeypatch.setattr(v2s.store, "get_session", _get_session)

    app = FastAPI()
    app.include_router(v2s.router, prefix="/squad/v2")
    app.dependency_overrides[get_resolved_tenant_id] = lambda: TENANT_DE_TESTE
    # As rotas de sessão declaram DUAS dependencies de identidade — tenant e sub —, e
    # as duas exigem o mesmo `x-user-sub`. Substituir só a do tenant faria a rota
    # responder 401 aqui, com o sintoma apontando para a rota em vez da montagem.
    app.dependency_overrides[get_current_user_id] = lambda: SUB_DE_TESTE
    with TestClient(app) as c:
        c.estado = estado
        yield c


def test_cancel_404_sessao_inexistente_ou_de_outro_tenant(cliente):
    """CA-4 — e a string do detalhe é contrato: o front compara texto."""
    cliente.estado["sessao"] = None

    r = cliente.post("/squad/v2/sessions/nao-existe/cancel")

    assert r.status_code == 404
    assert r.json()["detail"] == "sessão não encontrada"
    # e não deixou marca: o 404 sai ANTES do efeito colateral
    assert cancel.is_requested("nao-existe") is False


@pytest.mark.parametrize("status", ["done", "error", "interrupted", "awaiting"])
def test_cancel_409_quando_nao_esta_rodando(cliente, status):
    """CA-5 — cancelar o que já terminou não pode passar por 200.

    Um 200 aqui faria o cliente concluir que interrompeu algo. E a marca não pode ficar:
    ela sobreviveria ao `finally` que já rodou, envenenando uma execução futura do mesmo id."""
    cliente.estado["sessao"] = _sessao(status=status)

    r = cliente.post("/squad/v2/sessions/s1/cancel")

    assert r.status_code == 409
    assert r.json()["detail"] == "sessão não está em execução"
    assert cancel.is_requested("s1") is False


def test_cancel_200_marca_a_sessao(cliente):
    """CA-6 — `cancelling` (não `interrupted`): o estado terminal só é gravado quando o
    runner de fato para. Este `status` é da RESPOSTA e nunca vai ao banco."""
    cliente.estado["sessao"] = _sessao(status="running")

    r = cliente.post("/squad/v2/sessions/s1/cancel")

    assert r.status_code == 200, r.text
    assert r.json() == {"session_id": "s1", "status": "cancelling"}
    assert cancel.is_requested("s1") is True


def test_cancel_e_idempotente_enquanto_roda(cliente):
    """CA-7 — o segundo clique (ou o retry do cliente) responde igual ao primeiro."""
    cliente.estado["sessao"] = _sessao(status="running")

    primeira = cliente.post("/squad/v2/sessions/s1/cancel")
    segunda = cliente.post("/squad/v2/sessions/s1/cancel")

    assert (primeira.status_code, segunda.status_code) == (200, 200)
    assert primeira.json() == segunda.json()


# ── O runner para no meio da fase (CA-3) ──────────────────────────────────────


class _StubContador(StubProvider):
    """Provider offline que conta chamadas — serve de RELÓGIO para o teste.

    Herda do `StubProvider` real, e não é preciosismo: o motor da v2 pergunta ao provider
    se ele fala ferramenta e json_schema antes de escolher o caminho do spawn. Um dublê
    duck-typed responderia ausência de atributo, não `False`, e o teste mediria um caminho
    que não é o do produto."""

    def __init__(self):
        super().__init__()
        self.calls = 0

    def complete(self, *args, **kwargs):
        self.calls += 1
        return super().complete(*args, **kwargs)


def test_o_runner_para_antes_do_proximo_membro():
    """CA-3 — a parada é DENTRO da fase, não no fim dela.

    É o que separa "cancelar" de "esperar acabar": uma fase de comitê chama o provider uma
    vez por lente, e checar só entre fases deixaria o usuário assistindo o time inteiro
    responder depois de ter pedido para parar. O relógio é o contador do provider —
    `should_cancel` vira verdadeiro na 2ª chamada, e a receita inteira consome muito mais."""
    from v2.engine.runner import CrewRunner

    stub = _StubContador()
    runner = CrewRunner(provider=stub, max_workers=1)

    with pytest.raises(cancel.SessionCancelled):
        runner.run(
            squad_slug=SQUAD_DO_DEMO,
            challenge="um desafio",
            session_id="t-cancel",
            should_cancel=lambda: stub.calls >= 2,
        )

    assert stub.calls < 10, "parou tarde: a receita inteira consome muito mais chamadas"


def test_sem_should_cancel_o_runner_roda_igual():
    """Nenhuma regressão nas sessões normais: sem o callable, `_raise_if_cancelled()` é
    no-op e a run vai até o fim. `synth_provider` também é stub — sem ele o runner cairia no
    provider de síntese REAL para montar o entregável, e este teste faria chamada paga."""
    from v2.engine.runner import CrewRunner

    resultado = CrewRunner(
        provider=_StubContador(), synth_provider=_StubContador(), max_workers=1,
    ).run(squad_slug=SQUAD_DO_DEMO, challenge="um desafio", session_id="t-normal")

    assert resultado.artifacts


# ── O SSE reconhece o estado terminal (CA-10) ─────────────────────────────────


class _FilaFake:
    """Fila do broker com roteiro definido pelo teste. `Empty` = 'nada chegou no timeout',
    que é o gatilho do watchdog."""

    def __init__(self, roteiro):
        self._roteiro = list(roteiro)

    def get(self, timeout=None):  # noqa: ARG002 — assinatura imposta por `queue.Queue`
        if not self._roteiro:
            raise Empty
        item = self._roteiro.pop(0)
        if item is Empty:
            raise Empty
        return item


@pytest.fixture
def stream(monkeypatch):
    estado = {"sessoes": [], "fila": _FilaFake([])}

    def _db_call_falso(coro):
        coro.close()
        seq = estado["sessoes"]
        return seq.pop(0) if len(seq) > 1 else (seq[0] if seq else None)

    monkeypatch.setattr(v2s.db, "db_call", _db_call_falso)
    monkeypatch.setattr(v2s.broker, "subscribe", lambda _sid: estado["fila"])
    monkeypatch.setattr(v2s.broker, "unsubscribe", lambda *a, **k: None)
    monkeypatch.setattr(v2s.stream_ticket, "validar", lambda *a, **k: None)
    return estado


async def _frames(sid="s1", n=4):
    resposta = v2s.stream_session_v2(sid, ticket="qualquer")
    it = resposta.body_iterator
    out = []
    try:
        for _ in range(n):
            out.append(await anext(it))
    except StopAsyncIteration:
        pass
    finally:
        await it.aclose()
    return out


def _evento(frame: str) -> tuple[str, dict]:
    linhas = frame.strip().split("\n")
    return linhas[0].removeprefix("event: "), json.loads(linhas[1].removeprefix("data: "))


async def test_catchup_encerra_numa_sessao_interrompida(stream):
    """CA-10, caminho 1 — quem chega depois (F5, deep-link) recebe `ended` e o stream fecha.

    Sem `interrupted` na lista de estados terminais, este cliente cairia no laço ao vivo de
    uma sessão que já acabou e ficaria em keepalive PARA SEMPRE: o `ended` da fila só
    alcançou quem já estava conectado quando o worker o publicou.

    ⚠ A FILA CARREGADA É O QUE FAZ ESTE TESTE MORDER, e custou uma rodada de mutação para
    descobrir: com a fila vazia, um catch-up que NÃO encerrasse caía no laço ao vivo, cujo
    watchdog relê o mesmo store e emite o mesmo `ended` — o teste passava verde sobre o
    caminho errado, medindo o watchdog e afirmando o catch-up. Com um evento plantado na
    fila, o caminho errado se denuncia: o primeiro frame vira `progress`."""
    stream["sessoes"] = [_sessao(status="interrupted")]
    stream["fila"] = _FilaFake([
        {"type": "progress", "data": {"phase_id": "1", "name": "F", "index": 1,
                                      "total": 2, "status": "running"}},
        {"type": "ended", "data": {"status": "done"}},
    ])

    frames = await _frames()

    nome, dados = _evento(frames[0])
    assert (nome, dados["status"]) == ("ended", "interrupted")
    # o laço ao vivo nem começou: o evento plantado na fila não saiu
    assert not [f for f in frames if f.startswith("event: progress")]


async def test_watchdog_encerra_numa_sessao_interrompida(stream):
    """CA-10, caminho 2 — o cliente já estava no laço quando a sessão foi cancelada e o
    `ended` não chegou pela fila (worker morto logo após persistir). O watchdog relê o
    store, e ele precisa concordar com o catch-up sobre o que é 'acabou'."""
    stream["sessoes"] = [_sessao(status="running"), _sessao(status="interrupted")]
    stream["fila"] = _FilaFake([Empty])

    eventos = [_evento(f) for f in await _frames() if f.startswith("event:")]

    assert eventos[0] == ("ended", {"status": "interrupted", "readout": "",
                                    "error": None, "readout_format": "markdown"})


def test_os_dois_pontos_de_saida_leem_a_mesma_lista():
    """A constante existe para os dois concordarem. Voltar a escrever a tupla inline em um
    deles é o jeito exato de a deriva acontecer de novo — e ela não apareceria em nenhum
    dos dois testes acima, que exercitam um caminho cada."""
    assert v2s.STATUS_TERMINAIS == ("done", "error", "interrupted")
