"""Configuração de teste do Crew Engine.

Presença deste arquivo faz o pytest tratar a pasta do serviço como rootdir. O
código vive em `src/` (src layout): o `pythonpath = src` do pytest.ini adiciona
`src/` ao `sys.path` — assim `import config`, `from engine import …` funcionam.

Isolamento de banco (migração RDS):

- `_hermetic_db_env` (autouse): torna a suíte HERMÉTICA quanto ao AWS Secret Manager.
  O `.env` local traz `AWS_SECRET_ARN` apontando (via LocalStack) para o RDS de dev; sem
  isto, qualquer `get_settings()` num teste dispararia um fetch real e conectaria no RDS.
  Desliga o `.env` do `Settings` e zera o ponteiro do secret. NÃO seta `AI_SQUAD_TEST_DB`:
  os testes `-m pg` recebem essa env do operador; os de unidade que exercitam a AUSÊNCIA
  de URL (fail-loud) continuam cobertos.

- `prepared_db` (`-m pg`): banco Postgres descartável com os schemas recriados do zero via
  Alembic. Skip sem `AI_SQUAD_TEST_DB`; FAIL (nunca skip) se apontar para RDS — o fixture
  faz `DROP SCHEMA ... CASCADE` nos DOIS schemas do serviço (`crew` e `ai_crew`).

Ritual para rodar a suíte de integração (o secret vence `AI_SQUAD_TEST_DB` na
precedência, por isso o ponteiro tem de estar zerado):

    AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:...@localhost:5432/aira_ai_squad_test \
        .venv/bin/pytest -m pg
"""

from __future__ import annotations

import logging
import os
import threading

import httpx
import pytest

# ⚠ ORDEM IMPORTA. O serviço não tem defaults: `import config` (e `import models`)
# falham alto quando falta env. Populamos o ambiente de teste ANTES do primeiro import
# de `config`, que acontece na linha logo abaixo — e também antes de qualquer módulo de
# teste ser coletado, porque este conftest é carregado primeiro.
#
# Os valores são de TESTE e explícitos: provider `stub` (nenhuma rede, nenhuma
# credencial). Isto não reintroduz defaults no produto — o produto continua exigindo
# tudo do ambiente; aqui o ambiente é a suíte.
_TEST_ENV = {
    "CREW_API_HOST": "127.0.0.1",
    "CREW_API_PORT": "5803",
    "CREW_SSE_TICKET_SECRET": "test-only-not-a-real-secret",
    "CREW_SSE_TICKET_TTL": "60",
    "REDIS_URL": "redis://localhost:6379",
    "CREW_LLM_PROVIDER": "stub",
    "CREW_LLM_TEMPERATURE": "0.8",
    "CREW_LLM_MAX_TOKENS": "3500",
    "CREW_LLM_MAX_RETRIES": "6",
    "CREW_LLM_TIMEOUT": "120",
    "CREW_MAX_WORKERS": "4",
    "CREW_MAX_CONCURRENT_SESSIONS": "4",
    "CREW_ORCH_SECTION_MAX_CHARS": "2800",
    "CREW_ORCH_CONTEXT_MAX_CHARS": "12000",
    "CREW_SYNTH_PROVIDER": "stub",
    "CREW_SYNTH_MODEL": "stub",
    "CREW_SYNTH_MAX_TOKENS": "4000",
    "CREW_SYNTH_TEMPERATURE": "0.2",
    "CREW_SYNTH_TIMEOUT": "300",
    "CREW_SYNTH_PRIOR_SECTION_MAX_CHARS": "5000",
    "CREW_SYNTH_PRIOR_MAX_CHARS": "24000",
    "CREW_SKILL_DIR": "crew_data",
    # Origem do corpus na suíte: BANCO, que é o caminho de produção. Os testes do motor
    # que precisam de corpus sem Postgres selecionam `files` por fixture (`corpus_do_disco`
    # e irmãs), e é assim que eles exercitam o despacho real.
    # ⚠ Sem esta chave a COLETA INTEIRA quebra: `import config` (logo abaixo) é fail-loud.
    "CREW_CORPUS_SOURCE": "db",
    "CREW_DOSSIER_FILE_MAX_CHARS": "2500",
    "CREW_DOSSIER_MAX_CHARS": "6000",
    # A coleta de consumo de LLM não tem env nenhuma na suíte, e não é omissão: as duas
    # booleanas deixaram de existir e `CREW_API_APP_INTERNAL_URL` é opcional. O que
    # mantém os testes de provider isolado (`test_openai_compat_provider`,
    # `test_anthropic_provider`, `test_medindo`) sem alteração não é mais uma env, é o
    # fato de a suíte nunca chamar `init_usage_sink`: sem sink construído,
    # `get_usage_sink()` é `None` e `_emit_usage` sai antes de cobrar escopo.
    # A rede fica barrada de todo jeito por `_usage_sem_saida_de_rede`, abaixo.
    "AWS_REGION": "us-east-1",
    "CREW_DB_SCHEMA": "crew",
    # Schema do corpus versionado (pacote `ai_crew`), separado do `crew`. Fail-loud como
    # o de cima: sem a chave, `import ai_crew.models` levanta na COLETA.
    "AI_CREW_DB_SCHEMA": "ai_crew",
    "CREW_DB_POOL_SIZE": "5",
    "CREW_DB_MAX_OVERFLOW": "10",
    "CREW_DB_POOL_RECYCLE": "1800",
    "CREW_DB_ECHO_SQL": "false",
}
for _key, _value in _TEST_ENV.items():
    os.environ.setdefault(_key, _value)

