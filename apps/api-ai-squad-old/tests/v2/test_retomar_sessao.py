"""Retomada de sessão parada sem entregável — spec `squad-v2-retomar-sessao`.

"Executar novamente" deixa de recriar a sessão do zero e passa a RETOMAR a que parou, no
MESMO id: o motor recebe as fases já concluídas, pula essas fases e roda só a cauda que
falta. É o oposto do comportamento anterior, que abria outra sessão e refazia tudo —
descartando justamente o trabalho que o cancelamento se deu ao trabalho de preservar.

O runner já era resumível (`done_artifacts` semeia o resultado e pula as fases feitas). O
que esta spec liga é o caminho até ele: a rota, o worker e a conversão de volta.

⚠ A conversão de volta é a peça sutil. `_para_v1` DESCARTA `artifact` (o nome do trilho da
fase) na ida ao banco, porque não há coluna. Na volta ele é reconstruído da RECEITA — e
CA-2 existe porque sem isso o entregável da retomada nasceria degradado: a rubrica
`readout-workshop` cobra origem em artefato `NN-*.md`, e com o trilho vazio o juiz responde
"Não avaliado", que conta como reprovação.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import session_live
from conftest import SUB_DE_TESTE, TENANT_DE_TESTE
from engine.models import PhaseArtifact, SessionResult
from tenant import get_current_user_id, get_resolved_tenant_id
from v2.engine import cancel
from v2.routes import sessions as v2s

SQUAD_DO_DEMO = "opportunity-committee"


@pytest.fixture(autouse=True)
def _estado_global_limpo():
    """Mesmo motivo do arquivo do cancelamento: o registro de cancelamento e o de sessões
    vivas são globais do processo, e uma marca vazada faria a ordem de coleta virar parte
    do resultado.

    ⚠ O `_session_gate` também é global — um `BoundedSemaphore(MAX_CONCURRENT_SESSIONS)` —
    e cada retomada aceita CONSOME uma vaga. Em produção quem devolve é o `finally` do
    worker; aqui a thread é dublê e nunca roda, então sem esta devolução o quinto teste
    deste arquivo começaria a receber 429. Isso apareceu de verdade na primeira rodada:
    três casos falharam, e nenhum deles pelo motivo que investigava — o mais caro é que
    o sintoma migra conforme a ordem de coleta.

    A devolução é por CONTAGEM (o semáforo é `Bounded`: liberar a mais levanta
    `ValueError`), medida pelo que o teste de fato adquiriu."""
    cancel._requested.clear()
    session_live.reset()
    antes = v2s._session_gate._sem._value
    yield
    depois = v2s._session_gate._sem._value
    for _ in range(antes - depois):
        v2s._session_gate.release()
    cancel._requested.clear()
    session_live.reset()


def _artefato(phase_id: str, texto: str = "conteúdo") -> PhaseArtifact:
    return PhaseArtifact(
        phase_id=phase_id,
        name=f"Fase {phase_id}",
        primitive="synthesis",
        text=texto,
        contributors=["Ana"],
        contributors_ok=1,
        contributors_total=1,
        phase_ok=True,
    )


def _sessao(status="interrupted", artefatos=None) -> SessionResult:
    return SessionResult(
        session_id="s1", squad="Time", recipe="Receita", challenge="o desafio",
        status=status, artifacts=list(artefatos or []),
    )


@pytest.fixture
def cliente(monkeypatch):
    """App só com o router da v2 — sem lifespan, sem banco, sem thread de verdade.

    A thread é substituída por um registro do que ELA TERIA RECEBIDO: é isso que permite
    afirmar o wiring (que os artefatos do banco chegam ao worker) sem rodar o motor. O
    `_run_session_v2` de verdade tem cobertura própria nos testes de persistência."""
    estado = {"sessao": None, "resume": {"squad_slug": SQUAD_DO_DEMO, "challenge": "o desafio"}}
    disparos = []

    async def _get_session(*_a, **_k):
        return estado["sessao"]

    async def _get_resume_info(*_a, **_k):
        return estado["resume"]

    async def _set_status(sid, status, error=None):
        estado.setdefault("status_gravado", []).append((sid, status, error))

    class _ThreadFalsa:
        def __init__(self, target=None, args=(), kwargs=None, daemon=False):
            disparos.append({"target": target, "args": args, "kwargs": kwargs or {}})

        def start(self):
            pass

    monkeypatch.setattr(v2s.store, "get_session", _get_session)
    monkeypatch.setattr(v2s.store, "get_resume_info", _get_resume_info)
    monkeypatch.setattr(v2s.store, "set_status", _set_status)
    monkeypatch.setattr(v2s.threading, "Thread", _ThreadFalsa)

    app = FastAPI()
    app.include_router(v2s.router, prefix="/squad/v2")
    app.dependency_overrides[get_resolved_tenant_id] = lambda: TENANT_DE_TESTE
    # As rotas de sessão declaram DUAS dependencies de identidade — tenant e sub —, e
    # as duas exigem o mesmo `x-user-sub`. Substituir só a do tenant faria a rota
    # responder 401 aqui, com o sintoma apontando para a rota em vez da montagem.
    app.dependency_overrides[get_current_user_id] = lambda: SUB_DE_TESTE
    with TestClient(app) as c:
        c.estado = estado
        c.disparos = disparos
        yield c


# ── A rota ────────────────────────────────────────────────────────────────────


def test_rerun_404_sessao_inexistente_ou_de_outro_tenant(cliente):
    """CA-6. O `get_session` do store devolve `None` nos DOIS casos (o escopo é aplicado
    dentro da query), e a rota os mantém indistinguíveis — é o que a impede de virar
    oráculo de ids."""
    cliente.estado["sessao"] = None

    r = cliente.post("/squad/v2/sessions/nao-existe/rerun")

    assert r.status_code == 404
    assert r.json()["detail"] == "sessão não encontrada"
    assert cliente.disparos == []  # o 404 sai ANTES de qualquer efeito


@pytest.mark.parametrize("status", ["done", "running", "awaiting"])
def test_rerun_409_quando_o_status_nao_permite(cliente, status):
    """CA-5. `done` retomada sobrescreveria um entregável pronto; `running` já tem thread,
    e a segunda duplicaria o trabalho com as duas gravando por cima uma da outra."""
    cliente.estado["sessao"] = _sessao(status=status)

    r = cliente.post("/squad/v2/sessions/s1/rerun")

    assert r.status_code == 409
    assert cliente.disparos == []


@pytest.mark.parametrize("status", ["interrupted", "error"])
def test_rerun_aceita_interrompida_e_com_erro(cliente, status):
    """CA-4 (RF-2). Nos dois casos o que sobrou no banco é o mesmo, e um erro de provedor
    no meio da execução é justamente o caso em que refazer tudo custa caro sem razão."""
    cliente.estado["sessao"] = _sessao(status=status, artefatos=[_artefato("1")])

    r = cliente.post("/squad/v2/sessions/s1/rerun")

    assert r.status_code == 200, r.text
    assert len(cliente.disparos) == 1


def test_rerun_roda_na_mesma_sessao_e_relata_de_quantas_fases_retomou(cliente):
    """CA-3 — o id da resposta é o id pedido. A retomada NÃO cria sessão: se criasse, o
    histórico ganharia um segundo card para o mesmo desafio e o entregável nasceria fora
    da sessão que o usuário está olhando."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1"), _artefato("2")])

    r = cliente.post("/squad/v2/sessions/s1/rerun")

    assert r.status_code == 200, r.text
    assert r.json() == {"session_id": "s1", "status": "running", "resumed_from_phases": 2}


