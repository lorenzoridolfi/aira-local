"""Gravação do log da LLM na pesquisa (PRP-01..03): migration, escopo e pontos de chamada.

- migration `z6s7t8u9v0w1` (coluna `entrevista_id` + índice + backfill), sem banco;
- `LlmCallScope.entrevista_id`, `llm_call_detail` e a reabertura no stream SSE;
- recorder/SQL gravam `entrevista_id`;
- entrevista: cada resposta com `persona_id` e "persona i/n · nome";
- sínteses: detalhe do bloco / da pergunta, sem perder a pesquisa;
- rotas (síncrona e SSE): `user_name` (x-user-name) e `entrevista_id` no escopo.

Não há stream por ticket no fluxo da pesquisa (questionário, entrevista e síntese
recebem os headers direto), então não há `user_name` a levar em ticket aqui.
"""

import importlib.util
from pathlib import Path

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http import auth, sse
from personas_sinteticas_quali.adapters.http.routes import entrevistas, questionarios
from personas_sinteticas_quali.adapters.llm.call_log import montar_entrada
from personas_sinteticas_quali.adapters.persistence.llm_call_log import SqlLlmCallLog
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.llm_usage_context import (
    LlmCallScope,
    current_llm_call_scope,
    generation_usage_scope,
    get_llm_call_context,
    llm_call_detail,
    llm_call_persona,
    llm_call_scope,
    llm_operation_scope,
    stream_com_escopo_de_uso,
)
from personas_sinteticas_quali.application.questionario_service import QuestionarioService
from personas_sinteticas_quali.application.sintese_service import SinteseService
from personas_sinteticas_quali.dependencies import (
    get_entrevista_service_factory,
    get_llm,
    get_pesquisa_setup_store,
    get_questionario_service,
    get_sintese_service,
)
from tests.fakes import FakeLLMClient
from tests.unit.test_cobertura_usage_quali import (
    BLOCOS_E_RESPOSTAS,
    ENTREVISTA,
    PERGUNTAS,
    RESPOSTA_LLM,
    TENANT,
    USER,
    _estrutura_de,
    _FakeUoW,
    _persona,
)
from tests.unit.test_llm_call_log import _SessaoFake

# --- migration ----------------------------------------------------------------

_ARQUIVO = (
    Path(__file__).resolve().parents[2]
    / "alembic"
    / "versions"
    / "z6s7t8u9v0w1_add_entrevista_id_to_llm_call.py"
)


@pytest.fixture
def migration():
    spec = importlib.util.spec_from_file_location("mig_z6s7", _ARQUIVO)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


class _OpFalso:
    def __init__(self, *, coluna: bool, indice: bool) -> None:
        self.coluna, self.indice = coluna, indice
        self.ddl: list[str] = []
        self.sql: list[str] = []

    def add_column(self, tabela, coluna, schema=None):
        self.ddl.append(f"add {schema}.{tabela}.{coluna.name}")
        self.coluna = True

    def create_index(self, nome, tabela, colunas, schema=None):
        self.ddl.append(f"index {nome} {colunas}")
        self.indice = True

    def drop_index(self, nome, table_name=None, schema=None):
        self.ddl.append(f"drop index {nome}")
        self.indice = False

    def drop_column(self, tabela, coluna, schema=None):
        self.ddl.append(f"drop {coluna}")
        self.coluna = False

    def execute(self, stmt):
        self.sql.append(str(stmt))


def _instalar(monkeypatch, migration, op):
    monkeypatch.setattr(migration, "op", op)
    monkeypatch.setattr(migration, "_tem_coluna", lambda: op.coluna)
    monkeypatch.setattr(migration, "_tem_indice", lambda: op.indice)


def test_migration_encadeia_na_y5r6(migration):
    assert migration.revision == "z6s7t8u9v0w1"
    assert migration.down_revision == "y5r6s7t8u9v0"