import config  # noqa: E402 — depende do _TEST_ENV acima
import llm.provider as provider_module  # noqa: E402 — idem (importa config no topo)
import llm.usage as usage_module  # noqa: E402 — idem
from config import Settings, get_settings  # noqa: E402

SCHEMA = os.environ["CREW_DB_SCHEMA"]
AI_CREW_SCHEMA = os.environ["AI_CREW_DB_SCHEMA"]
ENV_VAR = "AI_SQUAD_TEST_DB"
_RDS_MARKER = "rds.amazonaws.com"


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line(
        "markers",
        "pg: teste que exige PostgreSQL real (env AI_SQUAD_TEST_DB) — fora do gate default",
    )


@pytest.fixture(autouse=True)
def _loggers_reabilitados():
    """Desfaz o efeito colateral do `logging.config.fileConfig` do Alembic.

    `alembic.ini` tem seção de logging, então `command.upgrade` chama `fileConfig`, que
    por padrão marca `disabled=True` em TODO logger já existente — e nunca desfaz. Basta
    um teste rodar uma migration em processo (o `prepared_db` faz isso, e
    `test_pg_corpus_schema` também) para que, dali em diante, `logger.warning(...)` de
    qualquer módulo do app não chegue a handler nenhum.

    O estrago é do tipo que passa despercebido: um teste que afirma "isto avisa no log"
    falha por motivo nenhum, e um que afirma "isto NÃO loga o segredo X" passa SEMPRE.
    Cura no setup de cada teste, para não depender de quem rodou antes.
    """
    for lg in list(logging.root.manager.loggerDict.values()):
        if isinstance(lg, logging.Logger) and lg.disabled:
            lg.disabled = False
    yield


@pytest.fixture(autouse=True, scope="session")
def _telemetria_nao_vaza_para_producao(tmp_path_factory):
    """A suíte não escreve nos coletores de produção.

    Entra junto com o `makedirs` de `engine/timing.py`. Até ele, `timing.record` era
    no-op silencioso (a pasta `data/` não existe e o `open` não a cria), então não havia
    o que vazar. Ligar a escrita sem esta fixture reabriria exatamente o buraco que o
    repositório de origem mediu em 08/2026: `data/timing.jsonl` com 472.177 linhas, ~1%
    reais, e três das quatro receitas com n=0 de telemetria útil. Um instrumento 99%
    ruído não mede nada — e o custo real não é disco, é não conseguir responder nenhuma
    pergunta de custo sobre o acervo.

    São dois coletores, e por isso duas linhas:

      · `timing._PATH` é constante de MÓDULO, sem env — não há como desviar por config;
      · `AUDIT_LOG` nasce `0`, então num clone limpo `audit.record` já é no-op. Quem liga
        é o `CREW_AUDIT_LOG=1` no `.env` de quem está medindo. Todo teste que FALA de
        auditoria já redireciona o diretório por conta própria; quem vaza é o que NÃO
        fala dela e roda uma sessão.

    ESCOPO DE SESSÃO, não de função — a diferença foi medida na origem, não deduzida. Com
    escopo de função sobrava exatamente um arquivo por passada: `routes/sessions.py` sobe
    threads que vivem além do teste e escrevem DEPOIS que o monkeypatch de função foi
    desfeito, quando o flag já voltou ao valor do `.env`. Um por passada é pouco, mas o
    bastante para o aceite ("a suíte acrescenta 0 arquivos") ser falso — e um aceite que
    quase passa é o pior dos dois mundos, porque parece verde.

    Teste que QUER auditoria liga o flag no próprio corpo (`monkeypatch.setattr(v2config,
    "AUDIT_LOG", True)`), como os `test_v2_audit_*` já fazem: o monkeypatch do teste vence
    este, e no teardown volta para `False` — o valor daqui, não o do `.env`.
    """
    from v2 import config as v2config
    from v2.engine import timing

    tmp = tmp_path_factory.mktemp("telemetria")
    mp = pytest.MonkeyPatch()
    mp.setattr(v2config, "AUDIT_LOG", False)
    mp.setattr(v2config, "AUDIT_LOG_DIR", str(tmp / "logs"))
    mp.setattr(timing, "_PATH", str(tmp / "timing.jsonl"))
    yield
    mp.undo()


