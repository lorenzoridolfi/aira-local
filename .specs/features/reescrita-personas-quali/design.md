# Design — `api-personas-quali` (hexagonal, async, drop-in)

> WHAT em [spec.md](./spec.md); decisões em [context.md](./context.md). Este documento mapeia o serviço de origem (`CODE_REFERENCE.md`) para o hexágono do `myapp`.

## 1. Estrutura de diretórios (espelha `myapp`)

```
apps/api-personas-quali/
├── pyproject.toml                 # name=api-personas-quali; deps async
├── README.md  .env.example  .gitignore
├── alembic.ini                    # reusa histórico do serviço atual
├── migrations/ (alembic/)         # env.py + versions/ COPIADOS (schema personas)
├── src/personas_quali/
│   ├── config.py                  # pydantic-settings + loader AWS Secret Manager
│   ├── dependencies.py            # composition root (ports→adapters)
│   ├── main.py                    # create_app + lifespan + wiring de routers
│   ├── domain/
│   │   ├── __init__.py            # reexporta entidades + erros
│   │   ├── entities.py            # Persona, Grupo, Entrevista, Sintese, Preview, ...
│   │   ├── persona_dados.py       # estrutura rica de `dados` (VO/typed) — P1
│   │   └── errors.py              # DomainError + subclasses → HTTP
│   ├── ports/
│   │   ├── repositories.py        # Protocols: PersonaRepo, GrupoRepo, Entrevista..., UserDirectory
│   │   ├── unit_of_work.py        # Protocol UnitOfWork
│   │   ├── llm.py                 # Protocol LLMClient (chat + structured async)
│   │   └── messaging.py           # Protocols: OrchestrationQueue, JobStore, EventBus, TicketStore (P3)
│   ├── application/
│   │   ├── persona_service.py     # CRUD + orquestra geração
│   │   ├── grupo_service.py
│   │   ├── preview_service.py
│   │   ├── entrevista_service.py  # P2
│   │   ├── sintese_service.py     # P2
│   │   ├── questionario_service.py  settings_service.py  processar_service.py  # P3
│   │   ├── orquestracao_service.py  grupos_stream_service.py                   # P3
│   │   └── geracao/               # motor psicográfico portado (D4)
│   │       ├── camada_psicografica.py   # usa port LLMClient
│   │       ├── gerador_personas.py
│   │       ├── progress.py               # cálculo de % SSE
│   │       └── corpora.py                # _FILLERS/_HEDGERS/_ESTILOS/_MOTIVACOES + schemas v3
│   └── adapters/
│       ├── http/
│       │   ├── routes/ (health, personas, grupos, entrevistas, orquestracao,
│       │   │           questionarios, settings, processar, perguntas, interno,
│       │   │           personas_grupos_stream)
│       │   ├── schemas.py          # DTOs Pydantic (request/response) — ex schemas.py + schemas_personas.py
│       │   ├── auth.py             # gateway trust (get_current_user/_id, tenant, internal token)
│       │   ├── sse.py              # bridge stream_sync_sse async + helpers SSE
│       │   └── error_handlers.py   # DomainError → status code
│       ├── persistence/
│       │   ├── database.py         # async engine (schema personas) + async_sessionmaker
│       │   ├── models.py           # ORM (schema=personas) espelhando tabelas atuais
│       │   ├── mappers.py          # ORM ⇄ domínio
│       │   ├── repositories.py     # SQLAlchemy async repos
│       │   ├── unit_of_work.py     # SQLAlchemyUnitOfWork async
│       │   └── user_directory.py   # raw SQL cross-schema public.* (users/tenants/mjv)
│       ├── llm/
│       │   ├── openai_client.py    # AsyncOpenAI implementa LLMClient
│       │   └── azure_client.py     # AsyncAzureOpenAI implementa LLMClient
│       ├── messaging/              # P3
│       │   ├── redis_provider.py   # singletons async (Pub/Sub, ticket, job store)
│       │   └── sqs_queue.py        # aioboto3/boto3-in-executor
│       └── pdf/pdf_export.py       # P2 (FPDF; CPU-bound → run_in_executor)
└── tests/
    ├── unit/         (domínio + services com fakes de UoW/LLM)
    ├── integration/  (repos contra Postgres/sqlite; migrations)
    └── e2e/          (ASGITransport + dependency_overrides)
```

> Nome do pacote: `personas_quali` (importável) para evitar hífen. `pyproject` mapeia `packages = ["src/personas_quali"]`.

## 2. Camada de domínio (puro, sem framework)