def test_migration_upgrade_idempotente_e_com_backfill(monkeypatch, migration):
    op = _OpFalso(coluna=False, indice=False)
    _instalar(monkeypatch, migration, op)

    migration.upgrade()
    migration.upgrade()

    assert op.ddl == [
        "add personas.llm_call.entrevista_id",
        "index ix_llm_call_entrevista_created ['entrevista_id', 'created_at']",
    ]
    # O backfill roda nas duas vezes, mas só toca linhas ainda vazias.
    assert len(op.sql) == 2
    sql = " ".join(op.sql[0].split())
    assert "SET entrevista_id = c.correlation_id" in sql
    assert "c.entrevista_id IS NULL" in sql
    assert r"c.operation LIKE 'quali\_%'" in sql
    assert "FROM personas.entrevistas e WHERE e.id = c.correlation_id" in sql


def test_migration_downgrade_idempotente(monkeypatch, migration):
    op = _OpFalso(coluna=True, indice=True)
    _instalar(monkeypatch, migration, op)

    migration.downgrade()
    migration.downgrade()

    assert op.ddl == ["drop index ix_llm_call_entrevista_created", "drop entrevista_id"]


# --- escopo -------------------------------------------------------------------


def test_escopo_soma_entrevista_e_detail_preserva_o_resto():
    with llm_call_scope(user_name="Ana", entrevista_id="e1"):
        with llm_call_persona("p1", "persona 1/2 · Bia"):
            with llm_call_detail("outro detalhe"):
                assert current_llm_call_scope() == LlmCallScope(
                    user_name="Ana", persona_id="p1", detail="outro detalhe", entrevista_id="e1"
                )
        with llm_call_scope(entrevista_id=None):  # None não apaga
            assert current_llm_call_scope().entrevista_id == "e1"
    assert current_llm_call_scope() is None


async def _gerador_que_le_escopo():
    """Como a entrevista: cada passo dispara uma task filha que lê o escopo."""
    import asyncio

    async def _ler():
        await asyncio.sleep(0)
        return current_llm_call_scope()

    for _ in range(2):
        escopo = await asyncio.create_task(_ler())
        yield f"{escopo.user_name}|{escopo.entrevista_id}" if escopo else "SEM"


async def test_stream_reabre_entrevista_id_atraves_do_wrapper_sse():
    envolvido = stream_com_escopo_de_uso(
        _gerador_que_le_escopo(),
        tenant_id="t", user_id="u", correlation_id="e1",
        user_name="Ana", entrevista_id="e1",
    )
    assert [c async for c in sse._wrap(envolvido, None, None)] == ["Ana|e1", "Ana|e1"]


# --- gravação ----------------------------------------------------------------


def _entrada_no_escopo():
    with (
        generation_usage_scope("t1", "u1", "e1"),
        llm_operation_scope("quali_interview_persona"),
        llm_call_scope(user_name="Ana", entrevista_id="e1"),
        llm_call_persona("p1", "persona 1/1 · Bia"),
    ):
        return montar_entrada(
            [{"role": "user", "content": "oi"}],
            request_meta={"mode": "chat"}, latency_ms=1, model="m", output={"text": "x"},
        )


def test_montar_entrada_grava_entrevista_id():
    entrada = _entrada_no_escopo()
    assert entrada.entrevista_id == "e1"
    assert entrada.persona_id == "p1"
    assert entrada.user_name == "Ana"
    assert entrada.purpose == "Resposta da persona na entrevista — persona 1/1 · Bia"


async def test_sql_log_insere_entrevista_id():
    registro = {}
    await SqlLlmCallLog(lambda: (lambda: _SessaoFake(registro))).record(_entrada_no_escopo())
    assert registro["params"]["entrevista_id"] == "e1"


# --- pontos de chamada ----------------------------------------------------------


class _EscopoLLM(FakeLLMClient):
    """Fake que guarda (operation, correlation_id, escopo do log) de cada chamada."""

    def __init__(self, **kw):
        super().__init__(
            on_chat=kw.pop("on_chat", lambda _m: RESPOSTA_LLM),
            on_structured=kw.pop("on_structured", lambda _m, modelo: _estrutura_de(modelo)),
        )
        self.vistos: list[tuple] = []

    def _ver(self):
        ctx = get_llm_call_context()
        self.vistos.append(
            (ctx.operation if ctx else None, ctx.correlation_id if ctx else None,
             current_llm_call_scope())
        )

    async def chat(self, messages, **kw):
        self._ver()
        return await super().chat(messages, **kw)

    async def structured(self, messages, response_model, **kw):
        self._ver()
        return await super().structured(messages, response_model, **kw)