# ── Coleta de consumo de LLM: a suíte não publica em lugar nenhum ─────────────
#
# Mesma classe de vazamento da fixture acima, com destino pior. Lá o instrumento
# escrevia em `data/timing.jsonl` e o dano foi 472.177 linhas com ~1% de conteúdo real.
# Aqui o instrumento faz REDE, contra o ledger de custo do api-app: um POST que escape
# da suíte grava evento de cobrança com dados de teste numa tabela de produção — e
# `llm_usage_events` não tem como distinguir um do outro depois.
#
# Não existe env que desligue isto, e desde a remoção de `CREW_LLM_USAGE_ENABLED` nem
# existe env que desligue a coleta em lugar nenhum: qualquer teste que chame
# `init_usage_sink`/`UsageSink` direto constrói um sink de verdade, com transporte de
# verdade. A guarda tem de estar no CONSTRUTOR, e é o que as duas fixtures abaixo fazem.

POSTS_DE_USAGE_BARRADOS: list[str] = []


class _TransporteProibido(httpx.BaseTransport):
    """Recusa a request e REGISTRA a tentativa.

    Não responde 201: um sink que "publica com sucesso" em teste esconderia exatamente
    o que se quer proibir, e ainda deixaria o teste verde.

    Levantar, porém, não basta para o teste ficar vermelho — o sink é fail-open por
    contrato (`_post_com_retry` engole qualquer exceção e loga, porque medir custo não
    pode derrubar a geração). Por isso a tentativa também fica registrada em
    `POSTS_DE_USAGE_BARRADOS`, e é `_usage_nao_publica` que a transforma em falha.
    """

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        POSTS_DE_USAGE_BARRADOS.append(str(request.url))
        raise AssertionError(
            f"a suíte tentou publicar consumo de LLM em {request.url} — nenhum teste "
            "publica de verdade; para MEDIR eventos use a fixture `usage_sink_fake`, "
            "para exercitar o transporte passe um `httpx.MockTransport` ao `UsageSink`"
        )


class _SinkSemRede(usage_module.UsageSink):
    """O `UsageSink` de produção, menos a saída de rede.

    ⚠ A troca é da CLASSE no módulo `llm.usage`, não do `httpx.Client`. Substituir
    `httpx.Client` alcançaria o cliente HTTP do processo INTEIRO — o mesmo erro que
    `_sem_espera_entre_tentativas` documenta ter custado 6 testes vermelhos quando
    zerou `time.sleep` em vez do atributo do provider.

    Quem passa transporte próprio segue com o dele (é o caso do `faz_sink` de
    `test_llm_usage_sink.py`, que exercita retry e breaker contra um `MockTransport`):
    só o `transport=None` — o caminho que constrói o transporte REAL — é desviado. De
    graça, isso também tira da suíte os ~0,22 s de contexto SSL por sink construído.
    """

    def __init__(self, base_url: str, **kwargs) -> None:
        if kwargs.get("transport") is None:
            kwargs["transport"] = _TransporteProibido()
        super().__init__(base_url, **kwargs)


@pytest.fixture(autouse=True, scope="session")
def _usage_sem_saida_de_rede():
    """Nenhum sink construído na suíte alcança a rede.

    Escopo de SESSÃO porque o alvo é o construtor de uma classe, não estado por teste:
    o desvio precisa valer também para o que roda em thread daemon depois do teardown
    de função — que é justamente onde o sink despacha. É o mesmo motivo pelo qual
    `_telemetria_nao_vaza_para_producao` é de sessão, medido lá.
    """
    mp = pytest.MonkeyPatch()
    mp.setattr(usage_module, "UsageSink", _SinkSemRede)
    yield
    mp.undo()