**Entidades** (dataclasses `frozen=True, slots=True`), derivadas de `models.py`/`schemas` do original:
- `Persona(id, nome, criado_em, dados: PersonaDados, grupo, grupo_id, prompt_simulacao, user_id, tenant_id)`
- `GrupoPersona(id, label, description, tipo['b2b'|'b2c'], tags, attributes, participantes, briefing, user_id, tenant_id, criado_em, atualizado_em)`
- `Entrevista`, `RespostaEntrevista`, `SinteseEntrevista`, `SintesePergunta`, `SinteseGeral`, `PreviewPersona`, `EntrevistaPersonaStatus`, `Setting` (P2/P3).
- `PersonaDados` — estrutura rica do JSON `dados` (demografia, narrativa, OCEAN, axiomas, conhecimento, calibração, resumo). Modelada como dataclass/typed com muitos opcionais + fallbacks (equivale a `_perfil_from_dados`/`_resumo_fields`). Regra de domínio real aqui: normalização OCEAN, montagem defensiva do contrato de detalhe.

**Regras de negócio no domínio** (hoje espalhadas em `db.py`/services):
- Normalização OCEAN 0..1 (`_normalize_ocean`), faixa etária, montagem do `PersonaDetalheResponse`.
- Transições de status de `Entrevista` (`processando→concluido/erro`, soft-delete) — P2.
- Validação de `tipo` de grupo (b2b/b2c), `quantidade` 1..20 (`QuantidadeInvalida`).

**Erros** (`errors.py`) → mapeados em `error_handlers`:
| Erro de domínio | HTTP |
|---|---|
| `PersonaNaoEncontrada` / `GrupoNaoEncontrado` / `EntrevistaNaoEncontrada` | 404 |
| `PersonaEmEntrevistaAtiva` (com lista bloqueada) | 409 |
| `QuantidadeInvalida` / `PayloadVazio` | 400 |
| `RoteiroVazio` / `ProviderNaoConfigurado` / `RegraDominio` | 422 |
| `TicketInvalido` | 401 |
| `DependenciaIndisponivel` (DB/Redis) | 503 / 502 |

## 3. Ports (contratos que o núcleo exige)

```python
# ports/repositories.py  (todos async, recebem/devolvem DOMÍNIO)
class PersonaRepository(Protocol):
    async def listar(self, user_id) -> list[Persona]: ...
    async def obter(self, persona_id, user_id) -> Persona | None: ...
    async def criar(self, persona: Persona) -> Persona: ...
    async def inserir(self, persona: Persona) -> None: ...            # id pré-gerado (job/lambda)
    async def deletar(self, persona_id, user_id) -> bool: ...
    async def atualizar_grupo(self, ...) -> bool: ...
    async def bulk_delete(self, ids, user_id) -> int: ...
    async def bulk_grupo(self, ids, grupo, user_id) -> int: ...
    async def para_entrevista(self, user_id, persona_ids=None) -> list[Persona]: ...
    async def por_grupo(self, grupo_id, user_id) -> list[Persona]: ...
    async def atualizar_calibracao(self, ...) -> None: ...

class GrupoRepository(Protocol): ...      # listar(agregações array_agg), criar, atualizar, deletar
class PreviewRepository(Protocol): ...
class EntrevistaRepository(Protocol): ...  # P2
class SinteseRepository(Protocol): ...     # P2
class SettingRepository(Protocol): ...     # P3

class UserDirectory(Protocol):             # cross-schema public.* (raw SQL)
    async def user_id_por_email(self, email) -> str | None: ...
    async def tenant_do_usuario(self, sub) -> str | None: ...
    async def mjv_atribuido(self, sub, customer_id) -> bool: ...
    async def customer_default_mjv(self, sub) -> str | None: ...

# ports/unit_of_work.py
class UnitOfWork(Protocol):
    personas: PersonaRepository
    grupos: GrupoRepository
    previews: PreviewRepository
    entrevistas: EntrevistaRepository   # P2
    sinteses: SinteseRepository         # P2
    settings: SettingRepository         # P3
    users: UserDirectory
    async def __aenter__(self) -> Self: ...
    async def __aexit__(self, *a) -> None: ...
    async def commit(self) -> None: ...

# ports/llm.py — abstrai OpenAI/Azure e o roteamento reasoning/Responses API
class LLMClient(Protocol):
    model: str
    async def chat(self, messages, *, temperature=None, max_tokens=None,
                   json_mode=False, retries=3) -> str: ...
    async def structured(self, messages, response_model: type[BaseModel], *,
                         temperature=None, retries=3) -> BaseModel: ...
    def is_reasoning(self) -> bool: ...

# ports/messaging.py — P3
class OrchestrationQueue(Protocol):
    async def solicitar(self, payload: dict) -> str: ...   # -> job_id
class JobStore(Protocol):
    async def buscar_status(self, job_id) -> dict | None: ...
    async def personas_concluidas(self, job_id) -> list[dict]: ...
    async def marcar_persistido(self, job_id) -> None: ...
class EventBus(Protocol):
    async def publicar_mudanca(self, user_id) -> None: ...
    def stream_eventos(self, user_id, request) -> AsyncGenerator[str, None]: ...
class TicketStore(Protocol):
    def emitir(self, user_id, tab_id=None) -> dict: ...
    async def validar(self, ticket) -> str: ...            # uso único
```

