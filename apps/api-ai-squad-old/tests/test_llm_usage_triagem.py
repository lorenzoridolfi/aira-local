"""Custo das duas rotas de triagem, com o `Depends` de tenant REAL no caminho.

⚠ POR QUE ESTE ARQUIVO EXISTE, e por que ele NÃO usa a fixture `identidade_de_teste`.
As duas rotas passaram a exigir `x-user-sub`, e essa exigência é metade da feature aqui:
sem identidade não há a quem cobrar. Um arquivo que sobrescrevesse a dependency provaria
a publicação e deixaria de provar o portão — e o teste de 401 continuaria PASSANDO sem
nada no caminho para medir, que é o pior resultado possível. Aqui os headers são
montados à mão, contra a dependency de produção.

⚠ A ARMADILHA DESTAS DUAS ROTAS (design §3.1). A chamada bloqueante vai ao
`run_in_threadpool`, e a identidade viaja num `threading.local()`. Um `medindo()` aberto
em volta do `await run_in_threadpool(...)` — que é onde a mão vai primeiro, porque é onde
o bloco parece pertencer — compila, roda, não emite erro e publica ZERO evento. O escopo
tem de nascer DENTRO do callable. Os casos de "1 evento" abaixo são o que faz esse erro
aparecer em vermelho; nada mais na suíte notaria.

As duas rotas são testadas pela MESMA bateria parametrizada, e isso é deliberado: elas
divergem só na decisão (ranking vs. guardrail) e na `operation`. Um arquivo por rota
deixaria as duas listas divergirem no primeiro ajuste — e foi exatamente assim que a v1
ficou sem cobertura de tenant até agora.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import routes.triage as triage_route
import routes.triage_v2 as triage_v2_route
from llm import provider as provider_module
from triage_catalog import TriageTeam

# UUID: o api-app exige (`z.string().uuid()` + FK). RN-013.
_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"
# UUID porque o `user_id` do ledger só viaja nessa forma (RN-035). O caso do sub que
# NÃO é UUID tem teste próprio abaixo — e é o mesmo valor que este constante tinha.
_SUB = "9c3f0b2e-0000-4000-8000-0000000000a1"
_SUB_LEGADO = "105566393512400349344"

_TIME = TriageTeam(
    squad_id="squad-innovation-v3",
    engine_slug="innovation-crew-v3",
    name="Sprint de conceito",
    mission="Gera e testa conceitos novos",
    recipe="innovation-v3",
)

_SQUAD_V1 = {
    "id": _TIME.squad_id,
    "squadId": _TIME.squad_id,
    "engineSlug": _TIME.engine_slug,
    "name": _TIME.name,
    "mission": _TIME.mission,
    "keywords": ["conceito"],
}


class _UsageFalso:
    prompt_tokens = 700
    completion_tokens = 40


class _ProviderDuble:
    """Publica consumo como um provider de verdade e devolve o modelo pedido.

    ⚠ `structured` registra a THREAD em que rodou. É o que permite afirmar que a
    publicação aconteceu na thread do pool, e não na do event loop — a diferença entre
    "o escopo está no lugar certo" e "o escopo está no lugar errado e mede zero".
    """

    provider_name = "dublê"
    model = "triagem-de-teste"

    def __init__(self, *, levanta: Exception | None = None):
        self._levanta = levanta
        self.chamadas = 0
        self.thread = None

    def structured(self, _system, _user, response_model, **_kw):
        import threading

        self.chamadas += 1
        self.thread = threading.current_thread().name
        if self._levanta is not None:
            raise self._levanta
        provider_module._emit_usage(
            None, _UsageFalso(),
            provider=self.provider_name, model=self.model, response_id="resp-triagem",
        )
        return response_model.model_validate(_resposta_de(response_model))

    def supports_json_schema(self) -> bool:
        return False


def _resposta_de(response_model) -> dict:
    """A v1 e a v2 pedem modelos diferentes; o dublê serve as duas."""
    if "candidates" in response_model.model_fields:
        return {"candidates": [{"team": _TIME.squad_id, "reason": "casa com o desafio"}]}
    return {"choices": [{"squad_id": _TIME.squad_id, "rationale": "casa com o desafio"}]}


class _SinkFalso:
    def __init__(self):
        self.eventos: list = []

    def enqueue(self, evento) -> None:
        self.eventos.append(evento)


@pytest.fixture
def sink(monkeypatch) -> _SinkFalso:
    falso = _SinkFalso()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", False)
    return falso


@pytest.fixture(autouse=True)
def _sem_timing(monkeypatch):
    """As rotas de triagem não gravavam timing local; o `medindo()` passou a gravar. É
    fail-soft e inofensivo em produção, mas escrever em `data/` a cada teste é ruído."""
    from v2.engine import timing

    monkeypatch.setattr(timing, "record", lambda **_kw: None)


class _Rota:
    """Os dois lados da bateria parametrizada."""

    def __init__(self, nome, modulo, path, operation, corpo, instala_catalogo):
        self.nome = nome
        self.modulo = modulo
        self.path = path
        self.operation = operation
        self.corpo = corpo
        self.instala_catalogo = instala_catalogo


def _catalogo_v2(monkeypatch, times):
    async def _build(*_a, **_k):
        return list(times)

    monkeypatch.setattr(triage_v2_route.triage_catalog, "build_catalog", _build)


def _catalogo_v1(monkeypatch, times):
    async def _list_squads(*_a, **_k):
        return [_SQUAD_V1] * len(times)

    monkeypatch.setattr(triage_route.store_catalog, "list_squads", _list_squads)


ROTAS = [
    _Rota("v2", triage_v2_route, "/squad/triage/suggest/v2", "squad_triage_v2",
          {"challenge": "um desafio de inovação"}, _catalogo_v2),
    _Rota("v1", triage_route, "/squad/triage/suggest", "squad_triage",
          {"challenge": "um desafio de inovação", "limit": 3}, _catalogo_v1),
]
IDS = [r.nome for r in ROTAS]


@pytest.fixture
def app_de_teste():
    """`TestClient` SEM o context manager, de propósito: entrar nele roda o `lifespan`, e
    o boot exige `DATABASE_URL` do Secret Manager. Estas rotas não precisam de banco —
    o catálogo e o provider são dublados —, e é assim que os dois arquivos de triagem
    que já existiam montam o cliente."""
    import main

    return TestClient(main.app)


def _liga(monkeypatch, rota: _Rota, provider: _ProviderDuble, *, times=(_TIME,)):
    rota.instala_catalogo(monkeypatch, times)
    monkeypatch.setattr(rota.modulo, "get_llm_provider", lambda: provider)
    return provider


def _headers(sub: str | None = _SUB) -> dict:
    return {"x-user-sub": sub} if sub else {}


@pytest.fixture(autouse=True)
def _tenant_do_diretorio():
    """Resolve `sub → tenant` sem banco, mantendo o `Depends` REAL no caminho.

    Dubla só o DIRETÓRIO (a consulta), não a dependency: é o que preserva o portão de
    401, que é metade do que esta feature muda nestas rotas.
    """
    import tenant as tenant_module

    class _Diretorio:
        async def tenant_do_usuario(self, _sub):
            return _TENANT

        async def mjv_atribuido(self, _sub, _customer):
            return False

        async def customer_default_mjv(self, _sub):
            return None

    import main

    main.app.dependency_overrides[tenant_module.get_user_directory] = _Diretorio
    yield
    main.app.dependency_overrides.pop(tenant_module.get_user_directory, None)


# ── O caminho feliz: um evento, com o tenant do chamador ──────────────────────


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_triagem_publica_um_evento(app_de_teste, monkeypatch, sink, rota):
    provider = _liga(monkeypatch, rota, _ProviderDuble())

    r = app_de_teste.post(rota.path, json=rota.corpo, headers=_headers())

    assert r.status_code == 200, r.text
    assert provider.chamadas == 1
    (evento,) = sink.eventos
    assert evento.operation == rota.operation
    assert evento.tenant_id == _TENANT
    # RN-037, bordas 1 e 2 de 4: a triagem também tem autor.
    assert evento.user_id == _SUB


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_sub_fora_do_formato_publica_o_evento_sem_autor(
    app_de_teste, monkeypatch, sink, rota
):
    """RN-035 vista da rota: identidade que serve para AUTORIZAR pode não servir para
    GRAVAR.

    Um `sub` numérico (a forma do Keycloak, que `user_directory.py` ainda espera) é
    chamador legítimo — 200, não 401 — e o evento sai com `user_id` nulo em vez de tomar
    400 do api-app. Cinco 400 em série abririam o breaker e calariam a coleta de todos os
    tenants por causa da forma de UM header."""
    provider = _liga(monkeypatch, rota, _ProviderDuble())

    r = app_de_teste.post(rota.path, json=rota.corpo,
                          headers=_headers(_SUB_LEGADO))

    assert r.status_code == 200, r.text
    assert provider.chamadas == 1
    (evento,) = sink.eventos
    assert evento.user_id is None
    # O resto do evento não degrada: quem paga segue conhecido.
    assert evento.tenant_id == _TENANT


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_o_escopo_vive_na_thread_do_pool(app_de_teste, monkeypatch, sink, rota):
    """⚠ A asserção central deste arquivo. A chamada roda numa thread do
    `run_in_threadpool`, e o evento saiu de lá — é isso que prova que o `medindo()` está
    DENTRO do callable. Com o escopo em volta do `await`, a chamada aconteceria na mesma
    thread e a lista de eventos sairia vazia."""
    provider = _liga(monkeypatch, rota, _ProviderDuble())

    app_de_teste.post(rota.path, json=rota.corpo, headers=_headers())

    assert provider.thread is not None
    assert len(sink.eventos) == 1


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_correlation_e_proprio_de_cada_chamada(app_de_teste, monkeypatch, sink, rota):
    """A triagem não tem sessão a que se ligar. Um correlation fixo faria o api-app somar
    triagens de desafios diferentes — e de usuários diferentes — na mesma linha."""
    _liga(monkeypatch, rota, _ProviderDuble())

    app_de_teste.post(rota.path, json=rota.corpo, headers=_headers())
    app_de_teste.post(rota.path, json=rota.corpo, headers=_headers())

    correlations = {e.correlation_id for e in sink.eventos}
    assert len(sink.eventos) == 2
    assert len(correlations) == 2
    assert all(len(c) == 32 for c in correlations)  # uuid4().hex


# ── O portão: sem identidade, nada roda ───────────────────────────────────────


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_sem_x_user_sub_e_401_antes_de_qualquer_chamada_llm(
    app_de_teste, monkeypatch, sink, rota
):
    """Mudança de comportamento, e é o ponto: a rota passa a exigir identidade porque a
    chamada gasta token de alguém. O 401 sai ANTES do provider — não basta não publicar,
    a chamada não pode acontecer."""
    provider = _liga(monkeypatch, rota, _ProviderDuble())

    r = app_de_teste.post(rota.path, json=rota.corpo, headers=_headers(None))

    assert r.status_code == 401
    assert r.json()["detail"] == "identidade ausente (x-user-sub)"
    assert provider.chamadas == 0
    assert sink.eventos == []


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
@pytest.mark.usefixtures("sink")
def test_o_401_vence_o_corpo_invalido(app_de_teste, monkeypatch, rota):
    """⚠ MEDIDO e documentado em `tenant.get_resolved_tenant_id`: o FastAPI resolve a
    dependency ANTES de validar o body. Um POST sem header e com corpo inválido responde
    401, não 422. Não é regressão — é o portão vindo antes da forma —, mas é observável
    pelo cliente e por isso fica fixado aqui."""
    _liga(monkeypatch, rota, _ProviderDuble())

    r = app_de_teste.post(rota.path, json={"challenge": "   "}, headers=_headers(None))

    assert r.status_code == 401


# ── Os erros existentes seguem idênticos, e sem cobrar ────────────────────────


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_provider_fora_e_502_com_mensagem_opaca_e_zero_eventos(
    app_de_teste, monkeypatch, sink, rota
):
    """A mensagem do provider costuma carregar endpoint, deployment e modelo — nunca vai
    ao cliente. E sem resposta não há token a cobrar."""
    _liga(monkeypatch, rota,
          _ProviderDuble(levanta=RuntimeError("azure://deployment-x fora do ar")))

    r = app_de_teste.post(rota.path, json=rota.corpo, headers=_headers())

    assert r.status_code == 502
    assert r.json()["detail"] == "não foi possível sugerir times agora"
    assert "deployment-x" not in r.text
    assert sink.eventos == []


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_catalogo_vazio_e_502_sem_gastar_llm_nem_publicar(
    app_de_teste, monkeypatch, sink, rota
):
    """O problema é de catálogo, e a chamada não mudaria isso. A guarda já existia; o que
    este caso acrescenta é que ela continua ANTES da medição."""
    provider = _liga(monkeypatch, rota, _ProviderDuble(), times=())

    r = app_de_teste.post(rota.path, json=rota.corpo, headers=_headers())

    assert r.status_code == 502
    assert provider.chamadas == 0
    assert sink.eventos == []


# ── Degradação: coleta desligada ──────────────────────────────────────────────


@pytest.mark.parametrize("rota", ROTAS, ids=IDS)
def test_coleta_desligada_nao_muda_a_resposta(app_de_teste, monkeypatch, rota):
    """Sem sink construído, a feature é gratuita: mesma resposta,
    mesmo status. O 401 continua valendo — ele é do tenant, não da coleta."""
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: None)
    _liga(monkeypatch, rota, _ProviderDuble())

    r = app_de_teste.post(rota.path, json=rota.corpo, headers=_headers())

    assert r.status_code == 200, r.text