def acusar_publicacao_real() -> None:
    """Levanta se houve tentativa de POST desde a última limpeza. LIMPA ao acusar.

    Função nomeada, e não um `assert` solto no teardown, por dois motivos: a lógica da
    acusação fica exercitável por um teste (`test_llm_usage_sem_rede.py`), e limpar o
    registro ao levantar impede que o pecado de um teste derrube os seguintes em
    cascata — um sintoma que se repete em 300 casos esconde a causa em vez de a mostrar.
    """
    if not POSTS_DE_USAGE_BARRADOS:
        return
    urls = list(POSTS_DE_USAGE_BARRADOS)
    POSTS_DE_USAGE_BARRADOS.clear()
    raise AssertionError(
        f"este teste tentou publicar consumo de LLM em {urls} — em produção o "
        "transporte real estaria no lugar, e o evento cairia no ledger de custo. "
        "Para medir eventos use a fixture `usage_sink_fake`."
    )


@pytest.fixture(autouse=True)
def _usage_nao_publica():
    """Zera o sink do PROCESSO em volta de cada teste e falha quem tentou publicar.

    Duas responsabilidades, e as duas são de função:

      · **Fechar o singleton.** `_sink_singleton` é estado de processo com uma THREAD
        viva atrás: um teste que o deixe de pé (os de boot e os de `init_usage_sink`
        deixam) entrega aos seguintes um `get_usage_sink()` não-nulo, e um teste que
        afirme "coleta desligada" passaria a medir o sink do vizinho. Fecha na entrada
        também, para não depender de quem rodou antes.

      · **Denunciar o POST.** O `close` DRENA a fila antes de a asserção rodar — é isso
        que faz a acusação cair no teste certo, em vez de num inocente mais adiante.
    """
    usage_module.close_usage_sink(timeout=1.0)
    POSTS_DE_USAGE_BARRADOS.clear()
    yield
    usage_module.close_usage_sink(timeout=1.0)
    acusar_publicacao_real()


class _SinkFake:
    """Coletor de eventos em memória, no lugar do sink do processo.

    Com LOCK: os eventos chegam de VÁRIAS threads — as lentes de uma fase rodam num
    `ThreadPoolExecutor` e cada resposta do provedor publica na thread que a recebeu.
    Sem o lock, um `append` concorrente pode sumir e o teste falha por motivo nenhum.
    """

    def __init__(self) -> None:
        self.eventos: list = []
        self.threads: list[int] = []
        self._lock = threading.Lock()

    def enqueue(self, event) -> None:
        with self._lock:
            self.eventos.append(event)
            # A thread que PUBLICOU. É o que permite a um teste provar que o escopo
            # está aberto dentro do worker do pool, e não em volta dele: com o escopo
            # do lado de fora não haveria evento nenhum para inspecionar (design §3.1).
            self.threads.append(threading.get_ident())

    def por_operacao(self) -> dict[str, int]:
        """Contagem por `operation` — a forma que o teste de cobertura compara."""
        with self._lock:
            contagem: dict[str, int] = {}
            for evento in self.eventos:
                contagem[evento.operation] = contagem.get(evento.operation, 0) + 1
            return contagem


@pytest.fixture
def usage_strict(monkeypatch: pytest.MonkeyPatch):
    """`config.LLM_USAGE_STRICT = True` para este teste: chamada sem escopo LEVANTA.

    Os testes de FLUXO pedem esta fixture, e é ela que lhes dá o dente: sem strict, um
    ponto de chamada novo que nasça fora de um `medindo(usage_id=…)` só produz uma linha
    de log, e a contagem por `operation` do teste de cobertura acusaria a falta com um
    número — sem dizer onde. Com strict, a própria sessão falha no ponto.

    ⚠ NÃO é o default, e a diferença é deliberada (design §6, guarda 2): os testes de
    provider ISOLADO rodam sem sink construído e não abrem escopo nenhum. Ligar o strict
    para todos transformaria cada um deles em vermelho por medir a coisa certa.

    `LLM_USAGE_STRICT` é uma CONSTANTE de `config.py`, não uma env — esta fixture é o
    único consumidor do `True` no repositório. `_publica_usage` relê o atributo a cada
    chamada, então o `monkeypatch` basta e vale também dentro das threads do motor.
    """
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", True)


@pytest.fixture
def usage_sink_fake(monkeypatch: pytest.MonkeyPatch) -> _SinkFake:
    """Quem QUER medir eventos pede esta fixture, e recebe uma lista em memória.

    Substitui `get_usage_sink` no namespace de `llm.provider` — é ele que `_emit_usage`
    consulta em toda resposta do provedor. Um dublê aqui torna a publicação observável
    sem sink, sem fila e sem rede.

    ⚠ OPT-IN, e nunca `autouse`, pelo mesmo motivo de `identidade_de_teste`: um dublê
    global faria `get_usage_sink()` nunca ser `None`, e `None` é o predicado de "não
    medir" de toda a feature. Os testes que provam que um processo SEM sink construído
    não paga nada continuariam passando sem exercitar a decisão que medem.

    Não mexe em `config.LLM_USAGE_STRICT`: o default é `False`, e quem quer o strict
    pede a fixture `usage_strict` — juntar as duas decisões numa fixture só esconderia
    qual delas um teste está de fato exercitando.
    """
    falso = _SinkFake()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    return falso


