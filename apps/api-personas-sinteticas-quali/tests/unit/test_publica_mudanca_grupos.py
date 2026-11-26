"""A geração de personas avisa o SSE de grupos depois de gravar.

O grupo é criado ANTES da geração, e o `GrupoService.criar` publica nesse
momento: o snapshot que chega ao front traz o grupo com 0 personas. Sem um
novo aviso depois que as personas são gravadas, a seleção de grupos da
pesquisa segue mostrando 0 até o stream reabrir. Os dois fluxos precisam
publicar: o síncrono (worker de `PersonaGenerationService`) e o assíncrono
(`OrquestracaoService.persistir`, chamado pelas lambdas).
"""

import asyncio
from types import SimpleNamespace

from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.application.persona_generation import PersonaGenerationService

USER = "22222222-2222-2222-2222-222222222222"


class _Log:
    def __init__(self):
        self.eventos = []


class _EventBusFake:
    def __init__(self, log):
        self._log = log
        self.publicados = []

    async def publicar_mudanca(self, user_id):
        self.publicados.append(user_id)
        self._log.eventos.append(("publicar", user_id))


class _Repo:
    def __init__(self, log):
        self._log = log
        self.inseridas = []

    async def inserir(self, persona):
        self.inseridas.append(persona)
        self._log.eventos.append(("inserir", persona.nome))


class _Uow:
    def __init__(self, repo, log):
        self.personas = repo
        self._log = log

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def commit(self):
        self._log.eventos.append(("commit", None))


class _CamadaFake:
    """Dublê da camada de geração — nenhuma chamada de LLM sai daqui."""

    model = "fake"

    def perfil_voz(self, **kw):
        return {"tom": "neutro"}

    async def criar_narrativa(self, perfil):
        return {"descricao": "d", "arco_na_categoria": []}

    async def gerar_personalidade_e_axiomas(self, perfil, big_five):
        return {"personalidade": {}, "axiomas": {}}

    async def gerar_conhecimento_e_ignorancia(self, perfil):
        return {"conhecimento": {}, "mapa_ignorancia": {}}

    async def gerar_ancoras_e_hierarquia_midia(self, perfil):
        return {"ancoras": {}, "hierarquia_midia": {}}

    async def gerar_resumo_persona(self, perfil, identity_core, enriquecimento):
        return {"resumo": "r"}

    def gerar_prompt_simulacao(self, perfil, enriquecimento, **kw):
        return "prompt"


# --- Fluxo síncrono: worker -------------------------------------------------

async def _rodar_worker(monkeypatch, *, event_bus, log, user_id=USER):
    monkeypatch.setattr(
        "personas_sinteticas_quali.application.persona_generation.make_camada",
        lambda llm: _CamadaFake(),
    )
    repo = _Repo(log)
    svc = PersonaGenerationService(
        lambda: _Uow(repo, log), concurrency=1, event_bus=event_bus
    )
    await svc._worker_persona(
        0,
        {"nome_completo": "Ana", "idade": 30},
        1,
        "instrucoes",
        SimpleNamespace(model="fake"),
        "Grupo X",
        user_id,
        asyncio.Queue(),
        grupo_id="grupo-1",
    )
    return repo


async def test_worker_publica_depois_do_commit(monkeypatch):
    log = _Log()
    bus = _EventBusFake(log)

    repo = await _rodar_worker(monkeypatch, event_bus=bus, log=log)

    assert repo.inseridas, "a persona não chegou ao repositório"
    assert bus.publicados == [USER]
    assert log.eventos.index(("publicar", USER)) > log.eventos.index(("commit", None))


async def test_worker_sem_user_id_nao_publica(monkeypatch):
    """Sem dono não existe canal `personas_grupos:{user_id}` para avisar."""
    log = _Log()
    bus = _EventBusFake(log)

    await _rodar_worker(monkeypatch, event_bus=bus, log=log, user_id=None)

    assert bus.publicados == []


async def test_worker_sem_event_bus_segue_gravando(monkeypatch):
    log = _Log()

    repo = await _rodar_worker(monkeypatch, event_bus=None, log=log)

    assert repo.inseridas


# --- Fluxo assíncrono: persistir do job --------------------------------------

class _JobStore:
    def __init__(self, status, concluidas):
        self._status = status
        self._concluidas = concluidas
        self.persistido = False

    async def buscar_status(self, job_id):
        return self._status

    async def personas_concluidas(self, job_id):
        return self._concluidas

    async def marcar_persistido(self, job_id):
        self.persistido = True


def _orquestracao(*, status="concluido", user_id=USER, concluidas=None):
    log = _Log()
    bus = _EventBusFake(log)
    store = _JobStore(
        {"status": status, "grupo": "G", "grupo_id": "grupo-1", "user_id": user_id},
        [{"perfil_basico": {"nome_completo": "Ana"}}] if concluidas is None else concluidas,
    )
    svc = OrquestracaoService(object(), store, lambda: _Uow(_Repo(log), log), bus)
    return svc, bus, log


async def test_persistir_publica_depois_do_commit():
    svc, bus, log = _orquestracao()

    assert await svc.persistir("job-1") == 1

    assert bus.publicados == [USER]
    assert log.eventos.index(("publicar", USER)) > log.eventos.index(("commit", None))


async def test_persistir_job_ja_persistido_nao_publica():
    svc, bus, _ = _orquestracao(status="persistido")

    assert await svc.persistir("job-1") == 0

    assert bus.publicados == []


async def test_persistir_sem_personas_concluidas_nao_publica():
    svc, bus, _ = _orquestracao(concluidas=[])

    assert await svc.persistir("job-1") == 0

    assert bus.publicados == []


async def test_persistir_sem_user_id_nao_publica():
    """`""` vindo do Redis é dono ausente — não há canal para avisar."""
    svc, bus, _ = _orquestracao(user_id="")

    assert await svc.persistir("job-1") == 1

    assert bus.publicados == []


async def test_persistir_sem_event_bus_segue_funcionando():
    store = _JobStore(
        {"status": "concluido", "grupo": "G", "grupo_id": "grupo-1", "user_id": USER},
        [{"perfil_basico": {"nome_completo": "Ana"}}],
    )
    log = _Log()
    svc = OrquestracaoService(object(), store, lambda: _Uow(_Repo(log), log))

    assert await svc.persistir("job-1") == 1
    assert store.persistido