## 4. Application (casos de uso, sem HTTP/SQL)

- `PersonaService(uow, llm_factory)` — CRUD (delegando ao UoW) + orquestra geração chamando `application/geracao`. Cada método `async with self._uow as uow: ...`.
- `application/geracao/` = **motor psicográfico portado** (D4): `CamadaPsicografica` e `GeradorPersonas` recebem um `LLMClient` (port) no `__init__` em vez de `client` OpenAI cru. Todos os `client.chat.completions.create` / `beta...parse` / `responses.parse` passam pelo port (implementação async). **Prompts, corpora (`_FILLERS`/`_HEDGERS`/`_ESTILOS`/`_MOTIVACOES`) e schemas v3 copiados verbatim.** `_strict_response_format` (workaround `additionalProperties:false`) migra para o adapter LLM.
- Paralelismo (D1): onde o original usa `ThreadPoolExecutor` (`gerar_direto_sse`, `_processar_entrevista_job`), a versão async usa `asyncio.Semaphore(PERSONAS_CONCURRENCY)` + `asyncio.gather`/`asyncio.as_completed`; progresso agregado monotônico via `application/geracao/progress.py`.
- Streaming: geradores SSE viram `AsyncGenerator[str]` nativos; a ponte `stream_sync_sse` do original só é necessária para código sync remanescente — com async nativo ela vira um helper de heartbeat/desconexão em `adapters/http/sse.py`.

## 5. Adapters

### Persistência (`adapters/persistence/`)
- `database.py`: `create_async_engine(DATABASE_URL_async)` — **converter** URL para `postgresql+asyncpg://`; `connect_args` com timeouts/keepalives equivalentes ao `_build_engine` atual; `async_sessionmaker(expire_on_commit=False)`. Search_path/schema `personas` via `__table_args__={"schema":"personas"}` nos models.
- `models.py`: ORM async 2.0 (`Mapped`/`mapped_column`) espelhando **exatamente** `models.py` do original (mesmos nomes de tabela/coluna/índice, `DEV_TENANT_ID`, ARRAY[Text] em tags). **Não** alterar DDL — drop-in.
- `repositories.py`: portam as funções de `db.py` (uma classe por agregado). Consultas com agregação (`listar_grupos` com `array_agg`/`count`/`max`) reescritas em SQLAlchemy async. `mappers.py` faz ORM⇄domínio (inclui parse tolerante do JSON `dados` — `_safe_json_load`).
- `user_directory.py`: raw SQL async (`text()`) contra `public.users`/`public.tenants`/`public.mjv_customer_assignments`.
- `unit_of_work.py`: instancia todos os repos sobre a `AsyncSession`.

### LLM (`adapters/llm/`)
- `openai_client.py` (`AsyncOpenAI`) e `azure_client.py` (`AsyncAzureOpenAI`) implementam `LLMClient`: roteamento reasoning (`o1/o3/o4/gpt-5`), Responses API (`gpt-5+`), `_strict_response_format`, retries. Fábrica `get_llm_client(settings, db_params) -> LLMClient` (equivale a `get_llm_provider`), com validação 422 de credenciais.

### HTTP (`adapters/http/`)
- `auth.py`: `get_current_user`, `get_current_user_id` (cache TTL `email→user_id` via `UserDirectory`), `get_resolved_tenant_id`, `verify_internal_token`. Dependências FastAPI puras; delegam resolução ao port.
- `routes/*`: 1:1 com o original, **mesmos paths e response_models**; incluem `GET ""`+`GET "/"` (anti-307). Router `personas_grupos_stream` montado SEM o guard global (auth por ticket).
- `schemas.py`: unifica `schemas.py` + `schemas_personas.py` (DTOs de borda; incl. schemas v3 de structured output ficam em `application/geracao/corpora.py` pois pertencem ao motor, não à borda).
- `error_handlers.py`: `DomainError`→status (tabela §2).
- `sse.py`: helper `sse_response(async_gen)` com heartbeat `: ping` e detecção de `request.is_disconnected()`.

