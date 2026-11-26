"""Escopo de custo no motor v2: os quatro blocos do `CrewRunner`.

⚠ POR QUE ESTE ARQUIVO EXISTE, e por que ele monta um `ThreadPoolExecutor` DE VERDADE.
A identidade do tenant viaja num `threading.local()`, e `threading.local()` **não
atravessa `ThreadPoolExecutor`**. Um `medindo(usage_id=…)` aberto em volta do `ex.map`
de `_spawn` — que é exatamente onde a mão vai primeiro, porque é onde o bloco "parece"
pertencer — compila, roda, não emite erro e publica ZERO evento. Com um pool dublado ou
serializado o teste passaria igual; é o pool real, com mais de um worker, que faz esse
defeito aparecer em vermelho.

Os outros dois grupos cobrem os PONTOS CEGOS que esta task abriu. `_uma_fala`
(round-robin) e `answer` (chat) não eram medidos nem localmente: numa receita com debate,
o round-robin é a maior parte das chamadas da fase, e nada no serviço a contava. Um teste
que só verificasse os três blocos preexistentes deixaria essa metade de fora sem que
nenhuma outra coisa reclamasse.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

import pytest

from llm import provider as provider_module
from v2.engine.models import Agent, RecipePhase, Squad
from v2.engine.runner import CrewRunner

_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"
_SESSAO = "sess-abc123"


class _UsageFalso:
    """Contagem no formato que `_extrai_tokens` lê do caminho `chat.completions`."""

    prompt_tokens = 40
    completion_tokens = 10


class _ProviderDuble:
    """Provider mínimo que publica consumo como um de verdade.

    Chama `_emit_usage` no mesmo ponto e com os mesmos argumentos que os providers reais
    (é o choke point de `provider.py`), então o que este arquivo testa é só o ESCOPO —
    a extração de tokens e a montagem do evento têm cobertura própria.
    """

    provider_name = "dublê"
    model = "modelo-de-teste"

    def __init__(self):
        self.chamadas = 0

    def complete(self, _system, _user, **_kw) -> str:
        self.chamadas += 1
        provider_module._emit_usage(
            None, _UsageFalso(),
            provider=self.provider_name,
            model=self.model,
            response_id=f"resp-{self.chamadas}",
        )
        return f"resposta {self.chamadas}"

    # `_with_phase_effort` procura por este atributo; não tê-lo devolve o provider
    # intacto, que é o comportamento de todo provider que não fala esforço.


class _SinkFalso:
    """Coletor em memória, com lock: os eventos chegam de VÁRIAS threads do pool."""

    def __init__(self):
        import threading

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
    """Silencia timing e auditoria: este arquivo mede o evento REMOTO, e as duas
    escritas em disco só adicionariam ruído em `data/`."""
    from v2.engine import audit, timing

    monkeypatch.setattr(timing, "record", lambda **_kw: None)
    monkeypatch.setattr(audit, "record", lambda *_a, **_kw: None)
    monkeypatch.setattr(audit, "enabled", lambda: False)


def _runner(*, tenant_id: str = _TENANT, max_workers: int = 4) -> CrewRunner:
    dublê = _ProviderDuble()
    runner = CrewRunner(provider=dublê, synth_provider=dublê,
                        max_workers=max_workers, tenant_id=tenant_id)
    runner._session_id = _SESSAO
    return runner


def _membros(n: int) -> list[tuple[Agent, str]]:
    return [
        (Agent(slug=f"ag{i}", name=f"Agente {i}", persona="lente"), f"role{i}")
        for i in range(n)
    ]


def _fase(**kw) -> RecipePhase:
    return RecipePhase(id="03-divergencia", name="Divergência", **kw)


def _squad() -> Squad:
    return Squad(name="Time", recipe="r", language="pt-BR")


def _ops(sink: _SinkFalso) -> list[str]:
    return [e.operation for e in sink.eventos]


# ── _spawn: o caso do pool ────────────────────────────────────────────────────


def test_spawn_publica_um_evento_por_membro(sink, monkeypatch):
    """N lentes concorrentes → N eventos. É a asserção que mata o bloco no lugar errado:
    com o `medindo()` em volta do `ex.map`, as worker threads não veem identidade
    nenhuma e a lista sai VAZIA — sem exceção, sem log de teste, sem nada."""
    runner = _runner()
    monkeypatch.setattr(
        CrewRunner, "_uma_lente",
        lambda self, *_a, **_kw: self.provider.complete("sys", "user"),
    )

    runner._spawn(_membros(3), _fase(), "desafio", "", "pt-BR")

    assert _ops(sink) == ["squad_spawn"] * 3


def test_spawn_carimba_tenant_e_sessao_em_todo_evento(sink, monkeypatch):
    """O tenant vem do construtor e a sessão do `_session_id` — nenhum dos dois é
    derivável dentro da worker thread, e é por isso que os dois viajam pelo escopo."""
    runner = _runner()
    monkeypatch.setattr(
        CrewRunner, "_uma_lente",
        lambda self, *_a, **_kw: self.provider.complete("sys", "user"),
    )

    runner._spawn(_membros(2), _fase(), "desafio", "", "pt-BR")

    assert {e.tenant_id for e in sink.eventos} == {_TENANT}
    assert {e.correlation_id for e in sink.eventos} == {_SESSAO}


@pytest.mark.usefixtures("sink")
def test_spawn_com_pool_real_nao_mistura_identidade_entre_lentes(monkeypatch):
    """⚠ O erro que NÃO falha: uma thread do pool é REUTILIZADA para o próximo membro. Um
    `finally` que não restaurasse a identidade deixaria o custo do fragmento seguinte
    atribuído à sessão anterior — o que não levanta, só cobra do cliente errado."""
    runner = _runner(max_workers=4)
    vistos: list = []

    def _uma_lente(self, _member, *_a, **_kw):
        vistos.append(getattr(provider_module._medicao, "identidade", None))
        return self.provider.complete("sys", "user")

    monkeypatch.setattr(CrewRunner, "_uma_lente", _uma_lente)
    runner._spawn(_membros(6), _fase(), "desafio", "", "pt-BR")

    assert len(vistos) == 6
    assert all(i is not None and i.operation == "squad_spawn" for i in vistos)
    # E, fora do pool, a thread do teste segue sem identidade.
    assert getattr(provider_module._medicao, "identidade", None) is None


def test_escopo_aberto_em_volta_do_pool_nao_mediria_nada(sink):
    """A prova DIRETA de que o pool é a armadilha, e não uma preocupação teórica: o
    mesmo escopo aberto na thread de fora e consumido dentro do pool publica zero. É o
    que este arquivo existe para impedir que volte."""
    from llm.provider import medindo
    from llm.usage import OP_SPAWN, UsageIdentity

    dublê = _ProviderDuble()
    ident = UsageIdentity(tenant_id=_TENANT, correlation_id=_SESSAO, operation=OP_SPAWN)

    with medindo(usage_id=ident, session=_SESSAO, bloco="spawn"):
        with ThreadPoolExecutor(max_workers=3) as ex:
            list(ex.map(lambda _i: dublê.complete("s", "u"), range(3)))

    assert dublê.chamadas == 3  # as chamadas aconteceram…
    assert sink.eventos == []   # …e nenhuma foi cobrada.


# ── _uma_fala: o primeiro ponto cego ──────────────────────────────────────────


def test_round_robin_publica_evento(sink):
    """Ponto cego até T9: nenhuma rodada de debate era contada, em nenhum dos dois
    coletores."""
    runner = _runner()
    agent = Agent(slug="ag1", name="Agente", persona="lente")

    runner._uma_fala(_squad(), _fase(tasks={"role1": "argumente"}), agent, "role1",
                     "defesa", "desafio", "", "transcript")

    assert _ops(sink) == ["squad_round_robin"]


def test_round_robin_usa_o_correlation_da_sessao(sink):
    runner = _runner()
    agent = Agent(slug="ag1", name="Agente", persona="lente")

    runner._uma_fala(_squad(), _fase(), agent, "role1", "defesa", "desafio", "", "t")

    assert sink.eventos[0].correlation_id == _SESSAO


def test_round_robin_que_falha_nao_publica_e_nao_derruba_o_debate(sink):
    """Fail-soft preservado: a lente que cai vira texto de indisponibilidade. Sem
    resposta do provedor não há tokens a cobrar — e o `usage is None` já é a guarda."""
    runner = _runner()

    def _cai(*_a, **_kw):
        raise RuntimeError("provider fora do ar")

    runner.provider.complete = _cai
    agent = Agent(slug="ag1", name="Agente", persona="lente")

    texto = runner._uma_fala(_squad(), _fase(), agent, "role1", "defesa", "d", "", "t")

    assert "indisponível" in texto
    assert sink.eventos == []


# ── _orch_call ────────────────────────────────────────────────────────────────


def test_orquestrador_publica_com_a_operacao_propria(sink):
    """`squad_orchestration` e não `squad_spawn`: o funil do orquestrador cobre
    frame-challenge, síntese e consolidação, e são as chamadas de contexto mais longo da
    sessão. Confundir a operação apagaria justamente onde o custo se concentra."""
    runner = _runner()
    runner._cur_phase_id = "05-sintese"

    texto, ok = runner._orch_call(_squad(), "consolide")

    assert ok is True
    assert texto == "resposta 1"
    assert _ops(sink) == ["squad_orchestration"]


def test_orquestrador_que_falha_nao_publica(sink):
    runner = _runner()

    def _cai(*_a, **_kw):
        raise RuntimeError("provider fora do ar")

    runner.provider.complete = _cai

    _texto, ok = runner._orch_call(_squad(), "consolide")

    assert ok is False
    assert sink.eventos == []


# ── answer: o segundo ponto cego ──────────────────────────────────────────────


def test_chat_publica_com_correlation_proprio(sink):
    """`answer` roda FORA de uma sessão (instância só de chat), então `_session_id` está
    vazio e não serve de correlation. Sem o uuid, o evento sairia com `correlation_id`
    vazio e o api-app não teria por onde agrupar."""
    runner = CrewRunner(provider=_ProviderDuble(), synth_provider=_ProviderDuble(),
                        tenant_id=_TENANT)

    runner.answer(challenge="desafio", context="resultado", question="e daí?")

    (evento,) = sink.eventos
    assert evento.operation == "squad_chat"
    assert evento.tenant_id == _TENANT
    assert evento.correlation_id != ""
    assert len(evento.correlation_id) == 32  # uuid4().hex


def test_dois_chats_tem_correlation_diferente(sink):
    """Cada pergunta é uma unidade de custo própria. Um correlation fixo faria o ledger
    somar conversas distintas na mesma linha."""
    runner = CrewRunner(provider=_ProviderDuble(), tenant_id=_TENANT)

    runner.answer(challenge="d", context="c", question="p1")
    runner.answer(challenge="d", context="c", question="p2")

    correlations = {e.correlation_id for e in sink.eventos}
    assert len(correlations) == 2


# ── Degradação: sem tenant, sem coleta, sem quebra ────────────────────────────


def test_runner_sem_tenant_enfileira_mas_nao_derruba_a_sessao(sink):
    """O default do construtor: todo teste e toda instância só de chat monta o runner sem
    tenant, e a sessão tem de rodar igual.

    ⚠ O evento É enfileirado com `tenant_id=""` — a recusa da RN-015 vive no
    `UsageSink._despachar`, que o descarta ANTES do POST e sem gastar a janela do
    breaker (`test_llm_usage_sink.py::test_tenant_vazio_*`). A guarda mora em UM lugar de
    propósito: duplicá-la aqui criaria dois pontos para manter em sincronia, e o sink é o
    único que vê todos os produtores.
    """
    runner = _runner(tenant_id="")

    texto, ok = runner._orch_call(_squad(), "consolide")

    assert ok is True and texto == "resposta 1"
    assert [e.tenant_id for e in sink.eventos] == [""]


def test_coleta_desligada_nao_muda_o_resultado_do_motor(monkeypatch):
    """Sem sink construído, a feature é gratuita: os mesmos blocos
    rodam, o mesmo texto sai."""
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: None)
    runner = _runner()

    texto, ok = runner._orch_call(_squad(), "consolide")

    assert (texto, ok) == ("resposta 1", True)


@pytest.mark.usefixtures("sink")
def test_construtor_aceita_tenant_por_nome_e_tem_default():
    """A assinatura é retrocompatível: `tenant_id` é o último parâmetro e tem default,
    então nenhum dos call sites existentes (testes, chat, rota v1) precisou mudar."""
    assert CrewRunner(provider=_ProviderDuble())._tenant_id == ""
    assert CrewRunner(provider=_ProviderDuble(), tenant_id="t1")._tenant_id == "t1"