def test_rerun_entrega_ao_worker_as_fases_ja_concluidas(cliente):
    """CA-1 — o WIRING: os artefatos lidos do banco chegam ao worker como `done_artifacts`.

    É o que faz o runner pular essas fases. Sem esta passagem a rota "funcionaria" (200,
    thread sobe, sessão roda) e refaria tudo em silêncio — o defeito que a feature existe
    para corrigir, com a aparência de sucesso."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1"), _artefato("2")])

    cliente.post("/squad/v2/sessions/s1/rerun")

    disparo = cliente.disparos[0]
    assert disparo["target"] is v2s._run_session_v2
    # O tenant entra como 4º posicional: é o que o worker precisa para carimbar o custo
    # da sessão retomada, e vem do `Depends` da rota — não da sessão gravada.
    assert disparo["args"] == ("s1", SQUAD_DO_DEMO, "o desafio", TENANT_DE_TESTE)
    feitas = disparo["kwargs"]["done_artifacts"]
    assert [a.phase_id for a in feitas] == ["1", "2"]


def test_rerun_de_sessao_sem_nenhuma_fase_roda_do_zero_na_mesma_sessao(cliente):
    """RN-3 — interrompida antes da primeira fase fechar. Não é erro: é uma execução do
    zero no mesmo id, e `done_artifacts` vazio é exatamente o que o runner espera."""
    cliente.estado["sessao"] = _sessao(artefatos=[])

    r = cliente.post("/squad/v2/sessions/s1/rerun")

    assert r.status_code == 200, r.text
    assert r.json()["resumed_from_phases"] == 0
    assert cliente.disparos[0]["kwargs"]["done_artifacts"] == []


def test_rerun_limpa_o_motivo_do_erro_ao_voltar_a_rodar(cliente):
    """CA-4, segunda metade. `set_status(sid, "running")` grava `error=None`; deixar o
    motivo antigo faria o card mostrar a falha de uma execução que já não é a corrente."""
    cliente.estado["sessao"] = _sessao(status="error", artefatos=[_artefato("1")])

    cliente.post("/squad/v2/sessions/s1/rerun")

    assert ("s1", "running", None) in cliente.estado["status_gravado"]


def test_rerun_limpa_marca_de_cancelamento_anterior(cliente):
    """RN-5 — cinto. Uma marca sobrevivente faria a sessão retomada morrer no primeiro
    checkpoint, e o sintoma seria "retomei e ela parou sozinha de novo"."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1")])
    cancel.request("s1")

    cliente.post("/squad/v2/sessions/s1/rerun")

    assert cancel.is_requested("s1") is False