@pytest.fixture(autouse=True)
def _sem_espera_entre_tentativas(monkeypatch: pytest.MonkeyPatch):
    """Nenhum teste dorme a espera do retry de `LLMProvider.structured`.

    O laço espera 1 s entre tentativas — comportamento de PRODUÇÃO, onde a pausa é o que
    dá ao provider a chance de se recuperar. Em teste é só imposto: o que se verifica é o
    NÚMERO de tentativas e o resultado, nunca o relógio.

    ⚠️ MEDIDO, e por isso este fixture existe: quando o laço subiu para a base (SQ2-01),
    todo dublê de provider que falha passou a dormir. A suíte foi de **26 s para 133 s**
    sem trocar um único resultado. Um teste que dorme vira imposto em todo build, e
    ninguém liga o custo à causa meses depois.

    ⚠️ Zera o ATRIBUTO, não o `time.sleep`. Fazer `setattr(provider_module.time, "sleep",
    …)` alcança o módulo `time` do processo inteiro — e `test_trace_parallel_ratio` dorme
    de propósito para medir razão de paralelismo. Foram 6 testes vermelhos até a causa
    ficar clara.
    """
    monkeypatch.setattr(provider_module.LLMProvider, "retry_sleep_seconds", 0)


@pytest.fixture(autouse=True)
def _hermetic_db_env(monkeypatch: pytest.MonkeyPatch):
    """Nenhum teste pode conectar no banco do secret (RDS de dev). Desliga o `.env` do
    `Settings` e limpa o ponteiro do secret + o `DATABASE_URL` do `.env` do dev."""
    monkeypatch.setitem(Settings.model_config, "env_file", None)
    for var in ("AWS_SECRET_ARN", "AWS_SECRET_NAME", "AWS_ENDPOINT_URL", "DATABASE_URL"):
        monkeypatch.delenv(var, raising=False)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def guard_not_rds(url: str) -> None:
    """Guarda anti-RDS: `prepared_db` faz DROP SCHEMA. `fail` (não `skip`) para o gate
    diante de uma URL de RDS — um skip silencioso mascararia a proteção."""
    if _RDS_MARKER in url:
        pytest.fail(
            f"{ENV_VAR} aponta para um RDS ({_RDS_MARKER}) — recusado: o fixture faz "
            f"DROP SCHEMA {SCHEMA} CASCADE. Use um banco descartável (container "
            "`aira-postgres` da raiz, database `aira_ai_squad_test`) e rode com "
            "AWS_SECRET_ARN= AWS_SECRET_NAME= para o secret não sobrescrever a URL."
        )


@pytest.fixture
def prepared_db(monkeypatch: pytest.MonkeyPatch):
    """Recria os schemas do serviço do zero e devolve a URL do banco descartável.

    Derruba `crew` E `ai_crew`, recria os dublês de `personas.*` (`_PERSONAS_DDL`), depois
    `alembic upgrade head`. Zera os caches de engine/sessionmaker do `db` para o `store`
    passar a usar o banco de teste.
    """
    url = os.getenv(ENV_VAR)
    if not url:
        pytest.skip(f"defina {ENV_VAR} (banco descartável) para os testes de PostgreSQL")
    guard_not_rds(url)

    from sqlalchemy import create_engine, text

    import db
    from config import _with_driver

    # Recria o schema com uma engine síncrona (psycopg2), depois aplica as migrations.
    sync_engine = create_engine(_with_driver(url, ""))
    with sync_engine.begin() as conn:
        conn.execute(text(f'DROP SCHEMA IF EXISTS "{SCHEMA}" CASCADE'))
        # O `alembic_version` mora no schema acima, então derrubá-lo sozinho faria o
        # `upgrade head` reexecutar TODAS as migrations — inclusive a do `ai_crew`, que
        # falharia com as tabelas dela ainda de pé. Os dois schemas caem juntos.
        conn.execute(text(f'DROP SCHEMA IF EXISTS "{AI_CREW_SCHEMA}" CASCADE'))
        # O `personas` cai e volta DEPOIS do `ai_crew` e ANTES do `upgrade`: a view
        # `v_participants` lê `personas.*`, e o `CREATE VIEW` da migration falha se as
        # tabelas não existirem. Ver `_PERSONAS_DDL`.
        conn.execute(text('DROP SCHEMA IF EXISTS "personas" CASCADE'))
        for ddl in _PERSONAS_DDL:
            conn.execute(text(ddl))
    sync_engine.dispose()

    from alembic import command
    from alembic.config import Config

    cfg = Config(os.path.join(os.path.dirname(__file__), "alembic.ini"))
    # ⚠ `alembic.ini` tem seção de logging, e `Config` roda `logging.config.fileConfig`,
    # que por padrão marca `disabled=True` em TODO logger já existente. Efeito observado:
    # depois desta fixture, `logging.getLogger("store_corpus").warning(...)` some — nenhum
    # handler o vê, nem o `caplog`. Um teste que afirme "isto avisa no log" passaria a
    # falhar por motivo nenhum, e — pior — um teste que afirme "isto NÃO loga X" passaria
    # sempre. Reabilita o que a migração desligou.
    desligados = [
        lg
        for lg in logging.root.manager.loggerDict.values()
        if isinstance(lg, logging.Logger) and not lg.disabled
    ]
    command.upgrade(cfg, "head")
    for lg in desligados:
        lg.disabled = False

    # O `db` cacheia engine e sessionmaker: zera para pegar a URL de teste.
    db.get_engine.cache_clear()
    db.get_sessionmaker.cache_clear()
    yield url
    db.get_engine.cache_clear()
    db.get_sessionmaker.cache_clear()


