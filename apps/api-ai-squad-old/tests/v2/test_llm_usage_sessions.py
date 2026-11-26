"""O tenant chega ao worker: `create` e `rerun` da rota de sessão v2.

⚠ POR QUE ESTE ARQUIVO EXISTE. Este é o elo que faltava, e ele já estava *quase* pronto:
a rota resolve o tenant (`Depends(get_resolved_tenant_id)`), grava-o na sessão e
**descartava**. O worker roda numa `threading.Thread` que não tem request, não tem
contexto e não tem como resolver tenant nenhum. Sem esta passagem, tudo o que as tasks
anteriores construíram — a identidade no thread-local, os escopos em cada bloco do
motor, a extração de tokens — produz eventos com `tenant_id` vazio, que o sink descarta
antes do POST. A sessão roda, o entregável sai, e o custo não tem dono.

Nada disso falha visivelmente. É por isso que estes testes olham o CONSTRUTOR do runner
e os `args` da thread, e não o resultado da sessão: o resultado é idêntico nos dois casos.

O caso do `rerun` carrega a decisão que tasks.md apresenta como escolha — tenant do
`Depends` e não da sessão persistida — e que neste ponto do código é FORÇADA, porque o
`SessionResult` não carrega tenant. O teste correspondente registra isso, para ninguém
procurar uma escolha que não está aqui.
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
_OUTRO_TENANT = "tenant-de-outro-cliente"


@pytest.fixture(autouse=True)
def _estado_global_limpo():
    """Mesmo motivo dos outros arquivos de rota v2: o registro de cancelamento, o de
    sessões vivas e o `_session_gate` são globais do PROCESSO. Cada create/rerun aceito
    consome uma vaga do semáforo, e em produção quem a devolve é o `finally` do worker —
    aqui a thread é dublê e nunca roda. Sem esta devolução, os últimos testes do arquivo
    começariam a receber 429, e o sintoma migraria com a ordem de coleta."""
    cancel._requested.clear()
    session_live.reset()
    antes = v2s._session_gate._sem._value
    yield
    depois = v2s._session_gate._sem._value
    for _ in range(antes - depois):
        v2s._session_gate.release()
    cancel._requested.clear()
    session_live.reset()


def _artefato(phase_id: str) -> PhaseArtifact:
    return PhaseArtifact(
        phase_id=phase_id, name=f"Fase {phase_id}", primitive="synthesis",
        text="conteúdo", contributors=["Ana"], contributors_ok=1,
        contributors_total=1, phase_ok=True,
    )


def _sessao(status="interrupted", artefatos=None) -> SessionResult:
    return SessionResult(
        session_id="s1", squad="Time", recipe="Receita", challenge="o desafio",
        status=status, artifacts=list(artefatos or []),
    )


@pytest.fixture
def cliente(monkeypatch):
    """App só com o router da v2 — sem lifespan, sem banco, sem thread de verdade.

    A `Thread` é substituída por um registro do que ELA TERIA RECEBIDO. É o único jeito de
    afirmar a passagem do tenant sem rodar o motor: uma vez dentro da thread, o valor só
    seria observável pelo evento publicado, e um `tenant_id` vazio não levanta.
    """
    estado = {
        "sessao": None,
        "resume": {"squad_slug": SQUAD_DO_DEMO, "challenge": "o desafio"},
        "criadas": [],
    }
    disparos: list[dict] = []

    async def _get_session(_sid, tenant_id):
        # O escopo é aplicado DENTRO da query no store real: sessão de outro tenant volta
        # `None`, indistinguível de inexistente. O dublê reproduz isso.
        s = estado["sessao"]
        if s is not None and tenant_id != TENANT_DE_TESTE:
            return None
        return s

    async def _get_resume_info(*_a, **_k):
        return estado["resume"]

    async def _set_status(*_a, **_k):
        return None

    async def _create_session(sid, *_a, **kw):
        estado["criadas"].append((sid, _a, kw))

    class _ThreadFalsa:
        def __init__(self, target=None, args=(), kwargs=None, daemon=False):
            disparos.append({
                "target": target, "args": args, "kwargs": kwargs or {}, "daemon": daemon,
            })

        def start(self):
            pass

    monkeypatch.setattr(v2s.store, "get_session", _get_session)
    monkeypatch.setattr(v2s.store, "get_resume_info", _get_resume_info)
    monkeypatch.setattr(v2s.store, "set_status", _set_status)
    monkeypatch.setattr(v2s.store, "create_session", _create_session)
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


# ── create: o tenant entra no worker ──────────────────────────────────────────


def test_create_passa_o_tenant_ao_worker(cliente):
    """O elo que faltava. A rota já resolvia o tenant e o gravava na sessão; o que não
    acontecia era ele CHEGAR na thread."""
    r = cliente.post("/squad/v2/sessions", json={"squad": SQUAD_DO_DEMO,
                                                 "challenge": "um desafio qualquer"})

    assert r.status_code == 200, r.text
    (disparo,) = cliente.disparos
    assert disparo["target"] is v2s._run_session_v2
    assert disparo["args"][3] == TENANT_DE_TESTE


def test_create_mantem_a_ordem_dos_tres_primeiros_argumentos(cliente):
    """O tenant entra como QUARTO posicional, depois dos que já existiam. Inserido antes,
    o `challenge` viraria o `squad_slug` e a sessão rodaria o time errado — um defeito que
    a suíte pegaria, mas por um sintoma que não aponta para cá."""
    cliente.post("/squad/v2/sessions", json={"squad": SQUAD_DO_DEMO,
                                             "challenge": "um desafio qualquer"})

    args = cliente.disparos[0]["args"]
    assert args[1] == SQUAD_DO_DEMO
    assert args[2] == "um desafio qualquer"
    assert len(args) == 4


# ── rerun: o tenant vem do Depends, não da sessão gravada ─────────────────────


def test_rerun_passa_o_tenant_ao_worker(cliente):
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1")])

    r = cliente.post("/squad/v2/sessions/s1/rerun")

    assert r.status_code == 200, r.text
    assert cliente.disparos[0]["args"][3] == TENANT_DE_TESTE


def test_o_rerun_nao_tem_uma_segunda_fonte_de_tenant_para_escolher_errado(cliente):
    """⚠ tasks.md apresenta "o tenant vem do `Depends`, não da sessão persistida" como
    decisão. Ela é, no desenho — mas neste ponto do código ela é FORÇADA, e vale registrar
    por quê, para ninguém procurar uma escolha que não existe aqui.

    O que a rota tem em mãos é um `SessionResult`, e ele não carrega tenant: a coluna existe
    na tabela, e o escopo é aplicado DENTRO da query (`store.get_session(sid, tenant_id)`,
    e a sessão de outro balde volta `None`). Ou seja: o `Depends` já é a única fonte, e a
    guarda de 404 garante que ele concorda com o registro.

    O risco real, se alguém quisesse "melhorar" isso, seria acrescentar o tenant ao
    `SessionResult` para lê-lo daqui — trocando a autoridade de quem AUTENTICOU a
    requisição pela integridade de um dado gravado. Esta asserção é o que faz essa mudança
    aparecer como teste vermelho, e não como refinamento inocente."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1")])

    cliente.post("/squad/v2/sessions/s1/rerun")

    assert "tenant" not in SessionResult.model_fields
    assert cliente.disparos[0]["args"][3] == TENANT_DE_TESTE