async def test_entrevista_v2_grava_persona_e_detalhe_por_resposta():
    """Workers concorrentes (create_task) herdam o escopo e cada um marca a sua persona."""
    personas = [_persona(i) for i in range(3)]
    uow = _FakeUoW(personas)
    svc = EntrevistaService(uow, lambda: uow, max_workers=3)
    llm = _EscopoLLM()

    await _drenar(
        stream_com_escopo_de_uso(
            svc.iniciar_entrevista_v2_stream(
                PERGUNTAS, "Pesquisa", None, USER, TENANT, llm=llm, entrevista_id=ENTREVISTA,
            ),
            tenant_id=TENANT, user_id=USER, correlation_id=ENTREVISTA,
            user_name="Ana Souza", entrevista_id=ENTREVISTA,
        )
    )

    # Uma chamada por bloco (PC-09): o detalhe é o bloco, e a persona continua marcada.
    escopos = sorted((v[2] for v in llm.vistos), key=lambda e: (e.persona_id, e.detail))
    assert [(e.persona_id, e.detail) for e in escopos] == [
        (f"persona-{i}", detalhe)
        for i in range(3)
        for detalhe in ("bloco 1/2 · Aquecimento", "bloco 2/2 · Exploracao")
    ]
    assert {(e.user_name, e.entrevista_id) for e in escopos} == {("Ana Souza", ENTREVISTA)}


async def test_entrevista_v1_grava_entrevista_mesmo_sem_escopo_da_rota():
    """O worker abre `entrevista_id` sozinho: o elo com o relatório não depende da rota."""
    uow = _FakeUoW([_persona(0)])
    svc = EntrevistaService(uow, lambda: uow, max_workers=1)
    llm = _EscopoLLM()

    with generation_usage_scope(TENANT, USER, ENTREVISTA):
        await svc.iniciar_entrevista(
            "1. Como e sua rotina?", "P", [], USER, TENANT, llm=llm, entrevista_id=ENTREVISTA
        )

    (_, _, escopo), = llm.vistos
    assert escopo == LlmCallScope(
        persona_id="persona-0", detail="bloco 1/1 · Geral", entrevista_id=ENTREVISTA
    )


async def test_sinteses_gravam_detalhe_do_bloco_e_da_pergunta():
    uow = _FakeUoW([], BLOCOS_E_RESPOSTAS)
    llm = _EscopoLLM(on_chat=lambda _m: "resumo")

    await _drenar(
        stream_com_escopo_de_uso(
            SinteseService(lambda: uow).sintetizar_entrevista_stream(ENTREVISTA, USER, llm=llm),
            tenant_id=TENANT, user_id=USER, correlation_id=ENTREVISTA, user_name="Ana",
        )
    )

    detalhes = [(op, e.detail) for op, _, e in llm.vistos]
    assert detalhes == [
        ("quali_synthesis_block", "bloco 1/2 · Aquecimento"),
        ("quali_synthesis_question", "pergunta 1/5 · Aquecimento › Como e sua rotina?"),
        ("quali_synthesis_question", "pergunta 2/5 · Aquecimento › Acorda cedo?"),
        ("quali_synthesis_block", "bloco 2/2 · Exploracao"),
        ("quali_synthesis_question", "pergunta 3/5 · Exploracao › O que te trava?"),
        ("quali_synthesis_question", "pergunta 4/5 · Exploracao › E o custo?"),
        ("quali_synthesis_question", "pergunta 5/5 · Exploracao › Mudaria algo?"),
    ]
    assert {(e.user_name, e.entrevista_id, e.persona_id) for _, _, e in llm.vistos} == {
        ("Ana", ENTREVISTA, None)
    }