TENANT_DE_TESTE = "tenant-de-teste"
# UUID de verdade, e é a diferença que importa: o `user_id` do ledger só viaja quando
# parseia como UUID (RN-035), então um sub de fantasia aqui faria as rotas publicarem
# `user_id: null` e a fixture provaria o contrário do que promete.
SUB_DE_TESTE = "9c3f0b2e-0000-4000-8000-0000000000a1"


@pytest.fixture
def identidade_de_teste():
    """Faz as rotas de sessão enxergarem um chamador identificado, sem header nenhum.

    Substitui a dependency `tenant.get_resolved_tenant_id` por uma constante, via
    `dependency_overrides` — o mesmo seam do personas (`tests/e2e/test_auth.py:56`). É o que
    permitiu adequar ~40 chamadas em 8 arquivos SEM editar uma única URL ou corpo: o que
    mudou nesses testes foi o chamador ter identidade, não o que eles afirmam.

    ⚠ OPT-IN, E NUNCA `autouse`. Um override global desligaria o gate de tenant na suíte
    inteira — e o efeito seria pior que uma falha: os testes de 401 de
    `test_tenant_resolucao.py` e `test_routes_sessions_tenant.py` continuariam PASSANDO sem
    provar nada, porque a dependency que eles medem não estaria mais no caminho. Um teste de
    segurança que passa por não estar sendo executado é o pior resultado possível, e é por
    isso que cada arquivo precisa pedir esta fixture explicitamente.
    """
    import main
    import tenant

    main.app.dependency_overrides[tenant.get_resolved_tenant_id] = lambda: TENANT_DE_TESTE
    # As DUAS dependencies de identidade, e não só a do tenant: `get_current_user_id`
    # exige o MESMO header (`x-user-sub`) e responde o MESMO 401. Substituir só uma
    # deixaria toda rota de sessão respondendo 401 nesta suíte — e o sintoma apontaria
    # para a rota, não para a fixture.
    main.app.dependency_overrides[tenant.get_current_user_id] = lambda: SUB_DE_TESTE
    yield TENANT_DE_TESTE
    main.app.dependency_overrides.pop(tenant.get_resolved_tenant_id, None)
    main.app.dependency_overrides.pop(tenant.get_current_user_id, None)


# DDL dos DUBLÊS de `public.*` — as tabelas que a resolução de tenant consulta.
#
# ⚠ POR QUE DUBLÊ, e não "rodar a migration certa": `public.users` e
# `public.mjv_customer_assignments` são versionadas pelo Alembic do `api-app`, não pelo
# deste serviço — o daqui versiona SÓ o schema `crew`. Num banco descartável elas
# simplesmente não existem, e sem elas não há onde a consulta cair: o adapter devolveria
# None/False por erro, e os 6 casos de `test_pg_user_directory.py` passariam sem provar nada.
#
# É o molde exato de `api-personas.../tests/integration/conftest.py:23-37`, de propósito: as
# colunas e os TIPOS têm de casar com a produção — em especial `customer_id uuid`, que é o
# que faz o `CAST(:customer AS uuid)` do adapter ter função.
_PUBLIC_DDL = [
    """CREATE TABLE IF NOT EXISTS public.users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text,
        keycloak_id text,
        tenant_id text
    )""",
    """CREATE TABLE IF NOT EXISTS public.mjv_customer_assignments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        mjv_user_id uuid,
        customer_id uuid,
        assigned_at timestamptz DEFAULT now()
    )""",
]