def test_rerun_de_sessao_de_outro_tenant_segue_404_sem_disparar_thread(cliente):
    """O 404 continua saindo ANTES de qualquer efeito. Se a mudança de assinatura tivesse
    movido a resolução do tenant para depois da guarda, uma sessão de outro balde subiria
    thread — e o 404 sairia depois de o trabalho já ter começado."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1")])
    cliente.app.dependency_overrides[get_resolved_tenant_id] = lambda: _OUTRO_TENANT

    r = cliente.post("/squad/v2/sessions/s1/rerun")

    assert r.status_code == 404
    assert cliente.disparos == []


def test_rerun_mantem_done_artifacts_em_kwargs(cliente):
    """`done_artifacts` passou a ser keyword-only, para que um argumento novo não possa
    cair na posição do tenant por engano. O rerun já o passava por `kwargs` — esta
    asserção é o que impede uma "simplificação" futura de voltá-lo ao posicional."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1"), _artefato("2")])

    cliente.post("/squad/v2/sessions/s1/rerun")

    disparo = cliente.disparos[0]
    # `user_id` entrou no MESMO dicionário e pela mesma razão (RN-037): keyword-only,
    # para não deslocar posicional nenhum. A asserção é de conjunto, não de lista, para
    # não amarrar a ordem de escrita do dict.
    assert set(disparo["kwargs"]) == {"done_artifacts", "user_id"}
    assert len(disparo["kwargs"]["done_artifacts"]) == 2


# ── O autor: o `user_id` chega às duas bordas de thread ───────────────────────