### Config (`config.py`)
`pydantic-settings` com **bootstrap do ambiente** (`AWS_SECRET_ARN`, `AWS_REGION`, `API_HOST/PORT`, `PERSONAS_CONCURRENCY`, `INTERVIEW_MAX_WORKERS`) e **carregamento do restante do AWS Secret Manager** (mesma lógica de `_load_aws_secret`); valida `DATABASE_URL` Postgres. Exposto via `get_settings()` (lru_cache). Mantém nomes de env idênticos (drop-in).

### Composition root (`dependencies.py`)
```python
def get_uow_factory() -> Callable[[], UnitOfWork]:
    return lambda: SQLAlchemyUnitOfWork(SessionLocal)
def get_persona_service(...) -> PersonaService: ...
def get_llm_client(...) -> LLMClient: ...        # ex get_llm_provider
def get_redis(...) / get_sqs(...)                # P3
```
Testes trocam por fakes via `app.dependency_overrides`.

## 6. Migrations (drop-in — D3)

- Copiar `alembic/env.py` + `alembic/versions/*` do original **sem alterar revisions** (histórico `a81d87e05bca → ... → j0e1f2a3b4c5`), mantendo `version_table_schema="personas"` e `CREATE SCHEMA IF NOT EXISTS personas`.
- Alembic roda com **engine síncrona** (padrão) mesmo com app async — `env.py` usa `sqlalchemy` sync URL derivada do `DATABASE_URL` (remove `+asyncpg`). Documentar no README.
- Nenhuma migration nova na reescrita; a nova API valida `alembic current` == head antes de subir (opcional).

## 7. Testes (3 níveis, por fatia)

| Nível | Alvo | Dublês |
|---|---|---|
| unit | domínio (OCEAN, contrato detalhe, transições), services | `FakeUnitOfWork`, `FakeLLMClient` (structured determinístico) em memória |
| integration | repos/UoW, mappers, `user_directory`, alembic | Postgres real (ARRAY/array_agg/raw cross-schema exigem PG) — marker `@pytest.mark.pg`; sqlite p/ casos sem PG-specific |
| e2e | rotas via `ASGITransport` | `app.dependency_overrides` (UoW fake + LLM fake); PG real p/ smoke de isolamento |

> Nota: o original isola por **transação PostgreSQL real** (`conftest`). Herdar esse `conftest` (schema `personas` + dublê `public.users`) para os testes de integração/e2e que dependem de PG. Portar os ~41 testes por fatia (P1 primeiro).

## 8. Riscos & mitigações

| Risco | Mitigação |
|---|---|
| Motor LLM async introduzir regressão sutil de prompt/saída | Copiar prompts/schemas verbatim; testes de `structured_output`/roteamento portados; `FakeLLMClient` determinístico. |
| `asyncpg` diverge do driver sync em tipos (ARRAY/JSON Text) | Cobrir com testes de integração PG; manter colunas Text (JSON manual) como no original. |
| SDK OpenAI async: `beta.chat.completions.parse`/`responses.parse` | Confirmar API async equivalente antes da P1 (Context7/docs) — flag em tasks. |
| Paridade de contrato incompleta | Comparação endpoint-a-endpoint (script/checagem) contra o serviço atual como gate de cada fatia. |
| SSE async + desconexão/heartbeat | Portar os testes de `sse_streaming`/`persona_grupos_stream`. |
| Drift do schema `personas` vs models | `models.py` cópia fiel; teste que compara `Base.metadata` com o head do Alembic. |

## 9. Diagrama (fluxo de uma requisição P1)

```
HTTP POST /personas/gerar-preview
  → routes/personas.py (auth: get_current_user_id)
    → PersonaService.gerar_preview(uow, llm)
      → application/geracao/GeradorPersonas(LLMClient).etapas v3
        → ports.LLMClient  ⇢  adapters/llm/openai_client (AsyncOpenAI)
      → uow.previews.salvar(...)  ⇢  adapters/persistence (AsyncSession, schema personas)
    ← domínio (Preview/Persona)
  ← schemas.PreviewOut (DTO)
```
Regra: setas sempre para dentro; `domain`/`ports` não conhecem FastAPI/SQLAlchemy/OpenAI.