@pytest.fixture
def public_doubles(prepared_db):
    """Dublês de `public.users` / `public.mjv_customer_assignments`, vazios, por teste.

    Devolve a URL do banco (como `prepared_db`). `TRUNCATE` na entrada E na saída: o schema
    `public` NÃO é recriado pelo `prepared_db` (que só derruba o `crew`), então sem a limpeza
    as linhas de um caso vazariam para o seguinte — e um teste de "não atribuído" passaria a
    ver a atribuição do caso anterior.
    """
    from sqlalchemy import create_engine, text

    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    try:
        with eng.begin() as conn:
            for ddl in _PUBLIC_DDL:
                conn.execute(text(ddl))
            conn.execute(text("TRUNCATE public.mjv_customer_assignments, public.users"))
        yield prepared_db
        with eng.begin() as conn:
            conn.execute(text("TRUNCATE public.mjv_customer_assignments, public.users"))
    finally:
        eng.dispose()


# DDL dos DUBLÊS de `personas.*` — as tabelas que a view `ai_crew.v_participants` lê.
#
# ⚠ POR QUE DUBLÊ: mesma razão de `_PUBLIC_DDL`. `personas.personas` e
# `personas.grupos_persona` são versionadas pelo Alembic do `api-personas-sinteticas-quali`,
# não pelo deste serviço. Num banco descartável elas não existem, e aqui a falta é pior que
# no `public`: não é uma consulta que devolve vazio, é o `CREATE VIEW` da migration que
# quebra — e com ele o `upgrade head` de TODA a suíte `-m pg`.
#
# Por isso entram em `prepared_db`, ANTES do `upgrade`, e não numa fixture opt-in.
#
# As colunas são as que a view lê mais as `NOT NULL` da produção, e os TIPOS são os da
# produção (medidos em `information_schema` do `aira_app` local, 2026-09-30): `varchar(36)`
# nos ids e no `tenant_id`, `text` no `dados`. Um `text` no lugar de `varchar(36)` passaria
# aqui e mudaria o tipo da coluna da view — que é exatamente o que a produção não tem.
_PERSONAS_DDL = [
    'CREATE SCHEMA "personas"',
    """CREATE TABLE personas.grupos_persona (
        id varchar(36) PRIMARY KEY,
        label text NOT NULL,
        description text,
        tipo varchar(10) NOT NULL,
        user_id uuid NOT NULL,
        tenant_id varchar(36) NOT NULL
            DEFAULT '00000000-0000-0000-0000-000000000000',
        criado_em varchar(50) NOT NULL
    )""",
    """CREATE TABLE personas.personas (
        id varchar(36) PRIMARY KEY,
        nome text,
        criado_em varchar(50),
        dados text,
        grupo_id varchar(36),
        user_id uuid,
        tenant_id varchar(36) NOT NULL
            DEFAULT '00000000-0000-0000-0000-000000000000'
    )""",
]


@pytest.fixture
def personas_doubles(prepared_db):
    """Dublês de `personas.*`, vazios, por teste. Devolve a URL do banco (como `prepared_db`).

    As tabelas já existem (`prepared_db` as cria antes do `upgrade`); aqui é só a LIMPEZA,
    na entrada e na saída, pelo mesmo motivo de `public_doubles`.
    """
    from sqlalchemy import create_engine, text

    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    try:
        with eng.begin() as conn:
            conn.execute(text("TRUNCATE personas.personas, personas.grupos_persona"))
        yield prepared_db
        with eng.begin() as conn:
            conn.execute(text("TRUNCATE personas.personas, personas.grupos_persona"))
    finally:
        eng.dispose()


def _corpus_files():
    """O adaptador de arquivo do corpus (`src/corpus_files.py`).

    Era um import acrobático de `tests/corpus_files.py`, com inserção manual do diretório
    de testes no `sys.path`. O módulo virou código de produção (modo
    `CREW_CORPUS_SOURCE=files`), e `pytest.ini` já põe `src/` no path — sobrou o import.
    """
    import corpus_files  # noqa: PLC0415

    return corpus_files