async def test_sintese_geral_grava_a_pesquisa():
    uow = _FakeUoW([], BLOCOS_E_RESPOSTAS)
    uow.sinteses.blocos = {"Aquecimento": "s1"}
    llm = _EscopoLLM()

    await SinteseService(lambda: uow).gerar_sintese_geral(ENTREVISTA, USER, "obj", llm=llm)

    (op, _, escopo), = llm.vistos
    assert op is None  # sem generation_usage_scope aqui: só o log é conferido
    assert escopo == LlmCallScope(entrevista_id=ENTREVISTA)


def test_detalhe_longo_e_cortado_numa_linha():
    from personas_sinteticas_quali.application.sintese_service import _detalhe

    texto = "pergunta 1/1 · " + "x " * 200
    out = _detalhe(texto + "\nfim")
    assert "\n" not in out and len(out) <= 160 and out.endswith("…")


async def _drenar(agen):
    return [c async for c in sse._wrap(agen, None, None)]


# --- rotas ----------------------------------------------------------------------


class _DirectoryVazio:
    async def mjv_atribuido(self, *_a):
        return False

    async def customer_default_mjv(self, *_a):
        return None


HEADERS = {"x-user-sub": USER, "x-tenant-id": TENANT, "x-user-name": "Ana Souza"}
PESQUISA = "55555555-5555-4555-8555-555555555555"


class _Rascunhos:
    async def salvar_questionario_rascunho(self, *_a):
        return None


def _app(llm, router) -> FastAPI:
    app = FastAPI()
    app.include_router(router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[get_llm] = lambda: llm
    app.dependency_overrides[get_questionario_service] = QuestionarioService
    app.dependency_overrides[get_entrevista_service_factory] = lambda: _Rascunhos
    return app


async def _post(app, url, body=None, headers=HEADERS):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        return await c.post(url, json=body, headers=headers)


async def test_rota_sincrona_do_questionario_grava_usuario_e_pesquisa():
    llm = _EscopoLLM()
    r = await _post(
        _app(llm, questionarios.router), "/personas/questionarios/gerar",
        {"objetivo": "obj", "pesquisa_id": PESQUISA},
    )
    assert r.status_code == 200
    (op, correlation, escopo), = llm.vistos
    assert (op, correlation) == ("quali_questionnaire", PESQUISA)
    assert (escopo.user_name, escopo.entrevista_id) == ("Ana Souza", PESQUISA)


async def test_questionario_sem_pesquisa_grava_sem_entrevista_id():
    """Geração efêmera: correlation_id aleatório, fora do relatório por pesquisa."""
    llm = _EscopoLLM()
    r = await _post(
        _app(llm, questionarios.router), "/personas/questionarios/gerar",
        {"objetivo": "obj", "pesquisa_id": "nao-e-uuid"},
    )
    assert r.status_code == 200
    (_, correlation, escopo), = llm.vistos
    assert escopo.user_name == "Ana Souza" and escopo.entrevista_id is None
    assert correlation != "nao-e-uuid"


async def test_rota_sse_do_questionario_grava_usuario_e_pesquisa():
    llm = _EscopoLLM()
    r = await _post(
        _app(llm, questionarios.router), "/personas/questionarios/gerar/stream",
        {"objetivo": "obj", "pesquisa_id": PESQUISA},
    )
    assert r.status_code == 200 and '"concluido"' in r.text
    (_, _, escopo), = llm.vistos
    assert (escopo.user_name, escopo.entrevista_id) == ("Ana Souza", PESQUISA)


class _Store:
    async def encerrar(self, _pid):
        return None


async def test_rota_sse_da_sintese_grava_usuario_e_pesquisa():
    uow = _FakeUoW([], {"Aquecimento": BLOCOS_E_RESPOSTAS["Aquecimento"]})
    llm = _EscopoLLM(on_chat=lambda _m: "resumo")
    app = _app(llm, entrevistas.router)
    app.dependency_overrides[get_sintese_service] = lambda: SinteseService(lambda: uow)
    app.dependency_overrides[get_pesquisa_setup_store] = _Store

    r = await _post(app, f"/personas/entrevistas/{ENTREVISTA}/sintetizar")

    assert r.status_code == 200
    assert len(llm.vistos) == 3
    assert {(c, e.user_name, e.entrevista_id) for _, c, e in llm.vistos} == {
        (ENTREVISTA, "Ana Souza", ENTREVISTA)
    }