def test_rerun_409_quando_a_sessao_nao_registrou_o_time(cliente):
    """Sem slug não há manifesto para abrir. 409 e não 500: é estado da sessão, não falha
    do serviço."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1")])
    cliente.estado["resume"] = {"squad_slug": "", "challenge": "o desafio"}

    r = cliente.post("/squad/v2/sessions/s1/rerun")

    assert r.status_code == 409
    assert r.json()["detail"] == "sessão não registrou o time"
    assert cliente.disparos == []


# ── A conversão de volta (CA-2) ───────────────────────────────────────────────


def test_para_v2_reconstroi_o_trilho_a_partir_da_receita():
    """CA-2 — a razão de existir de `_trilhos_da_receita`.

    `_para_v1` descarta `artifact` na ida ao banco (sem coluna, RN-5 da spec da v2), então
    o artefato lido de volta vem com o campo vazio. `_corpus_do_grounding` monta os
    cabeçalhos do corpus com `a.artifact or a.phase_id`: com o trilho vazio o cabeçalho
    vira `1.md` em vez de `04-refinamento.md`, e o juiz da rubrica responde "Não avaliado"
    — que conta como REPROVAÇÃO. O entregável da retomada nasceria degradado pela
    retomada, não pelo conteúdo."""
    trilhos = v2s._trilhos_da_receita(SQUAD_DO_DEMO)
    assert trilhos, "a receita do time do demo não declarou trilho nenhum"

    phase_id, trilho_esperado = next(
        ((pid, t) for pid, t in trilhos.items() if t), (None, None)
    )
    assert phase_id is not None, "nenhuma fase da receita tem `artifact:` — o caso perde o sentido"

    v2a = v2s._para_v2(_artefato(phase_id), trilhos)

    assert v2a.artifact == trilho_esperado
    # E o resto do artefato atravessa intacto.
    assert (v2a.phase_id, v2a.text, v2a.contributors) == (phase_id, "conteúdo", ["Ana"])


def test_para_v2_de_fase_fora_da_receita_nao_levanta():
    """Receita editada entre a execução e a retomada: a fase antiga não tem mais trilho.
    Degradar é aceitável; derrubar a retomada inteira não."""
    v2a = v2s._para_v2(_artefato("fase-que-nao-existe-mais"), {"1": "01-frame"})

    assert v2a.artifact == ""


def test_ida_e_volta_preserva_os_oito_campos_que_o_banco_guarda():
    """`_para_v1` → `_para_v2` é a viagem que a retomada faz de verdade. O que o banco
    guarda tem de voltar idêntico; o que ele não guarda (`contributions`) volta vazio, e
    isto está aqui para ser perda DECLARADA e não descoberta."""
    trilhos = v2s._trilhos_da_receita(SQUAD_DO_DEMO)
    original = _artefato("1", texto="o texto consolidado")

    volta = v2s._para_v2(v2s._para_v1(original), trilhos)

    assert (
        volta.phase_id, volta.name, volta.primitive, volta.text,
        volta.contributors, volta.contributors_ok, volta.contributors_total, volta.phase_ok,
    ) == (
        original.phase_id, original.name, original.primitive, original.text,
        original.contributors, original.contributors_ok, original.contributors_total,
        original.phase_ok,
    )
    assert volta.contributions == []


# ── O plano da retomada (CA-7) ────────────────────────────────────────────────


def test_plano_da_retomada_marca_as_fases_ja_feitas_como_done():
    """CA-7 — o runner PULA as fases feitas, então nunca chega um `on_phase` que as
    fecharia. Nascendo `pending`, a barra ficaria parada nas primeiras posições até o fim
    da sessão, mostrando como "por fazer" o trabalho que a retomada preservou."""
    plano_zero = v2s._montar_plano("s1", SQUAD_DO_DEMO)
    primeira = plano_zero["phases"][0]["phase_id"]

    plano = v2s._montar_plano("s1", SQUAD_DO_DEMO, {primeira})

    por_id = {f["phase_id"]: f["status"] for f in plano["phases"]}
    assert por_id[primeira] == "done"
    # As demais seguem pendentes — marcar demais seria pior que marcar de menos.
    assert [s for pid, s in por_id.items() if pid != primeira] == [
        "pending" for pid in por_id if pid != primeira
    ]


def test_plano_sem_retomada_continua_todo_pendente():
    """A assinatura ganhou parâmetro OPCIONAL: a criação normal não pode mudar de
    comportamento por causa disto."""
    plano = v2s._montar_plano("s1", SQUAD_DO_DEMO)

    assert {f["status"] for f in plano["phases"]} == {"pending"}