def test_create_passa_o_user_id_ao_worker(cliente):
    """RN-037, borda 3 de 4. O `user_id` viaja por `kwargs` e não como 5º posicional:
    a ordem dos quatro primeiros é contrato afirmado logo acima."""
    r = cliente.post("/squad/v2/sessions", json={"squad": SQUAD_DO_DEMO,
                                                 "challenge": "um desafio qualquer"})

    assert r.status_code == 200, r.text
    (disparo,) = cliente.disparos
    assert disparo["kwargs"]["user_id"] == SUB_DE_TESTE


def test_rerun_passa_o_user_id_de_quem_pediu_a_retomada(cliente):
    """RN-037, borda 4 de 4. O autor é quem pediu a RETOMADA, não quem criou a sessão:
    o custo das fases que rodam agora é desta requisição. Mesma disciplina do tenant, que
    também vem do `Depends` e não do dado persistido."""
    cliente.estado["sessao"] = _sessao(artefatos=[_artefato("1")])

    cliente.post("/squad/v2/sessions/s1/rerun")

    assert cliente.disparos[0]["kwargs"]["user_id"] == SUB_DE_TESTE


# ── O worker constrói o runner com o tenant ───────────────────────────────────


def test_o_worker_constroi_o_runner_com_o_tenant(monkeypatch):
    """A outra metade do elo: recebido o tenant, o worker tem de ENTREGÁ-LO ao runner. Um
    `CrewRunner()` sem argumento aqui deixaria a assinatura nova correta e a coleta
    igualmente vazia."""
    construido: dict = {}

    class _RunnerEspiao:
        def __init__(self, **kw):
            construido.update(kw)

        def run(self, **_kw):
            raise RuntimeError("parar aqui: o que se mede é a CONSTRUÇÃO")

    monkeypatch.setattr(v2s, "CrewRunner", _RunnerEspiao)
    monkeypatch.setattr(v2s.db, "db_call", lambda coro: coro.close())
    monkeypatch.setattr(v2s.broker, "publish", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s.session_live, "set_plan", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s.session_live, "set_progress", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s.session_live, "end", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s._session_gate, "release", lambda: None)

    v2s._run_session_v2("s1", SQUAD_DO_DEMO, "desafio", TENANT_DE_TESTE,
                        user_id=SUB_DE_TESTE)

    assert construido == {"tenant_id": TENANT_DE_TESTE, "user_id": SUB_DE_TESTE}


def test_o_worker_sem_user_id_ainda_constroi_o_runner(monkeypatch):
    """A assimetria com o tenant, afirmada: `user_id` é keyword-only COM default, e a
    ausência dele não pode virar `TypeError` na thread.

    O caso não é hipotético — é a execução sem chamador HTTP (RN-037). Sem tenant o
    evento é descartado antes do POST (RN-015) e o custo desaparece; sem `user_id` ele é
    publicado e atribuído ao cliente, só não diz quem disparou. Degradar não é perder,
    e a assinatura tem de refletir isso."""
    construido: dict = {}

    class _RunnerEspiao:
        def __init__(self, **kw):
            construido.update(kw)

        def run(self, **_kw):
            raise RuntimeError("parar aqui: o que se mede é a CONSTRUÇÃO")

    monkeypatch.setattr(v2s, "CrewRunner", _RunnerEspiao)
    monkeypatch.setattr(v2s.db, "db_call", lambda coro: coro.close())
    monkeypatch.setattr(v2s.broker, "publish", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s.session_live, "set_plan", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s.session_live, "set_progress", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s.session_live, "end", lambda *_a, **_k: None)
    monkeypatch.setattr(v2s._session_gate, "release", lambda: None)

    v2s._run_session_v2("s1", SQUAD_DO_DEMO, "desafio", TENANT_DE_TESTE)

    assert construido == {"tenant_id": TENANT_DE_TESTE, "user_id": None}


def test_tenant_e_obrigatorio_na_assinatura_do_worker():
    """Sem default, e de propósito: um default silencioso produziria exatamente o defeito
    que esta feature fecha — uma sessão que roda inteira e cujo custo não tem dono. Com o
    parâmetro obrigatório, uma `Thread` nova não consegue esquecê-lo."""
    import inspect

    params = inspect.signature(v2s._run_session_v2).parameters

    assert params["tenant_id"].default is inspect.Parameter.empty
    assert params["tenant_id"].kind is inspect.Parameter.POSITIONAL_OR_KEYWORD
    # E `done_artifacts` KEYWORD_ONLY: é o que impede um argumento novo de cair na
    # posição do tenant. Afirmar isto na ASSINATURA, e não no call site — o call site do
    # rerun já usava `kwargs` antes desta feature, então ele passaria verde de qualquer
    # forma e não protege nada aqui.
    assert params["done_artifacts"].kind is inspect.Parameter.KEYWORD_ONLY