@pytest.fixture
def corpus_do_disco(monkeypatch: pytest.MonkeyPatch):
    """Roda o teste com a origem do corpus em ARQUIVO (`CREW_CORPUS_SOURCE=files`).

    Testes que exercitam fases, spawns, gates e trace não estão testando de onde o corpus
    vem; sem isto, cada um precisaria de um banco com o corpus ingerido.

    ⚠ MUDOU DE NATUREZA DUAS VEZES. Primeiro ela trocava as funções por entidade do
    `engine.loader` por dublês — funções que deixaram de existir quando o motor passou a
    receber um `RunBundle` pronto. Agora ela SELECIONA um modo que o produto tem
    (`crew-corpus-fonte-configuravel`): o `run_bundle_from_files` que os testes montavam
    à mão é o mesmo código que `load_run_bundle` percorre no modo arquivo. O aviso "se
    esta montagem divergir da do banco, o teste passa e a produção quebra" perdeu o
    objeto — não há duas montagens.

    Quem cobre o modo banco é `test_pg_store_corpus.py`/`test_pg_loader.py`; quem prova
    que cada modo não toca a fonte do outro é `test_pg_corpus_runtime.py`.
    """
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    return _corpus_files()


@pytest.fixture
def bundle_do_disco(monkeypatch: pytest.MonkeyPatch):
    """Idem, para os testes de RENDER do entregável.

    Existe separada de `corpus_do_disco` porque o que estes testes precisam é só do
    template (`DictLoader`, resolução dos partials por nome, `entry`) — o resto do corpus
    pode continuar vindo de onde vier. Resolve `CREW_SKILL_DIR` na hora da chamada, então
    convive com `docs_skill`.

    Hoje `build_deliverable` RECEBE o visual por parâmetro, então esta fixture devolve o
    construtor e quem chama passa o resultado.
    """
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    return _corpus_files().load_visual_bundle


@pytest.fixture
def corpus_rotas_do_disco(monkeypatch: pytest.MonkeyPatch):
    """Dá às ROTAS um corpus sem Postgres — pela flag, como `corpus_do_disco`.

    As rotas não passam pelo `engine.loader` (chamam `corpus_source` com `await`, porque
    rodam no event loop), mas a origem é a mesma decisão. Antes esta fixture instalava
    quatro dublês-corrotina em `store_corpus`; agora seleciona o modo e o despacho real
    faz o resto — inclusive levar a leitura para fora do loop.
    """
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    return _corpus_files()


@pytest.fixture
def corpus_ingerido(prepared_db):
    """Banco descartável COM o corpus real ingerido — a fonte que o runtime lê.

    `prepared_db` só cria o schema vazio; sem a ingestão, todo teste do corpus veria
    `CorpusNotFound` e provaria apenas que o fail-loud funciona. Usa o próprio
    `scripts/ingest_crew_data.py` de propósito: se o ingestor quebrar, estes testes
    quebram junto — em vez de semearem à mão um estado que a ingestão real não produz.
    """
    import sys

    from sqlalchemy import create_engine

    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "scripts"))
    import ingest_crew_data as ingest  # noqa: PLC0415

    import config as _config

    grafo = ingest.load_corpus(_config.CREW_SKILL_DIR, _config.SQUADS_DIR)
    eng = create_engine(_config._with_driver(prepared_db, ""))
    try:
        with eng.begin() as conn:
            planos = ingest.planejar(grafo, conn)
            ingest.aplicar(conn, planos)
    finally:
        eng.dispose()
    return prepared_db


@pytest.fixture
def loop_do_app():
    """Registra um event loop para `db.db_call` e devolve um executor de contexto SÍNCRONO.

    O `engine.loader` é a fachada do WORKER, que roda em thread daemon. Chamá-lo de um
    teste `async def` bateria na guarda anti-deadlock — corretamente. Esta fixture roda o
    loop numa thread dedicada e executa a função de teste noutra, reproduzindo a
    topologia real (loop num lado, motor no outro).
    """
    import asyncio

    import db

    loop = asyncio.new_event_loop()
    pronto = threading.Event()

    def _rodar():
        asyncio.set_event_loop(loop)
        loop.call_soon(pronto.set)
        loop.run_forever()

    t = threading.Thread(target=_rodar, daemon=True)
    t.start()
    pronto.wait(5)
    anterior = db.APP_LOOP
    db.set_app_loop(loop)

    def na_thread(fn, *args, **kwargs):
        """Executa `fn` numa thread separada do loop — como o worker de sessão."""
        caixa: dict = {}

        def _alvo():
            try:
                caixa["ok"] = fn(*args, **kwargs)
            except BaseException as exc:  # noqa: BLE001 — repassado ao teste
                caixa["erro"] = exc

        w = threading.Thread(target=_alvo)
        w.start()
        w.join(60)
        if "erro" in caixa:
            raise caixa["erro"]
        return caixa.get("ok")

    yield na_thread

    db.APP_LOOP = anterior
    loop.call_soon_threadsafe(loop.stop)
    t.join(5)
    loop.close()
