# api-ai-squad — Mapa de métodos e fluxos de chamada

> **Escopo:** todos os arquivos Python de `apps/api-ai-squad` em `src/**` e `scripts/**`. Ficam de fora os testes, o `conftest.py` e as migrations e seed do Alembic. São 97 arquivos, cerca de 36 mil linhas e 1.103 definições `def`/`async def`.
> **Commit de referência:** `e73c36ef` (develop, 01/10/2026). Os números de linha valem para esse commit.
> **Convenção:** `pkg/` = `apps/api-ai-squad/src`. O módulo é importado sem pacote raiz (`import store`, `from v2.engine import runner`).
> **Método:** li o código de cada função. Os chamadores foram levantados por `grep`/AST em `src/` e `scripts/`, ignorando os testes. Não rodei nenhuma suíte. Os 36 diagramas mermaid foram validados com o parser do `mermaid@11`.

## Como ler

| Parte | Conteúdo | Pergunta que responde |
|---|---|---|
| [1 — Rotas](#parte-1--camada-http-de-rotas-e-cadeias-de-chamada) | Montagem em `main.py`, catálogo dos 69 endpoints, cadeia de cada handler até a borda de I/O e diagramas de sequência por router | *Como cada método é chamado a partir das rotas?* |
| [2 — Motor v2: execução](#parte-2--motor-v2-execução-runner-loader-modelos-métodos) | `v2/engine/runner`, `loader`, `models`, `methods`, `structured`, `toolbox`, `dossier`, `cancel`, `timing` e `v2/config` | Como uma sessão v2 roda fase a fase |
| [3 — Motor v2: entregável](#parte-3--motor-v2-entregável-verificação-e-auditoria) | `v2/engine/deliverable`, `verification`, `audit` e `audit_render` | Como o readout é montado, verificado e auditado |
| [4 — Motor v1, triagem, estúdio](#parte-4--motor-v1-triagem-estúdio-e-streaming) | `engine/*`, `run_trace`, `session_live`, `events`, `stream_ticket`, `triage_*`, `studio_compose` e `catalog_*` | Fluxo v1, triagem, sugestão de especialistas e SSE |
| [5 — Acervo ai_crew](#parte-5--acervo-ai_crew-e-crud-v3) | `ai_crew/*` e `v3/schemas` | Como o CRUD v3 versiona, publica e arquiva |
| [6 — Persistência](#parte-6--persistência-corpus-e-tenant) | `db`, `models`, `store*`, `corpus*`, `tenant` e `user_directory` | Que SQL cada método executa e como o tenant é resolvido |
| [7 — Boot, LLM, scripts](#parte-7--boot-configuração-llm-e-scripts) | `config`, `adapters/config`, `llm/provider`, `llm/usage` e `scripts/*` | Como a app sobe, fala com o LLM e mede o consumo |

Cada parte traz, para cada arquivo, a tabela **Método · Linha · O que faz · Efeitos colaterais/I/O · Chamado por**, depois os diagramas e os achados.

## Visão geral da arquitetura

```mermaid
flowchart LR
    Web["apps/web"] --> GW["api-gateway: injeta x-user-sub, x-tenant-id, x-app-roles, x-customer-id"]
    ALB["ALB regra prioridade 10: /squad/* sem gateway"] --> R
    GW -->|"/api/squad/*"| R["Routers FastAPI: routes/*, v2/routes/*, v3/routes/*"]
    R --> T["tenant.py + v3/auth.py: identidade e escopo"]
    R --> V1["Motor v1: engine/runner em thread"]
    R --> V2["Motor v2: v2/engine/runner em thread"]
    R --> TR["Triagem e Estudio: triage_*, studio_compose"]
    R --> CRUD["CRUD v3: ai_crew escrita, leitura, scoping"]
    V1 --> CS["corpus_source: banco crew_* ou arquivos crew_data"]
    V2 --> CF["v2/engine/loader + corpus_files"]
    V1 --> LLM["llm/provider"]
    V2 --> LLM
    TR --> LLM
    LLM --> AZ["Azure OpenAI / OpenAI / Ollama"]
    LLM --> USG["llm/usage: POST api-app /internal/llm-usage"]
    V1 --> ST["store: sessoes, artefatos, chat"]
    V2 --> ST
    V1 --> SL["session_live + events: broker SSE em memoria"]
    V2 --> SL
    SL --> TK["stream_ticket: Redis"]
    ST --> PG[("Postgres: schemas crew, ai_crew, public")]
    CS --> PG
    CRUD --> PG
    T --> PG
```

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant RT as Router
    participant TN as tenant
    participant TH as Thread worker
    participant RN as Runner
    participant LLM as Provider LLM
    participant ST as store
    participant BR as Broker SSE
    C->>RT: POST /squad/sessions ou /squad/v2/sessions
    RT->>TN: resolve tenant e usuario pelos headers
    RT->>ST: cria sessao status running
    RT->>TH: dispara thread com semaforo de vagas
    RT-->>C: 200 com session_id
    C->>RT: POST ticket e GET stream com ticket
    RT->>BR: assina eventos da sessao
    loop cada fase da receita
        TH->>RN: executa fase
        RN->>LLM: chamada de texto ou structured
        LLM-->>RN: resposta e uso medido
        RN->>ST: grava artefato via db_call
        RN->>BR: publica progress
        BR-->>C: evento SSE
    end
    alt sucesso
        TH->>ST: status done com entregavel
    else erro ou cancelamento
        TH->>ST: status error ou cancelled
    end
    TH->>BR: publica ended
    BR-->>C: SSE ended
```

## Achados consolidados

Pontos que apareceram na leitura e merecem triagem. O detalhe e a evidência (arquivo:linha) estão na parte indicada. Os dois primeiros foram conferidos de novo no código durante a montagem.

**Robustez de sessão**
1. **A vaga e a sessão ficam presas quando a carga do corpus falha.** Na v1, `load_run_bundle` (`routes/sessions.py:137`) roda fora do `try` (`:199`). Na v2, `_montar_plano` (`v2/routes/sessions.py:287`) roda fora do `try` (`:302`). Se a carga levantar exceção, o semáforo não é liberado, a sessão fica `running` para sempre e o SSE fica só em keepalive (Partes 1 e 4).
2. **O cancelamento da v2 não alcança o debate nem a montagem do entregável.** Os únicos checkpoints são `runner.py:1227`, `2330` e `2431` (Parte 2).
3. **A rota v2 grava `done` por cima de `degraded`.** O runner marca `degraded` (`runner.py:1059`), mas `v2/routes/sessions.py:341` grava `done` e descarta `degraded_reason` (Parte 3).
4. **`db_call` espera sem timeout** (`db.py:217`), e a engine nunca recebe `dispose` (Parte 6).
5. **`add_artifact`/`add_chat` numeram por `COUNT(*)`**, sem unicidade em `(session_id, ordinal)`. Escritas concorrentes podem repetir o ordinal (Parte 6).

**Segurança e tenant**
6. **O 503 de banco indisponível em `tenant.py:164` nunca dispara**, porque `user_directory.py:75` e `:105` engolem qualquer exceção. Com o banco fora, um `mjv-member` recebe 403 (Partes 1 e 6).
7. **O texto cru de exceção do provider chega ao cliente**: vai para o artefato, o chat e o SSE (`engine/runner.py:650,730,846,863`; `v2/routes/sessions.py:364,372`). O próprio `run_trace.py:48` admite que a mensagem pode conter endpoint e deployment (Partes 1 e 4).
8. **O slug do squad vindo no corpo vira caminho de disco sem barrar `..`** (`v2/engine/loader.py:329-343`, `corpus_files.py:297`). YAML malformado vira 500, e a leitura de disco é síncrona dentro de handler `async` (Partes 1 e 2).
9. **`GET /squad/v3/agents/{slug}` devolve o `persona` (system prompt) a qualquer usuário com `x-user-sub`.** `v3/auth.py` relê `x-app-roles` por conta própria, contra o aviso em `tenant.py:219` (Partes 5 e 6).
10. **O POST de consumo ao api-app vai sem autenticação nem tenant** (`llm/usage.py:347,457`). O ticket SSE perde o uso único quando o Redis cai (Partes 4 e 7).

**Custo de LLM**
11. **O motor v1 (sessões, approve e chat) não mede consumo**: não há `medindo()` em `engine/`, e cada chamada gera só um log `usage_scope_missing` (`provider.py:462-477`) (Partes 4 e 7).
12. **`CREW_LLM_MAX_RETRIES` vale para o SDK e para o laço de `structured` ao mesmo tempo**, então as tentativas se multiplicam. Com o valor 0, `structured` falha sem tentar (`provider.py:798-823`) (Parte 7).

**Acervo ai_crew**
13. **Squad e method arquivados continuam resolvendo no Estúdio** (`scoping.py:61-67`), e um expert arquivado pode entrar no elenco (`scoping.py:118-128`) (Parte 5).
14. **O Estúdio recebe campos que o `writer` não grava** (`quality_gate_rubric`, `synthesizer_agent`, colunas da fase), mas eles entram no hash e geram versão nova sem efeito (`writer.py:101-115,678-726`) (Parte 5).
15. **O ingestor cria versão de expert sem `avatar_url/group_label/traits` e com `tensions: []`** (`writer.py:72-79`) (Parte 5).

**Auditoria e código morto**
16. **Nenhuma rota expõe a auditoria** (`audit.read`/`audit_render` só têm chamador nos testes), e `audit.purge` nunca é chamado pelo DELETE, embora o docstring diga que é (`audit.py:57`). Com a auditoria ligada, prompts e desafios ficam no disco depois que a sessão é excluída (Parte 3).
17. **Na v2, o HITL e o streaming de tokens nunca disparam**: a rota passa `gate_pause=None` e `on_token=None` (`v2/routes/sessions.py:314,316`). `v2/config.py` duplica o config de topo com defaults (`ollama`, `localhost:11434`) e grava `"azure:azure"` em `models_effective` (Partes 2 e 7).
18. **Docstrings divergem do código** em vários pontos: `engine/verification.py:4-6`, `engine/deliverable.py:13-14`, `store.py:87-89,213-214`, `corpus/__init__.py:12-14`, R-1 de `v3/__init__.py` e `config.py:484` (`logs.md`). O detalhe está em cada parte.

---



## Parte 1 — Camada HTTP de rotas e cadeias de chamada

> Escopo: `apps/api-ai-squad` em `develop` @ `e73c36ef`. Convenção de caminho: `pkg/` = `apps/api-ai-squad/src`.
> Números de linha conferidos com `grep -n`/`cat -n`. Para handlers, a linha citada é a do `def` (o decorator fica na linha anterior).
> Leitura estática: nada foi executado.

---

### Montagem (main.py) e convenções comuns

#### Boot — `pkg/main.py`

| Símbolo | Linha | O que faz |
|---|---|---|
| `logging.basicConfig(..., force=True)` | 37 | Log INFO de processo, formato único. |
| `_USAGE_CLOSE_TIMEOUT = 3.0` | 48 | Teto do dreno da fila de usage no shutdown (SIGTERM do Fargate). |
| `_sobe_coleta_de_usage(log)` | 51 | `llm.usage.init_usage_sink(config.API_APP_INTERNAL_URL)` (`pkg/llm/usage.py:600`). Falha **não** derruba o boot: loga `llm_usage=falhou` e segue sem coleta. Sucesso loga `llm_usage=on`. |
| `lifespan(_app)` | 87 | 1) `config.get_settings()` (fail-loud na `DATABASE_URL`); 2) `db.set_app_loop(asyncio.get_running_loop())` (`pkg/db.py:181`) — registra o loop dono do pool asyncpg para a ponte `db.db_call`; 3) `await db.with_boot_retry(store.reconcile_interrupted)` (`pkg/db.py:137` → `pkg/store.py:56`: `UPDATE sessions SET status='error' WHERE status='running'`); 4) loga provider/db/corpus; 5) `_sobe_coleta_de_usage`; `yield`; no `finally`, `close_usage_sink(timeout=3.0)` (`pkg/llm/usage.py:635`). Schema é do Alembic, não do boot. |
| `app = FastAPI(..., lifespan=lifespan)` | 128 | — |
| `CORSMiddleware(allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])` | 131-136 | Único middleware. CORS totalmente aberto (comentário: "Lab local"). |
| `API_PREFIX = "/squad"` | 142 | Prefixo externo; o gateway/ALB repassa `/squad/*` íntegro. |
| `index()` | 185 | `GET /` — lê `static/index.html` do disco a cada request (rota `def`, roda no threadpool). |
| `if __name__ == "__main__"` | 190-213 | Entrypoint do container: `uvicorn.run(app, host=config.CREW_API_HOST, port=config.CREW_API_PORT, proxy_headers=True, forwarded_allow_ips="*")`. |

#### Routers incluídos e prefixos

| Linha (main.py) | Router | Prefixo efetivo |
|---|---|---|
| 146 | `routes.health` | *(nenhum)* → `/health` |
| 147 | `routes.health` | `/squad` → `/squad/health` |
| 148 | `routes.sessions` | `/squad` |
| 149 | `routes.squads` | `/squad` |
| 150 | `routes.catalog` | `/squad` |
| 151 | `routes.triage` | `/squad` |
| 152 | `routes.triage_v2` | `/squad` |
| 155 | `routes.studio` | `/squad` |
| 158 | `routes.studio_dossiers` | `/squad` |
| 165 | `v2.routes.sessions` | `/squad/v2` |
| 170 | `v2.routes.knowledge` | `/squad/v2` |
| 176-177 | `v3.routes.{squads,agents,methods,dossiers,participants}` (laço) | `/squad/v3` + prefixo do próprio router (`/squads`, `/agents`, `/methods`, `/dossiers`, `/participants`) |

#### Dependências de identidade/tenant — `pkg/tenant.py`

O serviço **não valida JWT**: confia nos headers que o gateway injeta (`x-user-sub`, `x-app-roles`, `x-tenant-id`, `x-customer-id`). O próprio módulo registra que `/squad/*` é publicado pelo ALB sem passar pelo gateway (regra de prioridade 10) e que forja de header direto no ALB não tem barreira aqui (`pkg/tenant.py:58-62`).

| Função | Linha | Papel | Toca banco? |
|---|---|---|---|
| `UserDirectory` (Protocol) | 93 | Seam: `mjv_atribuido`, `customer_default_mjv`. | — |
| `get_user_directory()` | 112 | Composition seam → `user_directory.SQLAlchemyUserDirectory()` (import local). | não |
| `_tenant_do_token(request)` | 124 | Degrau final: `x-tenant-id`; ausente ou `00000000-…` → 401 "Tenant não determinado". | não |
| `_resolve_tenant_id(request, directory)` | 136 | Máquina de decisão: sem `x-user-sub` → 401; papel MJV + `x-customer-id` → admin usa direto, member exige `mjv_atribuido` (senão 403); MJV sem cliente → `customer_default_mjv`; resto → `_tenant_do_token`. `except OperationalError → 503` (linha 164). | sim (MJV) |
| `get_current_user_id(request)` | 173 | `x-user-sub` cru (401 se ausente). Não toca banco. | não |
| `require_mjv_admin(request, sub=Depends(get_current_user_id))` | 203 | 403 "acesso restrito à curadoria da MJV" sem `mjv-admin` em `x-app-roles`. Usada por `studio_dossiers`. | não |
| `get_resolved_tenant_id(request, directory=Depends(get_user_directory))` | 242 | Dependency FastAPI do tenant efetivo → `_resolve_tenant_id`. | sim (MJV) |
| `EscopoDeLeitura` | 256 | Dataclass `tenant_id: Optional[str]`; `todos_os_tenants()` = "tudo". | — |
| `get_escopo_de_leitura(request, directory)` | 285 | `mjv-admin` sem `x-customer-id` → `todos_os_tenants()`; senão `EscopoDeLeitura(await _resolve_tenant_id(...))`. Só `/squad/v3/participants` usa. | sim (MJV) |

Borda de I/O de `user_directory` (`pkg/user_directory.py`): `mjv_atribuido` (49) e `customer_default_mjv` (81) fazem `db.read` em `public.mjv_customer_assignments` com `CAST(:sub AS uuid)`; **ambas engolem qualquer `Exception`** e devolvem `False`/`None` (linhas 75-79 e 104-108).

#### `pkg/v3/auth.py`

| Função | Linha | Papel |
|---|---|---|
| `exigir_mjv_admin(request, sub=Depends(get_current_user_id))` | 14 | Portão de escrita da v3: 403 "requer mjv-admin" sem o papel. Relê `x-app-roles` por conta própria (mesmo `split(",")`). Não exige `x-tenant-id`. |

#### `pkg/routes/_guard.py`

| Função | Linha | Papel |
|---|---|---|
| `guard[T](coro)` | 17 | `await coro`; converte `OperationalError`/`InterfaceError` do SQLAlchemy em **503** "catálogo indisponível (sem persistência)". Qualquer outra exceção passa (vira 500). Usada por catálogo, triagem, estúdio, dossiês e v3. |

#### `pkg/routes/_contratos.py`

| Símbolo | Linha | Papel |
|---|---|---|
| `Corpo(BaseModel)` com `model_config = ConfigDict(extra="forbid")` | 18-32 | Base dos corpos do Estúdio: chave desconhecida (inclusive `tenant_id`, `created_by`, `origin`) → 422. Herdada por `routes/studio.py` e `routes/studio_dossiers.py`. |

#### Convenções transversais

- **Fronteira async × sync**: rotas `async def` falam com o banco por `await store.*` / `db.read` / `db.write` (`pkg/db.py:95`, `:105`, ambos sob `asyncio.shield`). Contextos síncronos (worker em `threading.Thread`, gerador SSE, rota `def chat`) usam `db.db_call(coro)` (`pkg/db.py:187`), que faz `run_coroutine_threadsafe(coro, APP_LOOP).result()` e levanta `RuntimeError` se chamado de dentro de um loop.
- **Escritores síncronos do `ai_crew`** rodam dentro da sessão async via `s.run_sync(fn)` (ponte greenlet do SQLAlchemy).
- **LLM bloqueante** em rota async vai para `starlette.concurrency.run_in_threadpool`, com `llm.provider.medindo(usage_id=…)` aberto **dentro** do callable (a identidade viaja em `threading.local`).
- **Ordem dos portões**: dependencies (401/403) resolvem antes da validação do corpo (422).
- **SSE**: autenticado por ticket JWT de uso único (`pkg/stream_ticket.py:50` emite, `:64` valida com `SET NX` no Redis, fail-open em `RedisError`).
- **Concorrência de sessões**: `_session_gate` (`threading.BoundedSemaphore(config.MAX_CONCURRENT_SESSIONS)`), compartilhado entre v1 e v2 (`pkg/v2/routes/sessions.py:68` importa de `routes.sessions`).

---

### Catálogo de endpoints

Legenda de Auth/tenant: **pública** = nenhuma dependency; **sub** = `get_current_user_id` (401 sem `x-user-sub`); **tenant** = `get_resolved_tenant_id`; **admin(t)** = `tenant.require_mjv_admin`; **admin(v3)** = `v3.auth.exigir_mjv_admin`; **escopo** = `get_escopo_de_leitura`; **ticket** = `stream_ticket.validar`.

| # | Método | Path completo | Handler (arquivo:linha) | Auth/tenant | Resposta |
|---|---|---|---|---|---|
| 1 | GET | `/` | `pkg/main.py:185` `index` | pública | HTML (arquivo `static/index.html`) |
| 2 | GET | `/health` | `pkg/routes/health.py:7` `health` | pública | JSON `{status}` |
| 3 | GET | `/squad/health` | `pkg/routes/health.py:7` `health` | pública | JSON `{status}` |
| 4 | POST | `/squad/sessions` | `pkg/routes/sessions.py:275` `create_session` | tenant | JSON `{session_id,status[,reused]}`; 404/422/429 |
| 5 | POST | `/squad/sessions/{sid}/approve` | `pkg/routes/sessions.py:339` `approve_gate` | tenant | JSON; 404/409/429 |
| 6 | GET | `/squad/sessions/{sid}` | `pkg/routes/sessions.py:405` `get_session` | tenant | JSON `SessionResult` sem `models_effective` |
| 7 | GET | `/squad/sessions` | `pkg/routes/sessions.py:416` `list_sessions` | tenant | JSON lista |
| 8 | PATCH | `/squad/sessions/{sid}` | `pkg/routes/sessions.py:425` `rename_session` | tenant | JSON |
| 9 | PATCH | `/squad/sessions/{sid}/hitl` | `pkg/routes/sessions.py:444` `patch_hitl` | tenant | JSON |
| 10 | DELETE | `/squad/sessions/{sid}` | `pkg/routes/sessions.py:469` `delete_session` | tenant | JSON `{deleted}` |
| 11 | POST | `/squad/sessions/{sid}/stream/ticket` | `pkg/routes/sessions.py:477` `mint_stream_ticket` | tenant | JSON `{ticket,expires_in}` |
| 12 | GET | `/squad/sessions/{sid}/stream?ticket=` | `pkg/routes/sessions.py:582` `stream_session` | ticket | SSE `text/event-stream` |
| 13 | POST | `/squad/sessions/{sid}/chat` | `pkg/routes/sessions.py:633` `chat` (sync) | tenant | JSON `{answer}` |
| 14 | GET | `/squad/sessions/{sid}/chat` | `pkg/routes/sessions.py:668` `session_chat_history` | tenant | JSON lista |
| 15 | GET | `/squad/squads` | `pkg/routes/squads.py:18` `list_squads` | pública | JSON lista |
| 16 | GET | `/squad/squads/{slug}` | `pkg/routes/squads.py:24` `get_squad` | pública | JSON `{slug,name,recipe,phases}` |
| 17 | GET | `/squad/catalog/experts` | `pkg/routes/catalog.py:32` `list_experts` | pública | JSON |
| 18 | GET | `/squad/catalog/profiles` | `pkg/routes/catalog.py:49` `list_profiles` | pública | JSON |
| 19 | GET | `/squad/catalog/experts/{expert_id}` | `pkg/routes/catalog.py:55` `get_expert` | pública | JSON; 404 |
| 20 | GET | `/squad/catalog/squads?status=` | `pkg/routes/catalog.py:66` `list_squads` | pública | JSON |
| 21 | GET | `/squad/catalog/squads/{squad_id}` | `pkg/routes/catalog.py:72` `get_squad` | pública | JSON; 404 |
| 22 | GET | `/squad/catalog/library-squads` | `pkg/routes/catalog.py:98` `list_library_squads` | pública | JSON `{squads,orchestrators}` |
| 23 | GET | `/squad/catalog/suggestion` | `pkg/routes/catalog.py:108` `get_suggestion` | pública | JSON ou 204 |
| 24 | GET | `/squad/catalog/triage-script` | `pkg/routes/catalog.py:117` `get_triage_script` | pública | JSON |
| 25 | GET | `/squad/capabilities/squad-editing` | `pkg/routes/catalog.py:123` `squad_editing_capability` | header `x-user-sub` (manual) | JSON `{granted}` |
| 26 | POST | `/squad/triage/suggest` | `pkg/routes/triage.py:138` `suggest_squads` | tenant + sub | JSON `SuggestResponse`; 502/503 |
| 27 | POST | `/squad/triage/suggest/v2` | `pkg/routes/triage_v2.py:58` `suggest_squads_v2` | tenant + sub | JSON `{selected}` ou `{prompt,options}` |
| 28 | PUT | `/squad/studio/squads/{slug}` | `pkg/routes/studio.py:192` `gravar_squad` | tenant + sub | JSON `RespostaDaGravacao`; 409/422/503 |
| 29 | POST | `/squad/studio/squads/{slug}/suggest-experts` | `pkg/routes/studio.py:360` `sugerir_experts` | tenant + sub | JSON `RespostaDaSugestao`; 404/422/502/503 |
| 30 | GET | `/squad/studio/dossiers` | `pkg/routes/studio_dossiers.py:113` `listar_dossiers` | tenant | JSON |
| 31 | GET | `/squad/studio/dossiers/{slug}/slices/{filename}` | `pkg/routes/studio_dossiers.py:166` `ler_slice` | tenant | JSON |
| 32 | POST | `/squad/studio/dossiers` | `pkg/routes/studio_dossiers.py:336` `criar_dossier` | tenant + admin(t) | JSON 201 |
| 33 | PUT | `/squad/studio/dossiers/{slug}` | `pkg/routes/studio_dossiers.py:370` `editar_dossier` | tenant + admin(t) | JSON |
| 34 | DELETE | `/squad/studio/dossiers/{slug}` | `pkg/routes/studio_dossiers.py:405` `arquivar_dossier` | admin(t) + tenant (não usado) | 204 ou 409 JSON `bloqueadores` |
| 35 | POST | `/squad/studio/dossiers/{slug}/restore` | `pkg/routes/studio_dossiers.py:435` `restaurar_dossier` | admin(t) + tenant (não usado) | JSON `{slug}` |
| 36 | PUT | `/squad/studio/dossiers/{slug}/slices/{filename}` | `pkg/routes/studio_dossiers.py:493` `gravar_slice` | tenant + admin(t) | JSON 201/200 |
| 37 | DELETE | `/squad/studio/dossiers/{slug}/slices/{filename}` | `pkg/routes/studio_dossiers.py:544` `arquivar_slice` | tenant + admin(t) | 204 ou 409 JSON |
| 38 | POST | `/squad/studio/dossiers/{slug}/slices/{filename}/move` | `pkg/routes/studio_dossiers.py:577` `mover_slice` | tenant + admin(t) | JSON |
| 39 | POST | `/squad/v2/sessions` | `pkg/v2/routes/sessions.py:385` `create_session_v2` | tenant + sub | JSON |
| 40 | POST | `/squad/v2/sessions/{sid}/rerun` | `pkg/v2/routes/sessions.py:459` `rerun_session_v2` | tenant + sub | JSON |
| 41 | POST | `/squad/v2/sessions/{sid}/cancel` | `pkg/v2/routes/sessions.py:544` `cancel_session_v2` | tenant | JSON `{status:"cancelling"}` |
| 42 | POST | `/squad/v2/sessions/{sid}/stream/ticket` | `pkg/v2/routes/sessions.py:571` `mint_stream_ticket_v2` | tenant | JSON |
| 43 | GET | `/squad/v2/sessions/{sid}/stream?ticket=` | `pkg/v2/routes/sessions.py:685` `stream_session_v2` | ticket | SSE |
| 44 | GET | `/squad/v2/knowledge/{dossier_slug}/{arquivo}` | `pkg/v2/routes/knowledge.py:37` `get_knowledge_slice` | pública | JSON |
| 45-50 | GET/GET/POST/PUT/DELETE/POST | `/squad/v3/squads`, `/{slug}`, `` (criar), `/{slug}`, `/{slug}`, `/{slug}/restore` | `pkg/v3/routes/_crud.py:91/95/99/103/113/122` (fábrica, instanciada em `pkg/v3/routes/squads.py:6`) | leitura: sub · escrita: admin(v3) | JSON; 204 no DELETE |
| 51-56 | idem | `/squad/v3/agents…` | `_crud.py` via `pkg/v3/routes/agents.py:6` (entidade `expert`) | idem | idem |
| 57-62 | idem | `/squad/v3/methods…` | `_crud.py` via `pkg/v3/routes/methods.py:6` | idem | idem |
| 63-68 | idem | `/squad/v3/dossiers…` | `_crud.py` via `pkg/v3/routes/dossiers.py:6` | idem | idem |
| 69 | GET | `/squad/v3/participants?kind=` | `pkg/v3/routes/participants.py:35` `listar_participantes` | escopo | JSON `{items}` |

Total: **69 rotas** (contando `/health` duas vezes e as 24 da fábrica v3).

---

### `pkg/main.py`

Boot e montagem; não tem lógica de negócio além do `index`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_sobe_coleta_de_usage` | 51 | Sobe o sink de consumo LLM | Cria `UsageSink` (fila + thread despachante + cliente httpx) | `lifespan` |
| `lifespan` | 87 | Boot/shutdown | Registra loop, `UPDATE` de órfãs, logs, fecha sink | FastAPI (ASGI lifespan) |
| `index` | 185 | Serve a lab UI | Leitura de arquivo `static/index.html` | HTTP `GET /` |

Cadeias:
- `lifespan` → `config.get_settings()` → `db.set_app_loop` (`pkg/db.py:181`) → `db.with_boot_retry` (`pkg/db.py:137`) → `store.reconcile_interrupted` (`pkg/store.py:56`) → `db.write` (`pkg/db.py:105`) → **Postgres** `UPDATE crew.sessions`
- `lifespan` → `_sobe_coleta_de_usage` → `llm.usage.init_usage_sink` (`pkg/llm/usage.py:600`) → `UsageSink.__init__` (`:298`) → **thread despachante + HTTP** para `API_APP_INTERNAL_URL`
- `lifespan` (finally) → `llm.usage.close_usage_sink` (`pkg/llm/usage.py:635`) → dreno da fila (**HTTP**)
- `index` → `open(_INDEX)` → **arquivo**

---

### `pkg/routes/health.py`

Liveness sem corpo sensível (provider/modelo foram removidos do payload).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `health` | 7 | Devolve `{"status":"ok"}` | nenhum | HTTP `GET /health`, `GET /squad/health` (ALB/gateway) |

---

### `pkg/routes/_guard.py` e `pkg/routes/_contratos.py`

Ver tabelas na seção de convenções. `guard` (17) é chamado por: `catalog.py` (todas menos `library-squads`), `triage.py:158`, `triage_v2.py:82`, `studio.py:225/375`, `studio_dossiers.py:135/186/638`, `v3/routes/_crud.py:32/36`, `v3/routes/participants.py:39`.

---

### `pkg/routes/sessions.py`

Ciclo de vida das sessões da v1 (o motor `engine/`), e — por compartilhamento de tabelas — também leitura/renomeação/exclusão/chat das sessões da v2. A criação dispara uma `threading.Thread(daemon=True)` que roda `CrewRunner.run`; o progresso sai por um broker in-process (`events.broker`) e é entregue por SSE autenticado por ticket. O teto de concorrência é um `BoundedSemaphore` por processo.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_ConcurrencyGate.__init__` / `try_acquire` / `release` | 45 / 48 / 51 | Semáforo não bloqueante | memória | `create_session`, `approve_gate`, `_run_session`, v2 (`create_session_v2`, `rerun_session_v2`, `_run_session_v2`) |
| `_session_gate` (instância) | 57 | Teto `config.MAX_CONCURRENT_SESSIONS` | — | idem |
| `_run_session` | 109 | Worker da sessão (thread) | banco via `db_call`, LLM, broker, `session_live`, log de trace | `threading.Thread` em `create_session:322` e `approve_gate:382` |
| `on_phase` (closure) | 160 | Persiste artefato e publica `phase` | `db_call(store.add_artifact)`, `broker.publish` | `CrewRunner.run` |
| `on_plan` (closure) | 164 | Guarda roteiro e publica `plan` | `session_live.set_plan`, broker | `CrewRunner.run` |
| `on_progress` (closure) | 176 | Guarda progresso e publica | `session_live.set_progress`, broker | `CrewRunner.run` |
| `on_token` (closure) | 181 | Heartbeat `progress/generating` no máx. a cada 10 s | broker | provider (stream de deltas) via runner |
| `_effective_models` | 257 | `{"geral","synth"}` do operador | lê `config` | `create_session`, `_run_session` (trace) |
| `create_session` | 275 | Cria sessão e dispara worker | banco, thread, `session_live.start` | HTTP `POST /squad/sessions` |
| `approve_gate` | 339 | Aprova gate HITL e relança em `resume=True` | banco, thread | HTTP `POST /squad/sessions/{sid}/approve` |
| `get_session` | 405 | Lê sessão escopada | banco | HTTP `GET /squad/sessions/{sid}` |
| `list_sessions` | 416 | Lista sessões do tenant | banco | HTTP `GET /squad/sessions` |
| `rename_session` | 425 | Troca `challenge` | banco `UPDATE` | HTTP `PATCH /squad/sessions/{sid}` |
| `patch_hitl` | 444 | Troca modo HITL no banco e no registro vivo | banco + `session_live.set_hitl` | HTTP `PATCH …/hitl` |
| `delete_session` | 469 | Apaga sessão, artefatos e chat | banco `DELETE` | HTTP `DELETE /squad/sessions/{sid}` |
| `mint_stream_ticket` | 477 | Emite ticket JWT do SSE | banco (checa posse), JWT | HTTP `POST …/stream/ticket` |
| `_sse` | 491 | Formata frame SSE | — | `_catchup`, `_frame_ao_vivo`, `_ao_vivo`, `gen` |
| `_ended_payload` | 495 | Corpo do evento `ended` a partir do estado | — | `gen`, `_ao_vivo` |
| `_catchup` | 517 | Reemite plano, progresso e fases já gravadas | lê `session_live.snapshot` | `gen` |
| `_TIPOS_AO_VIVO` | 539 | `phase, plan, progress, gate, ended` | — | `_frame_ao_vivo` |
| `_frame_ao_vivo` | 542 | Filtra tipo e deduplica fase | — | `_ao_vivo` |
| `_ao_vivo` | 556 | Laço `q.get(timeout=1.0)`; no `Empty` faz watchdog no banco | `db_call(store.get_session_sem_escopo)` a cada segundo ocioso | `gen` |
| `stream_session` | 582 | Valida ticket e devolve `StreamingResponse` | Redis (uso único), banco, broker | HTTP `GET …/stream` |
| `gen` (closure) | 601 | Gerador SSE síncrono | `broker.subscribe/unsubscribe`, banco | Starlette (threadpool) |
| `chat` | 633 | Pergunta sobre a sessão (rota `def`) | banco via `db_call`, **LLM bloqueante**, `INSERT` em chat | HTTP `POST …/chat` |
| `session_chat_history` | 668 | Histórico escopado | banco | HTTP `GET …/chat` |

Modelos de corpo: `CreateSession` (73, `extra="forbid"`; campos `challenge`, `squad`, `hitl=False`, `client_key`), `ApproveGate` (101), `RenameSession` (420), `PatchHitl` (439), `ChatMessage` (628).

**Cadeias de chamada**

- `create_session` (275)
  - `Depends(get_resolved_tenant_id)` → `tenant._resolve_tenant_id` (`pkg/tenant.py:136`) → [MJV] `SQLAlchemyUserDirectory.mjv_atribuido`/`customer_default_mjv` (`pkg/user_directory.py:49/81`) → `db.read` → **Postgres `public.mjv_customer_assignments`**
  - → `corpus_source.load_squad` (`pkg/corpus_source.py:63`)
    - modo `db` → `store_corpus.load_squad` (`pkg/store_corpus.py:289`) → `fetch_squad` (`:253`) → **Postgres `crew.crew_squad_manifests` + membros**
    - modo `files` → `asyncio.to_thread(corpus_files.load_squad)` (`pkg/corpus_files.py:288`) → **arquivo `crew_data/squads/{slug}.yaml`**
  - → [se `client_key`] `store.find_alive_by_client_key` (`pkg/store.py:124`) → `db.read` → **Postgres `crew.sessions`**
  - → `_session_gate.try_acquire` (48) → 429 se cheio
  - → `store.create_session` (`pkg/store.py:71`) → `db.write` → **Postgres `INSERT crew.sessions`**
  - → `session_live.start` (`pkg/session_live.py:41`) → **memória**
  - → `threading.Thread(target=_run_session).start()` → **thread daemon**
- `_run_session` (109) — na thread
  - → `CrewRunner()` (`pkg/engine/runner.py:210`) → `get_llm_provider` (`pkg/llm/provider.py:1364`), `get_synth_provider` (`:1607`)
  - → `engine.loader.load_run_bundle` (`pkg/engine/loader.py:157`)
    - modo `db` → `db.db_call(db.read(_op))` → `store_corpus.fetch_squad`/`fetch_recipe` (`pkg/store_corpus.py:253/102`), `_agentes_do_manifesto` (`pkg/engine/loader.py:54`), `_dossies_por_agente` (`:83`), `fetch_rubric` (`pkg/store_corpus.py:397`), `fetch_visual_bundle` (`:424`), `_estado_da_retomada` (`pkg/engine/loader.py:94`) → `store.fetch_session` (`pkg/store.py:392`) + `fetch_adjustments` (`:247`) → **Postgres (uma sessão de leitura)**
    - modo `files` → `_run_bundle_de_arquivo` (`pkg/engine/loader.py:126`) → `corpus_files.run_bundle_from_files` (`pkg/corpus_files.py:457`) → **arquivos**; na retomada também `db_call(db.read(...))`
  - → `session_live.get_hitl` (`pkg/session_live.py:57`), `run_trace.RunTrace(...)` (`pkg/run_trace.py:141`, sobe **thread consumidora**, linha 177)
  - → `CrewRunner.run` (`pkg/engine/runner.py:266`) → `_run_phase` (`:498`) → `_spawn` (`:612`, `ThreadPoolExecutor` em `:658`) → `provider.complete` (`:645`, `:725`, `:840`) → **LLM (Azure/OpenAI-compat/Anthropic via `pkg/llm/provider.py:890/1269`)**; `_cauda` (`:374`) → `engine.verification.verify_deliverable` (`pkg/engine/verification.py:129`, `provider.structured` em `:160`) e `engine.deliverable.build_deliverable` (`pkg/engine/deliverable.py:660`, `provider.complete` em `:558`) → **LLM**
    - callbacks: `on_phase` → `db.db_call(store.add_artifact)` (`pkg/store.py:328`) → **Postgres `INSERT crew.artifacts`** + `broker.publish` (`pkg/events.py:31`) → **fila em memória**
  - pausa: `db_call(store.set_gate)` (`pkg/store.py:183`) + `db_call(store.set_status("awaiting"))` (`:174`) + `broker.publish(gate)`
  - fim: `db_call(store.set_readout)` (`:260`) → `db_call(store.set_deliverable)` (`:267`) → `db_call(store.set_status("done"))` → `broker.publish(ended)`
  - erro: `db_call(store.set_status("error", str(exc)))` + `broker.publish(ended, error=str(exc))`
  - `finally`: `_session_gate.release()` → `session_live.end` (`pkg/session_live.py:91`) → `trace.finish` (`pkg/run_trace.py:242`) → `_emit` (`:289`) → **log** (`logger.info`, `:330`)
  - ⚠ Sem `medindo(usage_id=…)` em `engine/`: chamadas LLM da v1 **não** publicam no ledger (ver docstring de `medindo`, `pkg/llm/provider.py:610`).
- `approve_gate` (339)
  - → tenant → `store.get_session(sid, tenant_id)` (`pkg/store.py:431` → `fetch_session` `:392`) → **Postgres**
  - → 409 se não `awaiting` → `_session_gate.try_acquire`
  - → [ajuste] `store.add_adjustment` (`:230`) → `store.clear_gate` (`:193`) → `store.set_status("running")` (`:174`) → `store.get_resume_info` (`:153`) → `store.get_hitl` (`:203`) → **Postgres**
  - → `session_live.start` → `threading.Thread(_run_session, resume=True)` → (cadeia de `_run_session`, com `load_run_bundle(..., resume=True)`)
- `get_session` (405) → tenant → `store.get_session` → `db.read(fetch_session)` → **Postgres `sessions` + `artifacts`**
- `list_sessions` (416) → tenant → `store.list_sessions` (`pkg/store.py:454`) → **Postgres**
- `rename_session` (425) → tenant → `store.rename_session` (`:291`) → **Postgres `UPDATE … WHERE id AND tenant_id`**
- `patch_hitl` (444) → tenant → `store.set_hitl` (`:212`) → **Postgres** → `session_live.set_hitl` (`pkg/session_live.py:47`) → **memória lida pelo worker a cada gate**
- `delete_session` (469) → tenant → `store.delete_session` (`:304`) → **Postgres `DELETE sessions` (+ `artifacts`, `chat` por `session_id`)**
- `mint_stream_ticket` (477) → tenant → `store.get_session` → **Postgres** → `stream_ticket.emitir` (`pkg/stream_ticket.py:50`) → **JWT HS256 (sem I/O)**
- `stream_session` (582)
  - → `stream_ticket.validar` (`pkg/stream_ticket.py:64`) → `jwt.decode` → `_redis().set(NX)` (`:42`, `:82`) → **Redis**
  - → `StreamingResponse(gen())` → `gen` (601) → `broker.subscribe` (`pkg/events.py:17`) → `db.db_call(store.get_session_sem_escopo)` (`pkg/store.py:438`) → **Postgres** → `_catchup` → `session_live.snapshot` (`pkg/session_live.py:81`) → `_ao_vivo` → `queue.get(timeout=1)` / watchdog `db_call(get_session_sem_escopo)` → **SSE** → `broker.unsubscribe` (`:23`)
- `chat` (633) — rota `def`, threadpool
  - → tenant (async, resolvido no loop) → `db.db_call(store.get_session)` → **Postgres** → `db.db_call(store.get_chat)` (`pkg/store.py:515`) → `CrewRunner()` → `CrewRunner.answer` (`pkg/engine/runner.py:851`) → `provider.complete` (`:860`) → **LLM** → `db.db_call(store.add_chat)` ×2 (`:503`) → **Postgres `INSERT crew.chat`**
- `session_chat_history` (668) → tenant → `store.get_chat` → **Postgres**

---

### `pkg/routes/squads.py`

Catálogo de times do **corpus** (manifestos `crew_*` ou arquivos, conforme `CREW_CORPUS_SOURCE`) para a lab UI e o seletor. Rotas públicas, payload fechado (sem `model`/`persona`).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `list_squads` | 18 | Lista manifestos | banco ou arquivo | HTTP `GET /squad/squads` |
| `get_squad` | 24 | Manifesto + fases da receita | banco ou arquivo; 404 em `CorpusNotFound` | HTTP `GET /squad/squads/{slug}` |

Cadeias:
- `list_squads` → `corpus_source.list_squads` (`pkg/corpus_source.py:69`) → `store_corpus.list_squads` (`pkg/store_corpus.py:298`) → **Postgres** | `corpus_files.list_squads` (`pkg/corpus_files.py:357`) → **arquivos**
- `get_squad` → `corpus_source.load_squad` (`:63`) → … → `corpus_source.load_recipe` (`:51`) → `store_corpus.load_recipe` (`pkg/store_corpus.py:147`) | `corpus_files.load_recipe` (`pkg/corpus_files.py:168`) → **Postgres / arquivos**

---

### `pkg/routes/catalog.py`

Leitura do catálogo "rico" (`crew.experts`, `crew.squads`, satélites) que substituiu os mocks do front, mais as abas Perfis e Squads da biblioteca. Público, exceto a capability (que exige `x-user-sub` lido manualmente via `Header`). Banco fora → 503 via `_guard`, exceto `library-squads`, que só lê disco.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `list_experts` | 32 | Todos os experts com skills | Postgres `crew.experts`, `crew.expert_skills` | HTTP `GET /squad/catalog/experts` |
| `list_profiles` | 49 | Agentes do corpus + vitrine | corpus (banco/arquivo) + `crew.experts` (modo `db`) | HTTP `GET /squad/catalog/profiles` |
| `get_expert` | 55 | Um expert | Postgres; 404 | HTTP `GET …/experts/{expert_id}` |
| `list_squads` | 66 | Squads por status `live/preview/all` | Postgres `crew.squads`, `squad_members` | HTTP `GET /squad/catalog/squads` |
| `get_squad` | 72 | Um squad | Postgres; 404 | HTTP `GET …/squads/{squad_id}` |
| `list_library_squads` | 98 | Manifestos de `crew_data/squads/` + leads sintéticos | **arquivos** (sem `_guard`) | HTTP `GET …/library-squads` |
| `get_suggestion` | 108 | Sugestão ativa ou 204 | Postgres `crew.squad_suggestions` | HTTP `GET …/suggestion` |
| `get_triage_script` | 117 | Templates de narração | Postgres `crew.triage_script_lines` | HTTP `GET …/triage-script` |
| `squad_editing_capability` | 123 | `{granted}` por `x-user-sub` | Postgres `crew.squad_edit_grants` | HTTP `GET /squad/capabilities/squad-editing` |

Cadeias:
- `list_experts` → `_guard` → `store_catalog.list_experts` (`pkg/store_catalog.py:86`) → `db.read` → **Postgres**
- `list_profiles` → `_guard` → `catalog_profiles.list_profiles` (`pkg/catalog_profiles.py:166`) → `corpus_source.list_agent_profiles` (`pkg/corpus_source.py:93`) → `store_corpus.list_agent_profiles` (`pkg/store_corpus.py:243`) | `corpus_files.list_agent_profiles` (`pkg/corpus_files.py:219`) → [modo `db`] `store_catalog.list_experts` → **Postgres / arquivos**
- `get_expert` → `_guard` → `store_catalog.get_expert` (`pkg/store_catalog.py:106`) → **Postgres**
- `list_squads` → `_guard` → `store_catalog.list_squads(status)` (`:149`) → **Postgres**
- `get_squad` → `_guard` → `store_catalog.get_squad` (`:168`) → **Postgres**
- `list_library_squads` → `catalog_squads.list_library_squads` (`pkg/catalog_squads.py:205`) → `asyncio.to_thread(_montar_do_disco)` (`:170`) → `corpus_files.list_squads`, `list_agent_profiles`, `load_squad` (N vezes) → **arquivos**
- `get_suggestion` → `_guard` → `store_catalog.get_active_suggestion` (`:188`) → **Postgres**
- `get_triage_script` → `_guard` → `store_catalog.get_triage_script` (`:206`) → **Postgres**
- `squad_editing_capability` → `_guard` → `store_catalog.get_edit_grant` (`:240`) → `s.get(SquadEditGrantORM, user_sub)` → **Postgres**

---

### `pkg/routes/triage.py`

Triagem v1: a LLM ranqueia times do catálogo `crew.squads` (status `live`, com `engineSlug`). A LLM escolhe ids; nome e `engineSlug` são relidos do banco; ids alucinados são descartados; sem nada válido → 502. Medida no ledger com `OP_TRIAGE`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `SuggestRequest._challenge_nao_vazio` | 51 | 422 para desafio vazio | — | pydantic |
| `_system_prompt` | 95 | Prompt de sistema fixo | — | `_sugere` |
| `_user_prompt` | 110 | Desafio + linhas `id \| nome \| missão \| keywords` | — | `_sugere` |
| `suggest_squads` | 138 | Orquestra a triagem | Postgres, LLM (threadpool), HTTP de usage | HTTP `POST /squad/triage/suggest` |
| `_sugere` (closure) | 186 | `medindo(...)` + `provider.structured` | **LLM**, evento de usage | `run_in_threadpool` |
| `_validar` | 230 | Filtra/deduplica/corta escolhas contra o catálogo | log de ids descartados | `suggest_squads` |

Cadeia:
- `suggest_squads` → `Depends(get_resolved_tenant_id)` + `Depends(get_current_user_id)` → `_guard(store_catalog.list_squads("live"))` (`pkg/store_catalog.py:149`) → **Postgres** → filtra por `engineSlug` → `get_llm_provider` (`pkg/llm/provider.py:1364`) → `UsageIdentity(...)` (`pkg/llm/usage.py:141`) + `user_id_do_sub` (`:96`) → `run_in_threadpool(_sugere)` → `medindo` (`pkg/llm/provider.py:610`) → `LLMProvider.structured` (`:777`) → **LLM** → `_emit_usage` (`:218`) → `UsageSink.enqueue` (`pkg/llm/usage.py:364`) → `_post_com_retry` (`:447`) → **HTTP api-app** → `_validar` → `SuggestResponse(suggestions=…, model=modelo)` (227)

---

### `pkg/routes/triage_v2.py`

Triagem v2 (réplica do legacy): a LLM devolve candidatos; o guardrail `triage_choice.resolve` decide — 1 candidato → `selected`; 0 ou 2+ → `options`. Catálogo vem do cruzamento `crew.squads` × manifestos do corpus. Medida com `OP_TRIAGE_V2`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `SuggestRequestV2._challenge_nao_vazio` | 51 | 422 para desafio vazio; `extra="forbid"` | — | pydantic |
| `suggest_squads_v2` | 58 | Orquestra a triagem v2 | Postgres, corpus, LLM, HTTP usage | HTTP `POST /squad/triage/suggest/v2` |
| `_sugere` (closure) | 106 | `medindo` + `provider.structured("", prompt, TriageMatchesModel)` | **LLM** | `run_in_threadpool` |

Cadeia:
- `suggest_squads_v2` → tenant + sub → `_guard(triage_catalog.build_catalog())` (`pkg/triage_catalog.py:36`) → `store_catalog.list_squads("live")` → **Postgres** + `corpus_source.list_squads` → **Postgres/arquivos** → `triage_choice.build_triage_prompt` (`pkg/triage_choice.py:24`) → `run_in_threadpool(_sugere)` → `medindo` → `provider.structured` → **LLM** (+ usage **HTTP**) → `triage_choice.validar` (`:68`) → `triage_choice.resolve` (`:95`)

---

### `pkg/routes/studio.py`

Primeira rota de escrita de corpus: grava o squad autorado no Estúdio no schema `ai_crew` (versão, papéis, fases, membros) com dono carimbado pelo servidor (`tenant_id`, `created_by`, `origin="panel"`). Segunda rota: sugestão de elenco pela LLM sobre o acervo inteiro de experts do `ai_crew`, medida com `OP_STUDIO_EXPERTS`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `SquadDoPainel._nome_nao_vazio` | 117 | 422 sem nome | — | pydantic |
| `_para_documentos` | 142 | Corpo → `SquadDoc` + `ManifestMemberDoc[]` | — | `gravar_squad` |
| `gravar_squad` | 192 | Upsert versionado do squad | Postgres (transação) | HTTP `PUT /squad/studio/squads/{slug}` |
| `_escreve` (closure) | 212 | `writer.gravar_squad` em `run_sync` | Postgres `ai_crew.*` | `db.write` |
| `_ler_alvo` | 312 | Squad + papéis + acervo de experts, uma conexão | Postgres `ai_crew.squad_version`, `squad_role`, experts | `sugerir_experts` |
| `sugerir_experts` | 360 | Sugestão de elenco | Postgres, LLM, HTTP usage | HTTP `POST /squad/studio/squads/{slug}/suggest-experts` |
| `_sugere` (closure) | 400 | `medindo` + `provider.structured(SYSTEM, prompt, EscolhasModel)` | **LLM** | `run_in_threadpool` |

Cadeias:
- `gravar_squad` → tenant + sub → `_para_documentos` → `_guard(db.write(s.run_sync(_escreve)))` → `writer.gravar_squad` (`pkg/ai_crew/writer.py:729`) → (internos `_identidade_do_dono` `:591`, `_estado_da_identidade` `:605`, `_ref` `:646`, `_filhas_do_squad` `:667`) → **Postgres `ai_crew.squad*` (INSERT/UPDATE)**; `SlugEmUso` → 409, `ReferenciaDesconhecida` → 422
- `sugerir_experts` → tenant + sub → `_guard(db.read(s.run_sync(_ler_alvo)))` → `scoping.resolver` (`pkg/ai_crew/scoping.py:70`) → `scoping.versao_efetiva` (`:179`) → `SELECT … squad_version`, `squad_role` → `scoping.experts_do_acervo` (`:131`) → **Postgres** → `studio_compose.prompt_do_usuario` (`pkg/studio_compose.py:93`) → `run_in_threadpool(_sugere)` → `medindo` → `provider.structured` → **LLM** (+ usage **HTTP**) → `studio_compose.validar` (`:158`)

---

### `pkg/routes/studio_dossiers.py`

CRUD do acervo de dossiês do Estúdio em `ai_crew.dossier`/`dossier_slice` (compartilhado, `tenant_id` NULL). Leitura é de todo usuário identificado; escrita exige `mjv-admin` (`tenant.require_mjv_admin`). `filename` é parâmetro ligado de SQL, nunca caminho de disco. O módulo declara que o que grava **não alimenta sessão** (motor lê `crew.crew_dossiers`).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_iso` | 101 | datetime → ISO | — | `listar_dossiers` |
| `listar_dossiers` | 113 | Acervo visível com metadados das slices (sem `body`) | Postgres | HTTP `GET /squad/studio/dossiers` |
| `_le` (closure) | 125 | `scoping.dossiers_visiveis` | Postgres | `db.read` |
| `ler_slice` | 166 | Corpo de um documento | Postgres | HTTP `GET …/{slug}/slices/{filename}` |
| `_le` (closure) | 183 | `_corpo_da_slice` | Postgres | `db.read` |
| `_corpo_da_slice` | 196 | Resolve dossiê (`scoping.resolver`) e lê `body` publicado | Postgres | `ler_slice` |
| `_DadosDoDossie._nome_nao_vazio` | 253 | 422 sem nome | — | pydantic |
| `DossieNovo._slug_utilizavel` | 274 | 422 para slug vazio/com barra/espaço | — | pydantic |
| `_bloqueio` | 305 | `JSONResponse` 409 com `bloqueadores[]` | — | `arquivar_dossier`, `arquivar_slice` |
| `criar_dossier` | 336 | Cria pasta (checa existência antes do upsert) | Postgres | HTTP `POST /squad/studio/dossiers` |
| `editar_dossier` | 370 | Nova versão; 404 se não resolve | Postgres | HTTP `PUT …/{slug}` |
| `arquivar_dossier` | 405 | Arquiva pasta + slices ou devolve bloqueadores | Postgres `UPDATE` | HTTP `DELETE …/{slug}` |
| `restaurar_dossier` | 435 | Desarquiva pasta e slices que saíram junto | Postgres `UPDATE` | HTTP `POST …/{slug}/restore` |
| `SliceEditada._corpo_nao_vazio` | 478 | 422 com `body` vazio | — | pydantic |
| `gravar_slice` | 493 | Cria (201) ou atualiza (200) documento | Postgres | HTTP `PUT …/slices/{filename}` |
| `arquivar_slice` | 544 | Arquiva documento ou 409 | Postgres | HTTP `DELETE …/slices/{filename}` |
| `mover_slice` | 577 | Troca `dossier_id` da slice | Postgres `UPDATE` | HTTP `POST …/slices/{filename}/move` |
| `_JaExiste` / `_NaoExiste` | 619 / 623 | Recusas locais | — | closures `_escreve` |
| `_grava` | 627 | `db.write(run_sync)` + tradução de exceções em 404/409 | Postgres (transação) | todas as escritas |
| `_resposta` | 661 | `ResultadoGravacao` → `RespostaDaGravacao` | — | `criar_dossier`, `editar_dossier` |

Cadeias (todas sob `_guard` → 503 em falha de conexão):
- `listar_dossiers` → tenant → `db.read(run_sync(_le))` → `scoping.dossiers_visiveis` (`pkg/ai_crew/scoping.py:304`) → **Postgres**
- `ler_slice` → tenant → `_corpo_da_slice` → `scoping.resolver` (`:70`) → `SELECT v.body … dossier_slice_version` → **Postgres**
- `criar_dossier` → tenant + `require_mjv_admin` → `_grava(_escreve)` → `scoping.resolver` → `writer.gravar_dossier` (`pkg/ai_crew/writer.py:891`) → **Postgres**
- `editar_dossier` → idem → `scoping.resolver` (404 se `None`) → `writer.gravar_dossier` → **Postgres**
- `arquivar_dossier` → `require_mjv_admin` (+ tenant não usado) → `_grava` → `writer.arquivar_dossier` (`:1170`) → `_dossier_do_acervo` (`:858`), `_recusa_origem` (`:1158`), `_bloqueadores_do_dossie` (`:1091`) → **Postgres `UPDATE dossier`, `dossier_slice`**
- `restaurar_dossier` → `_grava` → `writer.restaurar_dossier` (`:1259`) → **Postgres**
- `gravar_slice` → `_grava` → `scoping.resolver` → `writer.gravar_slice` (`:1005`) → **Postgres**
- `arquivar_slice` → `_grava` → `scoping.resolver` → `writer.arquivar_slice` (`:1219`) → `_bloqueadores_da_slice` (`:1132`) → **Postgres**
- `mover_slice` → `_grava` → `scoping.resolver` ×2 → `writer.slice_do_dossie` (`:949`) → `writer.mover_slice` (`:1297`) → **Postgres**

---

### `pkg/v2/routes/sessions.py`

Rotas da v2 (motor portado do `aira-demo-febraban`, em `pkg/v2/engine/`): criação, retomada (`rerun`), cancelamento cooperativo, ticket e stream. Reaproveita `store`, `events.broker`, `session_live`, `stream_ticket` e `_session_gate` da v1 e grava nas mesmas tabelas. O motor carrega squad/receita **de arquivo** (`pkg/v2/engine/loader.py`), roda autônomo (`gate_pause=None`) e publica usage com `tenant_id`/`user_id`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_modelos_efetivos` | 119 | Par de modelos do operador (`v2.config`) | — | `create_session_v2` |
| `_trilhos_da_receita` | 131 | `{phase_id: artifact}` da receita | **arquivo** (squad + receita) | `rerun_session_v2` |
| `_para_v2` | 142 | Artefato v1 do banco → `PhaseArtifactV2` | — | `rerun_session_v2` |
| `_para_v1` | 167 | Artefato v2 → `PhaseArtifact` v1 (descarta `artifact`, `contributions`) | — | `on_phase` |
| `_montar_plano` | 186 | Roteiro derivado da receita (+ `__deliverable__`) | **arquivo** | `_run_session_v2` |
| `_publicar_progresso` | 219 | Atualiza e publica `progress` | `session_live`, broker | `_run_session_v2`, `_avancar_progresso` |
| `_avancar_progresso` | 229 | Fecha fase, abre a próxima `pending` | `session_live`, broker | `on_phase` |
| `_run_session_v2` | 245 | Worker v2 | arquivos, LLM, Postgres via `db_call`, broker, memória | `threading.Thread` em `create_session_v2:440` e `rerun_session_v2:522` |
| `on_phase` (closure) | 296 | Persiste, publica, avança progresso | `db_call(store.add_artifact)`, broker | `v2 CrewRunner.run` |
| `create_session_v2` | 385 | Cria e dispara | Postgres, arquivo, thread | HTTP `POST /squad/v2/sessions` |
| `rerun_session_v2` | 459 | Retoma `interrupted`/`error` com fases já feitas | Postgres, arquivo, thread | HTTP `POST /squad/v2/sessions/{sid}/rerun` |
| `cancel_session_v2` | 544 | Marca cancelamento | memória (`cancel._requested`) | HTTP `POST …/cancel` |
| `mint_stream_ticket_v2` | 571 | Ticket do SSE | Postgres + JWT | HTTP `POST …/stream/ticket` |
| `_sse` | 590 | Frame SSE | — | gerador |
| `_ended_payload` | 594 | Corpo do `ended` | — | `gen`, `_ao_vivo` |
| `_catchup` | 616 | Reemite plano/progresso/fases | `session_live.snapshot` | `gen` |
| `_TIPOS_AO_VIVO` | 642 | Inclui `token` (sem produtor hoje) | — | `_frame_ao_vivo` |
| `_frame_ao_vivo` | 645 | Filtra/deduplica | — | `_ao_vivo` |
| `_ao_vivo` | 659 | Laço + watchdog com `STATUS_TERMINAIS` (`done`, `error`, `interrupted`) | Postgres a cada 1 s ocioso | `gen` |
| `stream_session_v2` | 685 | Valida ticket e abre SSE | Redis, Postgres, broker | HTTP `GET …/stream` |
| `gen` (closure) | 705 | Gerador SSE síncrono | idem | Starlette (threadpool) |

Cadeias:
- `create_session_v2` (385) → tenant + sub → `v2.engine.loader.load_squad` (`pkg/v2/engine/loader.py:345`, `_squad_path` `:329`) → **arquivo `SQUADS_DIR/{slug}.yaml` ou `{slug}/manifest.yaml`** (síncrono, no event loop) → [client_key] `store.find_alive_by_client_key` → **Postgres** → `_session_gate.try_acquire` → `store.create_session` → **Postgres** → `session_live.start` → `Thread(_run_session_v2, kwargs={"user_id": user_id_do_sub(sub)})`
- `_run_session_v2` (245) — thread
  - → `v2.engine.runner.CrewRunner(tenant_id, user_id)` (`pkg/v2/engine/runner.py:839`)
  - → `_montar_plano` → `loader.load_squad` + `loader.load_recipe` (`pkg/v2/engine/loader.py:259`) → **arquivos** → `session_live.set_plan` → `broker.publish(plan)` → `_publicar_progresso(running)`
  - → `CrewRunner.run` (`pkg/v2/engine/runner.py:1164`) → `loader.load_squad`/`load_recipe` (`:1202-1203`) → **arquivos** → `_abre_a_sessao` (`:918`) → `audit.record` (`pkg/v2/engine/audit.py:78`, **arquivo JSONL** se `CREW_AUDIT_LOG` ligado) → laço de fases → `_raise_if_cancelled` (`:2007`) → `cancel.is_requested` (`pkg/v2/engine/cancel.py:32`) → `_executa_fase` (`:1104`) → `_spawn` (`:2405`, `ThreadPoolExecutor` `:2443`, `medindo` `:2433`) → `provider.complete`/`complete_tools` (`:2038`, `:2046`, `:2473`) → **LLM** + usage **HTTP**; `timing.record` (`pkg/v2/engine/timing.py:55`, **arquivo** `open(..., "a")` `:75`) → `_monta_o_entregavel` (`:1005`) → `v2.engine.deliverable.build_deliverable` (`pkg/v2/engine/deliverable.py:3728`) → `v2.engine.verification.verify_deliverable` (`pkg/v2/engine/verification.py:961`) → **LLM**
  - callbacks: `on_phase` → `_para_v1` → `db.db_call(store.add_artifact)` → **Postgres** → `broker.publish(phase)` → `_avancar_progresso`
  - sucesso: `db_call(store.set_readout)`, `db_call(store.set_deliverable)`, `db_call(store.set_status("done"))`, `broker.publish(ended)`
  - `cancel.SessionCancelled` → `set_status("interrupted", …)` + `ended{status:interrupted}`
  - `ProviderUnavailable` (`pkg/llm/provider.py:538`) → `set_status("error", motivo + "Detalhe técnico: {exc}")` + `ended`
  - `Exception` → `set_status("error", str(exc))` + `ended`
  - `finally`: `cancel.clear` (`:37`) → `_session_gate.release` → `session_live.end`
- `rerun_session_v2` (459) → tenant + sub → `store.get_session` → 409 se não `interrupted`/`error` → `store.get_resume_info` → `_trilhos_da_receita` → **arquivos** → `_para_v2` → `try_acquire` → `store.set_status("running")` → `cancel.clear` → `session_live.start` → `Thread(_run_session_v2, done_artifacts=feitas)`
- `cancel_session_v2` (544) → tenant → `store.get_session` → **Postgres** → 409 se não `running` → `cancel.request` (`pkg/v2/engine/cancel.py:26`) → **memória**
- `mint_stream_ticket_v2` (571) → tenant → `store.get_session` → `stream_ticket.emitir`
- `stream_session_v2` (685) → `stream_ticket.validar` → **Redis** → `gen` → `broker.subscribe` → `db_call(store.get_session_sem_escopo)` → `_catchup` → `_ao_vivo` → **SSE**

---

### `pkg/v2/routes/knowledge.py`

Leitura de uma slice de dossiê **do disco** (`crew_data/library/knowledge/dossiers/{slug}/{arquivo}`) para o chip de procedência do entregável. Rota `def` (threadpool), sem nenhuma dependency de auth. A proteção contra travessia é a allowlist de forma em `read_slice_for_reader`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `get_knowledge_slice` | 37 | `{ref,dossie,arquivo,titulo,markdown}` ou 404 | **arquivo** | HTTP `GET /squad/v2/knowledge/{dossier_slug}/{arquivo}` |

Cadeia: `get_knowledge_slice` → `v2.engine.dossier.read_slice_for_reader` (`pkg/v2/engine/dossier.py:236`; recusa `/`, `\`, prefixo `.`) → `_dossiers_dir` (`:132`) → `os.path.isfile` → `_read` (`:179`) → **arquivo** → `slice_title` (`:223`)

---

### `pkg/v3/routes/_crud.py` (+ `squads.py`, `agents.py`, `methods.py`, `dossiers.py`)

Fábrica que gera as seis rotas (listar, ler, criar, atualizar, arquivar, restaurar) para cada entidade do acervo compartilhado `ai_crew` (`tenant_id IS NULL`). Os quatro módulos de entidade têm uma linha cada: `montar_router("squad"|"expert"|"method"|"dossier", rótulo, Corpo, Resumo, Ficha)`. Leitura exige só `x-user-sub`; escrita exige `mjv-admin` via `v3.auth.exigir_mjv_admin`. Nenhuma rota declara tenant.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_ler` | 31 | `_guard(db.read(run_sync(fn)))` | Postgres | `listar`, `_ficha` |
| `_escrever` | 35 | `_guard(db.write(run_sync(fn)))` | Postgres (transação) | `_gravar`, `arquivar`, `restaurar` |
| `_traduzir` | 39 | `ErroDaV3` → 404/409/422 (`EmUso` → 409 com `referenciado_por`); tipo desconhecido → relança (500) | — | `_gravar`, `arquivar`, `restaurar` |
| `montar_router` | 57 | Constrói `APIRouter(prefix=/{rotulo})` com as 6 rotas | — | `pkg/v3/routes/{squads,agents,methods,dossiers}.py:6` |
| `normalizar` (closure) | 68 | Projeta a ficha vigente no modelo de corpo (para detectar "inalterado") | — | `escrita.gravar` |
| `_ficha` (closure) | 71 | Lê ficha; 404 se `None` | Postgres | `ler`, `restaurar` |
| `_gravar` (closure) | 77 | `escrita.gravar(..., criar=…)` | Postgres | `criar`, `atualizar` |
| `listar` | 91 | Resumos ativos | Postgres | HTTP `GET /squad/v3/{rotulo}` |
| `ler` | 95 | Ficha | Postgres | HTTP `GET /squad/v3/{rotulo}/{slug}` |
| `criar` | 99 | 201 + `RespostaDaGravacao` | Postgres | HTTP `POST /squad/v3/{rotulo}` |
| `atualizar` | 103 | 422 se `corpo.slug != slug`; senão grava | Postgres | HTTP `PUT /squad/v3/{rotulo}/{slug}` |
| `arquivar` | 113 | 204 ou erro traduzido | Postgres `UPDATE` | HTTP `DELETE /squad/v3/{rotulo}/{slug}` |
| `restaurar` | 122 | Desarquiva e devolve a ficha | Postgres `UPDATE` + `SELECT` | HTTP `POST /squad/v3/{rotulo}/{slug}/restore` |

Cadeias:
- `listar` → `get_current_user_id` → `_ler` → `leitura.listar` (`pkg/ai_crew/leitura.py:83`) → **Postgres `ai_crew.<tabela>` + versão vigente**
- `ler` → `_ficha` → `leitura.ficha` (`:175`) → [expert] `_arestas_do_agente` (`:222`) / [method] `visual_artifact` / [dossier] `fatias_do_dossie` (`:263`) → **Postgres**
- `criar`/`atualizar` → `exigir_mjv_admin` (`pkg/v3/auth.py:14`) → `_gravar` → `_escrever` → `escrita.gravar` (`pkg/ai_crew/escrita.py:137`) → `leitura.identidade(travar=True)` (`pkg/ai_crew/leitura.py:100`, `SELECT … FOR UPDATE`) → `_resolver_referencias` (`pkg/ai_crew/escrita.py:311`) → `_criar_identidade` (`:208`) | `leitura.ficha` + `normalizar` → `_gravar_versao` (`:256`) ou `_reescrever_rascunho` (`:246`) → `_gravar_arestas` (`:399`) → [dossier] `_gravar_fatias` (`:501`) → **Postgres**
- `arquivar` → `exigir_mjv_admin` → `escrita.arquivar` (`:531`) → `uso.quem_usa` (`pkg/ai_crew/uso.py:73`) → `UPDATE … archived_at` → **Postgres**
- `restaurar` → `exigir_mjv_admin` → `escrita.restaurar` (`:544`, `UPDATE … RETURNING id`) → `_ficha` → **Postgres**

### `pkg/v3/routes/participants.py`

Lista agentes (`ai_crew`) e personas numa só resposta para o Estúdio, recortada pelo escopo de quem chama (`mjv-admin` sem cliente vê todos os tenants).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `listar_participantes` | 35 | `{items}` filtrável por `kind` | Postgres; log com contagens | HTTP `GET /squad/v3/participants` |

Cadeia: `listar_participantes` → `get_escopo_de_leitura` (`pkg/tenant.py:285`) → [não-admin] `_resolve_tenant_id` → `user_directory` → **Postgres `public.*`** → `_guard(db.read(run_sync(participantes.listar)))` (`pkg/ai_crew/participantes.py:53`) → `SELECT … v_participants` ou `UNION ALL` de agentes e personas do tenant → **Postgres** → `ordenar` (`:132`)

### `pkg/v3/__init__.py` e `pkg/v3/auth.py`

`__init__.py` (1-38) é só docstring: declara a v3 como "caminho ÚNICO de escrita do acervo compartilhado pela API (D-1)", registra que o gate é `mjv-admin` em `x-app-roles` sem barreira contra forja no ALB, e que o que a v3 grava não roda sessão. `auth.py` documentado na seção de convenções.

---

### Diagramas

#### Visão geral: Rotas → Módulos → I/O

```mermaid
flowchart LR
  subgraph R["Rotas HTTP"]
    R1["routes/sessions.py v1"]
    R2["v2/routes/sessions.py"]
    R3["routes/catalog.py e squads.py"]
    R4["routes/triage.py e triage_v2.py"]
    R5["routes/studio.py"]
    R6["routes/studio_dossiers.py"]
    R7["v3/routes CRUD e participants"]
    R8["v2/routes/knowledge.py"]
  end
  subgraph A["Borda de auth"]
    T["tenant.py"]
    V3A["v3/auth.py"]
    G["routes/_guard.py"]
  end
  subgraph M["Modulos"]
    ST["store.py"]
    CS["corpus_source.py"]
    SC["store_catalog.py"]
    EL["engine/loader.py"]
    ER["engine/runner.py"]
    V2L["v2/engine/loader.py"]
    V2R["v2/engine/runner.py"]
    AC["ai_crew writer, scoping, escrita, leitura"]
    TK["stream_ticket.py"]
    BR["events.broker"]
    SL["session_live.py"]
    PR["llm/provider.py"]
    US["llm/usage.py"]
  end
  subgraph IO["I/O"]
    PG[("Postgres crew e ai_crew")]
    PUB[("Postgres public")]
    FS[("Arquivos crew_data")]
    RD[("Redis")]
    LLM(["Provedor LLM"])
    API(["api-app ledger HTTP"])
    TH(["Threads daemon"])
  end
  R1 --> T
  R2 --> T
  R4 --> T
  R5 --> T
  R6 --> T
  R7 --> V3A
  R7 --> T
  T --> PUB
  R1 --> ST
  R1 --> CS
  R1 --> TK
  R1 --> TH
  TH --> ER
  ER --> EL
  EL --> PG
  EL --> FS
  ER --> PR
  R2 --> ST
  R2 --> V2L
  R2 --> TK
  R2 --> TH
  TH --> V2R
  V2R --> V2L
  V2L --> FS
  V2R --> PR
  ER --> BR
  V2R --> BR
  R1 --> BR
  R2 --> BR
  R1 --> SL
  R2 --> SL
  R3 --> G
  R3 --> SC
  R3 --> CS
  R4 --> G
  R4 --> SC
  R4 --> PR
  R5 --> AC
  R5 --> PR
  R6 --> AC
  R7 --> AC
  R8 --> FS
  G --> PG
  SC --> PG
  CS --> PG
  CS --> FS
  ST --> PG
  AC --> PG
  TK --> RD
  PR --> LLM
  PR --> US
  US --> API
```

#### Sessão v1: criação, execução em thread e SSE

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RS as routes_sessions
  participant TN as tenant
  participant CS as corpus_source
  participant ST as store
  participant TH as worker_thread
  participant LD as engine_loader
  participant RN as CrewRunner_v1
  participant LLM as Provedor_LLM
  participant BR as broker
  participant TK as stream_ticket
  participant RD as Redis
  C->>RS: POST /squad/sessions
  RS->>TN: get_resolved_tenant_id
  TN-->>RS: tenant_id
  RS->>CS: load_squad slug
  CS-->>RS: Squad
  RS->>ST: find_alive_by_client_key
  RS->>RS: _session_gate.try_acquire
  RS->>ST: create_session INSERT
  RS->>TH: Thread _run_session start
  RS-->>C: 200 session_id running
  TH->>LD: load_run_bundle via db_call
  LD->>ST: leitura do corpus e retomada
  TH->>RN: run bundle e callbacks
  loop cada fase
    RN->>LLM: complete
    RN->>TH: on_phase
    TH->>ST: add_artifact via db_call
    TH->>BR: publish phase
  end
  RN-->>TH: SessionResult
  TH->>ST: set_readout set_deliverable set_status done
  TH->>BR: publish evento de fim
  TH->>TH: libera vaga e encerra o registro vivo
  C->>RS: POST /squad/sessions/:sid/stream/ticket
  RS->>ST: get_session com tenant
  RS->>TK: emitir
  RS-->>C: ticket
  C->>RS: GET /squad/sessions/:sid/stream?ticket
  RS->>TK: validar
  TK->>RD: SET NX jti
  RS->>BR: subscribe
  RS->>ST: get_session_sem_escopo via db_call
  RS-->>C: SSE plan progress phase
  loop fila com timeout de 1s
    BR-->>RS: evento
    RS-->>C: frame SSE
  end
```

#### Sessão v1: aprovação de gate e chat

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RS as routes_sessions
  participant ST as store
  participant SL as session_live
  participant TH as worker_thread
  participant RN as CrewRunner_v1
  participant LLM as Provedor_LLM
  C->>RS: POST /squad/sessions/:sid/approve
  RS->>ST: get_session com tenant
  alt status diferente de awaiting
    RS-->>C: 409
  else aguardando
    RS->>RS: try_acquire da vaga
    RS->>ST: add_adjustment clear_gate set_status running
    RS->>ST: get_resume_info e get_hitl
    RS->>SL: start
    RS->>TH: Thread _run_session resume True
    RS-->>C: 200 running
  end
  C->>RS: POST /squad/sessions/:sid/chat
  Note over RS: rota sync no threadpool
  RS->>ST: get_session via db_call
  RS->>ST: get_chat via db_call
  RS->>RN: answer
  RN->>LLM: complete
  LLM-->>RN: texto
  RS->>ST: add_chat user e assistant
  RS-->>C: answer
```

#### Sessão v2: criação, runner, cancelamento e retomada

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant V2 as v2_routes_sessions
  participant LD as v2_loader
  participant ST as store
  participant TH as worker_thread
  participant RN as CrewRunner_v2
  participant CN as cancel
  participant LLM as Provedor_LLM
  participant US as usage_sink
  participant BR as broker
  C->>V2: POST /squad/v2/sessions
  V2->>LD: load_squad arquivo yaml
  V2->>ST: find_alive_by_client_key e create_session
  V2->>TH: Thread _run_session_v2 com tenant e user_id
  V2-->>C: 200 running
  TH->>LD: _montar_plano le squad e receita
  TH->>BR: publish plan e progress
  TH->>RN: run com should_cancel
  loop cada fase nao concluida
    RN->>CN: is_requested
    RN->>LLM: complete ou complete_tools
    RN->>US: enqueue evento de consumo
    RN->>TH: on_phase
    TH->>ST: add_artifact via db_call
    TH->>BR: publish phase e progress
  end
  C->>V2: POST /squad/v2/sessions/:sid/cancel
  V2->>ST: get_session com tenant
  V2->>CN: request sid
  V2-->>C: 200 cancelling
  RN-->>TH: SessionCancelled
  TH->>ST: set_status interrupted
  TH->>BR: publish fim interrupted
  TH->>CN: clear e release da vaga
  C->>V2: POST /squad/v2/sessions/:sid/rerun
  V2->>ST: get_session e get_resume_info
  V2->>LD: _trilhos_da_receita
  V2->>ST: set_status running
  V2->>TH: Thread _run_session_v2 com done_artifacts
  V2-->>C: 200 running e resumed_from_phases
```

#### Triagem v1

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant TR as routes_triage
  participant TN as tenant
  participant SC as store_catalog
  participant TP as threadpool
  participant PR as provider
  participant US as usage_sink
  C->>TR: POST /squad/triage/suggest
  TR->>TN: tenant e sub
  TR->>SC: list_squads live via _guard
  SC-->>TR: squads
  alt nenhum time com engineSlug
    TR-->>C: 502
  else ha candidatos
    TR->>TP: run_in_threadpool _sugere
    TP->>PR: medindo e structured
    PR->>US: enqueue consumo OP_TRIAGE
    PR-->>TP: _LlmChoices
    TP-->>TR: escolhas
    TR->>TR: _validar contra o indice do catalogo
    TR-->>C: 200 suggestions ou 502
  end
```

#### Triagem v2

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant T2 as routes_triage_v2
  participant TC as triage_catalog
  participant SC as store_catalog
  participant CS as corpus_source
  participant PR as provider
  participant CH as triage_choice
  C->>T2: POST /squad/triage/suggest/v2
  T2->>TC: build_catalog via _guard
  TC->>SC: list_squads live
  TC->>CS: list_squads do corpus
  TC-->>T2: TriageTeam lista
  T2->>CH: build_triage_prompt
  T2->>PR: structured no threadpool com medindo
  PR-->>T2: TriageMatchesModel
  T2->>CH: validar
  T2->>CH: resolve
  CH-->>T2: selected ou prompt e options
  T2-->>C: 200
```

#### Estúdio: gravação de squad e sugestão de elenco

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant SR as routes_studio
  participant DB as db_write_read
  participant WR as ai_crew_writer
  participant SP as ai_crew_scoping
  participant SCMP as studio_compose
  participant PR as provider
  C->>SR: PUT /squad/studio/squads/:slug
  SR->>SR: _para_documentos
  SR->>DB: write run_sync _escreve
  DB->>WR: gravar_squad com tenant e created_by
  alt SlugEmUso
    SR-->>C: 409
  else ReferenciaDesconhecida
    SR-->>C: 422
  else sucesso
    SR-->>C: 200 slug version status acao
  end
  C->>SR: POST /squad/studio/squads/:slug/suggest-experts
  SR->>DB: read run_sync _ler_alvo
  DB->>SP: resolver e versao_efetiva e experts_do_acervo
  SR->>SCMP: prompt_do_usuario
  SR->>PR: structured no threadpool com medindo
  PR-->>SR: EscolhasModel
  SR->>SCMP: validar
  SR-->>C: 200 suggestions e gaps ou 502
```

#### Estúdio: acervo de dossiês

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant SD as routes_studio_dossiers
  participant TN as tenant
  participant GR as _grava
  participant SP as ai_crew_scoping
  participant WR as ai_crew_writer
  C->>SD: GET /squad/studio/dossiers
  SD->>TN: get_resolved_tenant_id
  SD->>SP: dossiers_visiveis
  SD-->>C: 200 dossiers sem body
  C->>SD: POST /squad/studio/dossiers
  SD->>TN: tenant e require_mjv_admin
  SD->>GR: _escreve
  GR->>SP: resolver slug
  alt ja existe
    GR-->>C: 409
  else livre
    GR->>WR: gravar_dossier
    SD-->>C: 201
  end
  C->>SD: DELETE /squad/studio/dossiers/:slug
  SD->>GR: arquivar_dossier
  GR->>WR: bloqueadores e UPDATE archived_at
  alt ha bloqueadores
    SD-->>C: 409 com bloqueadores
  else arquivado
    SD-->>C: 204
  end
```

#### Catálogo e biblioteca

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant CT as routes_catalog
  participant GD as _guard
  participant SC as store_catalog
  participant CP as catalog_profiles
  participant CQ as catalog_squads
  participant FS as crew_data
  C->>CT: GET /squad/catalog/squads
  CT->>GD: guard
  GD->>SC: list_squads status
  SC-->>CT: lista
  CT-->>C: 200 ou 503
  C->>CT: GET /squad/catalog/profiles
  CT->>GD: guard
  GD->>CP: list_profiles
  CP->>SC: list_experts no modo db
  CT-->>C: 200
  C->>CT: GET /squad/catalog/library-squads
  CT->>CQ: list_library_squads
  CQ->>FS: to_thread _montar_do_disco
  CT-->>C: 200 squads e orchestrators
```

#### v3: CRUD do acervo compartilhado e participantes

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant CR as v3_crud
  participant AU as v3_auth
  participant ES as ai_crew_escrita
  participant LE as ai_crew_leitura
  participant PT as v3_participants
  participant TN as tenant
  participant PA as ai_crew_participantes
  C->>CR: GET /squad/v3/agents
  CR->>LE: listar expert
  CR-->>C: 200 resumos
  C->>CR: PUT /squad/v3/agents/:slug
  CR->>AU: exigir_mjv_admin
  alt sem mjv-admin
    AU-->>C: 403
  else admin
    CR->>ES: gravar criar False
    ES->>LE: identidade FOR UPDATE e ficha
    alt ErroDaV3
      CR-->>C: 404 409 ou 422
    else gravado
      CR-->>C: 200 slug version status acao
    end
  end
  C->>PT: GET /squad/v3/participants
  PT->>TN: get_escopo_de_leitura
  PT->>PA: listar escopo kind
  PT-->>C: 200 items
```

---

### Achados relevantes (camada de rotas)

1. **Vaga de concorrência e sessão "running" vazam quando a carga do bundle falha (v1).** Em `pkg/routes/sessions.py:_run_session`, `CrewRunner()` (123), `loader.load_run_bundle(...)` (137) e `run_trace.RunTrace(...)` (149) estão **fora** do `try` que começa na linha 199. O `finally` (241-254) que faz `_session_gate.release()` e `session_live.end(sid)` só cobre o bloco do `try`. O docstring de `load_run_bundle` diz que agente/dossiê ausente "LEVANTA `CorpusNotFound`" (`pkg/engine/loader.py:166-168`). Se isso acontecer, a thread morre: a vaga do semáforo não volta, o status fica `running` (nenhum `set_status`) e o SSE fica em keepalive, porque o watchdog só encerra em `done`/`error` (569). Só o `reconcile_interrupted` do próximo boot limpa.
2. **Mesmo defeito na v2.** Em `pkg/v2/routes/sessions.py:_run_session_v2`, `CrewRunner(...)` (284), `_montar_plano(...)` (287, lê squad e **receita** do disco) e as publicações iniciais (288-294) ficam antes do `try` (302). Como `create_session_v2` só valida o manifesto (405), um arquivo de receita ausente ou inválido levanta antes do `try`. Resultado: `cancel.clear`, `_session_gate.release()` e `session_live.end` (379-381) não rodam, e a sessão fica `running`.
3. **A tradução para 503 em `tenant._resolve_tenant_id` é código morto em produção.** O `except OperationalError → 503` está em `pkg/tenant.py:164-165`, e a máquina de decisão documentada nas linhas 34-46 promete "OperationalError em qualquer consulta → 503". Só que a implementação concreta `SQLAlchemyUserDirectory` captura `Exception` e devolve `False`/`None` (`pkg/user_directory.py:75-79`, `104-108`). Com `public.*` fora do ar: um `mjv-member` com cliente selecionado recebe **403** "não atribuído"; um MJV sem cliente cai em `x-tenant-id`. O docstring de `triage_v2.suggest_squads_v2` (78-81) também conta com esse 503.
4. **O stream da v1 não encerra sessões `interrupted`, mas o módulo da v2 diz que os streams são intercambiáveis.** `pkg/v2/routes/sessions.py:27-28` afirma que "o [stream] da v1 entrega uma sessão da v2 e vice-versa". Porém `pkg/routes/sessions.py` só trata `("done","error")` como terminal, tanto no catch-up (612) quanto no watchdog (569). Já a v2 usa `STATUS_TERMINAIS` com `interrupted` (`pkg/v2/routes/sessions.py:98`). Um cliente que abra pelo stream da v1 uma sessão da v2 cancelada fica em keepalive indefinido.
5. **Texto cru de exceção chega ao cliente.** É o oposto da política escrita em `triage.py:210-212` e `studio.py:414-416` ("erro de provider costuma carregar endpoint, deployment e modelo"):
   - v1 worker: `set_status("error", str(exc))` e SSE `{"error": str(exc)}` (`pkg/routes/sessions.py:238-239`), depois devolvido por `GET /sessions/{sid}` e pelo `ended`.
   - v2 worker: `"Detalhe técnico: {exc}"` em `ProviderUnavailable` (`pkg/v2/routes/sessions.py:364`) e `str(exc)` no genérico (372-373).
   - chat v1: `CrewRunner.answer` devolve `f"_(resposta indisponível: {exc})_"` (`pkg/engine/runner.py:862-864`), que a rota grava no chat (`pkg/routes/sessions.py:663`) e devolve ao cliente.
6. **`POST /squad/v2/sessions/{sid}/cancel` aceita sessões da v1 e responde `cancelling` sem efeito.** A rota só verifica `status == "running"` (`pkg/v2/routes/sessions.py:563`). Não há coluna que diga qual motor criou a sessão (`pkg/models.py` `SessionORM`), e `engine/` (v1) não lê `cancel`: o `grep` não encontra o termo em `pkg/engine/`. A marca fica em `cancel._requested` (`pkg/v2/engine/cancel.py:19`), porque o único `cancel.clear` está no worker v2. Pela mesma falta de marcador de motor, `rerun_session_v2` (459) aceita uma sessão `error` criada pela v1 e a retoma com o motor v2.
7. **Corridas check-then-act sem trava.** `approve_gate` lê `status == "awaiting"` (`pkg/routes/sessions.py:352-356`) e só depois grava `running` (377). `rerun_session_v2` lê `interrupted`/`error` (`pkg/v2/routes/sessions.py:483-489`) e grava `running` em 516. Dois POSTs concorrentes passam ambos pela checagem e sobem duas threads para o mesmo `sid`. O 409 que o docstring de `rerun` (480-482) apresenta como guarda contra clique duplo não é atômico.
8. **Slug de squad vira caminho de disco sem validação de forma.** O campo `squad` do corpo vai direto para `os.path.join(config.SQUADS_DIR, f"{slug}.yaml")`:
   - em `pkg/v2/engine/loader.py:329-343` (via `create_session_v2:405`);
   - em `pkg/corpus_files.py:297` (via `create_session`, modo `files`).
   Um valor com `../` abre qualquer `.yaml` acessível, e o `name` lido é persistido na sessão. É a proteção que `v2/routes/knowledge.py` tem (allowlist em `pkg/v2/engine/dossier.py:244-246`) e estas rotas não. Além disso, `create_session_v2` só captura `FileNotFoundError` (406): YAML sem `name`/`recipe` gera `KeyError` e um **500 opaco**. O mesmo vale para `_trilhos_da_receita` em `rerun` (498-500).
9. **I/O síncrono de arquivo dentro de rotas `async`.** `create_session_v2` chama `loader.load_squad` (`pkg/v2/routes/sessions.py:405`) e `rerun_session_v2` chama `_trilhos_da_receita` (498), que lê squad e receita. As duas leituras são síncronas e acontecem no event loop. É o padrão que `pkg/corpus_source.py:13-16` e `pkg/catalog_squads.py:173-177` evitam com `asyncio.to_thread`, porque o mesmo loop atende os SSE e o pool asyncpg.
10. **Rotas sem identidade nenhuma.** Não têm dependency de auth: `GET /squad/v2/knowledge/{dossier_slug}/{arquivo}` (`pkg/v2/routes/knowledge.py:37`, devolve o markdown inteiro do dossiê), todo `/squad/catalog/*` (exceto a capability) e `/squad/squads*`. Isso é documentado como decisão nos docstrings. Combinado com o CORS `allow_origins=["*"]` (`pkg/main.py:131-136`) e com o registro de que o ALB publica `/squad/*` sem gateway (`pkg/tenant.py:58-62`), esse conteúdo fica legível por qualquer origem.
11. **Dois portões de `mjv-admin` divergentes e dois caminhos de escrita no mesmo `ai_crew.dossier`.**
    - `pkg/tenant.py:219-223` adverte que "um SEGUNDO leitor do mesmo header em outro arquivo é a semente de dois critérios de 'é admin' que divergem". Mesmo assim, `pkg/v3/auth.py:19` relê `x-app-roles` por conta própria, com outra mensagem de 403 ("requer mjv-admin" × "acesso restrito à curadoria da MJV") e sem exigir `x-tenant-id`. As rotas de `studio_dossiers` exigem esse header.
    - `pkg/v3/__init__.py:8` diz que a v3 é o "caminho ÚNICO de escrita do acervo compartilhado". Mas `routes/studio_dossiers.py` continua montado (`pkg/main.py:158`) e grava as mesmas tabelas por outro escritor: `writer.gravar_dossier`/`arquivar_dossier`, contra `escrita.gravar`/`arquivar` da v3.
12. **Consumo de LLM da v1 fora do ledger.** `_run_session` (v1) e `chat` usam `engine/runner.py`, que não abre `medindo(usage_id=…)` (não há ocorrências em `pkg/engine/`). O docstring de `medindo` diz que `None` "é o comportamento de todo call site da v1" (`pkg/llm/provider.py:618-619`). Já as triagens, o estúdio e a v2 publicam. Logo, sessões e chat da v1 não aparecem no custo por tenant.
13. **Código morto ou desatualizado:**
    - `SuggestResponse(suggestions=…, model=modelo)` (`pkg/routes/triage.py:227`) passa um campo que o modelo não declara. Ele é descartado em silêncio pelo `extra="ignore"` padrão, como o próprio `pkg/routes/studio.py:292-294` reconhece.
    - O cabeçalho de `pkg/v2/routes/sessions.py:10-22` fala em quatro rotas e diz que "acrescentar uma quinta exige spec", mas o módulo já tem cinco (`rerun` em 459).
    - Em `arquivar_dossier` e `restaurar_dossier`, o parâmetro `_tenant_id` (`pkg/routes/studio_dossiers.py:408`, `438`) só serve para forçar o 401; o escritor resolve o dossiê por slug sem tenant (`pkg/ai_crew/writer.py:1186`, `1270`). As outras escritas da família usam `scoping.resolver(..., tenant_id)`.
14. **Os SSE ocupam threads do pool por toda a vida da sessão.** `stream_session` e `stream_session_v2` são `def` com gerador síncrono (`pkg/routes/sessions.py:597-601`, `pkg/v2/routes/sessions.py:696-705`). Cada `next()` bloqueia até 1 s em `q.get(timeout=1.0)` e, quando ocioso, faz um `db_call` de watchdog por segundo e por cliente conectado. O mesmo threadpool atende `chat` (rota `def` com LLM bloqueante, `pkg/routes/sessions.py:633`) e os `run_in_threadpool` das triagens e do estúdio. Muitos streams abertos competem com essas chamadas. Isso é inferido da estrutura; não foi medido.


## Parte 2 — Motor v2: execução (runner, loader, modelos, métodos)

> Escopo: `pkg/v2/config.py` e `pkg/v2/engine/{runner,loader,models,methods,structured,toolbox,timing,cancel,dossier}.py` no commit `e73c36ef` (branch `develop`). Convenção: `pkg/` = `apps/api-ai-squad/src`.
> "Chamado por" foi levantado com `grep` em `apps/api-ai-squad/src` e `apps/api-ai-squad/scripts`, ignorando `tests/`. Chamadas internas ao mesmo módulo aparecem como `Classe.metodo` ou `funcao`.
> A v2 é montada em `pkg/main.py:165` (`app.include_router(v2_sessions.router, prefix=f"{API_PREFIX}/v2")`). O ponto de entrada de execução é `pkg/v2/routes/sessions.py:_run_session_v2`, que roda numa `threading.Thread(daemon=True)`.

---

### `pkg/v2/config.py`

> **Papel:** configuração do motor v2, lida do ambiente/`.env` no import. Carrega `<app>/.env` com `override=False` (`config.py:29`) e expõe constantes de módulo, todas com default (ao contrário do `pkg/config.py` de topo, que usa `_required*` e falha sem env).
> **Dependências:** `os`, `python-dotenv`.
> **Consumidores:** `v2/engine/{runner,loader,dossier,methods,toolbox,deliverable,verification,audit}.py` e `v2/routes/sessions.py`. O `llm/provider.py` NÃO lê este módulo: importa o `config` de topo (`llm/provider.py:22`).

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_phase_effort(raw)` | 111 | Faz parse de `CREW_PHASE_EFFORT` no formato `id:esforço,id:esforço` para `dict[fase, esforço]`. Pares malformados são ignorados em silêncio. | Nenhum | `config.py:127` (no import, para montar `PHASE_EFFORT`) |
| `_com_fila(base)` | 237 | Devolve `max(base, SERVICE_TIER_TIMEOUT)` quando `SERVICE_TIER` está em `{flex, batch, priority_low}`; caso contrário, devolve `base`. | Nenhum | `llm_timeout`, `synth_timeout` |
| `llm_timeout()` | 247 | Timeout das fases (`LLM_TIMEOUT` esticado por `_com_fila`). | Nenhum | sem chamador em src (só testes/morto). O provider usa o `config` de topo. |
| `synth_timeout()` | 254 | Timeout da síntese (`SYNTH_TIMEOUT` esticado por `_com_fila`). | Nenhum | sem chamador em src (só testes/morto) |
| `active_model()` | 283 | Modelo do provider ativo: mapa `{groq, openai, anthropic, ollama}`. Para provider desconhecido, devolve o próprio nome do provider. | Nenhum | `v2/routes/sessions.py:_modelos_efetivos` |

#### Constantes relevantes (lidas em runtime pela v2)

| Grupo | Constantes (linha) | Uso |
|---|---|---|
| Spawn/prompt | `LLM_MAX_TOKENS` (56), `MAX_WORKERS` (70), `SPAWN_WORD_CAP` (81), `UNITS_PER_SPAWN` (422), `SPAWN_TOKEN_HEADROOM` (426), `SPAWN_TOOLS` (445), `SPAWN_TOOL_ROUNDS` (449), `SPAWN_TOOLS_FORCE` (453), `PHASE_JSON_SCHEMA` (467), `PHASE_EFFORT` (127) | runner |
| Contexto/prior | `ORCH_SECTION_MAX_CHARS` (88), `ORCH_CONTEXT_MAX_CHARS` (89), `PRIOR_DIRECT_MAX_CHARS` (394), `PRIOR_SUMMARY_MAX_CHARS` (399), `PRIOR_DIRECT_SYNTHESIS` (403) | runner |
| Síntese/gate | `SYNTH_PROVIDER` (133), `SYNTH_MODEL` (134), `SYNTH_MAX_TOKENS` (136), `SYNTH_PRIOR_*` (144-170), `GATE_SAMPLES` (185), `GATE_JSON_SCHEMA` (477) | deliverable, verification, runner, rota |
| Corpus | `CREW_SKILL_DIR` (300), `SQUADS_DIR` (310), `HIDDEN_SQUADS` (328) | loader, dossier, methods, runner |
| Dossiê/métodos | `DOSSIER_FILE_MAX_CHARS` (352), `DOSSIER_MAX_CHARS` (353), `DOSSIER_MODE` (369), `DOSSIER_AGENT_MAX_CHARS` (382), `METHODS_MODE` (412), `METHOD_FILE_MAX_CHARS` (436), `METHOD_AGENT_MAX_CHARS` (437) | dossier, methods, toolbox, runner |
| Auditoria | `AUDIT_LOG` (485), `AUDIT_LOG_DIR` (488) | audit |
| Rota | `LLM_PROVIDER` (42), `MAX_CONCURRENT_SESSIONS` (75) | `v2/routes/sessions.py` (texto do 429 e `models_effective`) |
| Sem leitor na v2 | `API_HOST`/`API_PORT` (37-38), `LLM_TEMPERATURE` (55), `LLM_MAX_RETRIES` (60), `LLM_TIMEOUT` (65), `OLLAMA_*` (92-100), `REASONING_EFFORT` (108), `SYNTH_BASE_URL`/`SYNTH_TIMEOUT` (135-138), `GROQ_*` (190-192), `DB_TIMEOUT_S` (198), `OPENAI_*` (201-202), `PROMPT_CACHE_RETENTION` (212), `SERVICE_TIER*` (224-234), `ANTHROPIC_*` (273-280), `REASONING_TOKEN_RESERVE` (435) | nenhum arquivo de `src/v2` os lê (conferido pelo `grep` de `config.X` em `src/v2`) |

---

### `pkg/v2/engine/cancel.py`

> **Papel:** cancelamento cooperativo. A rota marca o `sid` num `set` em memória e o runner checa a marca nos pontos de parada, levantando `SessionCancelled`.
> **Dependências:** `threading`. **Estado global:** `_lock` (linha 18) e `_requested: set[str]` (linha 19), compartilhados pelo processo inteiro.

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `request(sid)` | 26 | Adiciona `sid` ao conjunto de cancelamento. É idempotente. | Altera o `set` global sob lock | `v2/routes/sessions.py:cancel_session_v2` |
| `is_requested(sid)` | 32 | Diz se `sid` está marcado. | Leitura sob lock | `v2/routes/sessions.py:_run_session_v2` (lambda `should_cancel`, linha 322) → `CrewRunner._raise_if_cancelled` |
| `clear(sid)` | 37 | Remove a marca (`discard`). | Altera o `set` global sob lock | `v2/routes/sessions.py:_run_session_v2` (`finally`, 379), `v2/routes/sessions.py:rerun_session_v2` (520) |

#### Classe `SessionCancelled(Exception)` (linha 22)

Exceção sem campos, levantada por `CrewRunner._raise_if_cancelled` (`runner.py:2012`) e capturada em `v2/routes/sessions.py:_run_session_v2` (344), que grava o status `interrupted`.

---

### `pkg/v2/engine/timing.py`

> **Papel:** telemetria local. Faz append de linhas JSON em `<app>/data/timing.jsonl` (`_PATH`, linha 45), protegido por um lock de processo (`_lock`, linha 52). Erros são engolidos e viram log em nível DEBUG.
> **Dependências:** `json`, `os`, `threading`, `datetime`.

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `record(**fields)` | 55 | Serializa `{"ts", **fields}` e faz append no arquivo. Cria o diretório antes (`makedirs`). | Escreve em disco sob lock global. `except Exception` → `logger.debug` (77-78) | `runner.py` (941, 1044, 1136, 1350, 1559, 2254, 2484, 2952, 3011), `deliverable.py` (2736, 2978, 3121, 3232, 3328), `llm/provider.py:medindo` (664-666) |

---

### `pkg/v2/engine/models.py`

> **Papel:** modelos pydantic do motor, divididos em dois grupos: **definição** (o que vem do corpus: `Agent`, `RecipeRole`, `Primitive`, `RecipePhase`, `Recipe`, `SquadMemberBinding`, `QualityGate`, `Squad`) e **runtime** (`PhaseContribution`, `PhaseArtifact`, `Deliverable`, `Verdict*`, `PausedGate`, `SessionResult`).
> **Dependências:** `pydantic.BaseModel`, `Field`. **Validators:** nenhum (`@field_validator` ou `@model_validator` não aparecem no arquivo). A normalização de forma fica toda no `loader` (`_inject*`, `_units`, `_per_unit` etc.).

#### Classe `Agent` (linha 15)
| Campo | Tipo / default | Nota |
|---|---|---|
| `slug`, `name` | `str` | obrigatórios |
| `archetype` | `str = "expert"` | expert, thinking-lens, stakeholder ou evaluator |
| `description` | `str = ""` | |
| `persona` | `str = ""` | corpo do `.md` do agente, que vira o system prompt |

#### Classe `RecipeRole` (linha 25)
`id: str`, `archetype: str = ""`, `hint: str = ""`.

#### Classe `Primitive` (linha 31)
| Campo | Tipo / default | Nota |
|---|---|---|
| `slug` | `str` | |
| `mode` | `str = ""` | divergence, inquiry, convergence… Filtra métodos e regras de grounding |
| `record_unit` | `str = ""` | unidade do contrato de saída |
| `budget_per_unit` | `int = 0` | teto de palavras por unidade |
| `invariants` | `list[str]` | carregado, mas não lido pelo runner |

#### Classe `RecipePhase` (linha 52)
| Campo | Tipo / default | Nota |
|---|---|---|
| `id`, `name`, `primitive` | `str` | `primitive` decide o caminho em `CrewRunner._run_phase` |
| `participants` | `list[str]` | ids de papel ou `["all"]`. Vazio = fase de orquestrador |
| `tasks` | `dict[str,str]` | papel → tarefa. Chaves especiais: `orchestrator`, `orchestrator_auto` |
| `rounds` | `list[str]` | rodadas do round-robin |
| `artifact` | `str \| None` | nome do trilho. O comentário (62-63) diz "NÃO consumido pelo runner", mas `runner.py` o copia em `PhaseArtifact.artifact` (1639, 2540, 2936) |
| `variant`, `gate` | `str \| None` | hint de modo e gate HITL |
| `inject_dossier`, `inject_methods` | `int \| None` | None = tudo, 0 = nada, N = as N primeiras |
| `inject_record`, `inject_direct` | `int = 0` | |
| `inject_prior`, `inject_lens` | `list[str]` | |
| `consolidate` | `str = "synthesize"` | `record`, `none`, `transpose` ou `synthesize` |
| `budget_words` | `int \| None` | |
| `units` | `int \| dict[str,int] \| None` | |
| `unit_label` | `str \| dict[str,str]` | |
| `units_from` | `str = ""` | `"prior"` = cobre unidades já existentes |
| `per_unit` | `list[str] \| dict[str,list[str]]` | |
| `field_notes` | `dict[str,str]` | |
| `phase_level` | `list[str]` | |
| `example` | `str \| dict[str,str]` | |

#### Classe `Recipe` (linha 244)
`name: str`, `backbone: str = ""`, `roles: list[RecipeRole]`, `phases: list[RecipePhase]`, `readout_template: str | None`.

#### Classe `SquadMemberBinding` (linha 254)
`role: str`, `agent: str`, `dossier: str | None = None`.

#### Classe `QualityGate` (linha 262)
`enabled: bool = False`, `rubric: str | None`, `grounding: bool = True`, `judge_model: str | None`, `samples: int = 1`.

#### Classe `Squad` (linha 289)
`name`, `recipe` (`str`), `description`, `language = "pt-BR"`, `orchestrator_title = "Facilitador"`, `members: list[SquadMemberBinding]`, `synthesizer: str | None`, `quality_gate: QualityGate | None`, `context: str`, `posture: list[str]`.

#### Classe `PhaseContribution` (linha 311)
`agent_slug`, `agent_name`, `role`, `text` (`str`), `ok: bool = True`. `ok=False` quando o spawn falhou (fail-soft).

#### Classe `PhaseArtifact` (linha 320)
`phase_id`, `name`, `primitive`, `text`, `contributors: list[str]`, `contributors_ok: int`, `contributors_total: int`, `phase_ok: bool = True`, `contributions: list[PhaseContribution]`, `artifact: str = ""`.

#### Classe `Deliverable` (linha 349)
`html`, `degraded: bool`, `degraded_reason: str`, `panel_ok`, `panel_total`, `missing_slots: list[str]`, `data: dict | None`.

#### Classes do veredito: `VerdictDimension` (367), `VerdictItem` (382), `VerdictClaim` (396), `Verdict` (405)
- `VerdictDimension`: `dimensao`, `status`, `observacao`, `severidade`.
- `VerdictItem`: `severidade`, `item`, `citacao`.
- `VerdictClaim`: `claim`, `suporte`, `fonte`.
- `Verdict`: `veredito`, `dimensoes`, `itens`, `ok`, `veredito_llm`, `claims`, `grounding_ok: bool | None`, `itens_rebaixados`, `citacoes_conferiveis: int | None`, `itens_alta`, `itens_alta_grounding`, `corpus_grounding_cortado`, `claims_rebaixadas_por_corte`, `amostras_perdidas`, `amostras_perdidas_motivo`, `amostras_relidas`, `vereditos_por_amostra`, `itens_por_amostra`.

#### Classe `PausedGate` (linha 510)
`kind: str`, `phase_id: str`.

#### Classe `SessionResult` (linha 517)
`session_id`, `squad`, `recipe`, `challenge`, `status: str = "running"` (`running`, `paused` ou `degraded`), `error`, `paused_gate`, `artifacts: list[PhaseArtifact]`, `readout`, `readout_format = "markdown"`, `deliverable: Deliverable | None`, `verification: dict | None`.

---

### `pkg/v2/engine/loader.py`

> **Papel:** lê do **disco** o corpus em markdown/yaml (`CREW_SKILL_DIR` e `SQUADS_DIR`) e o transforma nos modelos de definição. É síncrono e não usa banco. Ao contrário da v1, não passa por `corpus_source`/`store_corpus`.
> **Dependências:** `yaml`, `functools.lru_cache`, `v2.config`, `v2.engine.models`. **Estado global:** o cache LRU de `load_primitive` (linha 232, `maxsize=64`), sem invalidação.

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_split_frontmatter(text)` | 29 | Separa o frontmatter YAML (`---`) do corpo. Sem frontmatter, devolve `({}, text)`. | Nenhum (`yaml.safe_load`) | `load_primitive`, `load_recipe`, `load_agent` |
| `_first_heading(body)` | 39 | Primeiro `# título` do corpo. | Nenhum | `load_agent` |
| `_inject(bloco, chave)` | 47 | Normaliza `inject.dossier`/`inject.methods`: `false`→0, `true`/ausente→None, int→`max(0,v)`, valor estranho→None. | Nenhum | `load_recipe` |
| `_inject_record(bloco)` | 66 | `inject.record`: só `true` ou int>0 viram 1. O resto vira 0. | Nenhum | `load_recipe` |
| `_inject_direct(bloco)` | 85 | `inject.direct`: int>0, ou 0. | Nenhum | `load_recipe` |
| `_inject_prior(bloco)` | 100 | `inject.prior`: str/int/lista → `list[str]`. Valor estranho → `[]`. | Nenhum | `load_recipe` |
| `_inject_lens(bloco)` | 118 | `inject.lens`: `true`→`["all"]`, lista→lista, o resto→`[]`. | Nenhum | `load_recipe` |
| `_consolidate(valor)` | 135 | Aceita `record`, `none` e `transpose`. O resto vira `synthesize`. | Nenhum | `load_recipe` |
| `_units(valor)` | 143 | `units:` int ou dict papel→int. Forma estranha → None. | Nenhum | `load_recipe` |
| `_unit_label(valor)` | 163 | `unit:` str ou dict papel→str. | Nenhum | `load_recipe` |
| `_per_unit(fields)` | 170 | `fields.per_unit`: lista ou dict papel→lista. | Nenhum | `load_recipe` |
| `_example(fields)` | 191 | `fields.example`: str ou dict. | Nenhum | `load_recipe` |
| `_phase_level(fields)` | 204 | `fields.phase_level`: str ou lista → `list[str]`. | Nenhum | `load_recipe` |
| `_field_notes(fields)` | 221 | `fields.notes` → `dict[str,str]`. | Nenhum | `load_recipe` |
| `load_primitive(slug)` | 233 | Lê `engine/session-primitives/{slug}.md` e devolve `Primitive`. Com `OSError`, devolve `Primitive(slug)` vazia. | Lê arquivo. **`@lru_cache(64)`** | `runner.CrewRunner._texto_da_fase` (1601), `runner.CrewRunner._spawn` (2409) |
| `load_recipe(slug)` | 259 | Lê `engine/session-recipes/{slug}.md` e monta `Recipe` + `RecipePhase` com todos os normalizadores acima. `KeyError` se a fase não tiver `id`, `FileNotFoundError` se o arquivo não existir. | Lê arquivo, sem cache | `runner.CrewRunner.run` (1203), `v2/routes/sessions.py:_trilhos_da_receita` (138), `v2/routes/sessions.py:_montar_plano` (201) |
| `load_agent(slug)` | 315 | Lê `library/agents/{slug}.md` e monta `Agent` (nome = 1º `#`, ou `meta.name`, ou o slug). | Lê arquivo. Levanta `FileNotFoundError` | `runner.CrewRunner._abre_a_sessao` (963), `runner.CrewRunner._binda_synthesizer` (1545) |
| `_squad_path(slug)` | 329 | Resolve `SQUADS_DIR/<slug>/manifest.yaml` (layout aninhado) ou `SQUADS_DIR/<slug>.yaml`. Não valida `slug`. | `os.path.exists` | `load_squad` |
| `load_squad(slug)` | 345 | Lê o manifesto yaml e monta `Squad` (membros, orquestrador, `QualityGate(**qg)`, posture). `data["name"]` e `data["recipe"]` são obrigatórios (`KeyError`). | Lê arquivo | `runner.CrewRunner.run` (1202), `v2/routes/sessions.py:create_session_v2` (405), `_trilhos_da_receita` (137), `_montar_plano` (200), `loader.list_squads` (438) |
| `_cap_dossier(text, max_chars)` | 373 | Trunca e acrescenta `\n[…]`. | Nenhum | `load_dossier` |
| `load_dossier(slug)` | 380 | Modo legado: concatena todas as slices `.md` do dossiê (INDEX primeiro), com cap por arquivo e cap total. Pasta ausente → `""`. | Lê o diretório e os arquivos. Engole `OSError` por arquivo | `dossier._legacy` (295) |
| `_discover_slugs()` | 403 | Lista slugs em `SQUADS_DIR` (yaml flat e subpastas com `manifest.yaml`). | `os.listdir` | `list_squads` |
| `list_squads()` | 425 | Catálogo (slug, name, recipe, description) menos `HIDDEN_SQUADS`. Manifesto inválido → `except Exception: continue` (439). | Lê o diretório e os manifestos | sem chamador em src (só testes/morto). Só aparece citado em comentário (`corpus/graph.py:6`). A v1 usa `corpus_files.list_squads`/`corpus_source.list_squads`. |

---

### `pkg/v2/engine/dossier.py`

> **Papel:** decide quais slices de dossiê um agente recebe. Há dois modos: `declared` (as slices da tabela `## Seus dossiês` do card, na ordem do card, com caps) e `legacy` (a pasta inteira via `loader.load_dossier`). Também expõe a leitura de slice para o leitor da UI (sem cap) e a leitura de uma slice só (toolbox).
> **Dependências:** `re`, `os`, `dataclasses`, `v2.config`, `v2.engine.loader`.

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_section(persona)` | 43 | Linhas entre `## Seus dossi…` e o próximo `## `. | Nenhum | `parse_declared` |
| `_refs_da_celula(chunk)` | 58 | Extrai `SliceRef` de uma linha `\| \`dossie\` \| \`arq.md\` \| para quê \|`. Descarta separadora, cabeçalho e célula sem crase. | Nenhum | `parse_declared` |
| `parse_declared(persona)` | 78 | Slices declaradas pelo card, deduplicadas e na ordem do card. Trata linhas coladas por `\|\|`. | Nenhum | `resolve`, `toolbox._slices_declaradas` |
| `_dossiers_dir()` | 132 | `CREW_SKILL_DIR/library/knowledge/dossiers`. | Nenhum | `read_slice`, `read_slice_for_reader`, `resolve` |
| `_strip_noise(text)` | 149 | Remove comentários HTML e as chaves `dossier:`/`slice:` do frontmatter. Colapsa linhas em branco. | Nenhum | `_read` |
| `_read(path)` | 179 | Lê o arquivo e aplica `_strip_noise`. Com `OSError`, devolve `""`. | Lê arquivo | `read_slice`, `read_slice_for_reader`, `resolve` |
| `_cap(text, max_chars)` | 187 | Trunca e acrescenta `\n[…]`. | Nenhum | `read_slice`, `resolve` |
| `read_slice(s, *, file_cap)` | 193 | Uma slice como `### arquivo\n<corpo>`, com cap por arquivo. Vazio = a slice não existe. | Lê arquivo | `toolbox.SpawnTools._abrir_dossie` (136) |
| `slice_title(body)` | 223 | Primeiro `# Título` da slice. | Nenhum | `read_slice_for_reader`, `deliverable.py:1932` |
| `read_slice_for_reader(dossier, arquivo)` | 236 | Devolve `(título, markdown)` sem cap. Bloqueia travessia de caminho (`/`, `\`, prefixo `.`). Inexistente → None. | `os.path.isfile` + leitura | `v2/routes/knowledge.py` (44) |
| `_header(injected)` | 255 | Cabeçalho "estas são as ÚNICAS fontes…", agrupando slices pela descrição. | Nenhum | `resolve` |
| `_legacy(manifest_dossier)` | 288 | Modo legado: `loader.load_dossier` + inventário pelos `### arquivo.md`. | Lê disco (via loader) | `resolve` |
| `resolve(persona, manifest_dossier, *, mode, file_cap, agent_cap, limit)` | 304 | Resolve o dossiê de UM agente: filtra pelo bind do manifesto, aplica `limit` e o cap por arquivo, e testa o cap total sobre o texto final (cabeçalho + separadores + corpos). Nunca levanta. | Lê arquivos | `runner.CrewRunner._build_dossiers` (1667), `runner.CrewRunner._phase_dossier` (1965) |

#### Classe `SliceRef` (dataclass frozen, linha 26)
| Membro | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| campos `dossier`, `arquivo`, `purpose` (`compare=False`) | 29-36 | Referência a uma slice. A descrição não entra na igualdade nem no hash. | — | — |
| `ref` (property) | 39 | `"{dossier}/{arquivo}"` | Nenhum | `DossierInjection.refs`, `_header`, `toolbox`, `runner._abre_a_sessao`/`_registra_a_lente` |

#### Classe `DossierInjection` (dataclass, linha 107)
Campos: `text`, `mode` (`legacy`, `declared` ou `tools`), `declared`, `injected`, `dropped_by_cap`, `missing`, `chars`.

| Membro | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `refs` (property) | 119 | Conjunto de chaves citáveis: `slug/arquivo.md` e `arquivo.md` de cada slice injetada. | Nenhum | `runner.CrewRunner._fontes_da_sessao` (1001), `runner.CrewRunner._register_opened` (2005) |

---

### `pkg/v2/engine/methods.py`

> **Papel:** BLOCO 2 do spawn-protocol. Lê os métodos declarados em `## Seus instrumentos` do card, filtra pelo `mode` da primitiva e injeta os cards de `library/knowledge/methods/` com cap por arquivo e cap por agente. Também faz parse da declaração `método-usado:` (BLOCO 9).
> **Dependências:** `re`, `os`, `dataclasses`, `v2.config`.

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_section(persona)` | 50 | Linhas da seção `## Seus instrumentos`. | Nenhum | `parse_declared` |
| `parse_declared(persona)` | 64 | `MethodRef` por linha de tabela `\| \`slug\` \| para quê \| modos \|`, deduplicados. | Nenhum | `resolve`, `toolbox._metodos_declarados` |
| `_methods_dir()` | 114 | `CREW_SKILL_DIR/library/knowledge/methods`. | Nenhum | `read_card`, `resolve` |
| `_read(path)` | 126 | Corpo do card sem frontmatter. Com `OSError`, devolve `""`. | Lê arquivo | `read_card`, `resolve` |
| `_cap(text, max_chars)` | 141 | Trunca e acrescenta `\n[…]`. | Nenhum | `read_card`, `resolve` |
| `parse_used(text)` | 161 | Slugs da linha `método-usado: …`. Separa por `, ; +` e ` e `, e ignora `nenhum`. | Nenhum | `runner.CrewRunner._registra_a_lente` (2280, como `parse_used_methods`) |
| `read_card(slug, *, file_cap)` | 180 | Um card como `### slug\n<corpo>`, com cap. | Lê arquivo | `toolbox.SpawnTools._abrir_metodo` (161) |
| `_header(injected, mode)` | 191 | Cabeçalho do repertório + instrução do BLOCO 9 (`_DECLARACAO`, 155). | Nenhum | `resolve` |
| `resolve(persona, mode, *, enabled, file_cap, agent_cap, limit)` | 204 | Faz declaração → filtro por modo → `limit` → leitura → caps. Nunca levanta. | Lê arquivos | `runner.CrewRunner._material_da_lente` (2073, como `resolve_methods`) |

#### Classe `MethodRef` (dataclass frozen, linha 34)
Campos: `slug`, `purpose`, `modes: tuple[str,...]`.

| Método | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `eligible(mode)` | 41 | True quando o card não tem modos, quando a fase não tem modo ou quando o modo está na lista (fail-open). | Nenhum | `resolve`, `toolbox._metodos_declarados` |

#### Classe `MethodInjection` (dataclass, linha 98)
Campos: `text`, `declared`, `eligible`, `injected`, `dropped_by_cap`, `missing`, `chars`.

| Método | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `slugs` (property) | 110 | Slugs injetados. | Nenhum | `runner.CrewRunner._registra_a_lente` (2274) |

---

### `pkg/v2/engine/toolbox.py`

> **Papel:** caminho de **ferramenta** do spawn. Em vez de pré-injetar dossiê e métodos, oferece ao modelo um catálogo e duas function-tools (`abrir_dossie`, `abrir_metodo`), com orçamento de chars e de número de aberturas. Mantém o inventário no mesmo formato `DossierInjection`/`MethodInjection`.
> **Dependências:** `json`, `os`, `dataclasses`, `v2.config`, `v2.engine.dossier`, `v2.engine.methods`. Uma instância de `SpawnTools` por spawn (não é compartilhada entre threads).

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_tool(name, description, arg, arg_desc, valores)` | 54 | Monta uma function-tool no formato OpenAI, com `enum` dos valores aceitos. | Nenhum | `_arma_dossie`, `_arma_metodos` |
| `_linhas(itens)` | 175 | Uma linha de catálogo por grupo de itens com a mesma descrição. | Nenhum | `_arma_dossie`, `_arma_metodos` |
| `_chaves_das_slices(slices)` | 195 | Índice ref → `SliceRef`, mais o nome puro do arquivo quando ele não é ambíguo. | Nenhum | `_arma_dossie` |
| `_arma_dossie(st, slices, limite)` | 213 | Registra a ferramenta de dossiê, define o orçamento (`DOSSIER_AGENT_MAX_CHARS`) e o número de aberturas, e devolve o bloco de catálogo. | Muta `st` | `build` |
| `_arma_metodos(st, metodos, limite, mode)` | 242 | Faz o mesmo para métodos (`METHOD_AGENT_MAX_CHARS`). Acrescenta `methods_mod._DECLARACAO`. | Muta `st` | `build` |
| `_slices_declaradas(persona, bind, limite)` | 273 | Slices do card filtradas pelo bind. `limite == 0` → `[]`. | Nenhum | `build` |
| `_metodos_declarados(persona, limite, mode)` | 280 | Métodos elegíveis pelo modo. `limite == 0` ou `METHODS_MODE == "off"` → `[]`. | Nenhum | `build` |
| `build(persona, *, bind, mode, dossier_limit, methods_limit)` | 286 | Monta `SpawnTools` (ferramentas + catálogo). Sem nada a abrir, devolve uma instância inativa. | Nenhum | `runner.CrewRunner._spawn_tools` (1988) |

#### Classe `SpawnTools` (dataclass, linha 76)
Campos públicos: `tools`, `catalogo`, `dossier: DossierInjection(mode="tools")`, `methods: MethodInjection`. Campos privados: `_slices`, `_metodos`, `_dossier_budget`, `_method_budget`, `_dossier_left`, `_method_left`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `ativo` (property) | 101 | `bool(self.tools)` | Nenhum | `runner.CrewRunner._spawn_tools` (1998) |
| `dispatch(name, arguments)` | 104 | Faz parse do JSON dos argumentos e roteia para `_abrir_dossie`/`_abrir_metodo`. Nunca levanta. Ferramenta desconhecida vira texto. | Ver abaixo | `llm/provider.py` `complete_tools` (passado como `dispatch=st.dispatch` em `runner.py:2039` e `2171`) |
| `_abrir_dossie(chave)` | 122 | Valida a chave no catálogo, deduplica, consome o orçamento e lê a slice via `dossier_mod.read_slice`. Recusas voltam em texto. | Lê arquivo. Muta orçamento e inventário | `dispatch` |
| `_abrir_metodo(slug)` | 152 | Faz o mesmo para métodos via `methods_mod.read_card`. | Lê arquivo. Muta orçamento e inventário | `dispatch` |

---

### `pkg/v2/engine/structured.py`

> **Papel:** saída estruturada (`json_schema` strict) para a primitiva `converge-decision-matrix`. Deriva o schema de `per_unit` + rótulos `NOTA <x> —` da task, e depois converte o JSON no mesmo markdown que o caminho de texto produziria. Qualquer desvio levanta `ValueError` e o runner refaz pelo caminho de texto.
> **Dependências:** `json`, `re`, `dataclasses`, `v2.engine.models.RecipePhase`.

#### Funções do módulo

| Função | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `_e_score(campo)` | 50 | Diz se o campo é `score` ou começa com `score_`. | Nenhum | `build_matrix_ctx`, `_propriedade`, `_linha_do_campo` |
| `_propriedade(campo, nota)` | 68 | Schema de um campo: score = int de 1 a 5. `impacto`/`esforco` = objeto `{valor 0-100, justificativa}`. Os demais são string. | Nenhum | `build_matrix_ctx` |
| `build_matrix_ctx(phase, role, *, units, task, per_unit_words)` | 92 | Monta `MatrixCtx` (schema, contrato, marcadores). Devolve None quando faltam campos ou quando o número de rótulos NOTA não bate com o de campos score. | Nenhum | `runner.CrewRunner._ctx_estruturado` (2129) |
| `_parse_json(raw)` | 188 | `json.loads`, com recorte de `{` até `}` como plano B. | Nenhum | `render_matrix` |
| `_texto(v)` | 203 | Devolve `v.strip()` quando `v` é str. Caso contrário, `""`. | Nenhum | `_linha_do_campo`, `_linha_de_eliminado`, `render_matrix` |
| `_inteiro(v, lo, hi, campo)` | 207 | Valida que `v` é int (não bool) dentro do intervalo. Senão levanta `ValueError`. | Nenhum | `_linha_do_campo` |
| `_linha_do_campo(campo, v)` | 214 | Gera `**campo:** valor` revalidando o tipo. | Nenhum | `_bloco_do_conceito` |
| `_bloco_do_conceito(nome, c, ctx)` | 226 | Bloco `### nome` + linhas de campo. | Nenhum | `render_matrix` |
| `_linha_de_eliminado(e)` | 231 | Linha `ELIMINADO — nome: motivo`. | Nenhum | `render_matrix` |
| `render_matrix(raw, ctx)` | 240 | JSON → blocos + linhas `NOTA` + linhas `ELIMINADO`. Levanta em qualquer desvio. | Nenhum | `runner.CrewRunner._spawn_structured` (2050) |

#### Classe `MatrixCtx` (dataclass frozen, linha 55)
Campos: `role`, `fields`, `heading`, `markers: list[(label, campo)]`, `eliminates`, `response_format`, `contract`. Não tem métodos.

---

### `pkg/v2/engine/runner.py`

> **Papel:** o motor. `CrewRunner.run` carrega squad e receita (loader), resolve membros e dossiês, percorre `recipe.phases` e executa cada fase por um de quatro caminhos: (1) orquestrador sozinho (`frame-challenge`, `synthesis`), (2) `round-robin` sequencial, (3) spawn paralelo de lentes (`ThreadPoolExecutor`) com consolidação (`synthesize`, `record`, `transpose`, `none`) ou (4) consolidação sem membros. Depois monta o entregável (`deliverable.build_deliverable`, com o quality-gate `verification.verify_deliverable`).
> **Dependências:** `v2.config`, `v2.engine.{audit,cancel,loader,structured,timing,toolbox,dossier,methods,models,deliverable,verification}`, `llm.provider` (`LLMProvider`, `StubProvider`, `build_provider`, `get_llm_provider`, `get_synth_provider`, `medindo`, `raise_if_terminal`, `NO_DASH_RULE`) e `llm.usage` (`OP_*`, `UsageIdentity`).
> **Concorrência:** roda dentro da thread daemon criada pela rota. Os spawns de uma fase rodam num `ThreadPoolExecutor(max_workers=config.MAX_WORKERS)` (2443). O estado por sessão fica em atributos da instância (`_dossiers`, `_opened_refs` com `_opened_lock`, `_cur_phase_id`, `_briefing_text`…). A rota cria uma instância por sessão (`sessions.py:284`).

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_cap(text, max_chars)` | 71 | Trunca mantendo o início e acrescenta `\n\n[…]`. | Nenhum | `_resumo`, `_compose_prior`, `_cap_context`, `CrewRunner._uma_fala`, `_run_round_robin`, `_briefing`, `_join_contribs`, `_consolidate` |
| `_resumo(texto)` | 128 | Forma comprimida de um artefato: o cabeçalho de um `record`, ou `## Resumo`, ou o recorte inicial. Usa cap `PRIOR_SUMMARY_MAX_CHARS`. | Nenhum | `_compose_prior` |
| `_cabecalho(texto)` | 151 | O artefato sem o registro verbatim (sem cap). | Nenhum | `_compose_prior` |
| `_plural(unidade)` | 168 | Plural do rótulo (trata compostos com hífen). | Nenhum (recursiva) | `_quantos_blocos`, `_plural` |
| `_registro(texto)` | 185 | Só o registro verbatim, abaixo de `_RECORD_HEADING`. | Nenhum | `_compose_prior` |
| `_compile_record(contribs)` | 205 | Junta as contribuições verbatim sob `### Nome (papel)`. | Nenhum | `CrewRunner._texto_da_fase`, `CrewRunner._consolidate_record` |
| `_split_blocks(texto, rx)` | 237 | Divide o texto em preâmbulo + `[(cabeçalho, corpo)]` pelos headings de `rx`. | Nenhum | `_transpose_units`, `_merge_transpose` |
| `_unit_key(cabecalho)` | 256 | Chave de unidade (id `G1` normalizado ou título casefold). | Nenhum | `_transpose_units`, `_classifica_secoes` |
| `_transpose_units(contribs)` | 264 | Reagrupa as contribuições por unidade (`###`), com as sobras à parte. Devolve None sem unidades. | Nenhum | `CrewRunner._consolidate` (2718) |
| `_slice_lens(texto, role, papeis)` | 336 | Remove do insumo os blocos `### … (papel)` de outros papéis da sessão. | Nenhum | `CrewRunner._uma_lente` (2347) |
| `_classifica_secoes(secoes, chaves)` | 365 | Separa o cabeçalho do orquestrador em resumo, seções por unidade e extras. | Nenhum | `_merge_transpose` |
| `_bloco_da_unidade(unidade, por_chave)` | 389 | Monta `## título` + lentes + `### Síntese da fase`. | Nenhum | `_merge_transpose` |
| `_merge_transpose(cabecalho, unidades, fora)` | 397 | Costura o cabeçalho do orquestrador no corpo transposto. | Nenhum | `CrewRunner._consolidate_transpose` (2866) |
| `_compose_prior(blocks, *, direct, record)` | 430 | Insumo da fase: os `direct` últimos blocos inteiros (cabeçalho ou registro, com cap `PRIOR_DIRECT_MAX_CHARS`) e os anteriores em resumo. | Nenhum | `CrewRunner._executa_fase` (1132), `CrewRunner.run` (1259) |
| `_cap_context(text)` | 470 | Cap por seção `## ` + cap total. | Nenhum | sem chamador em src (só testes/morto) |
| `_spawn_max_tokens(word_cap)` | 615 | Teto duro de tokens: `min(LLM_MAX_TOKENS, cap*3*SPAWN_TOKEN_HEADROOM)`. Devolve None quando cap ≤ 0. | Nenhum | `CrewRunner._chama_a_lente` (2197), `CrewRunner._uma_fala` (2476) |
| `_so_a_tabela(m)` | 661 | Callback de `re.sub`: remove a tabela e o heading da seção de declarações e preserva a prosa. | Nenhum | `_strip_declarations` |
| `_strip_declarations(persona)` | 688 | Persona sem comentários HTML e sem as tabelas `## Seus dossiês/instrumentos`. | Nenhum | `_agent_system` |
| `_agent_system(persona, language, context, word_cap, mode, posture)` | 695 | System prompt da lente: persona limpa + contexto + posturas + regras de qualidade + regra de grounding (a de divergência ou a de tag) + teto de palavras + `NO_DASH`. | Nenhum | `CrewRunner._uma_lente` (2363), `CrewRunner._uma_fala` (2474) |
| `_squad_system_extras(squad)` | 761 | Contexto + posturas do time para o system do orquestrador. | Nenhum | `CrewRunner._orch_call` (2992) |
| `_corpus_do_grounding(artifacts, *, ligado)` | 776 | Corpus `## NN-arquivo.md — nome\ntexto` + lista de seções. Desligado ou vazio → `(None, None)`. | Nenhum | `CrewRunner._build_verify_fn` (1315) |
| `_quantos_blocos(phase, unidade, units, declare_count)` | 798 | Frase do contrato sobre quantidade (exata na divergência, "cada um que chegou" em `units_from=prior`, "sem alvo" no resto). | Nenhum | `CrewRunner._output_contract` (1848) |
| `_distinct(names)` | 3051 | Remove duplicatas preservando a ordem. | Nenhum | `CrewRunner._monta_o_entregavel` (1015), `CrewRunner._run_phase` (1634) |

#### Classe `CrewRunner` (linha 839)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(provider, max_workers, synth_provider, phase_models, synth_model, tenant_id, user_id)` | 840 | Resolve o provider principal (`get_llm_provider()`) e o de síntese (explícito, `build_provider(synth_model)`, o mesmo stub, ou `get_synth_provider()`), e inicializa o estado por sessão. | Constrói clientes LLM (`llm/provider`) | `v2/routes/sessions.py:_run_session_v2` (284, só com `tenant_id`/`user_id`) |
| `_abre_a_sessao(session_id, squad, squad_slug, recipe, challenge, interactive)` | 918 | Grava `degradacao/sem_fallback` no timing quando o provider tem `sem_fallback`. Grava `audit.session_start`. Carrega os agentes. Monta os dossiês (`_build_dossiers`), os binds e os papéis da sessão. Grava `audit.dossier` por agente. | Lê disco (`load_agent`, dossiês). `timing.record`. `audit.record` | `run` (1204) |
| `_fontes_da_sessao()` | 988 | União das `refs` dos dossiês e das refs abertas por ferramenta. Vazio → None. | Nenhum | `_monta_o_entregavel` (1042) |
| `_monta_o_entregavel(squad, recipe, challenge, session_id, prior, members, result)` | 1005 | Cria o `verify_fn` e chama `build_deliverable` (síntese + gate + reparo), depois `timing.deliverable_total`. Com entregável: preenche `result.deliverable/readout` e marca `status="degraded"` se houver `degraded_reason`. Sem entregável: readout = última síntese ou último artefato, e roda `verify_fn` sobre o markdown. | Chamadas LLM (síntese/juiz) via `deliverable`/`verification`. `timing.record`. Muta `result` | `run` (1265) |
| `_prior_das_feitas(done, adjustments)` | 1086 | Reconstrói `prior_blocks` a partir dos artefatos já feitos (retomada) + ajustes. Define `_briefing_text`. | Muta `self._briefing_text` | `run` (1222) |
| `_executa_fase(squad, members, phase, challenge, session_id, result, prior_blocks, adjustments, on_phase, gate_pause)` | 1104 | Calcula `direct`, seleciona os blocos (`_prior_blocks_for`), compõe o prior, roda `_run_phase`, grava `timing.phase_total`, faz append do artefato e do bloco, chama `on_phase`, e pausa no gate se `gate_pause(phase)` for verdadeiro. Devolve True = pausar. | `timing.record`. Callback `on_phase` (na rota: grava no banco e publica SSE). Muta `result`/`prior_blocks` | `run` (1228) |
| `run(*, squad_slug, challenge, session_id, on_phase, on_token, done_artifacts, gate_pause, should_cancel, adjustments, interactive)` | 1164 | Orquestração ponta a ponta: carrega squad e receita, abre a sessão, semeia a retomada, roda o laço de fases com `_raise_if_cancelled` antes de cada uma, recompõe o prior final (`PRIOR_DIRECT_SYNTHESIS`), monta o entregável e grava `audit.session_end`. | Tudo acima. Pode levantar `SessionCancelled` e `ProviderUnavailable` (via `raise_if_terminal`) | `v2/routes/sessions.py:_run_session_v2` (303). A thread é criada por `create_session_v2` (440) e `rerun_session_v2` (522) |
| `_build_verify_fn(squad, challenge, session_id, artifacts, source)` | 1293 | Quando `quality_gate.enabled`: carrega a rubrica, resolve o juiz, calcula `samples` e o corpus de grounding, e devolve a closure `_verify`. Caso contrário, None. | Lê a rubrica do disco | `_monta_o_entregavel` (1018). `source` não é passado por nenhum chamador em src |
| ↳ `_verify(deliverable_text, claims)` (closure) | 1319 | Chama `verify_deliverable`, grava `timing.quality_gate` (dimensões, severidades, grounding) e `audit.quality_gate` (completo), e devolve `verdict.model_dump()`. | Chamadas LLM do juiz. `timing`/`audit` | `deliverable.py` (via `verify_fn`, 1791), `_monta_o_entregavel` (1078) |
| `_judge_provider(qg)` | 1433 | Provider do juiz: `build_provider(judge_model)`. Com stub, sem spec ou com exceção, usa o `synth_provider`. | Constrói cliente. `except Exception` → warning (1449) | `_build_verify_fn` (1310) |
| `_load_rubric(slug)` (staticmethod) | 1457 | Lê `library/knowledge/methods/{slug}.md` sem frontmatter (importa `methods._FRONTMATTER`). Com `OSError`, devolve None + warning. | Lê arquivo | `_build_verify_fn` (1309) |
| `_fase_de_orquestrador(squad, phase, challenge, prior)` | 1492 | `frame-challenge` → prompt de enquadramento. `synthesis` → prompt de readout com o prior. Os dois via `_orch_artifact`. Outra primitiva → None. | Chamada LLM | `_run_phase` (1610) |
| `_binda_synthesizer(squad, phase)` | 1530 | Se a fase pede `synthesizer` e o manifesto o define, carrega o agente. Falha → `timing`/`audit` de `degradacao` + `[]`. | Lê disco. `except Exception` (1546) | `_run_phase` (1618) |
| `_consolida_sem_membros(squad, phase, prior)` | 1570 | Fase sem lente: instrução (`_orch_task` ou `_ORCH_PHASE`) + `_PEDE_RESUMO` + prior → `_orch_artifact`. | Chamada LLM | `_run_phase` (1620) |
| `_texto_da_fase(squad, phase, contribs, challenge, prior)` | 1585 | `consolidate: none` → `_compile_record`. Senão, `load_primitive` + `_consolidate`. | Chamada LLM (exceto `none`) | `_run_phase` (1628) |
| `_run_phase(squad, members, phase, challenge, prior)` | 1604 | Despachante da fase (ver diagrama b). Define `_cur_phase_id`. Sem contribuições → None. | Chamadas LLM | `_executa_fase` (1135) |
| `_resolve_members(phase, members)` (static) | 1645 | Membros cujo papel está em `participants` (ou todos, se `all`). | Nenhum | `_run_phase` (1617), `_run_round_robin` (2506) |
| `_build_dossiers(squad, agents)` (static) | 1654 | `DossierInjection` por agente (`legacy`: só quem tem `dossier:`. `declared`: todos). | Lê disco | `_abre_a_sessao` (966) |
| `_prior_blocks_for(phase, blocks)` (static) | 1673 | Filtra os blocos por `inject.prior`. Se nada casar, devolve todos. | Nenhum | `_executa_fase` (1128) |
| `_lens_slices(phase, role)` (static) | 1692 | Diz se o papel está em `inject.lens` (ou se a lista contém `all`). | Nenhum | `_uma_lente` (2348) |
| `_fields_for(phase, role)` (static) | 1698 | `per_unit` do papel. | Nenhum | `_output_contract` (1804) |
| `_example_for(phase, role)` (static) | 1706 | `example` do papel. | Nenhum | `_output_contract` (1886) |
| `_unit_label_for(phase, role)` (static) | 1714 | `unit_label` do papel. | Nenhum | `_output_contract` (1809) |
| `_phase_units(phase, prim, role)` (static) | 1722 | `units` declarado, ou 1 para unidade única, ou `UNITS_PER_SPAWN`. | Nenhum | `_uma_lente` (2334) |
| `_budget_por_unidade(phase, prim, units)` (static) | 1757 | `budget_words // units`, ou `prim.budget_per_unit`. | Nenhum | `_output_contract` (1905), `_ctx_estruturado` (2131) |
| `_phase_word_cap(prim, units, phase)` | 1770 | Teto de palavras da fase: `max(budget_words | budget_per_unit*units, SPAWN_WORD_CAP)`. | Nenhum | `_chama_a_lente` (2197), `_registra_a_lente` (2282), `_uma_lente` (2365) |
| `_output_contract(phase, prim, role, units, *, declare_count)` | 1791 | BLOCO 8: formato obrigatório (campos, quantidade, exemplo cercado em `<exemplo>`, orçamento por unidade, regra "por si só", cauda `phase_level`). | Nenhum | `_uma_lente` (2360) |
| `_phase_level_tail(phase)` | 1920 | Em `consolidate: none` com 1 participante: pede os campos `phase_level` ao próprio agente. | Nenhum | `_output_contract` (1917) |
| `_phase_dossier(agent, phase)` | 1951 | Dossiê da fase: o da sessão, ou None (`inject_dossier == 0`), ou um re-resolve com `limit`. | Lê disco quando re-resolve | `_material_da_lente` (2082) |
| `_spawn_tools(provider, agent, phase, prim)` | 1967 | `SpawnTools` quando `SPAWN_TOOLS != off`, o provider anuncia `supports_tools()` e o card declara material. Caso contrário, None. | `except Exception` → warning (1995) | `_material_da_lente` (2064) |
| `_register_opened(inj)` | 2000 | Acrescenta as refs abertas a `_opened_refs` sob `_opened_lock`. | Muta estado compartilhado entre threads (com lock) | `_tenta_estruturado` (2157), `_chama_em_texto` (2177) |
| `_raise_if_cancelled()` | 2007 | Levanta `cancel.SessionCancelled` quando `should_cancel()` é verdadeiro. | Nenhum | `run` (1227), `_uma_lente` (2330), `_spawn.one_medido` (2431) |
| `_spawn_structured(provider, sctx, system, user, st, maxt, cb)` | 2014 | Chamada com `response_format` (com ou sem tools) + `render_matrix`. Suprime o `content` cru no stream. | Chamada LLM | `_tenta_estruturado` (2155) |
| `_material_da_lente(provider, agent, phase, prim)` | 2055 | Devolve `(st, material, minj, inj)`: catálogo de ferramentas, ou dossiê + métodos pré-injetados (dossiê primeiro, por causa do cache de prefixo). | Lê disco (`resolve_methods`, `_phase_dossier`) | `_uma_lente` (2342) |
| `_ctx_estruturado(provider, phase, role, units, task, prim)` | 2112 | `MatrixCtx` quando a fase é `converge-decision-matrix`, `PHASE_JSON_SCHEMA != off` e o provider anuncia `supports_json_schema()`. Derivação falha → warning + None. | Nenhum | `_uma_lente` (2374) |
| `_tenta_estruturado(provider, sctx, system, base, user, st, inj, agent, phase, maxt, cb)` | 2146 | Tenta o caminho estruturado. `except Exception` → `("", False, user)` para refazer em texto. | Chamada LLM. `except Exception` (2159) | `_chama_a_lente` (2200) |
| `_chama_em_texto(provider, system, user, st, inj, maxt, cb)` | 2167 | `provider.complete` ou `complete_tools` (laço de ferramenta). | Chamada LLM. Leitura de disco via `dispatch` | `_chama_a_lente` (2204) |
| `_chama_a_lente(provider, sctx, system, user, base, st, inj, agent, phase, prim, units)` | 2180 | Chamada com dois degraus de degradação. Exceção não terminal → texto `_(contribuição indisponível…)_` com `ok=False`. Exceção terminal → sobe. | Chamada LLM. `except Exception` (2205) + `raise_if_terminal` | `_uma_lente` (2375) |
| `_registra_a_lente(prompt, material, *, text, ok, estruturado, t0, agent, role, fase, provider)` | 2214 | Marca `degenerado` quando há menos de 150 chars, grava `timing.spawn` e grava `audit.spawn` (prompt efetivo, saída, dossiê, métodos, catálogo). | `timing.record`, `audit.record` (disco) | `_uma_lente` (2379) |
| `_uma_lente(member, phase, prim, challenge, prior, language, context, posture, declare_count)` | 2321 | Uma lente: checa cancelamento, resolve unidades, task, provider, material, prior recortado, contrato, system e contexto estruturado, chama e registra. Devolve `PhaseContribution`. | Chamada LLM. Roda numa worker thread | `_spawn.one_medido` (2438) |
| `_usage_id(operation, correlation_id)` | 2388 | `UsageIdentity(tenant, correlation=sessão, operation, user)`. | Nenhum | `_monta_o_entregavel` (1033), `_verify` (1335), `one_medido` (2434), `_uma_fala` (2469), `_orch_call` (3001), `answer` (3041) |
| `_spawn(selected, phase, challenge, prior, language, context, posture)` | 2405 | Carrega a primitiva, define `declare_count` (divergência) e executa `one_medido` para cada membro em `ThreadPoolExecutor(max_workers)`. | Threads. Chamadas LLM | `_run_phase` (1622) |
| ↳ `one_medido(member)` (closure) | 2414 | Checa cancelamento e envolve `_uma_lente` em `medindo(usage_id=OP_SPAWN, …)` (acumulador thread-local + ledger). | `llm.provider.medindo` (timing `usage` + publicação no ledger) | `ex.map` em `_spawn` (2444) |
| `_uma_fala(squad, phase, agent, role, rnd, challenge, prior, transcript)` | 2446 | Uma fala do debate: prompt com o transcript capado, `medindo(OP_ROUND_ROBIN)` e `provider.complete`. Fail-soft (exceto erro terminal). Grava `timing.round_robin` e `audit.round_robin`. | Chamada LLM. `except Exception` (2479). `timing`/`audit` | `_run_round_robin` (2515) |
| `_run_round_robin(squad, members, phase, challenge, prior)` | 2502 | Para cada rodada e cada membro, chama `_uma_fala` sequencialmente, acumula o transcript e consolida via `_orch_call`. | Chamadas LLM sequenciais. **Não checa cancelamento entre falas** | `_run_phase` (1615) |
| `_orch_task(phase)` | 2543 | Condução autoral: no modo autônomo, `orchestrator_auto`, ou `_AUTO_GATE_GUIDANCE` em fase de gate, ou `orchestrator`. | Nenhum | `_consolida_sem_membros` (1578), `_phase_guidance` (2562) |
| `_phase_guidance(phase)` | 2556 | Sufixo "Orientação de condução… Modo desta fase…". | Nenhum | `_fase_de_orquestrador` (1508, 1520), `_consolidate` (2733), `_consolidate_transpose` (2832), `_consolidate_record` (2888) |
| `_briefing()` | 2569 | `_briefing_text` com cap `ORCH_SECTION_MAX_CHARS`. | Nenhum | `_consolidate` (2679) |
| `_join_contribs(contribs)` (static) | 2586 | Contribuições com cap proporcional (`max(SECTION, CONTEXT//n)`) e cap total. | Nenhum | `_consolidate` (2672) |
| `_phase_level_rule(phase, ordinal)` | 2612 | Lista exaustiva de campos `phase_level` para o cabeçalho, ou a regra "nada além disso". | Nenhum | `_consolidate_record` (2912) |
| `_no_verdict_rule(prim)` (static) | 2646 | Fora de `convergence`: "esta fase REGISTRA, não decide". | Nenhum | `_consolidate` (2737), `_consolidate_transpose` (2851), `_consolidate_record` (2913) |
| `_consolidate(squad, phase, contribs, challenge, prior, prim)` | 2667 | Monta o contexto (desafio + briefing + unidades da fase anterior quando há `inject_record`) e despacha para `record`, para `transpose` (cai em `synthesize` sem unidades) ou para `synthesize` (prompt longo de consolidação). | Chamada LLM | `_texto_da_fase` (1602) |
| `_consolidate_transpose(squad, phase, contexto, joined, transposto, prim)` | 2770 | O orquestrador escreve só o resumo e os campos `phase_level` por unidade. O resultado é costurado com `_merge_transpose`. | Chamada LLM | `_consolidate` (2720) |
| `_consolidate_record(squad, phase, contribs, contexto, joined, prim)` | 2868 | Cabeçalho do orquestrador (Resumo, Por lente, `phase_level`) + `_RECORD_HEADING` + registro verbatim. | Chamada LLM | `_consolidate` (2716) |
| `_orch_artifact(squad, phase, user, *, name_fallback)` | 2925 | `_orch_call` → `PhaseArtifact` (contributors = título do orquestrador). | Chamada LLM | `_fase_de_orquestrador` (1512, 1526), `_consolida_sem_membros` (1583) |
| `_provider_for(phase_id)` | 2939 | Override de modelo por fase (cache por spec). Falha → `timing`/`audit` de `degradacao` e grava em cache o provider default para aquele spec. Aplica `_with_phase_effort`. | Constrói cliente. Muta `_provider_cache` **sem lock** (chamado de worker threads via `_uma_lente`). `except Exception` (2948) | `_uma_lente` (2338), `_uma_fala` (2462), `_orch_call` (2997) |
| `_with_phase_effort(provider, phase_id)` | 2964 | `provider.with_effort(PHASE_EFFORT[fase])`, quando existe. | Pode criar provider derivado | `_provider_for` (2944, 2962) |
| `_token_delta()` | 2979 | Callback `on_delta(kind, text)` que carimba a fase corrente. None se não houver `_on_token`. | Nenhum | `_chama_a_lente` (2198), `_uma_fala` (2477), `_orch_call` (3004) |
| `_orch_call(squad, user)` | 2987 | System do orquestrador + extras. `medindo(OP_ORCHESTRATION)` + `provider.complete`. Fail-soft → `(_(consolidação indisponível…)_, False)`. Grava `timing.orch` e `audit.orch`. | Chamada LLM. `except Exception` (3006) + `raise_if_terminal`. `timing`/`audit` | `_run_round_robin` (2531), `_consolidate` (2768), `_consolidate_transpose` (2865), `_consolidate_record` (2921), `_orch_artifact` (2928) |
| `answer(*, challenge, context, question, history)` | 3027 | Chat sobre o resultado da sessão (`OP_CHAT`, correlation = uuid). | Chamada LLM | sem chamador em src (só testes/morto). `routes/sessions.py:659` chama o `answer` da v1 (`engine.runner.CrewRunner`), que é outra classe |

---

### Diagramas

#### (a) Ciclo de vida de uma sessão v2: criação, execução, SSE, cancelamento e retomada

```mermaid
sequenceDiagram
    autonumber
    participant Cli as Cliente
    participant Rota as v2 routes sessions
    participant Store as store e db
    participant Gate as session_gate
    participant Th as Thread worker
    participant Run as CrewRunner
    participant Load as loader
    participant LLM as llm provider
    participant Tel as timing e audit
    participant Bro as broker
    participant Can as cancel

    Cli->>Rota: POST /v2/sessions com squad e challenge
    Rota->>Load: load_squad sincrono no event loop
    Rota->>Store: find_alive_by_client_key opcional
    Rota->>Gate: try_acquire senao 429
    Rota->>Store: create_session com tenant e models_effective
    Rota->>Th: threading Thread daemon _run_session_v2
    Rota-->>Cli: session_id e status running
    Th->>Load: _montar_plano relê squad e receita
    Th->>Bro: publish plan e progress
    Th->>Run: run com should_cancel lendo cancel.is_requested
    Run->>Load: load_squad, load_recipe, load_agent
    Run->>Tel: audit session_start e dossier
    loop cada fase da receita
        Run->>Can: _raise_if_cancelled
        Run->>Run: _compose_prior e _run_phase
        alt frame-challenge, synthesis ou sem membros
            Run->>LLM: _orch_call via medindo OP_ORCHESTRATION
        else round-robin
            Run->>LLM: _uma_fala sequencial por rodada e membro
            Run->>LLM: _orch_call consolida o debate
        else lentes em paralelo
            Run->>LLM: ThreadPool one_medido e _uma_lente via medindo OP_SPAWN
            Run->>LLM: _consolidate synthesize, record ou transpose
        end
        Run->>Tel: timing spawn, orch e phase_total
        Run->>Th: on_phase com o artefato
        Th->>Store: add_artifact
        Th->>Bro: publish phase e progress
    end
    Run->>LLM: build_deliverable com sintese e verify_fn do quality gate
    Run->>Tel: timing deliverable_total e audit session_end
    Run-->>Th: SessionResult
    Th->>Store: set_readout, set_deliverable e set_status done
    Th->>Bro: publish ended
    Th->>Can: clear no finally
    Th->>Gate: release no finally
    Cli->>Rota: POST stream ticket e depois GET stream com ticket
    Rota->>Bro: subscribe e catchup do store
    Bro-->>Cli: SSE plan, progress, phase e ended
    Cli->>Rota: POST /v2/sessions/sid/cancel
    Rota->>Can: request sid
    Run->>Can: proximo checkpoint levanta SessionCancelled
    Th->>Store: set_status interrupted
    Th->>Bro: publish ended interrupted
    Cli->>Rota: POST /v2/sessions/sid/rerun
    Rota->>Store: get_session e get_resume_info
    Rota->>Load: _trilhos_da_receita sincrono
    Rota->>Gate: try_acquire
    Rota->>Store: set_status running
    Rota->>Can: clear sid
    Rota->>Th: nova Thread com done_artifacts
    Th->>Run: run pula as fases ja feitas e roda a cauda
```

#### (b) Máquina de fases e primitivas do runner

```mermaid
flowchart TD
    start["run: para cada phase em recipe.phases"] --> done{"phase.id em done_ids"}
    done -->|sim| skip["pula, já está no prior"]
    done -->|não| canc["_raise_if_cancelled"]
    canc --> prior["_prior_blocks_for + _compose_prior: direct, record"]
    prior --> rp["_run_phase"]
    rp --> p1{"primitive"}
    p1 -->|"frame-challenge"| fr["_orch_artifact: briefing + PEDE_RESUMO_FRAME"]
    p1 -->|"synthesis"| sy["_orch_artifact: readout com o prior"]
    p1 -->|"round-robin"| rr["_run_round_robin: rodadas x membros via _uma_fala"]
    rr --> rrc["_orch_call consolida o transcript"]
    p1 -->|"outras"| sel["_resolve_members"]
    sel --> has{"há membros"}
    has -->|não| syn["_binda_synthesizer"]
    syn --> has2{"synthesizer bindado"}
    has2 -->|não| csm["_consolida_sem_membros via _orch_artifact"]
    has2 -->|sim| sp
    has -->|sim| sp["_spawn: ThreadPool, _uma_lente por membro"]
    sp --> lente["_material_da_lente: tools ou pré-injeção"]
    lente --> est{"converge-decision-matrix e json_schema"}
    est -->|sim| sj["_spawn_structured + render_matrix"]
    sj -->|"falha"| tx
    est -->|não| tx["_chama_em_texto: complete ou complete_tools"]
    sj --> contr["PhaseContribution"]
    tx --> contr
    contr --> any{"contribs vazias"}
    any -->|sim| none["artefato None, fase pulada"]
    any -->|não| cons{"phase.consolidate"}
    cons -->|"none"| cr["_compile_record, sem LLM"]
    cons -->|"record"| rec["_consolidate_record: cabeçalho LLM + registro verbatim"]
    cons -->|"transpose"| tr{"_transpose_units achou unidades"}
    tr -->|sim| trc["_consolidate_transpose + _merge_transpose"]
    tr -->|não| sz
    cons -->|"synthesize"| sz["_consolidate: consolidação LLM"]
    fr --> art["PhaseArtifact"]
    sy --> art
    rrc --> art
    csm --> art
    cr --> art
    rec --> art
    trc --> art
    sz --> art
    art --> onp["on_phase + timing phase_total"]
    onp --> gate{"phase.gate e gate_pause"}
    gate -->|sim| pause["status paused, retorna sem entregável"]
    gate -->|não| next["próxima fase"]
    next --> start
    start -->|"fim do laço"| deliv["_monta_o_entregavel: build_deliverable + quality gate"]
    deliv --> fim["SessionResult: running ou degraded"]
```

#### (c) Como o loader monta squad, receita e dossiê

```mermaid
flowchart TD
    slug["squad_slug"] --> sp["_squad_path"]
    sp --> nested{"SQUADS_DIR/slug/manifest.yaml existe"}
    nested -->|sim| y1["lê manifest.yaml"]
    nested -->|não| y2["lê SQUADS_DIR/slug.yaml"]
    y1 --> ls["load_squad: yaml.safe_load"]
    y2 --> ls
    ls --> sq["Squad: members SquadMemberBinding, quality_gate QualityGate, posture, context, synthesizer"]
    sq --> lr["load_recipe squad.recipe"]
    lr --> rf["CREW_SKILL_DIR/engine/session-recipes/recipe.md"]
    rf --> fm["_split_frontmatter"]
    fm --> roles["RecipeRole por roles"]
    fm --> ph["RecipePhase por phases"]
    ph --> norm["normalizadores: _inject, _inject_record, _inject_direct, _inject_prior, _inject_lens, _consolidate, _units, _unit_label, _per_unit, _example, _phase_level, _field_notes"]
    norm --> rcp["Recipe"]
    sq --> la["load_agent por membro"]
    la --> af["CREW_SKILL_DIR/library/agents/slug.md"]
    af --> ag["Agent: persona = corpo do md"]
    ag --> bd["CrewRunner._build_dossiers"]
    bd --> mode{"DOSSIER_MODE"}
    mode -->|"declared"| dec["dossier.resolve: parse_declared da tabela Seus dossiês"]
    dec --> bind["filtra pelo dossier do manifesto, aplica limit"]
    bind --> rd["_read + _strip_noise por slice, cap por arquivo e cap por agente"]
    rd --> inj["DossierInjection declared"]
    mode -->|"legacy"| leg["dossier._legacy"]
    leg --> ld["loader.load_dossier: pasta inteira, INDEX primeiro, caps"]
    ld --> inj2["DossierInjection legacy"]
    rcp --> prim["load_primitive por fase, lru_cache"]
    prim --> pf["CREW_SKILL_DIR/engine/session-primitives/slug.md"]
    pf --> pm["Primitive: mode, record_unit, budget_per_unit"]
```

---

### Achados relevantes

1. **I/O síncrono de disco dentro de rotas `async`.** `create_session_v2` é `async def` e chama `loader.load_squad(body.squad)` (leitura de arquivo + `yaml.safe_load`) direto no event loop (`v2/routes/sessions.py:405`). `rerun_session_v2` faz o mesmo via `_trilhos_da_receita` → `load_squad` + `load_recipe` (`sessions.py:498`, `137-138`). Nenhum dos dois usa `asyncio.to_thread`. O custo por chamada é pequeno, mas bloqueia o loop.
2. **`squad` do corpo da requisição vira caminho de arquivo sem validação.** `CreateSessionV2.squad: str` (`sessions.py:109`) vai direto para `_squad_path`, que monta `os.path.join(config.SQUADS_DIR, f"{slug}.yaml")` (`loader.py:339-342`). Nem o loader nem o modelo barram `..` ou `/`. Ao contrário, `read_slice_for_reader` tem lista de permissão de forma (`dossier.py:245-247`). O alcance é limitado a arquivos `*.yaml` e `*/manifest.yaml`.
3. **Manifesto malformado vira 500, não 404/422.** A rota só captura `FileNotFoundError` (`sessions.py:406`), mas `load_squad` levanta `KeyError` em `data["name"]`/`data["recipe"]` (`loader.py:360-361`), e `yaml.YAMLError` também não é tratado. O mesmo acontece em `load_recipe` com `p["id"]` (`loader.py:277`).
4. **O cancelamento não alcança o debate nem o entregável.** Os únicos checkpoints são `run` (`runner.py:1227`), `_uma_lente` (2330) e `one_medido` (2431). `_run_round_robin`/`_uma_fala` (2513-2524) e `_monta_o_entregavel` (síntese + quality-gate + reparo, chamado em 1265) não checam `_raise_if_cancelled`. Um `POST /cancel` durante o debate ou a montagem do entregável só é atendido no fim dessas etapas, que gastam LLM. Além disso, em `_spawn` o `with ThreadPoolExecutor` (2443) espera as lentes que já estão em voo terminarem antes de propagar a exceção.
5. **Estado global de processo.** `cancel._requested`/`_lock` (`cancel.py:18-19`) e `timing._lock`/`_PATH` (`timing.py:45-52`, um só arquivo `data/timing.jsonl` com append sob lock e sem rotação) são globais. O `@lru_cache(maxsize=64)` de `load_primitive` (`loader.py:232`) nunca é invalidado: mudanças nas primitivas exigem restart, enquanto receitas, agentes e manifestos são relidos do disco a cada sessão (sem cache).
6. **Escrita concorrente sem lock em `_provider_cache`.** `_provider_for` lê e escreve `self._provider_cache` (`runner.py:2945-2961`) e é chamado de dentro das worker threads (`_uma_lente` → `runner.py:2338`). Não há lock, ao contrário de `_opened_refs` (2004). Na prática, o pior caso é construir o mesmo provider duas vezes. Ao falhar, o spec fica em cache com o provider default (2961) pelo resto da instância.
7. **Exceções engolidas (fail-soft deliberado, mas silencioso em alguns casos).**
   - `timing.record`: `except Exception` → `logger.debug` (`timing.py:77-78`).
   - `loader.list_squads`: `except Exception: continue` (`loader.py:439`).
   - `loader.load_dossier`: `except OSError: continue` (`loader.py:396`).
   - `_spawn_tools` (`runner.py:1995`), `_tenta_estruturado` (2159), `_judge_provider` (1449), `_binda_synthesizer` (1546) e `_provider_for` (2948) usam `except Exception` com warning.
   - `_chama_a_lente` (2205), `_uma_fala` (2479), `_orch_call` (3006) e `answer` (3045) transformam a exceção em texto `_(… indisponível: {exc})_`, que entra no artefato. A mensagem crua do SDK vai parar no conteúdo da sessão. Erros terminais escapam via `raise_if_terminal`.
8. **Código morto ou caminhos inalcançáveis em produção.**
   - `_cap_context` (`runner.py:470`) não tem chamador.
   - `CrewRunner.answer` (3027) não tem chamador. O próprio comentário admite: "Não há rota v2 para este método hoje" (3038-3039).
   - `loader.list_squads` (425) não tem chamador em src.
   - `config.llm_timeout`/`synth_timeout`/`_com_fila` (`v2/config.py:237-268`) não têm chamador.
   - A rota sempre passa `gate_pause=None` e `on_token=None` (`sessions.py:316, 314`). Por isso a pausa HITL (`runner.py:1157-1161`) e o streaming de tokens (`_token_delta`, 2979) nunca disparam pela v2.
   - O construtor é chamado só com `tenant_id`/`user_id` (`sessions.py:284`). O override por fase (`phase_models`) e o `synth_model` ficam sem uso.
   - `_build_verify_fn(source=…)` nunca recebe `source` em src.
9. **`v2/config.py` duplica o `config` de topo com defaults e diverge dele.** O provider LLM lê o `config` de topo (`llm/provider.py:22`), não o da v2. Por isso as constantes de provider da v2 (`LLM_TIMEOUT`, `OLLAMA_*`, `GROQ_*`, `OPENAI_*`, `ANTHROPIC_*`, `SERVICE_TIER*` etc., `v2/config.py:37-280`) não têm leitor. Divergências concretas:
   - `v2.config.active_model()` não mapeia `azure` (`v2/config.py:285-290`), enquanto o de topo mapeia (`config.py:476`). Com `CREW_LLM_PROVIDER=azure`, `_modelos_efetivos` grava `models_effective.geral = "azure:azure"` (`sessions.py:126`).
   - `v2.config.SQUADS_DIR` tem default `<app>/crew_data/squads`, independente de `CREW_SKILL_DIR` (`v2/config.py:310-312`). No topo, ele é derivado de `CREW_SKILL_DIR` (`config.py:498`), então os dois podem apontar para pastas diferentes.
10. **A v2 lê o corpus só do disco.** `loader` abre arquivos em `CREW_SKILL_DIR`/`SQUADS_DIR` (`loader.py:236, 260, 317, 339-342, 386`). Não passa por `corpus_source`/`store_corpus`, como admite o comentário da rota (`sessions.py:401-403`). A flag de fonte do corpus da v1 não afeta a v2.
11. **Comentário desatualizado em `models.py`.** `RecipePhase.artifact` diz "NÃO consumido pelo runner" (`models.py:62-63`), mas o runner o copia para `PhaseArtifact.artifact` (`runner.py:1639, 2540, 2936`), e ele alimenta o corpus de grounding (`runner.py:789`).
12. **Acoplamento a símbolo privado.** `CrewRunner._load_rubric` importa `methods._FRONTMATTER` (`runner.py:1482`), e `toolbox._arma_metodos` usa `methods_mod._DECLARACAO` (`toolbox.py:269`).


## Parte 3 — Motor v2: entregável, verificação e auditoria

> Escopo: `pkg/v2/engine/deliverable.py` (3953 linhas), `pkg/v2/engine/verification.py` (1065), `pkg/v2/engine/audit.py` (128), `pkg/v2/engine/audit_render.py` (1145). Commit `e73c36ef`, branch `develop`. `pkg/` = `apps/api-ai-squad/src`.
>
> **Convenção da coluna "Chamado por".** Levantada por AST/grep em `src/` e `scripts/` (sem `tests/`). Homônimos do motor v1 (`pkg/engine/deliverable.py`, `pkg/engine/verification.py`) e do `timing.record` foram descartados — são outras funções. Abreviação usada para não repetir a cadeia até a rota:
>
> **⟶ R** = `runner.CrewRunner._monta_o_entregavel` (runner.py:1005) ← `CrewRunner.run` (runner.py:1164, chamada em 1265) ← `v2/routes/sessions._run_session_v2` (sessions.py:245, em `threading.Thread`) ← handlers **`create_session_v2`** (`POST /squad/v2/sessions`, sessions.py:384) e **`rerun_session_v2`** (`POST /squad/v2/sessions/{sid}/rerun`, sessions.py:458).
>
> **⟶ G** = `runner.CrewRunner._build_verify_fn._verify` (runner.py:1319), o callback `verify_fn` que `build_deliverable` recebe; também chamado direto por `_monta_o_entregavel` (runner.py:1077) no fallback markdown. Chega às mesmas rotas de **⟶ R**.

---

### `pkg/v2/engine/deliverable.py`

> **Papel.** Constrói o entregável final de uma sessão v2: estrutura o JSON do readout por fragmentos (uma chamada de LLM por chave de topo do `<template>.context.json`), coage/normaliza contra o exemplo (anti-confabulação: campo sem fonte vira `"não disponível"`), reconcilia em Python a matriz de decisão, o ranking, os cards e os nomes, roda três "dentes" determinísticos (integridade da matriz, contrato do mapa de crise, régua de fonte) e o quality-gate (`verify_fn`), faz no máximo um ciclo de reparo, calcula a degradação e renderiza o template Jinja (`autoescape=True`) em HTML. Devolve `models.Deliverable(html, degraded, degraded_reason, panel_ok, panel_total, missing_slots, data)` ou `None` (sem template, template ausente ou render falhou → o runner cai no readout markdown).
>
> **Dependências.** `jinja2` (Environment/FileSystemLoader/ChainableUndefined), `v2.config` (`CREW_SKILL_DIR`, `SYNTH_PRIOR_*`, `SYNTH_MAX_TOKENS`), `v2.engine.audit` (eventos `synthesis`, `repair`, `deliverable`), `v2.engine.timing` (eventos `synthesis`, `repair`), `v2.engine.dossier.slice_title`, `v2.engine.models` (`Deliverable`, `PhaseArtifact`, `Recipe`, `Squad`), `llm.provider` (`NO_DASH_RULE`, `LLMProvider`, `medindo`, `raise_if_terminal`), `llm.usage` (`OP_SYNTHESIS`, `UsageIdentity`). Import tardio de `v2.engine.verification.VERDICT_RULES` (linhas 3377 e 3470) para evitar ciclo — `verification` importa `_cap_prior`/`_extract_json` daqui (verification.py:23).
>
> **API pública consumida fora do módulo:** `build_deliverable`, `SCORE_FORMULA`, `SCORE_FORMULA_PESOS` (runner.py:29) e `_cap_prior`, `_extract_json` (verification.py:23).

#### Funções do módulo

##### 1. Render: filtros e ambiente Jinja

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_clean_refs(value)` | 85 | Filtro Jinja `clean_refs`: remove `[fonte: …]` da prosa, converte `[premissa: X]` em `(premissa: X)`, cola espaço órfão antes de pontuação e colapsa espaços. Não-string passa intacto. | Nenhum (puro). Usa o `_PREMISSA_TAG_RE` global vigente em runtime (ver Achados). | `_jinja_env` (registrado como filtro); templates |
| `_lens_rank(nome)` | 103 | Posição de leitura de um critério pela ordem `_LENS_ORDER` (cliente, crescimento, viabilidade, parceria, regulatória, setorial), por radical sem acento; desconhecido vai ao fim. | Puro | `_committee_order` |
| `_committee_order(criterios)` | 115 | Filtro Jinja `committee_order`: devolve `(índice original, critério)` ordenado por `_lens_rank` (sort estável), preservando o índice para a célula posicional. | Puro | `_jinja_env` (filtro); templates |
| `_jinja_env(searchpath)` | 128 | Cria/recupera (cache `_jinja_envs`) um `Environment` com `FileSystemLoader`, `ChainableUndefined`, `autoescape=True` e os dois filtros acima. | Muta o cache de módulo `_jinja_envs` | `build_deliverable` |

##### 2. Arquivos do skill (disco)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_skill_path(rel)` | 151 | Junta `config.CREW_SKILL_DIR` com o caminho relativo `a/b/c`. | Puro | `_load_context_example`, `build_deliverable` |
| `_load_context_example(rel)` | 155 | Lê o companheiro `readout-x.context.json` do template `readout-x.html`; `None` se não existe. | Lê arquivo JSON do disco | `build_deliverable` |
| `_fontes_do_disco()` | 164 | Conjunto de todos os `.md` de `library/knowledge/dossiers/*/`, nas formas `arquivo.md` e `slug/arquivo.md`. `OSError` → `set()`. | Lista diretórios do disco | `build_deliverable` (vira `m.fontes_do_disco`, linha 3881) |

##### 3. JSON tolerante do LLM e cortes do prior

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_loads_lenient(candidate)` | 189 | `json.loads`; se falhar, remove vírgula sobrando antes de `}`/`]` e tenta de novo. | Puro (pode levantar `JSONDecodeError`) | `_extract_json` |
| `_fim_do_objeto(s, start)` | 198 | Varre a partir de `{` contando profundidade e ignorando chaves dentro de strings (com escape); devolve índice do `}` que fecha ou `None`. | Puro | `_extract_json` |
| `_extract_json(text)` | 233 | Remove cercas ```` ``` ````; tenta `json.loads` na resposta inteira; senão recorta o primeiro objeto balanceado via `_fim_do_objeto`. Levanta `ValueError` se não há JSON ou não fecha. | Puro (levanta) | `_structure_fragment`; `verification._le_uma_amostra`; `verification.ground_claims` |
| `_cap(text, max_chars)` | 284 | Trunca pelo fim e acrescenta `\n[…]`. | Puro | `_cap_prior`, `_focused_prior`, `_foco_da_decisao` |
| `_cap_prior(text, secoes)` | 292 | Divide o prior pelos cabeçalhos reais `\n## <fase>\n` (ou heurístico `\n## `), corta cada parte em `SYNTH_PRIOR_SECTION_MAX_CHARS`, redistribui fatia justa se a soma passa `SYNTH_PRIOR_MAX_CHARS` (só com `secoes`) e aplica o corte total. | Lê `config` | `build_deliverable`; `verification._build_user`; `verification.corpus_para_grounding` |

##### 4. Esqueleto, merge, coerção e normalização anti-confabulação

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_skeleton(example)` | 345 | Mesma estrutura do exemplo com folhas `None` e listas vazias. | Puro | `_finaliza` |
| `_merge(base, over)` | 354 | Deep-merge: dict por chave; lista/escalar do `over` substitui (salvo `None`). | Puro (cria dicts novos) | `_finaliza`, `_run_wave` |
| `_coerce_num(value)` | 376 | Número ou string numérica (`"80%"`, `"4,5"`) → int/float; bool e resto → `None`. | Puro | `_coerce` |
| `_is_empty(value)` | 391 | `True` para `None`, string em branco, ou dict/lista com todas as folhas vazias. | Puro | `_coerce_lista` |
| `_coerce_lista(tmpl, value)` | 405 | Embrulha item único em lista, coage cada item pelo `tmpl`; descarta itens vazios, exceto em lista numérica posicional (células). | Puro | `_coerce` |
| `_coerce_bool(value)` | 424 | Converte `"sim"/"true"/"1"…` em bool. | Puro | `_coerce` |
| `_e_eco_do_hint(example, value)` | 432 | `True` se o valor é cópia literal de um exemplo com ≥30 chars (o modelo copiou a instrução). | Puro | `_coerce_folha_de_prosa` |
| `_coerce_folha_de_prosa(example, value)` | 445 | Folha de texto: não-string ou eco do hint → `None`. | Puro | `_coerce` |
| `_coerce(example, value, key)` | 460 | Alinha recursivamente o JSON do LLM à forma do exemplo: chave numérica (`_NUMERIC_KEYS`) só vira número se o exemplo não é string; dict/lista/bool/número/texto por tipo do exemplo. | Puro | `_coerce_lista`, `_finaliza`, `build_deliverable` (linha 3823, cálculo do vencedor da 1ª onda) |
| `_normalize(value, missing, path)` | 487 | Troca `None`/string vazia por `"não disponível"` e registra o path em `missing`. | Muta a lista `missing` recebida | `_finaliza` |

##### 5. Campos opcionais do contrato

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_e_opcional(path, opcionais)` | 529 | Remove índices `[n]` do path e testa pertença ao conjunto de opcionais. | Puro | `_finaliza` |
| `_paths_opcionais(example)` | 534 | Lê a lista `_opcionais` do `.context.json`; ausente/malformada → vazio. | Puro | `_finaliza` |

##### 6. Vencedor único e reconciliação numérica (decisão, ranking, cards)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_name_tokens(name)` | 578 | Tokens alfanuméricos minúsculos de um nome. | Puro | `_names_match`, `_member_match` |
| `_names_match(a, b)` | 584 | Casamento fuzzy de nomes de conceito: discriminadores curtos (≤2 letras, exceto stopwords de 2) têm de bater; depois ≥50% dos tokens longos do menor no outro. Função interna `_disc` (599). | Puro | 12 pontos: `_alinha_score_ao_total`, `_matriz_na_ordem_do_ranking._pos_no_ranking`, `_marca_uma_vencedora`, `_herda_da_matriz`, `_herda_do_ranking`, `_sem_prefixo_de_cluster`, `_alvos_da_matriz`, `_linha_da_matriz`, `_entrada_de_ranking`, `_card_do_conceito`, `_cards_faltantes`, `_repara_headline` |
| `_vencedora_da_decisao(d)` | 615 | Vencedora pela seção `decisao`: maior `score` do ranking → flag `vencedora` → maior `total` da matriz. | Puro | `_winner_name` |
| `_winner_name(analysis)` | 635 | Vencedor: `_vencedora_da_decisao`, senão card de `conceitos` com `rank == 1`. | Puro | `_reconcile_decisao`, `build_deliverable` |
| `_total_da_linha(cels, pesos, criterios)` | 653 | Total de uma linha: Σ nota×peso se todos os pesos são numéricos; senão `round(100·Σ/(5·n))`; `None` se células não casam com critérios. | Puro | `_recomputa_totais` |
| `_recomputa_totais(matriz, pesos, criterios)` | 674 | Sobrescreve `row["total"]` de cada linha com células numéricas. | Muta as linhas da matriz | `_reconcile_decisao` |
| `_alinha_score_ao_total(ranking, matriz)` | 687 | Copia o total recomputado para `score` do item do ranking de mesmo nome. | Muta o ranking | `_reconcile_decisao` |
| `_chave_de_ordem(r)` | 701 | Chave de ordenação: score desc, desempate impacto desc e esforço asc; sem score no fim. | Puro | `_reconcile_decisao` (`ranking.sort`) |
| `_matriz_na_ordem_do_ranking(matriz, ranking)` | 722 | Reordena a matriz pela posição do nome no ranking (função interna `_pos_no_ranking`, 732). | Puro (nova lista) | `_reconcile_decisao` |
| `_marca_uma_vencedora(winner, *listas)` | 741 | Em cada lista, marca `vencedora=True` só na primeira linha que casa com o vencedor; as demais `False`. | Muta as linhas | `_reconcile_decisao` |
| `_reconcile_decisao(analysis)` | 753 | Pipeline determinístico da decisão: recomputa totais, alinha scores, ordena ranking, reordena matriz (só se 100% dicts), marca UMA vencedora; devolve o nome. | Muta `analysis["decisao"]` | `_finaliza` |
| `_herda_da_matriz(card, matriz, criterios)` | 781 | Card herda `score` (=total) e `lentes` (=células, se as contagens fecham) da linha de mesmo nome. | Muta o card | `_reconcile_conceitos` |
| `_herda_do_ranking(card, ranking)` | 807 | Card herda `rank` (posição 1-based), `impacto`, `esforco` do ranking. | Muta o card | `_reconcile_conceitos` |
| `_rank_do_card(c)` | 819 | Chave de ordenação dos cards (sem rank → 9999). | Puro | `_reconcile_conceitos` (`sort`) |
| `_reconcile_conceitos(analysis)` | 826 | Alinha cada card de `conceitos` à matriz/ranking e ordena por rank. No-op sem `conceitos`+`decisao`. | Muta `analysis["conceitos"]` | `_finaliza` |

##### 7. IDs de cluster (`G<n>`) e legenda

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_cluster_id_sub(texto, id_para_nome)` | 856 | Troca `G<n>` pelo nome canônico, engolindo o eco quando o nome já vem logo depois; id sem legenda fica intacto (função interna `_rep`, 871). | Puro (compila regex por chamada) | `_mapeia_ids_na_prosa._prosa`, `_apply_cluster_legend.sub` |
| `_nomes_canonicos(analysis)` | 883 | Nomes dos cards de `conceitos` + `decisao.eliminados[].conceito`. | Puro | `_reconcile_recomendacao` |
| `_sem_prefixo_de_cluster(valor, canonicos, id_para_nome)` | 898 | Remove prefixo `G<n>,` de campo estruturado quando o resto casa com um nome canônico, e aprende o par id→nome. | Muta `id_para_nome` | `_reconcile_recomendacao` |
| `_mapeia_ids_na_prosa(rec, id_para_nome)` | 919 | Aplica a troca em `principal`, `racional`, `plano_de_acao[].acao`, `primeira_acao.acao`, `criterio_de_sucesso.hipotese` (função interna `_prosa`, 930). | Muta `rec` | `_reconcile_recomendacao` |
| `_reconcile_recomendacao(analysis)` | 944 | Normaliza nomes em `recomendados/descartados[].conceito` e `plano_de_acao[].oportunidade`, depois mapeia ids na prosa. | Muta `analysis["recomendacao"]` | `_finaliza` |
| `_legenda_do_artefato(texto, legenda)` | 988 | Extrai pares id→nome de um artefato nos formatos `### Nome` + `**id:** G1` e `## G1, Nome` (primeira aparição vence). | Muta `legenda` | `_cluster_legend` |
| `_cluster_legend(artifacts)` | 1013 | Legenda da sessão inteira a partir de todos os artefatos. | Puro | `build_deliverable` |
| `_troca_campos(bloco, campos, sub)` | 1034 | Aplica `sub` nos campos nomeados de um dict. | Muta `bloco` | `_apply_cluster_legend`, `_legenda_nos_riscos`, `_legenda_na_recomendacao` |
| `_troca_todo_valor(bloco, sub)` | 1041 | Aplica `sub` em todo valor de um dict (seções 100% prosa). | Muta `bloco` | `_apply_cluster_legend` |
| `_legenda_nos_riscos(ri, sub)` | 1048 | Troca na prosa de `riscos.por_conceito[]` e `premissas_criticas`. | Muta `ri` | `_apply_cluster_legend` |
| `_legenda_na_recomendacao(rec, sub)` | 1057 | Troca na prosa de `recomendacao` (principal, racional, itens, primeira ação, critério). | Muta `rec` | `_apply_cluster_legend` |
| `_apply_cluster_legend(analysis, legenda)` | 1068 | Aplica a legenda só nos campos de prosa declarados (`_PROSA_DE_*`), nunca nos de nome/join (função interna `sub`, 1078). | Muta `analysis` | `_finaliza` |

##### 8. Dente determinístico da matriz de decisão

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_nome_da_linha(row)` | 1094 | Nome da linha (`ideia`) truncado a 48 chars, ou `"?"`. | Puro | `_defeito_da_linha`, `_matrix_integrity_defect` |
| `_defeito_dos_pesos(criterios)` | 1099 | Acusa pesos parcialmente numéricos. | Puro | `_matrix_integrity_defect` |
| `_defeito_da_linha(row, criterios)` | 1112 | Acusa linha sem células/total numéricos ou com célula fora de 1–5. | Puro | `_matrix_integrity_defect` |
| `_matrix_integrity_defect(analysis, expected)` | 1129 | Descrição curta (até 3 defeitos) da matriz/ranking quebrados; decisão vazia só acusa se `expected`. `""` = íntegra. | Puro | `_ensure_decisao`, `_roda_o_gate`, `_reconfere` |

##### 9. Aviso de sizing (premissa `A × B × C` que não fecha)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_numero_ptbr(bruto, sufixo)` | 1189 | Número pt-BR com sufixo (`mil`, `milhões`, `bi`, `%`) → float. | Puro | `_produto_da_cadeia`, `_valores_anunciados` |
| `_produto_da_cadeia(premissa)` | 1205 | Produto de uma cadeia de ≥3 fatores todos parseáveis e positivos; senão `None`. | Puro | `_avisos_do_conceito` |
| `_valores_anunciados(sizing)` | 1226 | Valores `R$` do texto do sizing, fora das tags. | Puro | `_avisos_do_conceito` |
| `_avisos_do_conceito(c)` | 1232 | Aviso quando nenhum valor anunciado bate (±5%) com o produto de alguma premissa. | Puro | `_sizing_premissa_avisos` |
| `_sizing_premissa_avisos(analysis)` | 1254 | Avisos de todos os cards com `sizing` string. | Puro | `_contexto_do_template` (só log + `avisos_deterministicos`; não reprova) |

##### 10. Grade do mapa de impactos (crisis-committee)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_fold_txt(v)` | 1279 | ASCII minúsculo sem acento. | Puro | `_canon_enum`, `_mapa_integrity_defect` |
| `_canon_enum(value, options)` | 1283 | Reduz prosa ao enum canônico quando exatamente um aparece; ambíguo fica intacto. | Puro | `_normalize_mapa_enums` |
| `_normalize_mapa_enums(analysis)` | 1297 | Canoniza `horizonte`/`severidade`/`probabilidade` de `mapa_impactos[]` e `recomendacao_estrategica.postura`. | Muta `analysis` | `_finaliza` |
| `_defeitos_da_recomendacao_estrategica(re_)` | 1315 | Postura fora do enum; ações prioritárias fora de 3–5; ações incompletas. | Puro | `_mapa_integrity_defect` |
| `_acao_incompleta(a)` | 1340 | Ação sem `acao/responsavel/prazo/esforco` preenchidos. | Puro | `_defeitos_da_recomendacao_estrategica` |
| `_mapa_integrity_defect(analysis, expected)` | 1347 | Dente da crise: 5–8 impactos com enums válidos + defeitos da recomendação estratégica. `""` se `not expected`. | Puro | `_roda_o_gate`, `_reconfere` |

##### 11. Paridade (autoria e completude)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_member_match(a, b)` | 1378 | Casamento ESTRITO de nome de membro (tokens iguais após fold; função interna `_fold`, 1383). | Puro | `_matriz_parity_defect`, `_linha_da_lente`, `_lentes_faltantes`, `_ensure_matriz_parity` |
| `_matriz_parity_defect(analysis, member_names, expected)` | 1392 | Acusa lentes do painel sem linha própria em `matriz_impacto`. | Puro | `_ensure_matriz_parity` |
| `_seed_criterios(d_ex)` | 1414 | Semeia critérios do schema quando são constantes canônicas (≥2 nomes curtos, sem placeholder, sem peso numérico). | Puro | `_criterios_da_decisao` |
| `_conceitos_parity_defect(analysis)` | 1434 | Acusa menos cards em `conceitos` do que linhas na matriz (ou no ranking). | Puro | `_ensure_parity`, `_talvez_reparar` |

##### 12. Régua de fonte (`[fonte: X]` não injetada / inexistente)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_colher_fontes(value)` | 1470 | Todas as tags `[fonte: X]` da estrutura, recursivamente. | Puro | `_fonte_defect` |
| `_e_referencia_de_dossie(tag)` | 1484 | Só tags com forma de arquivo (`termina em .md`, sem espaço) entram na régua. | Puro | `_fonte_defect` |
| `_classifica_fonte(tag, injetadas, disco)` | 1500 | Classe `ok` / `nao_injetada` / `inexistente` + nome-base. | Puro | `_fonte_defect` |
| `_fonte_defect(analysis, fontes_injetadas, fontes_do_disco)` | 1520 | Texto do defeito de fonte; `fontes_injetadas is None` desliga a régua. | Puro | `_roda_o_gate`, `_reconfere` |

##### 13. Lint de superfície

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_lint(value, chave, caminho)` | 1626 | Recursivo: remove tag de proveniência no início do valor; em chaves de nome (`_CHAVES_DE_NOME`, fora de `criterio`) remove sufixo `(N)`; aplica `_LINT_SUBS` (prefixo `Cluster N:`, negrito envolvente, tags mutiladas, `Concepto`→`Conceito`, `null`→`não disponível` etc.); cola espaço órfão. | Puro (novas estruturas) | `_finaliza` |

##### 14. Claims fortes para o grounding

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_claim_txt(v)` | 1660 | Texto não vazio e diferente de `"não disponível"`, ou `None`. | Puro | `_claims_da_recomendacao`, `_claims_da_recomendacao_estrategica`, `_claims_dos_scores`, `_claims_dos_sizings`, `_texto_do_risco` |
| `_claims_da_recomendacao(analysis)` | 1666 | Headline + racional em `sintese`, `recomendacao` ou `veredito`. | Puro | `_extract_claims` |
| `_claims_da_recomendacao_estrategica(analysis)` | 1683 | Postura + síntese executiva e custo de inação (crise). | Puro | `_extract_claims` |
| `_claims_dos_scores(analysis)` | 1703 | `Score na matriz: «ideia» = N` para o ranking. | Puro | `_extract_claims` |
| `_claims_dos_sizings(analysis)` | 1716 | Sizing de cada card (string ou `{estimativa}`). | Puro | `_extract_claims` |
| `_texto_do_risco(r)` | 1733 | Texto do risco (string ou `{risco}`). | Puro | `_claims_do_plano`, `_claims_por_conceito` |
| `_claims_do_plano(analysis)` | 1738 | `plano.riscos[]` (workshop). | Puro | `_claims_dos_riscos` |
| `_claims_por_conceito(analysis)` | 1750 | `riscos.por_conceito[]` nas dimensões regulatório/mercado/técnico. | Puro | `_claims_dos_riscos` |
| `_claims_dos_riscos(analysis)` | 1764 | Concatena as duas formas de risco. | Puro | `_extract_claims` |
| `_extract_claims(analysis)` | 1769 | Junta todas as famílias e corta em `_CLAIM_CAP = 10`. | Puro | `_roda_o_gate`, `_reconfere` |

##### 15. Ponte com o verificador (projeção)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_call_verify(verify_fn, text, claims)` | 1784 | Chama `verify_fn(texto, claims)` se a assinatura aceita 2+ parâmetros, senão `verify_fn(texto)`. | Executa o callback (LLM do juiz via **⟶ G**) | `_roda_o_gate`, `_reconfere` |
| `_projection(meta, analysis)` | 1794 | Texto que o juiz vê: cabeçalho (squad, desafio) + cada seção da análise como `## chave` + JSON indentado; anexa `_legenda_da_matriz` após `decisao`. | Puro | `_roda_o_gate`, `_reconfere` |
| `_legenda_da_matriz(decisao)` | 1818 | Legenda C1…Cn dos critérios, fórmula do score e a conta linha a linha com o total declarado. | Puro | `_projection` |

##### 16. Inventário de fontes navegáveis (chip do leitor)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_strings_de(valor)` | 1886 | Gerador de todas as strings da análise. | Puro | `_inventario_de_fontes` |
| `_rotulo_do_filename(ref)` | 1898 | Rótulo derivado do nome do arquivo (último recurso). | Puro | `_rotulo_de_fonte` |
| `_titulos_do_disco()` | 1912 | `{arquivo.md → título}` lendo cada slice de dossiê com `dossier.slice_title`. | Lê todos os `.md` dos dossiês (uma vez por build) | `_inventario_de_fontes` |
| `_sem_acento(s)` | 1945 | Remove diacríticos. | Puro | `_rotulo_curto` |
| `_rotulo_curto(titulo, dossie)` | 1951 | Corta o título no travessão: se o 1º segmento é o próprio dossiê, devolve o resto; senão o 1º segmento. | Puro | `_rotulo_de_fonte` |
| `_rotulo_de_fonte(ref, titulos)` | 1977 | Rótulo humano: título do disco (curto) ou derivado do filename. | Puro | `_referencia_navegavel` |
| `_refs_da_citacao(valor)` | 2005 | Separa citação composta por `;`, remove prefixo `fonte:`/`premissa:` e descarta G-ids. | Puro | `_inventario_de_fontes` |
| `_referencia_navegavel(ref, titulos)` | 2017 | Dict do chip: `id`, `rotulo`, `ref`, `dossie`, `arquivo`, `tipo` (`dossie`/`registro`), `ancora=None`. | Puro | `_inventario_de_fontes` |
| `_ancora_nos_artefatos(vistos, artifacts)` | 2039 | Preenche `ancora` com o primeiro artefato cujo texto contém a referência. | Muta `vistos` | `_inventario_de_fontes` |
| `_inventario_de_fontes(analysis, artifacts)` | 2053 | Lista ordenada por primeira aparição das fontes citadas, como referências navegáveis. Vai para `data.fontes`, consumida pela rota `GET /squad/v2/knowledge/...` (knowledge.py). | Lê disco (via `_titulos_do_disco`) | `_contexto_do_template` |

##### 17. Meta e prompt da estruturação

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_build_meta(squad, challenge, member_names)` | 2074 | Meta derivada em Python: squad, pergunta, orquestrador, data por extenso, timestamp UTC, membros com lente `p1…p6`. | Lê relógio | `build_deliverable` |
| `_hint_for(key, schema)` | 2400 | Hint da seção (`_SECTION_HINTS`); `bastidores` com `leitura_setorial` usa `_HINT_BASTIDORES_COMITE`. | Puro | `_section_prompt` |
| `_section_prompt(challenge, fragment, prior, members, extra)` | 2408 | Monta o prompt do fragmento com PREFIXO ESTÁVEL (desafio + registros) e parte volátil (chaves, hints, membros reais, regra de lastro, `<schema>`). | Puro | `_structure_fragment` |
| `_pick_fragment(parsed, fragment)` | 2487 | Extrai só as chaves de topo pedidas; aceita miolo sem a chave de topo quando o fragmento é único e as chaves batem. | Puro | `_structure_fragment` |

##### 18. Proveniência, auditoria do prompt e chamada ao LLM

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_proveniencia()` | 2506 | Dict memoizado com sha256[:12] do próprio arquivo e os caps de `config`. | Lê `__file__` uma vez; muta global `_PROVENIENCIA` | `_grava_prompt` |
| `_grava_prompt(sessao, alvo, system, user, tentativas, ok, extra_chars)` | 2536 | Registra evento `synthesis` com prompt literal, sha16, chars, tentativas e proveniência. Só com `audit.enabled()`; fail-soft. | Escreve no JSONL de auditoria | `_structure_fragment` |
| `_structure_fragment(synth_provider, challenge, fragment, prior, members, extra, conta_tentativas, sessao, usage_id)` | 2568 | Estrutura um fragmento: até `_SYNTH_RETRIES + 1 = 2` chamadas `synth_provider.complete`, dentro de `medindo(...OP_SYNTHESIS...)`; parse com `_extract_json` + `_pick_fragment`. Erro terminal do provider sobe (`raise_if_terminal`); demais falhas retentam; retorna `{}` se esgotar. | Chamada LLM; telemetria de uso; auditoria; callback `conta_tentativas` | `_run_wave._timed_fragment`, `_linha_da_matriz`, `_card_do_conceito`, `_linha_da_lente` |

##### 19. Foco do prior, telemetria de reparo e paralelismo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_sem_foco(fragment, full_capped)` | 2672 | Devolve o prior completo e loga que o fragmento não tem fonte focada. | `logger.info` | `_focused_prior` |
| `_conta_altas(verification)` | 2695 | Conta itens `alta` do veredito. | Puro | `_registra_reparo`, `_talvez_reparar` |
| `_registra_reparo(*, session_id, motivo, dur_s, fragmentos, antes, n_altas_antes, depois)` | 2704 | Evento `repair` com veredito antes/depois, itens alta e `converteu` (`None` sem veredito anterior). | `timing.record`; `audit.record` (se ligado); `logger.info` | `_talvez_reparar` |
| `_focused_prior(fragment, artifacts, full_capped)` | 2756 | Prior só das fases (`a.primitive`) mapeadas em `_SECTION_SOURCES` para TODAS as chaves do fragmento; senão `_sem_foco`. Desligável por `config.SYNTH_PRIOR_FOCUS`. | Lê `config` | `_run_wave._timed_fragment`, `_foco_da_decisao`, `_ensure_parity`, `_ensure_matriz_parity` |
| `_map_ordered(fn, items, workers)` | 2791 | Map preservando ordem; `workers>1` usa `ThreadPoolExecutor`. Todos os chamadores usam o default (série). | Threads se `workers>1` | `_ensure_decisao`, `_ensure_parity`, `_ensure_matriz_parity` |

##### 20. Finalização da análise

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_finaliza(raw_analysis, example, cluster_legend)` | 2811 | `raw` → análise final: `_skeleton`+`_merge` → `_coerce` → `_lint` → `_reconcile_decisao` → `_reconcile_conceitos` → `_reconcile_recomendacao` → `_apply_cluster_legend` → `_normalize_mapa_enums` → `_normalize`; filtra opcionais de `missing`. Devolve `(analysis, missing, winner)`. | Puro em relação ao `raw` (trabalha numa cópia via `_merge`) | `_Montagem.finaliza` |

##### 21. Fallback da decisão em fatias (linha a linha)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_linha_aproveitavel(r, n_cols)` | 2887 | Linha com nome e `n_cols` células numéricas em 1–5. | Puro | `_ensure_decisao`, `_linha_da_matriz` |
| `_alvos_da_matriz(analysis, boas)` | 2897 | Nomes dos cards sem linha boa na matriz (teto 6). | Puro | `_ensure_decisao` |
| `_foco_da_decisao(artifacts, frag, capped_prior)` | 2912 | Insumo da linha: contribuições cruas da fase `converge-decision-matrix` + consolidado; sem a fase, `_focused_prior`. | Puro | `_ensure_decisao` |
| `_linha_da_matriz(nome, *, m, frag, foco, n_cols, lentes, boas, alvos)` | 2936 | Estrutura UMA linha da matriz pinada no conceito; aceita nome levemente reescrito só se não for eco de outro conceito; zera `total`. | LLM (via `_structure_fragment`); `timing.record` | `_ensure_decisao` (via `partial` + `_map_ordered`) |
| `_ranking_derivado(matriz, d_cur)` | 2988 | Um item de ranking por linha (score `None`), preservando impacto/esforço anteriores. | Puro | `_decisao_reconstruida` |
| `_entrada_de_ranking(linha, anterior)` | 3000 | Monta um item do ranking herdando impacto/esforço do anterior de mesmo nome. | Puro | `_ranking_derivado` |
| `_criterios_da_decisao(d_ex, d_cur)` | 3013 | Critérios semeados do schema, senão os da análise sem `_MISSING`. | Puro | `_ensure_decisao` |
| `_decisao_reconstruida(raw, criterios, matriz, d_cur)` | 3022 | Nova seção `decisao` sobre a existente, sobrescrevendo `criterios`, `matriz`, `ranking`. | Puro | `_ensure_decisao` |
| `_ensure_decisao(m)` | 3037 | Se a matriz é esperada e está quebrada: gera as linhas faltantes uma a uma, reconstrói `raw["decisao"]` e refinaliza. Idempotente. | LLM (N chamadas); muta `m.raw`/`m.analysis` | `build_deliverable`, `_reconfere` |

##### 22. Paridade conceitos × decisão

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_card_do_conceito(nome, *, m, frag, foco, have, rows)` | 3085 | Estrutura UM card pinado no conceito, com a mesma regra de aceite de nome reescrito. | LLM; `timing.record` | `_ensure_parity` |
| `_cards_faltantes(analysis)` | 3130 | `(linhas da decisão, nomes com card, faltantes ≤6)`. | Puro | `_ensure_parity` |
| `_ensure_parity(m)` | 3154 | Se `_conceitos_parity_defect`: gera os cards faltantes um a um, anexa a `raw["conceitos"]` e refinaliza. | LLM; muta `m` | `build_deliverable`, `_reconfere` |

##### 23. Paridade da matriz de impacto (autoria por especialista)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_linha_da_lente(nome, *, m, frag, foco)` | 3192 | Estrutura a linha de UMA lente em `matriz_impacto`, pinada no nome do membro. | LLM; `timing.record` | `_ensure_matriz_parity` |
| `_lentes_faltantes(analysis, member_names)` | 3241 | Linhas que casam com membros e membros sem linha. | Puro | `_ensure_matriz_parity` |
| `_ensure_matriz_parity(m)` | 3260 | Se `_matriz_parity_defect`: gera linhas faltantes, monta a lista na ordem do manifesto (descartando linhas inventadas) e refinaliza. | LLM; muta `m` | `build_deliverable`, `_reconfere` |

##### 24. Ondas de estruturação, gate e reparo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_run_wave(m, wave, extra)` | 3295 | Estrutura um lote de fragmentos em `ThreadPoolExecutor(max_workers=min(4, len))` (função interna `_timed_fragment`, 3307, com `timing.record` por fragmento) e mescla em `m.raw`; devolve quantos voltaram. | LLM em paralelo; threads; muta `m.raw` | `build_deliverable` (2 ondas), `_repara_headline`, `_talvez_reparar` |
| `_itens_alta(verification)` | 3353 | Há item `alta`? | Puro | `_roda_o_gate` |
| `_motivos_de_dimensao(verification)` | 3360 | Frases `dimensão «X» reprovada: obs` para status em `VERDICT_RULES["fail_dimension_statuses"]`. | Import tardio de `verification` | `_talvez_reparar` |
| `_instrucoes_de_reparo(itens, motivos_dim, *, matrix_defect, parity_defect, mapa_defect, fonte_defect)` | 3397 | Texto das correções OBRIGATÓRIAS, anexando a regra violada a cada dente. | Puro | `_talvez_reparar` |
| `_reconfere(m, *, verify_fn, meta)` | 3436 | Pós-reparo: reroda os três `_ensure_*`, depois os três dentes e o juiz. | LLM (fallbacks + juiz) | `_talvez_reparar` |
| `_motivo_da_reprovacao(verification, matrix_defect, mapa_defect, fonte_defect)` | 3455 | Rótulo: dimensões com status `falha` e severidade que reprova + dentes; default `"itens de severidade alta"`. | Import tardio de `verification` | `_roda_o_gate` |
| `_talvez_reparar(m, *, verify_fn, verification, meta, fragments, itens, reproved, matrix_defect, mapa_defect, fonte_defect)` | 3484 | Ciclo ÚNICO de reparo: se reprovado (com itens ou motivos de dimensão) ou algum dente acusa, roda `_run_wave` em TODOS os fragmentos com as correções, refinaliza, `_reconfere` e `_registra_reparo`. Devolve dentes e veredito reconferidos. | LLM (onda inteira + juiz); `logger.info`; telemetria | `_roda_o_gate` |
| `_fragmentos_do_exemplo(example)` | 3537 | Um fragmento por chave de topo dict/list (ignora chaves com `_`); escalares juntos num fragmento. | Puro | `build_deliverable` |
| `_contexto_do_template(m, *, meta, degraded, motivos, gate_fail_reason, panel_ok, panel_total)` | 3559 | Contexto Jinja: `meta` + análise + `fontes` + `avisos_deterministicos` (se houver) + `degradacao{degraded, panel_ok, panel_total, faltando, motivo, motivos}`. | `logger.warning` por aviso de sizing; lê disco (inventário) | `build_deliverable` |
| `_degradacao(artifacts, panel_ok, panel_total, *, synth_failed, gate_fail_reason)` | 3599 | `degraded` e lista de motivos: gate, estruturação zerada, painel incompleto, fases com `phase_ok=False`. | Puro | `build_deliverable` |
| `_repara_headline(m)` | 3625 | Se `sintese.nome_da_recomendacao` diverge do vencedor, re-estrutura `sintese`/`plano` uma vez com o vencedor injetado. | LLM; muta `m` | `build_deliverable` |
| `_roda_o_gate(m, *, verify_fn, verification, meta, matrix_expected, fragments)` | 3666 | Sem `verify_fn` devolve sem gate. Com ele: três dentes → juiz (`_call_verify` sobre `_projection` + `_extract_claims`) → `_talvez_reparar` → `gate_fail_reason` (`reprovado no quality-gate: …` ou `quality-gate indisponível: entregável não verificado`). | LLM (juiz e reparo); `logger.info` | `build_deliverable` |

##### 25. Ponto de entrada

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `build_deliverable(*, recipe, squad, challenge, member_names, prior, artifacts, synth_provider, verification, session_id, verify_fn, fontes_injetadas, usage_id)` | 3728 | Orquestra tudo: template e exemplo do disco → meta → fragmentos → `_cap_prior` → legenda → `_Montagem` → 1ª onda (`decisao`/`conceitos`) → vencedor → 2ª onda com vencedor injetado → `finaliza` → `_repara_headline` → flags de contrato no estado → `_ensure_decisao/_parity/_matriz_parity` → `_roda_o_gate` → `_degradacao` → `_contexto_do_template` (+ `verificacao`) → render Jinja → evento `deliverable` → `Deliverable`. `None` se não há `readout_template`, se o template não existe ou se o render falha. | Leitura de disco; N chamadas LLM; threads; `timing`/`audit`; logs | **⟶ R** (`_monta_o_entregavel`, runner.py:1020) |

#### Classe `_Montagem` (dataclass, linha 2838)

> Estado compartilhado da montagem (substitui as antigas closures com `nonlocal`). Campos só-leitura: `example`, `artifacts`, `capped_prior`, `challenge`, `member_names`, `session_id`, `usage_id`, `synth_provider`, `cluster_legend`, `matrix_expected`, `matriz_expected`. Mutáveis: `raw`, `analysis`, `missing`, `winner`. Atributos **não declarados** e atribuídos dinamicamente em `build_deliverable` (3879–3881): `mapa_expected`, `fontes_injetadas`, `fontes_do_disco`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `finaliza(self)` | 2880 | Recalcula `analysis`, `missing`, `winner` a partir de `raw` via `_finaliza`. Idempotente. | Muta o próprio estado | `build_deliverable`, `_ensure_decisao`, `_ensure_parity`, `_ensure_matriz_parity`, `_repara_headline`, `_talvez_reparar` |

---

### `pkg/v2/engine/verification.py`

> **Papel.** Quality-gate independente: um juiz LLM de "contexto fresco" aplica a rubrica (6 dimensões canônicas + dimensões da rubrica de domínio) à projeção do entregável e devolve `Verdict`. O veredito final NÃO é o do LLM: é derivado por regra (`derive_verdict`, `VERDICT_RULES`), com voto majoritário entre amostras, rebaixamento de itens `alta` cuja citação não confere com o entregável, e um passo de grounding (claims × artefatos) que acrescenta itens `alta` (ou `media`, quando o corte do corpus escondeu a evidência). Fail-soft: falha em todas as amostras → `Verdict(veredito="não disponível", ok=False)`.
>
> **Dependências.** `v2.config` (`GATE_JSON_SCHEMA`), `v2.engine.deliverable` (`_cap_prior`, `_extract_json`), `v2.engine.models` (`Verdict`, `VerdictClaim`, `VerdictDimension`, `VerdictItem`), `llm.provider` (`NO_DASH_RULE`, `LLMProvider`, `medindo`, `raise_if_terminal`), `llm.usage` (`OP_GROUNDING`, `OP_QUALITY_GATE`, `UsageIdentity`); `v2.engine.audit` importado tarde (linha 696).
>
> **Constantes de régua:** `VERDICT_RULES` (34) — dimensões que reprovam `{falha, não avaliado, nao avaliado}`, item que reprova `{alta}`, dimensão limpa `{ok}`; `_VERDICT_ORDER` (50); `JUDGE_TEMPERATURE = 0.0`, `JUDGE_SAMPLE_TEMPERATURE = 0.3`; `CANONICAL_DIMENSIONS` (164); `_MIN_CITACAO = 12` (554); `_CORRIDA_MINIMA = 5` (618).

#### Funções do módulo

##### Régua do veredito

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `norm_dimensao(nome)` | 59 | Chave estável do nome da dimensão: ASCII, corta após `:`/`·`, espaços colapsados, minúsculo. | Puro | `_severidade_das_dimensoes`, `derive_verdict._nome`, `_consolida_amostras`, `verify_deliverable` |
| `_severidade_das_dimensoes(rubric_text)` | 90 | Lê a coluna de severidade da tabela da rubrica (`_LINHA_DE_RUBRICA_RE`) → `{nome normalizado: alta/media/baixa}`. | Puro | `verify_deliverable` |
| `derive_verdict(dimensoes, itens, rules, severidades)` | 105 | `fail` se há item `alta` ou dimensão em falha com severidade declarada `alta` (nome desconhecido = `alta`); `pass-com-ressalvas` se há dimensão fora de `ok` ou qualquer item; senão `pass`. Funções internas `_status` (121), `_nome` (125), `_sev` (129). | Puro | `_consolida_amostras` (por amostra), `verify_deliverable` (final) |
| `_majority(verdicts)` | 151 | Voto majoritário; empate → o mais severo. | Puro | `_consolida_amostras` |

##### Prompt e contrato do juiz

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_pede(provider, system, user, user_texto, rf, temp)` | 220 | Uma chamada do juiz: com `response_format` quando há `rf`; se o provider recusa (qualquer exceção não terminal), refaz em texto com `user_texto`. | Chamada LLM (1 ou 2) | `_le_uma_amostra` |
| `_dimensoes_da_rubrica(rubric_text)` | 259 | Nomes de dimensão da tabela da rubrica, como escritos, sem duplicata. | Puro | `verify_deliverable` |
| `_response_format(dimensions)` | 282 | JSON Schema `strict` do veredito com `dimensao` em `enum`, `status ∈ {ok, ressalva, falha}`, `severidade ∈ {alta, media, baixa}`, `citacao` obrigatória. | Puro | `verify_deliverable` |
| `_build_user(challenge, deliverable_text, dimensions, rubric_text, structured)` | 355 | Prompt do juiz: desafio, entregável (via `_cap_prior` sem seções), dimensões com ajuda, rubrica, `_REGRA_DE_CITACAO` e fecho (schema em prosa só no caminho de texto). | Puro | `verify_deliverable` (2×: texto e estruturado) |

##### Grounding (claims × artefatos)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `corpus_para_grounding(artifacts_text, secoes)` | 434 | Recorte do corpus que o verificador de lastro lê (`_cap_prior` com seções). | Puro | `ground_claims`, `_acusa_claims` |
| `ground_claims(*, provider, claims, artifacts_text, language, sessao, secoes, usage_id)` | 445 | Uma chamada LLM (`temperature=0`) que classifica cada claim em `suportada/parcial/sem-lastro`; parse para `VerdictClaim`. Qualquer falha → `[]`. | Chamada LLM em `medindo(OP_GROUNDING)`; `logger.warning` | `_aplica_grounding` |
| `_to_verdict(parsed)` | 515 | Dict do juiz → `Verdict(ok=True)` com dimensões e itens normalizados (strip/lower). | Puro | `_le_uma_amostra` |

##### Lastro do acusador (citação e corte)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_norm_txt(s)` | 557 | Minúsculo, sem acento, espaços colapsados. | Puro | `_citacao_confere`, `_sequencia`, `_rebaixa_acusacao_sem_lastro` |
| `_citacao_confere(citacao, corpus_norm)` | 563 | Citação (≥12 chars) está no corpus literalmente ou com ≥80% dos termos de 5+ letras. | Puro | `_rebaixa_acusacao_sem_lastro` |
| `_sequencia(texto)` | 582 | Texto reduzido às palavras com >3 letras, em ordem. | Puro | `_maior_corrida`, `_o_corte_escondeu` |
| `_maior_corrida(claim, corpus_seq)` | 594 | Maior sequência contígua de palavras da claim encontrada no corpus. | Puro (custo quadrático no tamanho da claim) | `_o_corte_escondeu` |
| `_o_corte_escondeu(claim, inteiro, visto)` | 621 | `True` se a claim tem corrida ≥5 no corpus inteiro e corrida menor no recorte visto. | Puro | `_acusa_claims` |
| `_rebaixa_acusacao_sem_lastro(verdict, corpus)` | 636 | Itens `alta` cuja citação não confere viram `media` com sufixo; se nenhum item tem citação, não rebaixa nada (`citacoes_conferiveis=None`). Grava `itens_alta`, `itens_rebaixados`. | Muta o `Verdict`; logs | `_colhe_amostras` |

##### Execução das amostras e consolidação

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_grava_prompt_do_juiz(sessao, system, user, *, rf, dims_enum, rubric_text, samples)` | 685 | Evento `gate_prompt` (system, user, sha16, chars, nº de dimensões do enum, rubrica, amostras). Só com auditoria ligada; fail-soft. | Escreve no JSONL de auditoria | `verify_deliverable` |
| `_le_uma_amostra(*, provider, system, user, user_texto, rf, temp, sessao, amostra, total, pode_reler, usage_id)` | 716 | Uma amostra com no máximo uma releitura (só quando a resposta chegou e não parseou). Devolve `(Verdict, gastou_releitura)`. | Chamada(s) LLM em `medindo(OP_QUALITY_GATE)` | `_colhe_amostras` |
| `_colhe_amostras(*, provider, system, user, user_texto, rf, samples, sessao, deliverable_text, usage_id)` | 754 | Roda `samples` amostras (temperatura 0 se 1, 0.3 se >1), orçamento de UMA releitura por verificação; cada amostra passa por `_rebaixa_acusacao_sem_lastro` contra o entregável. Falhas viram "amostras perdidas". | LLM; logs | `verify_deliverable` |
| `_consolida_amostras(parsed_samples, perdidas, relidas, rules, severidades)` | 827 | Deriva o veredito de cada amostra, escolhe a representante da maioria, grava `veredito_llm`, dispersão, `itens_alta` da representante, perdas/releituras e carimba `severidade` em cada dimensão. | Muta o `Verdict` representante | `verify_deliverable` |
| `_item_sem_lastro(claim, *, rebaixado)` | 884 | `VerdictItem` `alta` (ou `media` com sufixo, quando o corte escondeu). | Puro | `_acusa_claims` |
| `_acusa_claims(verdict, graded, artifacts_text, artifacts_secoes)` | 904 | Seta `grounding_ok`, mede `corpus_grounding_cortado`, anexa um item por claim `sem-lastro`, conta `claims_rebaixadas_por_corte` e `itens_alta_grounding`. | Muta o `Verdict` | `_aplica_grounding` |
| `_aplica_grounding(verdict, *, provider, claims, artifacts_text, artifacts_secoes, language, sessao, usage_id)` | 940 | Sem claims ou sem artefatos não faz nada; senão `ground_claims` e `_acusa_claims`. | LLM; muta o `Verdict` | `verify_deliverable` |
| `verify_deliverable(*, provider, challenge, deliverable_text, language, dimensions, rubric_text, claims, artifacts_text, artifacts_secoes, samples, rules, sessao, usage_id)` | 961 | Ponto de entrada: monta enum de dimensões, decide `rf` (`GATE_JSON_SCHEMA != "off"` e `provider.supports_json_schema()`), monta os dois `user`, grava o prompt, colhe/consolida amostras, aplica grounding e re-deriva o veredito final. Nunca levanta. | LLM; auditoria; logs | **⟶ G** (`runner._build_verify_fn._verify`, runner.py:1321) |

---

### `pkg/v2/engine/audit.py`

> **Papel.** Captura append-only (JSONL por sessão em `config.AUDIT_LOG_DIR`, default `crew_data/logs`) dos eventos do motor, para o designer conferir prompts, slices, gate e reparo. **Desligada por default** (`CREW_AUDIT_LOG`, config.py:485). Fail-soft em escrita e leitura. Não gera markdown — isso é de `audit_render.py`.
>
> **Dependências.** `v2.config` (`AUDIT_LOG`, `AUDIT_LOG_DIR`), `threading.Lock` (`_LOCK`), `json`, `os`, `re` (`_SAFE = [^A-Za-z0-9_-]`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `enabled()` | 31 | `bool(config.AUDIT_LOG)`. | Lê config | `record`; `deliverable._grava_prompt`, `deliverable._registra_reparo`, `deliverable.build_deliverable`; `verification._grava_prompt_do_juiz`; runner (linhas 945, 977, 1268, 1375, 1563, 2265, 2956) |
| `safe_id(session)` | 35 | Reduz o id ao alfabeto seguro para nome de arquivo. | Puro | `log_path` |
| `log_path(session)` | 45 | `<AUDIT_LOG_DIR>/<safe_id>.jsonl`. | Puro | `md_path`, `purge`, `record`, `read` |
| `md_path(session)` | 49 | `<…>-logs.md` ao lado do JSONL. | Puro | `purge` |
| `purge(session)` | 54 | Apaga JSONL e `-logs.md` da sessão; devolve quantos apagou. | Remove arquivos do disco | **sem chamador em src** (o docstring diz "Chamado pelo DELETE da sessão", mas `routes/sessions.delete_session`, linha 469, não o chama) |
| `record(session, kind, **fields)` | 78 | Acrescenta `{"ts", "kind", **fields}` ao JSONL sob `_LOCK`, criando o diretório. No-op se desligada ou sem sessão; nunca levanta. | Escreve em disco; cria diretório | `deliverable` (`_grava_prompt` → `synthesis`, `_registra_reparo` → `repair`, `build_deliverable` → `deliverable`); `verification._grava_prompt_do_juiz` → `gate_prompt`; runner: `session_start` (946), `dossier` (979), `session_end` (1269), `quality_gate` (1376), `degradacao` (1564, 2957), `spawn` (2266), `round_robin` (2493), `orch` (3019) |
| `read(session)` | 96 | Lê os eventos do JSONL, pulando linhas corrompidas (`errors="replace"`). | Lê disco | **sem chamador em src** |

---

### `pkg/v2/engine/audit_render.py`

> **Papel.** Converte a lista de eventos de auditoria num `logs.md` legível (cabeçalho, degradações, tempo, custo do fornecedor, dossiês, disparos por fase, prompts da estruturação, quality gate com prompts do juiz, ciclos de reparo e fecho). Funções puras sobre `list[dict]`; nenhum I/O.
>
> **Dependências.** Nenhuma importação de módulo do projeto (só `from __future__`). Constantes: `_FALHOU` (51), `_DEGRADACOES` (147), `_BLOCOS_TEMPO` (296), `_CAMPOS_DE_CONSUMO`/`_DE_ONDE_VEM` (307–310).
>
> **Chamado por:** o ponto de entrada `render_markdown` **não tem chamador em src nem em scripts** — só em `tests/test_v2_audit_render.py`. Toda a coluna abaixo é, portanto, interna ao módulo.

#### Funções do módulo

##### Utilitários de formatação

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_bloco(texto, lang)` | 54 | Fence de código que cresce até não colidir com crases do corpo; vazio → `_(vazio)_`. | Puro | `_prompt`, `_disparo_do_orquestrador`, `_disparo_de_lente`, `_blocos_de_system`, `_blocos_de_user` |
| `_lista(refs, vazio)` | 70 | Lista inline com crases ou o texto de vazio. | Puro | `_secao_dossies`, `_linhas_de_metodos`, `_bloco_de_material`, `_blocos_de_system`, `_ciclos_de_reparo`, `_fecho_da_sessao` |
| `_prompt(e)` | 75 | Blocos System (com contagem de chars) e User do evento. | Puro | `_disparo_do_orquestrador`, `_disparo_de_lente`, `_secao_prompt_do_juiz` |
| `_hms(s)` | 385 | Segundos → `9min 21s`. | Puro | `_secao_tempo` |

##### Cabeçalho e degradações

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_gate_legado(ini)` | 96 | Linha do modo de gate aposentado (só em logs antigos com `gate_mode`). | Puro | `_cabecalho` |
| `_cabecalho(session, ini)` | 118 | Título, data/hora, modelos, squad, receita, modo, dossiê e desafio do `session_start`. | Puro | `render_markdown` |
| `_onde_da_degradacao(e)` | 186 | Localização de um evento `degradacao` (`detalhe` ou fase/agente/modelo). | Puro | `_degradacoes_da_sessao` |
| `_degradacoes_do_usage(e)` | 205 | Pares `(qual, onde)` do campo `degradacoes` de um evento `usage`. | Puro | `_degradacoes_da_sessao` |
| `_degradacoes_da_sessao(eventos)` | 213 | Junta as três origens (`sem_fallback` no `session_start`, eventos `degradacao`, `usage.degradacoes`) sem repetição. | Puro | `_secao_degradacoes` |
| `_secao_degradacoes(eventos)` | 239 | Seção "⚠️ Degradações" com a consequência de cada `qual` (`_DEGRADACOES`), caso especial para `sem_fallback` e `service_tier_rebaixado:`. | Puro | `render_markdown` |

##### Tempo e custo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_consumo_por_bloco(usos)` | 313 | Soma eventos `usage` por bloco (chamadas, rodadas, in, cache, out, think). | Puro | `_secao_usage` |
| `_linha_de_consumo(rotulo, v, *, negrito)` | 330 | Linha da tabela de custo com % em cache. | Puro | `_secao_usage` |
| `_secao_usage(eventos)` | 340 | Tabela "Custo do fornecedor" + avisos de rodadas extras e de zero cache. | Puro | `render_markdown` |
| `_secao_tempo(eventos)` | 392 | Tempo total (de `session_end`) e soma de `dur_s` por `kind` em `_BLOCOS_TEMPO`. | Puro | `render_markdown` |

##### Dossiês e disparos das fases

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_secao_dossies(eventos)` | 445 | Tabela e detalhe por agente das slices declaradas/injetadas/cortadas/inexistentes. | Puro | `render_markdown` |
| `_titulo_fase(e)` | 473 | `Fase <id> — <nome>`. | Puro | `_secao_fases` |
| `_consumo_por_spawn(eventos)` | 479 | Índice `(fase, agente) → usage` do bloco `spawn`. | Puro | `_secao_fases` |
| `_selo_de_falha(e)` | 500 | `" · **falhou**"` quando `ok` é falso. | Puro | `_cabecalho_do_disparo`, `_disparo_do_orquestrador` |
| `_cabecalho_do_disparo(e)` | 504 | Linha `####` de lente/rodada com duração, modelo e selo. | Puro | `_disparo_de_lente` |
| `_aviso_de_rodadas(e, u)` | 514 | Aviso de que o prompt gravado é só da 1ª rodada, com fator de tokens. | Puro | `_disparo_de_lente` |
| `_linhas_de_metodos(e, por_ferramenta)` | 532 | Métodos injetados/abertos e declarados em uso. | Puro | `_bloco_de_material` |
| `_bloco_de_material(e)` | 565 | Slices injetadas/abertas, cortadas e métodos. | Puro | `_disparo_de_lente` |
| `_disparo_do_orquestrador(e)` | 586 | Consolidação: cabeçalho, prompt e saída. | Puro | `_secao_fases` |
| `_disparo_de_lente(e, consumo)` | 596 | Lente/rodada: cabeçalho, aviso de rodadas, material, prompt e saída. | Puro | `_secao_fases` |
| `_secao_fases(eventos)` | 607 | Disparos `spawn`/`round_robin`/`orch` em ordem, agrupados por fase. | Puro | `render_markdown` |

##### Estruturação do entregável (eventos `synthesis`)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_tabela_de_fragmentos(evs)` | 633 | Tabela por fragmento: tentativas, ok/falhou, chars, extra, sha. | Puro | `_secao_sintese` |
| `_aviso_de_fragmentos_falhos(evs)` | 650 | Aviso com a contagem de fragmentos não estruturados. | Puro | `_secao_sintese` |
| `_proveniencia_da_estruturacao(evs)` | 662 | Código (sha) e caps do primeiro evento. | Puro | `_secao_sintese` |
| `_blocos_de_system(evs)` | 682 | System distinto(s), agrupados por conteúdo. | Puro | `_secao_sintese` |
| `_blocos_de_user(evs)` | 704 | User de cada fragmento. | Puro | `_secao_sintese` |
| `_secao_sintese(eventos)` | 715 | Seção "Estruturação do entregável — prompts". | Puro | `render_markdown` |

##### Quality gate, prompt do juiz e reparo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_cabecalho_do_prompt_do_juiz(rotulo, e)` | 737 | Chars, sha, nº de dimensões, rubrica, estruturado, modo compacto (legado), amostras. | Puro | `_secao_prompt_do_juiz` |
| `_aviso_de_pareamento_do_juiz(evs, gates)` | 763 | Aviso quando nº de `gate_prompt` ≠ nº de `quality_gate`. | Puro | `_secao_prompt_do_juiz` |
| `_secao_prompt_do_juiz(eventos, gates)` | 773 | Prompts do juiz pareados posicionalmente com os passes (só se as contagens batem). | Puro | `_secao_gate` |
| `_efeito_do_reparo(r)` | 796 | Veredito antes→depois, itens graves e se converteu (ou "sem passe anterior"). | Puro | `_ciclos_de_reparo` |
| `_cabecalho_do_passe(n, g)` | 838 | Título do passe, juiz, modo, amostras, veredito derivado e do LLM, grounding. | Puro | `_passe_do_gate` |
| `_aviso_de_corpus_cortado(g)` | 852 | Aviso quando `corpus_grounding_cortado > 0`. | Puro | `_passe_do_gate` |
| `_aviso_de_verificacao_ausente(g)` | 874 | Aviso quando `ok` é falso (gate não rodou). | Puro | `_passe_do_gate` |
| `_linha_de_lastro(g)` | 895 | Uma de cinco leituras do lastro do acusador (`citacoes_conferiveis`, `itens_alta`, `itens_alta_grounding`, `claims_rebaixadas_por_corte`). | Puro | `_passe_do_gate` |
| `_aviso_de_amostras_perdidas(g)` | 965 | Aviso de amostras perdidas e motivo da primeira. | Puro | `_passe_do_gate` |
| `_aviso_de_releitura(g)` | 982 | Aviso de amostras relidas e desfecho. | Puro | `_passe_do_gate` |
| `_linhas_de_amostras(g)` | 1006 | Vereditos por amostra e aviso de discordância. | Puro | `_passe_do_gate` |
| `_tabela_de_dimensoes(g)` | 1024 | Tabela dimensão/status/observação. | Puro | `_passe_do_gate` |
| `_itens_apontados(g)` | 1035 | Lista de itens com severidade. | Puro | `_passe_do_gate` |
| `_passe_do_gate(n, g)` | 1047 | Compõe um passe inteiro na ordem de leitura. | Puro | `_secao_gate` |
| `_ciclos_de_reparo(eventos)` | 1062 | Eventos `repair` com motivo, fragmentos, efeito; aviso se houver mais de um. | Puro | `_secao_gate` |
| `_fecho_da_sessao(eventos, fim)` | 1093 | Estruturação (evento `deliverable`), status, degradação, painel, slots faltando (de `session_end`). | Puro | `_secao_gate` |
| `_secao_gate(eventos)` | 1109 | Passes do gate → prompts do juiz → reparos → fecho. | Puro | `render_markdown` |

##### Ponto de entrada

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `render_markdown(session, eventos)` | 1126 | Monta o `logs.md`: cabeçalho → degradações → tempo → custo → dossiês → fases → estruturação → gate. Sem eventos devolve um arquivo curto explicando a ausência. | Puro | **sem chamador em src** |

---

### Diagramas

#### (a) Como o runner v2 produz o entregável e a rota o devolve

```mermaid
sequenceDiagram
    autonumber
    participant Cli as Cliente web
    participant Rota as POST /squad/v2/sessions
    participant Wk as _run_session_v2 thread
    participant Run as CrewRunner.run
    participant Ent as _monta_o_entregavel
    participant BD as build_deliverable
    participant LLM as synth_provider
    participant VF as verify_fn _verify
    participant VD as verify_deliverable
    participant Store as store e broker

    Cli->>Rota: cria sessao com challenge
    Rota->>Wk: threading.Thread
    Wk->>Run: run squad_slug challenge session_id
    Run->>Run: executa fases e compoe prior
    Run->>Ent: squad recipe challenge prior members result
    Ent->>Ent: _build_verify_fn se quality_gate.enabled
    Ent->>BD: recipe squad prior artifacts verify_fn fontes_injetadas
    alt sem readout_template ou template ausente
        BD-->>Ent: None
    else com template
        BD->>BD: _load_context_example e _fragmentos_do_exemplo
        BD->>BD: _cap_prior e _cluster_legend
        BD->>LLM: _run_wave 1a onda decisao e conceitos
        LLM-->>BD: fragmentos JSON
        BD->>LLM: _run_wave 2a onda com vencedor injetado
        LLM-->>BD: fragmentos JSON
        BD->>BD: finaliza coerce lint reconcile normalize
        BD->>LLM: _repara_headline se headline diverge do vencedor
        BD->>LLM: _ensure_decisao _ensure_parity _ensure_matriz_parity
        BD->>BD: _roda_o_gate calcula 3 dentes
        BD->>VF: _call_verify com _projection e _extract_claims
        VF->>VD: deliverable_text claims artifacts_text
        VD-->>VF: Verdict
        VF-->>BD: dict do veredito
        opt reprovado ou dente acusou
            BD->>LLM: _talvez_reparar onda de reparo em todos os fragmentos
            BD->>VF: _reconfere fallbacks dentes e juiz
            VF-->>BD: veredito reconferido
        end
        BD->>BD: _degradacao e _contexto_do_template
        BD->>BD: render Jinja autoescape gera HTML
        BD-->>Ent: Deliverable html data degraded
    end
    alt Deliverable presente
        Ent->>Ent: result.readout = html e readout_format = html
    else None
        Ent->>Ent: readout = markdown da fase synthesis ou ultimo artefato
        Ent->>VF: verify_fn readout sem claims
    end
    Ent-->>Run: result preenchido
    Run-->>Wk: SessionResult
    Wk->>Store: set_readout html ou markdown
    Wk->>Store: set_deliverable degraded panel data
    Wk->>Store: set_status done
    Wk->>Store: broker.publish ended com readout e data
    Store-->>Cli: SSE GET /squad/v2/sessions/sid/stream evento ended
    Cli->>Store: GET /squad/sessions/sid devolve readout persistido
```

#### (b) Verificação (quality-gate)

```mermaid
flowchart TD
    A["verify_deliverable"] --> B["dims = dimensions ou CANONICAL_DIMENSIONS"]
    B --> C["dims_enum = dims + _dimensoes_da_rubrica"]
    C --> D{"GATE_JSON_SCHEMA != off e provider.supports_json_schema"}
    D -- sim --> E["rf = _response_format enum fechado"]
    D -- nao --> F["rf = None contrato em prosa"]
    E --> G["_build_user texto e estruturado"]
    F --> G
    G --> H["_grava_prompt_do_juiz evento gate_prompt"]
    H --> I["_colhe_amostras N amostras"]
    I --> J["_le_uma_amostra via _pede"]
    J --> K{"JSON legivel"}
    K -- nao e ha orcamento --> J
    K -- nao --> L["amostra perdida"]
    K -- sim --> M["_rebaixa_acusacao_sem_lastro"]
    M --> M1{"item alta com citacao que confere"}
    M1 -- nao --> M2["rebaixa para media"]
    M1 -- sim --> M3["mantem alta"]
    M2 --> N
    M3 --> N
    L --> N{"alguma amostra lida"}
    N -- nao --> Z["Verdict veredito nao disponivel ok False"]
    N -- sim --> O["_consolida_amostras derive_verdict por amostra e _majority"]
    O --> P{"claims e artifacts_text"}
    P -- sim --> Q["ground_claims LLM suportada parcial sem-lastro"]
    Q --> R["_acusa_claims sem-lastro vira item alta ou media se o corte escondeu"]
    P -- nao --> S
    R --> S["derive_verdict final"]
    S --> T{"item alta ou dimensao falha com severidade alta"}
    T -- sim --> U["fail"]
    T -- nao --> V{"dimensao fora de ok ou qualquer item"}
    V -- sim --> W["pass-com-ressalvas"]
    V -- nao --> X["pass"]
```

Severidades e efeito: item `alta` reprova sozinho; `media`/`baixa` só rebaixam para `pass-com-ressalvas`. Dimensão em `falha`/`não avaliado` reprova apenas se a severidade declarada na rubrica for `alta` (nome desconhecido conta como `alta`). Em `deliverable._roda_o_gate`, o resultado vira `gate_fail_reason` quando persiste `fail`, item `alta` ou algum dente; `ok=False`/veredito fora de `pass`/`pass-com-ressalvas` vira "quality-gate indisponível".

#### (c) Auditoria: captura e render

```mermaid
flowchart LR
    subgraph Captura
        R1["runner: session_start dossier spawn round_robin orch quality_gate degradacao session_end"] --> AR["audit.record"]
        D1["deliverable: synthesis repair deliverable"] --> AR
        V1["verification: gate_prompt"] --> AR
        AR --> EN{"audit.enabled CREW_AUDIT_LOG"}
        EN -- nao --> NOOP["no-op"]
        EN -- sim --> FILE["AUDIT_LOG_DIR/sid.jsonl append com lock"]
    end
    subgraph Leitura
        FILE --> RD["audit.read"]
        RD --> RM["audit_render.render_markdown"]
        RM --> MD["logs.md em memoria"]
    end
    T1["timing.record kind usage em llm/provider.medindo"] -.-> TJ["timing.jsonl nao chega ao audit"]
    MD -.-> SEM["nenhuma rota em src chama read ou render_markdown"]
    PG["audit.purge"] -.-> SEM2["sem chamador DELETE /squad/sessions/sid nao apaga"]
```

Rota que expõe: **nenhuma**. `config.py:484` anuncia `GET /api/sessions/{sid}/logs.md`, e `knowledge.py:8-9` registra que `/squad/sessions/{id}/logs.md` "não existia"; no commit analisado não há handler em `src/routes/*.py` nem em `src/v2/routes/*.py` que chame `audit.read` ou `render_markdown`.

---

### Achados relevantes

1. **A auditoria grava, mas nada a lê nem a expõe.** `audit.read` (audit.py:96) e `audit_render.render_markdown` (audit_render.py:1126) não têm chamador em `src/` nem em `scripts/`; só os testes os usam. `config.py:484` promete "habilita GET /api/sessions/{sid}/logs.md", e essa rota não existe em `src/routes/` nem em `src/v2/routes/`.
2. **`audit.purge` nunca roda.** O docstring (audit.py:57-61) diz "Chamado pelo DELETE da sessão" e justifica pela retenção do prompt e do desafio do cliente. `routes/sessions.delete_session` (sessions.py:468-473) só chama `store.delete_session`. Com `CREW_AUDIT_LOG` ligado, o JSONL com prompts e desafio continua no disco depois da exclusão.
3. **Eventos `usage` nunca chegam ao log de auditoria.** `llm/provider.medindo` grava `kind="usage"` só via `timing.record` (provider.py:664-666), e `timing.py` não repassa ao `audit`. Por isso `_secao_usage`, `_degradacoes_do_usage`, `_consumo_por_spawn` e `_aviso_de_rodadas` (audit_render.py:205, 340, 479, 514) nunca têm dado a renderizar, ao contrário do que o docstring do módulo afirma (audit_render.py:17-21).
4. **`_PREMISSA_TAG_RE` é definida duas vezes com regex diferentes.** Linha 81: `\[premissa:\s{0,20}([^\]]{0,2000})\]`. Linha 1175: `{1,2000}` com `re.IGNORECASE`. Como `_clean_refs` (linha 89) lê o global em runtime, o filtro Jinja usa a segunda: `[Premissa: …]` em maiúscula também passa a ser convertido, e `[premissa:]` vazio deixa de ser.
5. **O motivo do rótulo ignora `não avaliado`.** `derive_verdict` reprova dimensões em `VERDICT_RULES["fail_dimension_statuses"]`, que inclui `não avaliado`/`nao avaliado` (verification.py:39, 141). Já `_motivo_da_reprovacao` só nomeia dimensões com `status == "falha"` (deliverable.py:3476). Uma reprovação causada por `não avaliado` (possível no caminho de texto, sem o enum do schema) sai com o motivo genérico "itens de severidade alta" (3481).
6. **Atributos de `_Montagem` fora da dataclass.** `mapa_expected`, `fontes_injetadas` e `fontes_do_disco` não são campos declarados (deliverable.py:2852-2878). Eles são atribuídos dinamicamente em `build_deliverable` (3879-3881) e lidos em `_roda_o_gate` (3692, 3697) e `_reconfere` (3449-3450). Funciona só porque há um único ponto de construção; os comentários em 3873-3877 registram que esquecer essa atribuição já desligou os dentes em silêncio uma vez.
7. **O motivo de degradação só sobrevive dentro de `data`.** A rota v2 descarta `degraded_reason` e `missing_slots` de propósito (sessions.py:336-337) e grava `status="done"` (sessions.py:341), sobrescrevendo o `result.status = "degraded"` que o runner define (runner.py:1059-1060). O motivo continua em `data.degradacao.motivo`, no JSON persistido por `set_deliverable`.
8. **O comentário do modelo `Deliverable.degraded_reason` está desatualizado.** Ele diz "vazio nas demais causas de degradação" (models.py:354-356). Na prática `degraded_reason = gate_fail_reason or motivos[0]` (deliverable.py:3591, 3948), então painel incompleto, fase falha ou estruturação zerada também preenchem o campo — e, com isso, também marcam `result.status = "degraded"` no runner.
9. **Veredito do fallback markdown não é persistido pela v2.** Sem template, o runner roda o gate sobre o readout markdown e guarda em `result.verification` (runner.py:1077). `_run_session_v2` não lê `result.verification` (sessions.py:322-343). No caminho HTML, o veredito vai dentro de `data.verificacao` (deliverable.py:3917-3918).
10. **O reparo é sempre a onda inteira.** `_talvez_reparar` re-estrutura todos os `fragments` (deliverable.py:3519) e depois reroda os três `_ensure_*` (3443-3445), porque o reparo pode sobrescrever os itens gerados um a um. O próprio código cita a medição "em 11 sessões reais o reparo … não converteu nenhum veredito" (2714-2717) e grava `converteu` no evento `repair` (2730-2741).
11. **Texto do render desatualizado para reparo sem veredito anterior.** Quando `converteu is None`, `_efeito_do_reparo` escreve "sem passe de gate anterior … (modo `fast`)" (audit_render.py:831-834). O modo `fast` saiu em 2026-08-12 (deliverable.py:2733-2735). Hoje esse ramo ocorre quando o juiz falhou antes do reparo ou quando só um dente disparou (2727-2732).
12. **Referência de linha obsoleta.** O comentário em deliverable.py:1880 aponta `_FONTE_TAG_RE` "(l. 945)", mas a definição está na linha 1467.
13. **`_map_ordered` sempre em série.** Todos os chamadores usam `workers=1` (3077, 3184, 3281), então os fallbacks por linha, card e lente rodam em série. O único paralelismo da estruturação é o `ThreadPoolExecutor(max_workers=min(4, len(wave)))` de `_run_wave` (3342-3344).
14. **Proteções contra ReDoS documentadas.** As regexes que recebem texto de LLM têm quantificadores limitados de propósito, com medição citada: deliverable.py:68-82 e 981-985, verification.py:84-87. O Jinja roda com `autoescape=True` contra XSS vindo do desafio ou do LLM (deliverable.py:134-141).


## Parte 4 — Motor v1, triagem, estúdio e streaming

> Base: commit `e73c36ef` (branch `develop`). `pkg/` = `apps/api-ai-squad/src`. Linhas conferidas no arquivo. "Chamado por" = grep em `src/` e `scripts/`, testes ignorados. Todas as rotas citadas são montadas sob `/squad` (`pkg/main.py:148-155`), e as da v2 sob `/squad/v2` (`pkg/main.py:165`).

---

### `pkg/engine/models.py`

> **Papel:** modelos pydantic do motor v1. São dois grupos: os de **definição** (corpus: `Agent`, `Recipe`, `RecipePhase`, `Squad`…) e os de **runtime** (`PhaseContribution`, `PhaseArtifact`, `Deliverable`, `Verdict`, `SessionResult`), mais o `RunBundle` imutável que o runner consome.
> **Dependências:** só `pydantic`. Não faz I/O.

#### Classes (sem métodos próprios, exceto `VisualBundle.__init__`)

| Classe | Linha | O que modela | Usado por |
|---|---|---|---|
| `Agent` | 18 | slug, nome, arquétipo, descrição, `persona` (vira system prompt) | `engine/loader.py`, `engine/runner.py`, `store_corpus.py`, `corpus_files.py`, `corpus_source.py` |
| `RecipeRole` | 28 | papel declarado pela receita (id, arquétipo, hint) | `store_corpus.py`, `corpus_files.py` |
| `RecipePhase` | 34 | fase: `primitive`, `participants`, `tasks`, `rounds`, `variant`, `gate` | `engine/runner.py`, `store_corpus.py`, `corpus_files.py` |
| `Recipe` | 56 | receita: fases + `readout_template` | idem |
| `SquadMemberBinding` | 66 | papel → agente (+ dossiê opcional) | `store_corpus.py`, `corpus_files.py` |
| `QualityGate` | 74 | `enabled` + `rubric` opcional | idem |
| `Squad` | 83 | manifesto: `recipe`, `members`, `synthesizer`, `quality_gate`, `context`, `posture` | runner, loader, `catalog_squads.py`, `corpus_source.py` |
| `VisualBundle` | 103 | templates Jinja (por caminho completo e por basename), `context_schema`, `entry`. `__slots__`, não é pydantic | `engine/deliverable.py`, `store_corpus.py:424`, `corpus_files.py:90`, `corpus_source.py:87` |
| `VisualBundle.__init__` | 119 | atribui os três slots | `store_corpus.fetch_visual_bundle` (448), `corpus_files.load_visual_bundle` (126) |
| `PhaseContribution` | 127 | saída de um membro (`ok=False` no fail-soft) | `engine/runner.py` |
| `PhaseArtifact` | 136 | consolidado da fase + contadores de degradação (`contributors_ok/total`, `phase_ok`) | runner, deliverable, `store.py:48`, `routes/sessions.py:32`, `v2/routes/sessions.py:66` |
| `Deliverable` | 153 | HTML + `degraded`, `panel_ok/total`, `missing_slots`, `data` | deliverable, `store.py` |
| `VerdictDimension` / `VerdictItem` / `Verdict` | 168 / 175 / 181 | veredito do quality-gate | `engine/verification.py` |
| `PausedGate` | 191 | gate HITL pendente (`kind`, `phase_id`) | runner, `store.py`, `routes/sessions.py:211-213` |
| `RunBundle` | 198 | tudo que a run lê do banco; `frozen=True`, `arbitrary_types_allowed` por causa de `VisualBundle` | `engine/loader.py`, `corpus_files.py:463-487`, runner |
| `SessionResult` | 235 | resultado da sessão: status, artefatos, readout, entregável, `models_effective` | runner, `store.py`, `routes/sessions.py:398` (response_model) |

---

### `pkg/engine/loader.py`

> **Papel:** fachada **síncrona** do corpus para o motor. `load_run_bundle` é o **único** acesso a banco do runner v1: uma travessia `db.db_call` monta um `RunBundle` imutável. Também despacha para o modo arquivo (`CREW_CORPUS_SOURCE=files`).
> **Dependências:** `config`, `corpus_files`, `db`, `store`, `store_corpus`, `corpus_contract.CorpusNotFound`, `engine.models`.
> ⚠ O docstring (linhas 9-13) proíbe chamá-la de rota `async`: no loop, `db_call` faria deadlock.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_agentes_do_manifesto(s, squad)` | 54 | Busca o agente de cada membro (dedup por slug), em modo fail-loud. Busca o `synthesizer` em modo fail-soft (`CorpusNotFound` vira warning) | Lê o banco via `store_corpus.fetch_agent` na sessão `s` | `load_run_bundle._op` (179) |
| `_dossies_por_agente(s, squad)` | 83 | Busca as partes do dossiê de cada membro que tem dossiê, aplica `cap_dossier` e indexa por slug do agente | Lê o banco (`store_corpus.fetch_dossier_parts`) | `load_run_bundle._op` (180) |
| `_estado_da_retomada(s, sid, resume)` | 94 | Só na retomada: artefatos já concluídos + ajustes do facilitador | Lê o banco (`store.fetch_session`, `store.fetch_adjustments`) | `load_run_bundle._op` (190) |
| `cap_dossier(partes)` | 107 | Junta as partes cortando por parte (`DOSSIER_FILE_MAX_CHARS`) e no total (`DOSSIER_MAX_CHARS`). Os limites são lidos na chamada | — | `_dossies_por_agente` (90), `_run_bundle_de_arquivo` (151, como `cap=`), `corpus_files.run_bundle_from_files` (import tardio em `corpus_files.py:482`) |
| `_do_arquivo()` | 119 | `config.CORPUS_SOURCE == "files"`, lido a cada chamada | — | `load_run_bundle` (173) |
| `_run_bundle_de_arquivo(squad_slug, sid, resume)` | 126 | Monta o bundle a partir dos arquivos. A retomada continua lendo a sessão do banco | Com `resume`: um `db.db_call(db.read(_sessao))`. Leitura de disco via `corpus_files.run_bundle_from_files` | `load_run_bundle` (174) |
| `_run_bundle_de_arquivo._sessao(s)` | 140 | Corrotina interna: artefatos + ajustes da sessão | Lê o banco | `_run_bundle_de_arquivo` (147) |
| `load_run_bundle(squad_slug, sid, resume)` | 157 | Monta o prefetch, nesta ordem: manifesto → receita → agentes → dossiês → rubrica → template → retomada | Um `db.db_call(db.read(_op))` (bloqueia a thread do worker) | `routes/sessions._run_session` (137), que serve `POST /squad/sessions` e `POST /squad/sessions/{sid}/approve` |
| `load_run_bundle._op(s)` | 176 | Corrotina da travessia única | Lê `crew_*` via `store_corpus.fetch_squad/recipe/rubric/visual_bundle` | `load_run_bundle` (203) |
| `_cap_dossier(text, max_chars)` | 206 | Trunca pelo fim e marca o corte | — | `cap_dossier` (115-116) |

---

### `pkg/engine/runner.py`

> **Papel:** o motor v1 (`CrewRunner`). Executa as fases da receita: `frame-challenge`/`synthesis` pelo orquestrador, `round-robin` como debate sequencial, fases com participantes como spawn paralelo seguido de consolidação, e fases sem membro pelo orquestrador. Depois roda a **cauda**: quality-gate e entregável. Também responde o chat (`answer`).
> **Dependências:** `config`, `engine.models`, `engine.deliverable.build_deliverable`, `engine.verification.verify_deliverable`, `run_trace` (`NULL_TRACE`, `PHASE_*`), `llm.provider` (`build_provider`, `get_llm_provider`, `get_synth_provider`), `ThreadPoolExecutor`.
> Não toca em banco: tudo vem do `RunBundle` (docstring de `run`, 282-287).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_cap(text, max_chars)` | 53 | Trunca **pelo início** (mantém o começo) e anexa um aviso | — | `_cap_context`, `_run_round_robin` (685), `_fala_da_rodada` (710), `_consolidate` (763, 766) |
| `_cap_context(text)` | 61 | Corta cada seção `## fase` em `ORCH_SECTION_MAX_CHARS` e o total em `ORCH_CONTEXT_MAX_CHARS` | — | `_prompt_sintese` (566), `_spawn.one` (629), `_fala_da_rodada` (709) |
| `_bloco_do_prior(name, text, ajuste)` | 129 | Bloco `## fase` do `prior`. O ajuste do facilitador vai depois, rotulado "substitui o acima" | — | `CrewRunner.run` (330, 355) |
| `_readout_de_fallback(artifacts)` | 140 | Readout markdown sem entregável: última síntese, senão último artefato, senão `""` | — | `CrewRunner._cauda` (409) |
| `_montar_plano(session_id, recipe, squad, done_ids)` | 151 | Roteiro da sessão: fases da receita + cauda sintética (`__quality_gate__` se o gate estiver ligado **e** houver template, `__deliverable__` se houver template). Fases já feitas nascem `done` | — | `CrewRunner.run` (334) |
| `_agent_system(persona, language, context)` | 176 | System prompt do membro: persona + contexto de domínio + regras de especificidade e "sem travessão" | — | `_spawn.one` (634), `_fala_da_rodada` (715) |
| `_squad_system_extras(squad)` | 195 | Blocos `context` + `posture` do manifesto para o system do orquestrador | — | `_orch_call` (823) |
| `_distinct(names)` | 866 | Dedup que preserva a ordem | — | `_cauda` (387), `_run_phase` (536) |

#### Classe `CrewRunner`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(provider, max_workers, synth_provider, phase_models, synth_model)` | 211 | Resolve o provider das fases e o da síntese (injeção > `synth_model` > `get_synth_provider()`), `max_workers` (`config.MAX_WORKERS`) e o estado da run | Pode construir clientes LLM | `routes/sessions._run_session` (123), `routes/sessions.chat` (659) |
| `run(bundle, challenge, session_id, on_phase, on_token, on_plan, on_progress, gate_pause, interactive, trace)` | 266 | Roda a receita de ponta a ponta. Semeia a retomada (`done_artifacts` e `adjustments`), emite `on_plan`, roda cada fase dentro de `_progresso` + `trace.phase`, chama `on_phase` e pausa no gate se `gate_pause(phase)`. Ao final roda `_cauda` | Chamadas LLM (indiretas). Callbacks publicam no SSE e gravam no banco (no chamador) | `routes/sessions._run_session` (200) → `POST /squad/sessions`, `POST /squad/sessions/{sid}/approve` |
| `_cauda(result, bundle, squad, recipe, members, challenge, prior, session_id)` | 374 | Roda o quality-gate (só se houver template) e depois `build_deliverable`. Sem entregável, cai em `_readout_de_fallback`. Com entregável, `readout = html` | Chamadas LLM (síntese e verificação) | `run` (366) |
| `_progresso(phase_id)` | 424 | Context manager: emite `running` na entrada e `done` no `finally`, inclusive quando a fase levanta | Chama `on_progress` | `run` (347), `_cauda` (393), `_quality_verdict` (478) |
| `_emitir_progresso(phase_id, status)` | 439 | Atualiza o status no `_plano` e chama `on_progress` com índice, total e `elapsed_s`. No-op sem ouvinte ou para fase fora do roteiro | Callback | `_progresso` (433, 437) |
| `_quality_verdict(squad, challenge, artifacts, prior)` | 459 | Se `quality_gate.enabled`, verifica o **prior** (todas as fases consolidadas) com a rubrica do bundle e devolve `Verdict.model_dump()` | Chamada LLM (`verify_deliverable`) | `_cauda` (389) |
| `_run_phase(squad, members, phase, challenge, prior)` | 498 | Despacha por primitiva: enquadramento, síntese, round-robin, consolidação sem membros ou spawn + consolidação. Retorna `None` se o spawn não gerou contribuições | Chamadas LLM | `run` (351) |
| `_prompt_enquadramento(phase, challenge)` | 547 | Prompt do briefing com `_phase_guidance` | — | `_run_phase` (507) |
| `_prompt_sintese(phase, prior)` | 559 | Prompt do readout decisivo com o `prior` passado por `_cap_context` | — | `_run_phase` (513) |
| `_prompt_consolidacao(phase, prior)` | 569 | Fase sem membro: `_orch_task` ou `_ORCH_PHASE`, mais o hint `variant` e o **prior sem corte** | — | `_run_phase` (523) |
| `_membros_da_fase(squad, phase, members)` | 580 | `_resolve_members`. Se vazio e a fase pede `synthesizer`, liga o agente do bundle. Se o agente estiver ausente, registra warning e devolve vazio (cai no orquestrador) | Log | `_run_phase` (520) |
| `_resolve_members(phase, members)` *(static)* | 604 | Filtra os membros por `participants` (`"all"` = todos) | — | `_membros_da_fase` (590), `_run_round_robin` (665) |
| `_spawn(selected, phase, challenge, prior, language, context)` | 612 | Spawna os membros no `ThreadPoolExecutor(max_workers)`. Cada um recebe tarefa, dossiê e prior com `_cap_context`. Em modo fail-soft, uma falha vira texto `_(contribuição indisponível: {exc})_` | Chamadas LLM paralelas, `trace.call("spawn")` | `_run_phase` (527) |
| `_spawn.one(member)` | 616 | Uma chamada de membro | LLM, trace | `ex.map` (659) |
| `_run_round_robin(squad, members, phase, challenge, prior)` | 661 | Debate sequencial por rodada (o transcript acumula), depois o orquestrador consolida | LLM sequencial | `_run_phase` (518) |
| `_fala_da_rodada(squad, phase, agent, role, rnd, …)` | 697 | A vez de um membro no debate, em modo fail-soft | LLM, `trace.call("round-robin")` | `_run_round_robin` (674) |
| `_orch_task(phase)` | 735 | Condução autoral sensível ao modo: no modo auto usa `orchestrator_auto` e, numa fase de gate, cai em `_AUTO_GATE_GUIDANCE`. Senão usa `orchestrator` | — | `_prompt_consolidacao` (572), `_phase_guidance` (754) |
| `_phase_guidance(phase)` | 748 | Sufixo "Orientação de condução …" + "Modo desta fase …" | — | `_prompt_enquadramento` (555), `_prompt_sintese` (565), `_consolidate` (768) |
| `_consolidate(squad, phase, contribs)` | 761 | Junta as contribuições (com cortes) e exige que a autoria `### Nome (papel)` seja preservada | LLM via `_orch_call` | `_run_phase` (530) |
| `_orch_artifact(squad, phase, user, name_fallback)` | 783 | Chamada do orquestrador → `PhaseArtifact` com `contributors=[orchestrator_title]` | LLM | `_run_phase` (506, 512, 522) |
| `_provider_for(phase_id)` | 796 | Override de modelo por fase (`phase_models`) com cache. Spec inválido levanta | Pode construir cliente LLM | `_spawn.one` (633), `_fala_da_rodada` (714), `_orch_call` (828) |
| `_token_delta()` | 810 | Fecha `on_delta(kind, text)` → `on_token(phase_id, kind, text)`. `None` sem ouvinte | — | `_spawn.one` (646), `_fala_da_rodada` (726), `_orch_call` (841) |
| `_orch_call(squad, user)` | 818 | System do orquestrador + extras do manifesto. `provider.complete` em modo fail-soft devolve `(texto, ok)` | LLM, `trace.call("orchestrator")` | `_run_round_robin` (687), `_consolidate` (781), `_orch_artifact` (786) |
| `answer(challenge, context, question, history)` | 851 | Chat sobre a sessão sem reexecutar nada. Em falha devolve `_(resposta indisponível: {exc})_` | Uma chamada LLM (`self.provider.complete`) | `routes/sessions.chat` (659) → `POST /squad/sessions/{sid}/chat` |

---

### `pkg/engine/deliverable.py`

> **Papel:** gera o entregável final estruturado. Divide o `context_schema` do template em fragmentos por chave de topo e estrutura cada um com o provider de síntese (em paralelo, até 4). Depois mescla, aplica coerção de tipos, normaliza o que ficou sem fonte para `"não disponível"` e renderiza o Jinja (`autoescape=True`) com `meta` derivada em Python.
> **Dependências:** `jinja2` (`DictLoader`, `ChainableUndefined`), `config`, `engine.models`, `llm.provider.LLMProvider`, `run_trace`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_clean_refs(value)` | 95 | Filtro Jinja: remove `[fonte: …]`, troca `[premissa: x]` por `(premissa: x)` e limpa espaços. Regexes com quantificadores limitados (90-92) | — | registrado em `_jinja_env` (147) e usado pelos templates do corpus |
| `_lens_rank(nome)` | 117 | Posição de leitura da lente pelo radical sem acento | — | `_committee_order` (137) |
| `_committee_order(criterios)` | 129 | Filtro Jinja: `(índice original, critério)` ordenados pela ordem das lentes | — | registrado em `_jinja_env` (148) |
| `_jinja_env(bundle)` | 141 | `Environment(DictLoader(templates), ChainableUndefined, autoescape=True)` + 2 filtros | — | `_renderizar` (653) |
| `_loads_lenient(candidate)` | 154 | `json.loads`, com uma nova tentativa sem as vírgulas finais | — | `_extract_json` (178) |
| `_extract_json(text)` | 163 | Primeiro objeto `{…}` balanceado (tolera cercas ```) | Levanta `ValueError` | `_structure_fragment` (560) |
| `_cap(text, max_chars)` | 182 | Trunca pelo fim e marca "fase truncada" | — | `_cap_prior` (194-195), `_focused_prior` (604) |
| `_cap_prior(text)` | 190 | Corta por seção (`SYNTH_PRIOR_SECTION_MAX_CHARS`) e no total (`SYNTH_PRIOR_MAX_CHARS`) | — | `build_deliverable` (715) |
| `_skeleton(example)` | 198 | Estrutura do exemplo com folhas `None` e listas `[]` | — | `_estruturar_secoes` (624) |
| `_merge(base, over)` | 207 | Deep-merge de dicts. Listas e escalares de `over` substituem | — | `_estruturar_secoes` (643) |
| `_coerce_num(value)` | 229 | Número ou string numérica → `int`/`float`. Bool vira `None` | — | `_coerce` (308) |
| `_is_empty(value)` | 244 | Vazio recursivo | — | `_coerce_lista` (268, 274) |
| `_coerce_lista(example, value)` | 258 | Embrulha item único em lista. Lista numérica preserva `null` posicional, as demais descartam itens vazios | — | `_coerce` (313) |
| `_coerce_bool(value)` | 278 | Bool tolerante ("sim", "verdadeiro"…) | — | `_coerce` (315) |
| `_e_eco_do_hint(example, value)` | 287 | Detecta o LLM copiando o texto do exemplo (só para frases ≥ 30 chars) | — | `_coerce` (316) |
| `_coerce(example, value, key)` | 301 | Despacho por tipo para alinhar o valor à forma do exemplo. `None` significa "sem fonte" | — | `_coerce` (recursivo), `_coerce_lista` (272), `build_deliverable` (729) |
| `_normalize(value, missing, path)` | 321 | `None`/`""` vira `"não disponível"` e o path entra em `missing` | Muta a lista `missing` | `build_deliverable` (730) |
| `_build_meta(squad, challenge, member_names)` | 336 | `meta`: time, pergunta, orquestrador, data em pt-BR e UTC, membros com lente `p1..p6` (do 7º em diante todos recebem `p6`, linha 345) | Lê o relógio | `build_deliverable` (699) |
| `_hint_for(key, schema)` | 483 | Hint por seção. Para `bastidores` com `leitura_setorial`, usa o hint do comitê | — | `_section_prompt` (495) |
| `_section_prompt(challenge, fragment, prior, members)` | 491 | Prompt de um fragmento com os nomes reais das lentes e o JSON ilustrativo | — | `_structure_fragment` (543) |
| `_pick_fragment(parsed, fragment)` | 520 | Pega só as chaves pedidas. Aceita o miolo sem a chave de topo se as chaves batem com o schema | — | `_structure_fragment` (560) |
| `_structure_fragment(synth_provider, challenge, fragment, prior, members, trace)` | 536 | Até `_SYNTH_RETRIES + 1` = 2 tentativas. Cada uma é um `trace.call("synth-fragment")`. Resposta sem as chaves conta como falha | Chamada LLM (`complete`) | `_estruturar_secoes` (631, via `ex.map`) |
| `_focused_prior(fragment, artifacts, full_capped)` | 594 | Prior só das primitivas que alimentam a seção (`_SECTION_SOURCES`), com corte só no total | — | `_estruturar_secoes` (633) |
| `_estruturar_secoes(fragments, example, …)` | 609 | Fan-out `ThreadPoolExecutor(min(4, n))` e merge. Devolve `(análise, nº ok)` | LLM paralelo | `build_deliverable` (717) |
| `_renderizar(bundle, context, rel)` | 648 | Renderiza o template `entry`. Em exceção registra warning e devolve `None` | Log | `build_deliverable` (738) |
| `build_deliverable(recipe, squad, challenge, member_names, prior, artifacts, synth_provider, visual, verification, trace)` | 660 | Orquestra tudo. `None` quando falta template, falta bundle visual ou o render falha. `degraded` = estruturação toda falhou, alguma fase com `phase_ok=False` ou painel incompleto | LLM, log | `CrewRunner._cauda` (396) |

---

### `pkg/engine/verification.py`

> **Papel:** verificador independente (quality-gate). Aplica 6 dimensões canônicas mais uma rubrica de domínio opcional e devolve um `Verdict` estruturado. É fail-soft: nunca levanta.
> **Dependências:** `config.SYNTH_PRIOR_MAX_CHARS`, `engine.models`, `llm.provider.LLMProvider` (`structured`), `run_trace`.

#### Funções do módulo / classes

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `class VerdictPayload` | 29 | Forma tipada pedida ao `structured()` (o `Verdict` sem `ok`) | — | `verify_deliverable` (160) |
| `_build_user(challenge, deliverable_text, dimensions, rubric_text)` | 80 | Prompt com o texto cortado em `SYNTH_PRIOR_MAX_CHARS`, as dimensões com ajuda, a rubrica e o schema JSON | — | `verify_deliverable` (144) |
| `_to_verdict(parsed)` | 101 | Normaliza dimensões e itens (strip/lower) e devolve `Verdict(ok=True)` | — | `verify_deliverable` (161) |
| `verify_deliverable(provider, challenge, deliverable_text, language, dimensions, rubric_text, trace)` | 129 | `provider.structured(system, user, VerdictPayload)` dentro de `trace.call("quality-gate")`. Em qualquer exceção devolve `Verdict(veredito="não disponível", ok=False)` | Uma chamada LLM, log | `CrewRunner._quality_verdict` (481) |

---

### `pkg/run_trace.py`

> **Papel:** histórico de execução de uma sessão. Uma thread consumidora por run agrega as chamadas e fases (só tamanhos, tokens, durações, provider e modelo, sem conteúdo) e emite **uma linha JSON** no logger `crew.trace` ao final. A métrica central é o `parallel_ratio`.
> **Dependências:** `config` (snapshot), `queue`, `threading`, `uuid`, `json`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_now_iso()` | 59 | ISO com ms (hora local) | — | `RunTrace.__init__`, `call`, `phase`, `skipped_phase`, `finish` |
| `_ms(t0)` | 63 | ms desde `t0` | — | `call`, `phase`, `finish` |
| `_trunc_error(exc)` | 67 | `Tipo: msg` truncado em 300 | — | `CallRecord.fail` (114) |
| `_ratio(sum_ms, wall_ms)` | 71 | `sum/wall` arredondado, ou `None` com parede zero | — | `RunTrace._emit` (303, 316) |
| `_sum_opt(values)` | 382 | Soma dos inteiros, ou `None` se ninguém contou | — | `_emit` (317-318) |
| `_dumps(payload)` | 389 | JSON compacto com `default=str` | — | `_emit` (323, 329) |
| `_config_snapshot()` | 393 | `max_workers`, `max_concurrent_sessions`, timeouts e caps | Lê `config` | `RunTrace.finish` (259) |

#### Classe `CallRecord`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(seq, kind, …)` | 83 | Handle de uma chamada LLM | — | `RunTrace.call` (204) |
| `on_usage(usage)` | 104 | Guarda `prompt_tokens`/`completion_tokens` | — | passado como `on_usage=` em `runner._spawn.one` (646), `_fala_da_rodada` (726), `_orch_call` (841), `deliverable._structure_fragment` (558) |
| `fail(exc)` | 109 | `ok=False` + erro truncado | — | `RunTrace.call` (213), runner (652, 731, 845), deliverable (566, 572), verification (164) |
| `as_dict(started_at, duration_ms)` | 116 | Serializa o registro, incluindo o nome da thread | — | `RunTrace.call` (216) |

#### Classe `RunTrace`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session_id, squad_slug, recipe, resume, interactive, resumed_from_phases, tenant_id)` | 145 | Monta o envelope (com `tenant_id`) e **inicia a thread daemon** `trace-{sid}` | Cria uma thread | `routes/sessions._run_session` (149) |
| `describe(**fields)` | 182 | Completa o envelope (squad, recipe) | — | `CrewRunner.run` (314) |
| `_put(item)` | 189 | `put_nowait` que nunca levanta | Fila | `call`, `phase`, `skipped_phase`, `finish` |
| `call(kind, …)` *(ctx)* | 197 | Cronometra uma chamada. Exceção do bloco marca falha e é relançada | Fila | runner (635, 716, 831), deliverable (549), verification (146) |
| `phase(phase_id, name, primitive, gate)` *(ctx)* | 219 | Cronometra a parede da fase | Fila | runner `run` (347), `_cauda` (393), `_quality_verdict` (478) |
| `skipped_phase(phase_id, name)` | 234 | Registra fase pulada na retomada | Fila | `CrewRunner.run` (345) |
| `finish(outcome, degraded, panel_ok, panel_total, models_effective, error)` | 242 | Idempotente: fecha o envelope, envia `finish`, faz `join(5s)` e avisa se a thread não terminar | Bloqueia até 5 s | `routes/sessions._run_session` (249, no `finally`) |
| `_consume()` | 271 | Laço da thread: acumula `call`/`phase` até o `finish` e então `_emit` | — | alvo da thread (178) |
| `_emit()` | 289 | Agrega por fase e no total e grava `logger.info(linha)`. Acima de 200 KB descarta `calls` e marca `truncated` | **Log (CloudWatch)** | `_consume` (285) |

#### Classes `_NullCall` / `NullTrace`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_NullCall.on_usage` | 339 | no-op | — | via `NULL_TRACE.call` |
| `_NullCall.fail` | 344 | no-op | — | idem |
| `NullTrace.call` | 358 | devolve `_NullCall()` | — | runner, deliverable e verification quando `trace` é `None` |
| `NullTrace.phase` | 362 | devolve `{}` | — | idem |
| `NullTrace.describe` | 365 | no-op | — | `CrewRunner.run` sem trace |
| `NullTrace.skipped_phase` | 369 | no-op | — | idem |
| `NullTrace.finish` | 373 | no-op | — | sem chamador em src (o runner não chama `finish`, ver Achados) |

---

### `pkg/session_live.py`

> **Papel:** estado **vivo** por processo (dict em memória sob `threading.Lock`): o modo HITL lido a cada gate e o último `plan`/`progress` para o catch-up do SSE. É a rota quem cria a entrada. A thread só lê o HITL.
> **Dependências:** só a stdlib. Compartilhado com a v2 (`v2/routes/sessions.py:63`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `start(sid, hitl)` | 41 | Registra a sessão viva (sobrescreve) | Memória | `routes/sessions.create_session` (321), `approve_gate` (381). Na v2: `v2/routes/sessions.py:439, 521` |
| `set_hitl(sid, value)` | 47 | Troca o modo ao vivo. No-op se a sessão não estiver viva | Memória | `routes/sessions.patch_hitl` (463) → `PATCH /squad/sessions/{sid}/hitl` |
| `get_hitl(sid, default)` | 57 | Modo atual, ou o `default` explícito | — | `routes/sessions._run_session` (129 no `gate_pause`, 148 no `interactive`) |
| `set_plan(sid, plan)` | 66 | Guarda o roteiro | Memória | `_run_session.on_plan` (167). Na v2: `v2/routes/sessions.py:288` |
| `set_progress(sid, progress)` | 73 | Guarda só o último progresso | Memória | `_run_session.on_progress` (178). Na v2: `v2/routes/sessions.py:225` |
| `snapshot(sid)` | 81 | `{"plan","progress"}`, ou `None` se a sessão não estiver viva | — | `_run_session.on_token` (192), `routes/sessions._catchup` (527). Na v2: `v2/routes/sessions.py:626` |
| `end(sid)` | 91 | Remove o registro (idempotente) | Memória | `_run_session` `finally` (247), `create_session` except (332), `approve_gate` except (390). Na v2: 381, 452, 537 |
| `reset()` | 98 | Limpa tudo (para testes) | Memória | sem chamador em src |

`_Live` (linha 31) é um dataclass com `hitl`, `plan` e `progress`.

---

### `pkg/events.py`

> **Papel:** broker in-process de pub/sub por sessão. Liga a thread do worker (publica) ao gerador SSE (assina) por meio de `queue.Queue`.
> **Dependências:** `threading`, `queue`. Singleton `broker` (linha 38), compartilhado com a v2.

#### Classe `Broker`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__()` | 13 | `_subs: dict[sid, list[Queue]]` + lock | — | instância de módulo (38) |
| `subscribe(session_id)` | 17 | Cria uma `Queue()` **sem limite** e registra | Memória | `routes/sessions.stream_session.gen` (602) → `GET /squad/sessions/{sid}/stream`. Na v2: `v2/routes/sessions.py:706` |
| `unsubscribe(session_id, q)` | 23 | Remove a fila e a chave quando a lista fica vazia | Memória | `stream_session.gen` `finally` (623). Na v2: 722 |
| `publish(session_id, event)` | 31 | Copia a lista sob lock e faz `put` em cada fila | Memória | `_run_session`: `on_phase` (162), `on_plan` (168), `on_progress` (179), `on_token` heartbeat (196), `gate` (213), `ended` (233, 239). Na v2: 226, 289, 299, 342, 353, 368, 373 |

---

### `pkg/stream_ticket.py`

> **Papel:** ticket JWT HS256 de curta duração e uso único para o `EventSource` (que não envia `Authorization`). O claim `sid` amarra o ticket à sessão. O uso único é garantido por `SET NX` no Redis, com **fail-open** em `RedisError`.
> **Dependências:** `jwt` (PyJWT), `redis` síncrono, `config.SSE_TICKET_SECRET`, `config.SSE_TICKET_TTL`, `config.REDIS_URL`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `class TicketInvalido` | 38 | Exceção de ticket inválido, expirado ou reusado | — | `routes/sessions.stream_session` (594), `v2/routes/sessions.py:702` |
| `_redis()` | 42 | Singleton lazy `redis.Redis.from_url(REDIS_URL)` | Abre conexão no 1º uso | `validar` (80) |
| `emitir(sid)` | 50 | Claims `sid`, `jti`, `iat`, `exp` → `{ticket, expires_in}` | — | `routes/sessions.mint_stream_ticket` (488) → `POST /squad/sessions/{sid}/stream/ticket`. Na v2: `mint_stream_ticket_v2` (`v2/routes/sessions.py:587`) |
| `validar(ticket, sid, redis_client)` | 64 | Decodifica HS256, confere `jti` e `sid`, faz `SET sse_ticket_used:{jti} NX EX ttl+5`. Se o Redis cair, registra warning e **deixa passar** | Redis | `routes/sessions.stream_session` (593) → `GET /squad/sessions/{sid}/stream`. Na v2: `v2/routes/sessions.py:701` |

---

### `pkg/triage_catalog.py`

> **Papel:** retrato único do catálogo da triagem v2. Cruza a vitrine (`store_catalog.list_squads("live")`) com os manifestos do corpus (`corpus_source.list_squads()`) e descarta squads sem `engineSlug`, `engineSlug` duplicado e `engineSlug` sem manifesto.
> **Dependências:** `store_catalog`, `corpus_source`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `class TriageTeam` *(frozen dataclass)* | 24 | `squad_id`, `engine_slug`, `name`, `mission`, `recipe` | — | `triage_choice` |
| `build_catalog()` | 36 | Monta a lista na ordem do hub. `name`/`mission` vêm da vitrine com fallback no manifesto, `recipe` vem do manifesto | Lê o banco (vitrine) e o corpus (banco ou disco, conforme a flag). Logs de descarte | `routes/triage_v2.suggest_squads_v2` (82) → `POST /squad/triage/suggest/v2` |

---

### `pkg/triage_choice.py`

> **Papel:** decisão do Dispatcher (réplica do legacy): prompt verbatim, schema estruturado, validação dos ids e o guardrail dos 3 casos (1 candidato → `selected`, 2 ou mais → `options` com razões, 0 → `options` com o catálogo inteiro).
> **Dependências:** `pydantic`, `triage_catalog.TriageTeam`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `build_triage_prompt(intake, catalog)` | 24 | Prompt único (sem system) com uma linha `- slug: missão (receita: …)` por time | — | `routes/triage_v2.suggest_squads_v2` (93) |
| `class TriageCandidateModel` / `TriageMatchesModel` | 45 / 50 | `{candidates: [{team, reason}]}` | — | `triage_v2._sugere` (120), via `provider.structured` |
| `validar(matches, catalog)` | 68 | Descarta `team` fora do catálogo (warning) e deduplica | Log | `triage_v2.suggest_squads_v2` (136) |
| `_team_dict(team)` | 91 | `{squadId, engineSlug, name}` | — | `resolve` (106, 111, 116) |
| `resolve(validated, catalog)` | 95 | Guardrail dos 3 casos | — | `triage_v2.suggest_squads_v2` (144) |

---

### `pkg/studio_compose.py`

> **Papel:** assistente de composição do Squad Studio, restrito ao **elenco**: quem senta em cada papel de um squad gravado. Monta o prompt (system + usuário), define o schema tolerante e valida o resultado contra papéis e acervo. Slug desconhecido ou repetido vira **lacuna**.
> **Dependências:** `pydantic`, `ai_crew.scoping.ExpertVisivel`. Não faz I/O: a rota lê o banco.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `class Entrada` / `Papel` *(frozen dataclass)* | 39 / 51 | Bloco 1 do plano e o assento (`role_id`, `arquetipo`, `hint`) | — | `routes/studio._ler_alvo` (336, 346) |
| `_linha(texto, teto=220)` | 70 | Normaliza espaços e trunca com `…` | — | `texto_dos_papeis` (79), `texto_dos_agentes` (87) |
| `texto_dos_papeis(papeis)` | 77 | `- role_id [arquétipo]: hint` | — | `prompt_do_usuario` (109) |
| `texto_dos_agentes(agentes)` | 83 | `- slug — nome [arquétipo]: descrição · tensões` (sem persona nem model) | — | `prompt_do_usuario` (111) |
| `prompt_do_usuario(entrada, papeis, agentes)` | 93 | Prompt em 3 seções: respostas, papéis e acervo | — | `routes/studio.sugerir_experts` (390) |
| `class NovoAgenteModel` / `EscolhaModel` / `EscolhasModel` | 119 / 124 / 131 | Schema de saída (`extra="ignore"`) | — | `routes/studio._sugere` (407) |
| `class Sugestao` / `Lacuna` | 144 / 151 | Resultado validado | — | `routes/studio.sugerir_experts` (430-435) |
| `validar(escolhas, papeis, agentes, entrada)` | 158 | Um item por papel (vale o primeiro). O agente do acervo ainda livre senta (o objeto vem do banco). Agente nulo, desconhecido ou já sentado vira `Lacuna`. Papel não citado fica fora das duas listas | — | `routes/studio.sugerir_experts` (422) → `POST /squad/studio/squads/{slug}/suggest-experts` |

---

### `pkg/catalog_profiles.py`

> **Papel:** compõe os perfis da biblioteca. Mescla os agentes do corpus (`corpus_source.list_agent_profiles`, respeitando `CREW_CORPUS_SOURCE`) com a vitrine `crew.experts` (`store_catalog.list_experts`). No modo `files` a vitrine **não** é consultada.
> **Dependências:** `config`, `corpus_source`, `store_catalog`, `corpus_contract.AgentProfile`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `method_icon(slug)` | 85 | Ícone por método (`METHOD_ICONS`, 43 entradas). Fallback `"analysis"` com warning | Log | `_to_expert_dict` (157) |
| `hash_slug(slug)` | 114 | Hash 31x estável (espelha `hashString` do front) | — | `_to_expert_dict` (135), `catalog_squads._to_orchestrator_dict` (152) |
| `_to_expert_dict(perfil, vitrine)` | 125 | `AgentProfile` + vitrine → `Expert` em camelCase. Arquétipo desconhecido vira `expert`. `sexo`/`tone` derivados do hash | Log | `list_profiles` (193) |
| `list_profiles()` | 166 | Corpus + vitrine (exceto no modo `files`) | Lê o banco e/ou o disco | `routes/catalog.list_profiles` (51) → `GET /squad/catalog/profiles` |

---

### `pkg/catalog_squads.py`

> **Papel:** squads da aba Biblioteca **somente do disco** (`crew_data/squads/*.yaml` + agentes de `crew_data/library/agents/`), ignorando `CREW_CORPUS_SOURCE` de propósito. Monta o payload campo a campo (nada de `model_dump()` de `Squad`) e inclui os leads sintéticos `orch:{slug}`.
> **Dependências:** `catalog_profiles` (`hash_slug`, `TONES`), `corpus_files`, `corpus_contract.AgentProfile`, `engine.models.Squad`, `asyncio`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `orchestrator_id(squad_slug)` | 53 | `"orch:{slug}"` | — | `_to_squad_dict` (134), `_to_orchestrator_dict` (154) |
| `_agentes_do_manifesto(manifesto)` | 62 | Membros + `synthesizer` ao final, se ainda não estiver na lista | — | `_montar_do_disco` (198) |
| `_membros(slug, agentes, perfis)` | 76 | `{expertId, skillIds}`. Descarta repetidos e agentes fora do corpus (warning) | Log | `_montar_do_disco` (198) |
| `_to_squad_dict(slug, manifesto, membros)` | 112 | `ExpertSquad` do front (`status="live"`, `keywords=[]`) | — | `_montar_do_disco` (199) |
| `_to_orchestrator_dict(slug, manifesto)` | 141 | Lead sintético sem `avatarUrl` | — | `_montar_do_disco` (200) |
| `_montar_do_disco()` | 170 | 1 + N leituras de disco (síncrono). Erros propagam (`CorpusError`) | Lê o disco | `list_library_squads` (218) |
| `list_library_squads()` | 205 | `asyncio.to_thread(_montar_do_disco)` | Thread | `routes/catalog.list_library_squads` (101) → `GET /squad/catalog/library-squads` |

---

### Diagramas

#### (a) Sessão v1: criação, execução em thread e SSE com ticket

```mermaid
sequenceDiagram
    autonumber
    participant FE as Front
    participant RS as "routes/sessions.py"
    participant SL as session_live
    participant TH as "Thread _run_session"
    participant LD as "engine/loader"
    participant RN as CrewRunner
    participant LLM as "LLM provider"
    participant TR as RunTrace
    participant BR as "events.broker"
    participant DB as "store e Postgres"
    participant TK as stream_ticket
    participant RD as Redis

    FE->>RS: POST /squad/sessions com challenge, squad, hitl
    RS->>DB: corpus_source.load_squad e find_alive_by_client_key
    RS->>RS: _session_gate.try_acquire, 429 se cheio
    RS->>DB: store.create_session status running
    RS->>SL: start sid hitl
    RS->>TH: threading.Thread daemon
    RS-->>FE: session_id e status running
    TH->>LD: load_run_bundle via db_call
    LD->>DB: manifesto, receita, agentes, dossies, rubrica, template
    LD-->>TH: RunBundle imutavel
    TH->>SL: get_hitl para interactive
    TH->>TR: RunTrace inicia thread coletora
    TH->>RN: run com callbacks e trace
    RN->>BR: on_plan publica plan
    loop cada fase da receita
        RN->>BR: on_progress running
        RN->>LLM: spawn, round-robin ou orquestrador
        LLM-->>RN: texto
        RN->>TR: trace.call registra tamanhos e tokens
        RN->>DB: on_phase add_artifact
        RN->>BR: on_phase publica phase
        RN->>BR: on_progress done
        RN->>SL: gate_pause le hitl
    end
    RN->>LLM: verify_deliverable e fragmentos do entregavel
    RN-->>TH: SessionResult
    TH->>DB: set_readout, set_deliverable, set_status done
    TH->>BR: publica ended
    TH->>SL: end sid
    TH->>TR: finish emite linha JSON no log
    FE->>RS: POST /squad/sessions/sid/stream/ticket com Bearer
    RS->>DB: get_session escopada por tenant
    RS->>TK: emitir sid
    TK-->>FE: ticket e expires_in
    FE->>RS: GET /squad/sessions/sid/stream?ticket=...
    RS->>TK: validar ticket e sid
    TK->>RD: SET NX do jti, fail-open se Redis cair
    RS->>BR: subscribe sid
    RS->>DB: get_session_sem_escopo
    RS->>SL: snapshot para catch-up de plan e progress
    RS-->>FE: SSE plan, progress, phase, gate, ended
```

#### (b) Triagem v1 e v2

```mermaid
sequenceDiagram
    autonumber
    participant FE as Front
    participant T1 as "routes/triage.py"
    participant T2 as "routes/triage_v2.py"
    participant TC as triage_catalog
    participant CH as triage_choice
    participant SC as store_catalog
    participant CS as corpus_source
    participant LLM as "LLM provider"

    Note over FE,T1: v1 nao usa triage_catalog nem triage_choice
    FE->>T1: POST /squad/triage/suggest
    T1->>SC: list_squads live
    T1->>T1: filtra squads com engineSlug, 502 se vazio
    T1->>LLM: structured no threadpool dentro de medindo
    LLM-->>T1: choices
    T1->>T1: _validar corta em limit, 502 se vazio
    T1-->>FE: suggestions e model

    FE->>T2: POST /squad/triage/suggest/v2
    T2->>TC: build_catalog
    TC->>SC: list_squads live
    TC->>CS: list_squads manifestos
    TC-->>T2: lista de TriageTeam, 502 se vazia
    T2->>CH: build_triage_prompt
    T2->>LLM: structured TriageMatchesModel no threadpool
    LLM-->>T2: candidates
    T2->>CH: validar descarta ids fora do catalogo
    T2->>CH: resolve guardrail de 3 casos
    CH-->>T2: selected ou prompt com options
    T2-->>FE: resposta JSON
```

#### (c) Studio: compor o elenco

```mermaid
sequenceDiagram
    autonumber
    participant FE as Front
    participant ST as "routes/studio.py"
    participant DB as "ai_crew no Postgres"
    participant SC as studio_compose
    participant LLM as "LLM provider"

    FE->>ST: POST /squad/studio/squads/slug/suggest-experts
    ST->>DB: _ler_alvo resolve squad, versao, papeis e acervo
    DB-->>ST: Entrada, lista de Papel, lista de ExpertVisivel
    ST->>ST: 404 sem squad, 422 sem papeis, 502 sem acervo
    ST->>SC: prompt_do_usuario
    SC-->>ST: texto do prompt
    ST->>LLM: structured SYSTEM e EscolhasModel no threadpool
    LLM-->>ST: escolhas
    ST->>SC: validar escolhas, papeis, agentes, entrada
    SC-->>ST: sugestoes e lacunas
    ST->>ST: 502 se ambas vazias
    ST-->>FE: suggestions e gaps
```

#### (d) Fluxo do runner v1

```mermaid
flowchart TD
    A["run: bundle, challenge"] --> B["semeia done_artifacts e prior com ajustes"]
    B --> C["_montar_plano e on_plan"]
    C --> D{"proxima fase?"}
    D -- "nao" --> Q["_cauda"]
    D -- "sim" --> E{"fase ja concluida?"}
    E -- "sim" --> E1["trace.skipped_phase"] --> D
    E -- "nao" --> F{"primitiva"}
    F -- "frame-challenge" --> G1["_orch_artifact com _prompt_enquadramento"]
    F -- "synthesis" --> G2["_orch_artifact com _prompt_sintese"]
    F -- "round-robin" --> G3["_run_round_robin: rodadas sequenciais e consolidacao"]
    F -- "outras" --> H["_membros_da_fase"]
    H -- "sem membros" --> G4["_orch_artifact com _prompt_consolidacao"]
    H -- "com membros" --> I["_spawn paralelo no ThreadPoolExecutor"]
    I --> I1{"houve contribuicoes?"}
    I1 -- "nao" --> D
    I1 -- "sim" --> J["_consolidate via _orch_call"]
    G1 --> K["append artifact, prior e on_phase"]
    G2 --> K
    G3 --> K
    G4 --> K
    J --> K
    K --> L{"phase.gate e gate_pause?"}
    L -- "sim" --> M["status paused e PausedGate, retorna sem entregavel"]
    L -- "nao" --> D
    Q --> R{"readout_template?"}
    R -- "nao" --> S["readout = _readout_de_fallback"]
    R -- "sim" --> T["_quality_verdict se gate ligado"]
    T --> U["build_deliverable: fragmentos em paralelo, coercao, normalizacao, Jinja"]
    U --> V{"Deliverable?"}
    V -- "None" --> S
    V -- "sim" --> W["readout = html, readout_format html"]
```

---

### Achados relevantes

1. **Falha no carregamento do bundle vaza a vaga de concorrência e deixa a sessão "running" para sempre.** Em `pkg/routes/sessions.py:137` o `loader.load_run_bundle(...)` roda **antes** do `try` (199) cujo `finally` (241-254) libera `_session_gate`, encerra `session_live` e fecha o trace. Se o corpus levantar (o loader é fail-loud com `CorpusNotFound` para agente ou dossiê de membro, `pkg/engine/loader.py:57-58, 167-170`), a thread morre sem `release()`, sem `store.set_status(..., "error")` e sem evento `ended`. O `create_session` só devolve a vaga se a falha ocorrer antes da thread subir (330-333). A cada falha dessas, `MAX_CONCURRENT_SESSIONS` perde uma vaga até o processo reiniciar.
2. **Texto de exceção do provider vai parar no artefato persistido e transmitido ao cliente.** Os fail-soft do runner gravam `str(exc)` no texto: `_(contribuição indisponível: {exc})_` (`pkg/engine/runner.py:650, 730`), `_(consolidação indisponível: {exc})_` (846) e `_(resposta indisponível: {exc})_` no chat (863). Esse texto é persistido e publicado no SSE (`pkg/routes/sessions.py:161-162`) e devolvido pelo chat (664). O próprio `pkg/run_trace.py:48-49` afirma que a mensagem do provider "pode conter endpoint/deployment", e a triagem evita exatamente isso (`pkg/routes/triage.py:210-216`). O `ended` de erro também envia `str(exc)` (`pkg/routes/sessions.py:239`).
3. **O docstring da verificação descreve uma ordem que o código não segue.** `pkg/engine/verification.py:4-6` diz que o verificador roda "depois que o entregável é construído" e vê "só o entregável". No runner, `_quality_verdict` roda **antes** de `build_deliverable` (`pkg/engine/runner.py:388-396`) e verifica o `prior`, ou seja, todas as fases consolidadas (`runner.py:477`), não o HTML. O docstring de `_cauda` (381-382) e o de `build_deliverable` (`deliverable.py:683-685`) estão corretos. A divergência está só no topo de `verification.py`.
4. **O docstring de `deliverable.py` promete um fallback em HTML que não existe.** `pkg/engine/deliverable.py:13-14` diz "em erro de estruturação, cai num HTML de fallback com a prosa crua". Na prática, `build_deliverable` devolve `None` quando falta template ou bundle e quando o render falha (687-696, 738-740). Quando toda a estruturação falha, ele segue e renderiza com tudo "não disponível", marcando `degraded` (724, 747). O fallback real é **markdown**, no runner (`runner.py:408-410`, `_readout_de_fallback` 140-148).
5. **A consolidação sem membros manda o `prior` inteiro, sem corte, ao orquestrador.** `_prompt_consolidacao` usa `prior` cru (`pkg/engine/runner.py:576`), enquanto síntese, spawn e round-robin passam por `_cap_context` (566, 629, 709). O comentário em `_orch_call` afirma que "o contexto já chega truncado dos call sites via _cap_context/_cap" (826-827), o que é falso para esse caminho. O docstring de `_cap_context` justifica o corte pelo teto de request do provider (62-64).
6. **O motor v1 não mede consumo de LLM.** As rotas de triagem e do Studio envolvem a chamada em `medindo(...)` (`pkg/routes/triage.py:197`, `pkg/routes/triage_v2.py:118`, `pkg/routes/studio.py:406`). Já o runner v1, o deliverable e a verification não importam `medindo` (imports em `runner.py:40-45`, `deliverable.py:31`, `verification.py:23`). `pkg/routes/triage.py:149-150` confirma que "o motor v1 é que está fora do escopo da coleta de consumo". O mesmo vale para o chat (`routes/sessions.py:659`), que chama `CrewRunner().answer()` sem escopo de custo.
7. **O ticket SSE abre mão do uso único quando o Redis cai, e o stream não tem escopo de tenant.** `pkg/stream_ticket.py:81-85`: com `RedisError` a validação retorna sem marcar o `jti`, então o ticket pode ser reusado até expirar. O `GET /stream` não resolve tenant e lê com `store.get_session_sem_escopo` (`pkg/routes/sessions.py:568, 605`), confiando só no ticket. As duas coisas são decisões documentadas, mas juntas significam que, com o Redis fora, um ticket vazado abre o stream repetidas vezes dentro do TTL.
8. **O estado vivo e o broker são por processo, e as filas não têm limite.** `pkg/events.py:18` cria `Queue()` sem `maxsize`. `pkg/session_live.py:18-20` e `pkg/routes/sessions.py:55-57` assumem um processo único. O HITL lido pelo `gate_pause` vem só da memória (`routes/sessions.py:129`). Numa topologia com várias instâncias, um `PATCH /hitl` que caia em outra instância não alcança a thread, já que `set_hitl` é no-op sem entrada viva (`session_live.py:47-54`).
9. **O `RunTrace` usa hora local e o `meta` do entregável usa UTC.** `pkg/run_trace.py:60` usa `datetime.now()` sem timezone em `started_at` e `ended_at`. `pkg/engine/deliverable.py:337` usa `datetime.now(timezone.utc)`. Comparar o trace com o carimbo do entregável exige saber o fuso do container.
10. **Comentários desatualizados em pontos de manutenção:**
    - `NullTrace.finish` diz que "o runner chama `finish` no bloco de saída, sempre" (`pkg/run_trace.py:374-375`), mas nenhum arquivo de `engine/` chama `finish`. Quem chama é a rota (`routes/sessions.py:249`).
    - `catalog_profiles.METHOD_ICONS` é anunciado com "36 entradas" e "as últimas 6 (marcadas)" (`pkg/catalog_profiles.py:30-33`). O dict tem 43 entradas (35-77), e as 6 marcadas `# novo` estão espalhadas, não no fim.
    - `catalog_squads.py:67-68` fala em "2 dos 6 manifestos de hoje", enquanto 183-184 diz "são 2 manifestos hoje". `crew_data/squads/` tem 2 arquivos (`opportunity-committee.yaml`, `simulacao-de-impactos.yaml`).
11. **O entregável não diferencia membros além do 6º.** `_build_meta` atribui `lens` `p1..p6` e repete `"p6"` do 7º membro em diante (`pkg/engine/deliverable.py:41, 345`). Times com mais de 6 lentes (o docstring do runner cita 5 advisors e 5 stakeholders, `runner.py:11-12`, mais o synthesizer) têm membros com a mesma cor de lente no template.
12. **A triagem v1 e a v2 usam universos diferentes.** A v1 (`pkg/routes/triage.py:158-162`) aceita qualquer squad `live` com `engineSlug`, sem conferir se existe manifesto no corpus. A v2 (`pkg/triage_catalog.py:61-68`) descarta o `engineSlug` sem manifesto, para não sugerir um time cujo Executar falharia. A v1 é, segundo o próprio docstring (`triage.py:151-152`), "a única entrada de triagem do front hoje".


## Parte 5 — Acervo ai_crew e CRUD v3

> Escopo: `pkg/ai_crew/*.py` (13 módulos) e `pkg/v3/schemas.py`. Repo em `e73c36ef` (develop). `pkg/` = `apps/api-ai-squad/src`.
> "Chamado por" = grep em `apps/api-ai-squad/src` e `apps/api-ai-squad/scripts` (testes ignorados). `API_PREFIX = "/squad"` (`pkg/main.py:142`); as rotas v3 montam sob `/squad/v3` (`pkg/main.py:176-177`) e as do Estúdio sob `/squad` (`pkg/main.py:155,158`).
> Abreviações de rota usadas abaixo:
> - **v3 CRUD**: handlers de `pkg/v3/routes/_crud.py` → `listar` (GET `/squad/v3/{rotulo}`), `ler` (GET `/{slug}`), `criar` (POST), `atualizar` (PUT `/{slug}`), `arquivar` (DELETE `/{slug}`), `restaurar` (POST `/{slug}/restore`); `rotulo` ∈ `squads|agents|methods|dossiers` (`pkg/v3/routes/{squads,agents,methods,dossiers}.py`).
> - **Studio squad**: `pkg/routes/studio.py` → `gravar_squad` (PUT `/squad/studio/squads/{slug}`, l.191) e `sugerir_experts` (POST `/squad/studio/squads/{slug}/suggest-experts`, l.359, via `_ler_alvo` l.312).
> - **Studio dossiês**: `pkg/routes/studio_dossiers.py` → `listar_dossiers` (l.113), `ler_slice` (l.166, via `_corpo_da_slice` l.196), `criar_dossier` (l.336), `editar_dossier` (l.370), `arquivar_dossier` (l.405), `restaurar_dossier` (l.435), `gravar_slice` (l.493), `arquivar_slice` (l.544), `mover_slice` (l.577).
> - **Ingestor**: `scripts/ingest_ai_crew.py:main` (l.62).

---

### `pkg/ai_crew/__init__.py`

> Só docstring (17 linhas, nenhuma função). Declara o pacote como o corpus de `crew_data/` em modelo relacional **versionado**, num schema próprio (`AI_CREW_DB_SCHEMA`), com a receita absorvida no squad (D2) e status `draft|published` por versão (D5). Fronteira declarada: nada aqui entra no caminho de execução de sessão — o motor segue lendo filesystem / `crew.*`. Reusa o parse de `pkg/corpus/` (`parser.py`, `graph.py`).

#### Funções do módulo
Nenhuma.

---

### `pkg/ai_crew/absorb.py`

> Decisão D2: a receita deixa de existir como entidade e é **copiada** para cada squad que a usa (`backbone`, `readout_template`, `roles[]`, `phases[]`). Receitas sem manifesto viram squads sintéticos `origin='recipe-template'` (em memória). Depende de `ai_crew.entities` (`AiCrewBundle`, `SquadDoc`) e `corpus.entities` (`CorpusError`, `ManifestDoc`, `RecipeDoc`, `RecipePhaseDoc`, `RecipeRoleDoc`). Sem I/O.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `absorb(bundle)` | 26 | Indexa receitas/papéis/fases por slug, gera um `SquadDoc` por manifesto + templates para receitas órfãs, valida divergência e grava em `bundle.squads`. | Muta `bundle.squads` (in-place) e o devolve. Sem DB. | `scripts/ingest_ai_crew.py:70` (`main`) |
| `_por_receita(itens)` | 44 | Agrupa papéis/fases por `recipe_slug` e ordena cada lista por `ordinal`. | Nenhum. | `absorb` (l.30-31) |
| `_absorver(manifesto, receitas, papeis, fases, origin)` | 53 | Monta `SquadDoc` = manifesto + payload da receita; `recipe_origin` = slug da receita. Levanta `CorpusError` se a receita não existe. | Nenhum. | `absorb` (l.34) |
| `_templates(receitas, papeis, fases, usadas)` | 80 | Um `SquadDoc` `origin='recipe-template'` por receita não usada, com `source_path`/`content_hash` da receita e `description=""`. | Nenhum. | `absorb` (l.37) |
| `_sem_divergencia(squads)` | 112 | Para squads com o mesmo `recipe_origin`, compara `backbone`, `readout_template` e **contagem** de `roles`/`phases`; diverge → `CorpusError`. | Nenhum. | `absorb` (l.38) |

---

### `pkg/ai_crew/entities.py`

> As entidades pydantic/dataclass que faltam ao `corpus` para o modelo `ai_crew`. `SquadDoc` herda `ManifestDoc` (inclusive `extra="forbid"`); `DossierAutorado`/`DossierSliceAutorada` relaxam `source_path`/`content_hash` para o que o Estúdio grava sem arquivo. Depende de `corpus.entities`, `corpus.graph.CorpusGraph`, `pydantic`.

#### Funções do módulo
Nenhuma (só tipos). `SquadOrigin = Literal["squads","squads-inprogress","recipe-template","panel"]` (l.35).

#### Classe `SquadDoc(ManifestDoc)` (l.38)
Campos: `origin`, `backbone=""`, `readout_template`, `recipe_origin`, `roles`, `phases`, estado de autoria (`objective_goal/decision/truth`, `context_strategic`), `source_path: Optional = None`, `content_hash: str = ""` (vazio = sinal para o escritor calcular). Sem métodos.
Usada por: `absorb._absorver`/`_templates`; `pkg/routes/studio.py:151` (`_para_documentos` → Studio squad `gravar_squad`).

#### Classe `DossierAutorado(DossierDoc)` (l.83)
`source_path=None`, `content_hash=""`. Sem métodos. Usada por `studio_dossiers.py:353` (`criar_dossier`) e `:385` (`editar_dossier`).

#### Classe `DossierSliceAutorada(DossierSliceDoc)` (l.107)
`ordinal=0` (sobrescrito por `writer._ordinal_da_slice`), `content_hash=""`. Usada por `studio_dossiers.py:514` (`gravar_slice`).

#### Classe `AiCrewBundle` (dataclass, l.125)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `counts()` | 139 | `graph.counts()` + `squads`, `squad_roles`, `squad_phases`. | Nenhum. | `scripts/ingest_ai_crew.py:71` |

---

### `pkg/ai_crew/loader.py`

> Carrega o corpus das **duas gavetas** de manifesto (`crew_data/squads` e `crew_data/squads-inprogress`), marcando a procedência de cada um. Reusa `corpus.parser.load_corpus`/`parse_manifest`. Lê filesystem; não toca DB.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_manifestos_da_gaveta(pasta, app_root)` | 28 | Lista `.yaml/.yml` ordenados da pasta e parseia cada um; pasta ausente → `[]`. | Leitura de disco (`os.listdir`, parse). | `load_ai_crew` (l.51) |
| `load_ai_crew(skill_dir, squads_dir, inprogress_dir=None)` | 36 | `load_corpus` da gaveta publicada; acrescenta os manifestos de `inprogress` (slug repetido entre gavetas → `CorpusError`); revalida o grafo; checa agente repetido; devolve `AiCrewBundle` com `origem_por_slug`. | Leitura de disco. Muta `grafo.manifests`/`manifest_members`. | `scripts/ingest_ai_crew.py:70` |
| `_sem_agente_repetido(grafo)` | 73 | Garante que `(manifest_slug, agent_slug)` não se repete (PK de `squad_expert` é versão+expert). | Nenhum; levanta `CorpusError`. | `load_ai_crew` (l.67) |

---

### `pkg/ai_crew/models.py`

> ORM do schema `ai_crew` (SQLAlchemy 2, `DeclarativeBase` própria `AiCrewBase` com `MetaData(schema=SCHEMA)`). `SCHEMA` vem de `AI_CREW_DB_SCHEMA`, **obrigatória**, lida no import (`_required_schema`, l.46-64). PK substituta `id` (`BigInteger Identity(always=True)`) nas identidades; slug único **por dono** via dois índices parciais. Nenhum módulo de runtime usa as classes ORM para consultar: tudo é SQL textual. Importam daqui só `SCHEMA` (`leitura`, `participantes`, `writer`, `routes/studio.py:38`, `routes/studio_dossiers.py:40`, `scripts/ingest_ai_crew.py:41`) e `AiCrewBase` (`alembic/env.py:35`, `versioning.publish` l.134).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_required_schema(environ=None)` | 46 | Lê `AI_CREW_DB_SCHEMA`; vazio → `RuntimeError`. | Lê `os.environ`; falha no import do módulo. | `models.py:64` (`SCHEMA = ...`) |
| `_pk()` | 98 | Coluna `BigInteger Identity(always=True)` PK. | — | classes de identidade |
| `_ck_status(tabela)` | 102 | `CHECK status IN ('draft','published')` nomeado `ck_<t>_status`. | — | todas as `*Version` |
| `_ck_published_at(tabela)` | 106 | `CHECK (status='published') = (published_at IS NOT NULL)`. | — | todas as `*Version` |
| `_um_rascunho(tabela, coluna)` | 114 | INV-08: índice único parcial `uq_<t>_um_rascunho` `WHERE status='draft'`. | — | todas as `*Version` |
| `_slug_por_tenant(tabela)` | 124 | Dois índices únicos parciais: `uq_<t>_slug_compartilhado (slug) WHERE tenant_id IS NULL` e `uq_<t>_slug_do_tenant (tenant_id, slug) WHERE tenant_id IS NOT NULL`. | — | `Expert`, `Method`, `Dossier`, `Squad` |
| `_ponteiro(identidade, versao, fk_col)` | 157 | FK composta `(published_version_id, id) → <versao>(id, <ent>_id)`, `RESTRICT`, `use_alter=True`, `fk_<ent>_published_version`. | — | as 6 identidades |
| `_ativo(tabela)` | 222 | Índice parcial `ix_<t>_ativo (slug) WHERE archived_at IS NULL`. | — | `Expert`, `Method`, `Dossier`, `Squad` |

#### Mixins

| Mixin | Linha | Colunas |
|---|---|---|
| `VersionMixin` | 72 | `id` PK identity, `version int NN`, `status text NN`, `content_hash text NN`, `created_at timestamptz default now()`, `published_at timestamptz` |
| `PosseMixin` | 176 | `tenant_id text` (indexado, **sem FK**; NULL = acervo MJV), `created_by text` (rastro, não ACL) |
| `ArquivavelMixin` | 202 | `archived_at timestamptz` (NULL = ativo), `archived_by text` |

Constantes: `ARQUETIPOS` (l.92), `STATUS` (l.93), `PAUSAS = 'nunca','manual','sempre'` (l.95).

#### Identidades

| Modelo (linha) | Tabela SQL | Colunas-chave | Relações / FKs | Constraints / índices |
|---|---|---|---|---|
| `Expert` (230) | `expert` | `id`, `slug`, `published_version_id`, `created_at` + Posse + Arquivável (redeclara `archived_at/by` l.240-242) | `fk_expert_published_version` → `expert_version(id, expert_id)` | `uq_expert_slug_compartilhado`, `uq_expert_slug_do_tenant`, `ix_expert_ativo` (**declarado 2×**: l.246 e l.250-254) |
| `Method` (258) | `method` | `id`, `slug`, `published_version_id`, `created_at` + Posse + Arquivável | ponteiro → `method_version` | slug por tenant, `ix_method_ativo` |
| `Dossier` (275) | `dossier` | `id`, `slug`, `published_version_id`, `created_at` + Posse + Arquivável (redeclara l.285-287) | ponteiro → `dossier_version` | slug por tenant, `ix_dossier_ativo` (**declarado 2×**: l.291 e l.293-297) |
| `DossierSlice` (301) | `dossier_slice` | `id`, `dossier_id`, `filename`, `published_version_id`, `created_at`, `archived_at`, `archived_by` (sem Posse) | `dossier_id → dossier.id` `CASCADE`; ponteiro → `dossier_slice_version` | `uq_dossier_slice_arquivo (dossier_id, filename)`, `ix_dossier_slice_dossier`, `ix_dossier_slice_ativa` parcial |
| `VisualArtifact` (345) | `visual_artifact` | `id`, `path`, `category`, `published_version_id`, `created_at` (sem Posse/Arquivável) | ponteiro → `visual_artifact_version` | `uq_visual_artifact_path`, `ck_visual_artifact_category IN ('method','readout','partial')` |
| `Squad` (376) | `squad` | `id`, `slug`, `published_version_id`, `created_at` + Posse + Arquivável | ponteiro → `squad_version` | slug por tenant, `ix_squad_ativo` |

#### Versões (todas com `VersionMixin`, `uq_<t>_seq (<ent>_id, version)`, `uq_<t>_identidade (id, <ent>_id)`, `ck_<t>_status`, `ck_<t>_published_at`, `uq_<t>_um_rascunho`)

| Modelo (linha) | Tabela | FK para identidade | Colunas de payload | Constraints extras |
|---|---|---|---|---|
| `ExpertVersion` (396) | `expert_version` | `expert_id → expert.id CASCADE` | `name`, `archetype`, `description`, `model` (⚠ sensível), `uses_methods/dossiers/datasets`, `default_knowledge text[]`, `persona` (⚠ system prompt), `tensions text[]`, `avatar_url`, `group_label`, `traits text[]`, `source_path` (anulável) | `ck_expert_version_archetype` |
| `MethodVersion` (445) | `method_version` | `method_id → method.id CASCADE` | `name`, `kind`, `description`, `sources[]`, `modes[]`, `body`, `source_path` | `ck_method_version_kind IN ('technique','framework','rubric')` |
| `DossierVersion` (472) | `dossier_version` | `dossier_id → dossier.id CASCADE` | `name`, `description`, `sources[]`, `index_body`, `source_path` | — |
| `DossierSliceVersion` (496) | `dossier_slice_version` | `dossier_slice_id → dossier_slice.id CASCADE` | `slice`, `sources[]`, `body`, `ordinal` | — |
| `VisualArtifactVersion` (516) | `visual_artifact_version` | `visual_artifact_id → visual_artifact.id CASCADE` | `filename`, `html`, `context_schema`, `source_path NN` | — |
| `SquadVersion` (539) | `squad_version` | `squad_id → squad.id CASCADE` | `name`, `description`, `language` (default `pt-BR`), `origin`, `orchestrator_title`, `context`, `posture[]`, `backbone`, `recipe_origin` (não-FK), `quality_gate_enabled`, `quality_gate_judge_model` (⚠), `synthesizer_fallback_expert_id → expert.id RESTRICT`, `objective_goal/decision/truth`, `context_strategic`, `source_path` | `ck_squad_version_origin IN ('squads','squads-inprogress','recipe-template','panel')` |

#### Filhas de `squad_version` e associações

| Modelo (linha) | Tabela | PK | FKs | Constraints / índices |
|---|---|---|---|---|
| `SquadRole` (616) | `squad_role` | `(squad_version_id, role_id)` | `squad_version_id → squad_version.id CASCADE` | `ck_squad_role_archetype`, `uq_squad_role_papel` |
| `SquadPhase` (641) | `squad_phase` | `(squad_version_id, phase_id text)` | idem | `ck_squad_phase_hitl IN PAUSAS`, `ck_squad_phase_budget >= 0`; colunas `participants[]`, `tasks jsonb`, `rounds[]`, `slots jsonb`, `artifact`, `variant`, `gate`, `hitl text`, `ordinal`, `task`, `budget`, `consolidate`, `writer` |
| `SquadExpert` (699) | `squad_expert` | `(squad_version_id, expert_id)` | `squad_version_id` CASCADE; `expert_id → expert.id RESTRICT`; `dossier_id → dossier.id RESTRICT`; **`fk_squad_expert_papel (squad_version_id, role_id) → squad_role` RESTRICT (INV-05)** | `ix_squad_expert_expert`, `ix_squad_expert_papel` |
| `ExpertMethod` (735) | `expert_method` | `(expert_version_id, method_id)` | `expert_version` CASCADE; `method` RESTRICT | `ix_expert_method_method`; colunas `purpose`, `modes[]`, `ordinal` |
| `ExpertDossier` (754) | `expert_dossier` | `(expert_version_id, dossier_id)` | `expert_version` CASCADE; `dossier` RESTRICT | `ix_expert_dossier_dossier` |
| `ExpertDossierSlice` (773) | `expert_dossier_slice` | `(expert_version_id, dossier_slice_id)` | `expert_version` CASCADE; `dossier_slice` RESTRICT | `ix_expert_dossier_slice_slice`; coluna `purpose` |
| `MethodVisualArtifact` (794) | `method_visual_artifact` | `(method_version_id, visual_artifact_id)` | `method_version` CASCADE; `visual_artifact` RESTRICT | `ix_method_visual_artifact_artefato` |
| `SquadMethod` (813) | `squad_method` | `(squad_version_id, method_id)` | `squad_version` CASCADE; `method` RESTRICT | `ck_squad_method_link_kind IN ('quality_gate_rubric')` |
| `SquadVisualArtifact` (836) | `squad_visual_artifact` | `(squad_version_id, visual_artifact_id)` | `squad_version` CASCADE; `visual_artifact` RESTRICT | `ck_squad_visual_artifact_link_kind IN ('readout_template')` |

Métodos de instância: nenhum modelo define métodos (só colunas/`__table_args__`). A view `v_participants` lida por `participantes.py` **não** está mapeada aqui (vem da migration `c5e8a1f4d7b2`, segundo o docstring de `participantes.py:3`).

---

### `pkg/ai_crew/versioning.py`

> Decisão D5: `plan()` puro (sem conexão) decide, documento a documento, entre `criar_identidade`, `criar_rascunho`, `atualizar_rascunho` e `inalterado`, comparando `content_hash`. `publish()` é a mecânica de promover rascunho. Usado pelo ingestor e pelo escritor do Estúdio (`writer.py`); **a v3 (`escrita.py`) não usa este módulo**.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `plan(alvos, estado)` | 80 | Para cada `Alvo`: sem estado → `criar_identidade v1` (status = `status_inicial`); com rascunho → `inalterado` (hash igual) ou `atualizar_rascunho` (mesmo `version_id`); com publicada igual → `inalterado`; senão `criar_rascunho` `vN+1` **draft**. Identidade ausente dos alvos não gera decisão (preserva). | Nenhum (puro). | `scripts/ingest_ai_crew.py:75`; `writer.gravar_squad:782`; `writer.gravar_dossier:931`; `writer.gravar_slice:1049` |
| `publish(conn, schema, entidade, chave_slug)` | 122 | Acha o rascunho da identidade pelo slug, faz `UPDATE <versao> SET status='published', published_at=now()` e `UPDATE <ident> SET published_version_id`. Sem rascunho → `ValueError`. | `SELECT` em `<ident> JOIN <versao>`; 2 `UPDATE`s (tabelas de `_FAMILIA`, l.167). | **sem chamador em src** |

#### Classes (dataclasses)

| Classe / método | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `Alvo` | 31 | `entidade`, `chave`, `content_hash`, `status_inicial='published'`. | — | `writer.montar_alvos`, `writer.gravar_*` |
| `EstadoIdentidade` | 46 | `identidade_id`, `max_version`, `published_hash`, `draft_version_id`, `draft_hash`. | — | `writer.estado_atual`, `writer._estado_da_identidade` |
| `Decisao` | 57 | `alvo`, `acao`, `version`, `status`, `version_id`. | — | `plan`, `writer.gravar_*` |
| `VersionPlan.por_acao(acao)` | 70 | Filtra decisões por ação. | — | **sem chamador em src** |
| `VersionPlan.resumo()` | 73 | Contagem por ação. | — | `scripts/ingest_ai_crew.py:76` |

---

### `pkg/ai_crew/validators.py`

> Invariantes de estado que nem `CHECK` nem FK alcançam (contagem ou coluna de outra tabela). INV-05 e INV-08 ficaram no banco. Só SQL de leitura.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `check(conn, schema)` | 207 | Roda as consultas de `_CHECAGENS` (l.31-204): INV-01, 02, 03, 04, 06, 07, 09, 13; devolve `Violation`s. | `SELECT`s em `method_visual_artifact`, `method_version`, `method`, `visual_artifact`, `squad_visual_artifact`, `squad_expert`, `squad_version`, `squad`, `expert`, `expert_dossier`, `expert_version`, `squad_method`, `expert_method`, `expert_dossier_slice`, `dossier_slice`, `dossier`. | `scripts/ingest_ai_crew.py:82` (falha → `SystemExit`, rollback) |
| `publish_gate(conn, schema, entidade, version_id)` | 216 | INV-11: só para `squad`, lista expert / método-rubrica / artefato referenciados sem `published_version_id`. | `SELECT` em `squad_expert`, `expert`, `squad_method`, `method`, `squad_visual_artifact`, `visual_artifact`. | **sem chamador em src** |

#### Classe `Violation` (dataclass, l.21)

| Método | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `__str__` | 25 | `"INV-xx: detalhe"`. | — | `scripts/ingest_ai_crew.py:85` (f-string) |

---

### `pkg/ai_crew/scoping.py`

> A regra única de "quem enxerga o quê" e "qual linha um slug resolve" por **tenant**: `tenant_id IS NULL` = acervo MJV; do tenant vence o compartilhado. Usado pelo Estúdio (`routes/studio*.py`, `writer._ref`); a v3 CRUD não passa por aqui (`leitura` fixa `tenant_id IS NULL`). Nada devolve `persona`/`model`. Tabela entra em f-string só via allowlist `ENTIDADES` (l.30).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_tabela(entidade)` | 33 | Allowlist `squad/expert/method/dossier`; outra → `ValueError`. | — | `resolver`, `dono`, `versao_efetiva` |
| `resolver(conn, schema, entidade, slug, tenant_id)` | 70 | id da identidade com `slug` e `tenant_id IS NULL OR = :tenant`, `ORDER BY (tenant_id IS NOT NULL) DESC LIMIT 1`; filtra `archived_at IS NULL` **só** para `expert`/`dossier` (`_ARQUIVAVEIS`, l.67). | `SELECT id FROM <schema>.<entidade>`. | `writer._ref:660`; Studio squad `_ler_alvo` (`studio.py:319`, → `sugerir_experts`); Studio dossiês `_corpo_da_slice:214` (→ `ler_slice`), `criar_dossier:355`, `editar_dossier:390`, `gravar_slice:520`, `arquivar_slice:561`, `mover_slice:597-598` |
| `resolver_para_elenco(conn, schema, slug, tenant_id)` | 110 | Expert de **qualquer** dono, ordem `_ORDEM_DO_ACERVO` (tenant=0, compartilhado=1, alheio=2). **Não filtra `archived_at`.** | `SELECT i.id FROM expert`. | `writer._ref:658` (→ Studio squad `gravar_squad`) |
| `experts_do_acervo(conn, schema, tenant_id)` | 131 | Universo da sugestão: `DISTINCT ON (slug)` sobre todos os experts ativos, desempate `_ORDEM_DO_ACERVO` + versão vigente. | `SELECT expert JOIN expert_version`. | Studio squad `_ler_alvo` (`studio.py:355`, → `sugerir_experts`) |
| `_expert_visivel(linha)` | 158 | Linha → `ExpertVisivel`. | — | `experts_do_acervo` (l.155) |
| `dono(conn, schema, entidade, ident_id)` | 170 | `tenant_id` da identidade. | `SELECT tenant_id`. | **sem chamador em src** |
| `versao_efetiva(conn, schema, entidade, ident_id)` | 179 | id da versão vigente: a apontada por `published_version_id`, senão a de maior `version`. | `SELECT <t> JOIN <t>_version`. | Studio squad `_ler_alvo` (`studio.py:322`) |
| `experts_visiveis(conn, schema, tenant_id)` | 204 | Experts do tenant + compartilhados, ativos, `DISTINCT ON (slug)`. | `SELECT expert JOIN expert_version`. | **sem chamador em src** (só citada em docstrings) |
| `dossiers_visiveis(conn, schema, tenant_id)` | 304 | Duas consultas: dossiês (tenant + compartilhado, ativos, `DISTINCT ON slug`) e fatias ativas desses dossiês (versão vigente, `octet_length(body)` como `size`, sem `body`); `origin` = `files` se `created_by IS NULL`, senão `panel`. | `SELECT dossier JOIN dossier_version`; `SELECT dossier_slice JOIN dossier_slice_version`. | Studio dossiês `listar_dossiers` (`studio_dossiers.py:133`) |

#### Classes (dataclasses frozen)
`ExpertVisivel` (l.43: `expert_id, slug, name, archetype, description, tensions, tenant_id`) — usada em `pkg/studio_compose.py:33,83,93,146,161`. `SliceVisivel` (l.252) e `DossierVisivel` (l.276) — retorno de `dossiers_visiveis`. Nenhuma tem métodos.

---

### `pkg/ai_crew/leitura.py`

> Leitura do acervo **compartilhado** para a v3 (`tenant_id IS NULL` sempre, D-4). Versão vigente via `JOIN LATERAL` (mesma ordem de `scoping.versao_efetiva`). Nenhum `SELECT` traz `model` nem `quality_gate_judge_model`. A ficha devolve arestas por slug, no formato do corpo de escrita. Constantes: `ENTIDADES` (allowlist, l.30), `CAMPOS` (l.33-49, colunas de versão por entidade, também usadas pela escrita), `CAMPOS_DA_FATIA` (l.52), `_RESUMO_EXTRA` (l.54), `_ARESTAS_DO_SQUAD` (l.143-172, subconsultas `json_agg`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_tabela(entidade)` | 67 | Allowlist. | — | todas abaixo |
| `vigente(entidade, alias_ident="i", alias_versao="v")` | 73 | Fragmento SQL `JOIN LATERAL (... ORDER BY (x.id = i.published_version_id) DESC, x.version DESC LIMIT 1)`. | — (gera SQL). | `listar:91`, `ficha:186`, `uso._VIGENTES:29` |
| `listar(conn, entidade)` | 83 | Resumo de todas as identidades compartilhadas ativas: slug, name, description, version, status, `v.created_at AS updated_at` + extras (`archetype/avatar_url/group_label/traits`, `kind`, `slices_count`, `origin/members_count`). | `SELECT <t> + LATERAL <t>_version` (+ subselects em `dossier_slice`/`squad_expert`). | v3 CRUD `listar` (`_crud.py:92`) |
| `identidade(conn, entidade, slug, *, travar=False)` | 100 | Linha `id, archived_at, published_version_id` da identidade compartilhada (ativa ou arquivada); `travar=True` → `FOR UPDATE`. | `SELECT ... [FOR UPDATE]`. | `escrita.gravar:152`, `escrita.arquivar:532` |
| `ids_ativos(conn, entidade, slugs)` | 117 | `slug → id` das compartilhadas ativas entre `slugs`. | `SELECT slug, id ... slug = ANY(:s)`. | `escrita._resolver_referencias` (l.319, 320, 353, 354, 358) |
| `_json(valor)` | 133 | `json.loads` se vier `str`. | — | `ficha` (l.213-217) |
| `ficha(conn, entidade, slug)` | 175 | Campos de `CAMPOS[t]` + `ident_id`, `version_id`, `version`, `status`, `updated_at`(=`created_at` da versão), `published_at`; squad: arestas em subconsultas; expert: `_arestas_do_agente`; method: `visual_artifact_path`; dossier: `slices`. | `SELECT` principal; expert +3 `SELECT`s; method +1; dossier +1 (`fatias_do_dossie`). | v3 CRUD `_ficha` (`_crud.py:72` → `ler`, `restaurar`); `escrita.gravar:173` |
| `_arestas_do_agente(conn, vid)` | 222 | `methods` (`expert_method JOIN method`) e `dossiers` (união de `expert_dossier` e `expert_dossier_slice`), ordenados. | 3 `SELECT`s. | `ficha:198` |
| `fatias_do_dossie(conn, dossier_id)` | 263 | Fatias do dossiê com a versão vigente (`JOIN LATERAL dossier_slice_version`), incl. `slice_id`, `version_id`, `status`. **Inclui fatias arquivadas** (sem filtro de `archived_at`). | `SELECT dossier_slice + LATERAL`. | `ficha:210`; `escrita._gravar_fatias:503` |

---

### `pkg/ai_crew/uso.py`

> "Em uso" (P-5): quem referencia uma identidade pela **versão vigente** de uma identidade **ativa**, de **qualquer dono**. Base do 409 do DELETE da v3. Depende de `leitura.S` e `leitura.vigente`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `quem_usa(conn, entidade, ident_id)` | 73 | Roda as consultas de `_CONSULTAS[entidade]` (l.35-70) e devolve `[{entidade, slug, name}]` deduplicado e ordenado. `expert` ← `squad_expert` + `squad_version.synthesizer_fallback_expert_id`; `method` ← `expert_method` + `squad_method`; `dossier` ← `expert_dossier` + `expert_dossier_slice` (via fatia) + `squad_expert.dossier_id`; `squad` ← nada. | `SELECT`s sobre `squad`/`expert` + `LATERAL` vigente e as tabelas de aresta. | `escrita.arquivar:535` (→ v3 CRUD `arquivar`, DELETE) |

---

### `pkg/ai_crew/escrita.py`

> Escrita do acervo **compartilhado** pela v3: gravar (criar/atualizar), arquivar, restaurar. Regras: **D-8** — atualizar não muda status (vigente `draft` → reescrita no lugar; vigente `published` → `vN+1 published` e reaponta o ponteiro); criar nasce `published`; **D-4** — só `tenant_id IS NULL` e referências só entre compartilhadas ativas; **P-2** — `model`/`quality_gate_judge_model` herdados. "Nada mudou" compara conteúdo canônico (ficha normalizada × corpo), não o `content_hash` do ingestor. Uma transação do chamador (`db.write`). Depende de `leitura`, `uso`, `sqlalchemy`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `canonico(entidade, corpo)` | 113 | Ordena listas por `_ORDENS` (l.98-110); para expert ordena `slices` de cada dossiê por `filename`. | — | `gravar:167`, `_normalizada:203` |
| `hash_de(dados)` | 126 | SHA-256 de `json.dumps(sort_keys, separators fixos, default=str)`. | — | `gravar:181`, `_gravar_fatias:524` |
| `gravar(conn, entidade, corpo, *, sub, criar, normalizar)` | 137 | Trava identidade (`FOR UPDATE`); criar: arquivado → `SlugArquivado`, existente → `SlugTomado`; atualizar: ausente/arquivado → `NaoEncontrado`. Resolve referências; dossiê confere fatias omitidas; compara ficha normalizada × corpo canônico (`inalterado`); monta colunas (CAMPOS + herdados + `synthesizer_fallback_expert_id` + `source_path=None` + `content_hash`); `draft` → `_reescrever_rascunho`, senão `_gravar_versao`; regrava arestas; dossiê grava fatias. | Ver funções internas: `SELECT ... FOR UPDATE`, `INSERT/UPDATE <t>`, `<t>_version`, arestas, `dossier_slice(_version)`. | v3 CRUD `_gravar` (`_crud.py:80-83`) → `criar` (POST) e `atualizar` (PUT) |
| `_normalizada(entidade, ficha, normalizar)` | 196 | `canonico(normalizar(ficha))`; `ValidationError` → `None` (conta como "mudou"). | — | `gravar:174` |
| `_criar_identidade(conn, entidade, slug, sub)` | 208 | `INSERT INTO <t> (slug, tenant_id NULL, created_by)`; colisão em `slug_compartilhado` → `SlugTomado`. | `INSERT <t>`. | `gravar:170` |
| `_herdados(conn, entidade, anterior)` | 225 | expert: `model` da versão anterior (ou `None`); squad: `quality_gate_judge_model` e `origin` da anterior (criação: `None` e `'panel'`). | `SELECT model FROM expert_version` / `SELECT quality_gate_judge_model, origin FROM squad_version`. | `gravar:178` |
| `_reescrever_rascunho(conn, entidade, vid, colunas)` | 246 | `UPDATE <t>_version SET ... WHERE id=:vid AND status='draft'` (não toca `status`, `published_at`, `created_at`). | `UPDATE <t>_version`. | `gravar:185` |
| `_gravar_versao(conn, entidade, ident_id, colunas, *, criar)` | 256 | `max(version)+1`; `INSERT <t>_version (... status='published', published_at=now())`; colisão em `_version_seq` → `VersaoConcorrente`; `UPDATE <t> SET published_version_id`. | `SELECT max`, `INSERT <t>_version`, `UPDATE <t>`. | `gravar:188`; `_gravar_fatias:525` (para `dossier_slice`) |
| `_faltando(pedidos, achados, rotulo)` | 297 | Lista de faltantes formatada. | — | `_resolver_referencias` |
| `_artefato(conn, path, categoria, erros)` | 301 | id do `visual_artifact` com `path` e `category` esperada; senão acumula erro. | `SELECT visual_artifact`. | `_resolver_referencias:344,362` |
| `_resolver_referencias(conn, entidade, corpo)` | 311 | expert: métodos, dossiês e fatias; method: visual; squad: agentes (+fallback), dossiês, rubrica, readout, coluna `synthesizer_fallback_expert_id`. Qualquer falta → um `ReferenciaInvalida` (422). | `SELECT`s via `leitura.ids_ativos`, `dossier_slice`, `visual_artifact`. | `gravar:163` |
| `_conferir_fatias_omitidas(conn, dossier_id, corpo)` | 375 | P-4: o PUT do dossiê precisa listar todas as fatias existentes; senão `CorpoInvalido`. | `SELECT filename FROM dossier_slice`. | `gravar:165` |
| `_limpar(conn, tabela, coluna, vid)` | 394 | `DELETE FROM <tabela> WHERE <coluna>=:v`. | `DELETE`. | `_gravar_arestas` (l.402, 432, 446) |
| `_gravar_arestas(conn, entidade, vid, corpo, refs)` | 399 | expert: limpa e insere `expert_method`, `expert_dossier`, `expert_dossier_slice`; method: `method_visual_artifact`; squad: limpa `squad_expert/role/phase/method/visual_artifact` e insere `squad_role`, `squad_phase` (incl. `task/budget/consolidate/writer`, `hitl` texto), `squad_expert`, `squad_method`, `squad_visual_artifact`. | `DELETE` + `INSERT`s nessas tabelas. | `gravar:190` |
| `_gravar_fatias(conn, dossier_id, fatias)` | 501 | Por fatia: nova → `INSERT dossier_slice`; existente publicada e igual → pula; senão `_gravar_versao("dossier_slice", ...)` (`published`). | `INSERT dossier_slice`, `INSERT dossier_slice_version`, `UPDATE dossier_slice`. | `gravar:192` |
| `arquivar(conn, entidade, slug, sub)` | 531 | Trava; ausente/arquivado → `NaoEncontrado`; `uso.quem_usa` não vazio → `EmUso`; `UPDATE <t> SET archived_at=now(), archived_by`. | `SELECT FOR UPDATE`, consultas de `uso`, `UPDATE <t>`. | v3 CRUD `arquivar` (`_crud.py:115`, DELETE) |
| `restaurar(conn, entidade, slug)` | 544 | `UPDATE <t> SET archived_at=NULL ... WHERE slug, tenant_id IS NULL, archived_at IS NOT NULL RETURNING id`; nada → `NaoEncontrado`. | `UPDATE <t>`. | v3 CRUD `restaurar` (`_crud.py:124`) |

#### Classes de erro (l.46-82) e `Resultado` (l.86)
`ErroDaV3` → `NaoEncontrado` (404), `SlugTomado` (409), `SlugArquivado` (409), `CorpoInvalido` (422) → `ReferenciaInvalida` (422), `EmUso` (409 com `referencias`), `VersaoConcorrente` (409). Tradução em `_crud._traduzir` (`_crud.py:39-54`).

| Método | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `EmUso.__init__(entidade, slug, referencias)` | 73 | Mensagem + `self.referencias`. | — | `arquivar:537` |

`Resultado(slug, version, status, acao)` — `acao` ∈ `criar_identidade | nova_versao | salvar_rascunho | inalterado` (l.90).

---

### `pkg/ai_crew/participantes.py`

> Lista agentes e personas do Squad Studio a partir da view `{SCHEMA}.v_participants`, recortada pelo `EscopoDeLeitura` (de `pkg/tenant`). Escopo "tudo" (mjv-admin sem cliente) = todas as linhas; escopo T = agentes compartilhados + de T (do tenant vence, `DISTINCT ON slug`) e personas de T. Ordem e campos derivados em Python.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `listar(conn, escopo, kind=None)` | 53 | Valida `kind`; `escopo.todos` → `SELECT * FROM v_participants WHERE kind = ANY`; senão `UNION ALL` de `_AGENTES_DO_TENANT` (l.38) e `_PERSONAS_DO_TENANT` (l.46); converte e ordena. | `SELECT` na view `v_participants`. | `pkg/v3/routes/participants.py:41` (`listar_participantes`, GET `/squad/v3/participants`) |
| `item_da_linha(linha)` | 79 | Linha → dict de `ParticipanteAgente` (slug, archetype, group só com rótulo, tags=traits) ou `ParticipantePersona` (id, group, demographics, tags). | — | `listar:76` |
| `idade_de(valor)` | 118 | Converte texto em int só se casar `\d{1,3}` inteiro. | — | `item_da_linha:99` |
| `tags_da_persona(idade, profissao, cidade)` | 125 | `["N anos", profissão, cidade]` sem vazios. | — | `item_da_linha:114` |
| `ordenar(itens)` | 132 | Agentes antes de personas, por `name.casefold()`, depois `ref`. | — | `listar:76` |

---

### `pkg/ai_crew/writer.py`

> O ESCRITOR compartilhado entre o **ingestor** (`scripts/ingest_ai_crew.py`, corpus inteiro, numa transação) e as rotas do **Estúdio** (`routes/studio.py`, `routes/studio_dossiers.py`). A decisão de versão vem de `versioning.plan()`. Nenhuma função abre transação. Para o painel: squad nasce/muda como `draft` e é por tenant; dossiê e fatia são do acervo compartilhado e **sempre `published`** (`_sempre_publicada`); arquivar/restaurar/mover dossiês e fatias. Constantes: `FAMILIAS` (l.35, allowlist de tabelas), `_COM_DONO` (l.47).

#### Funções do módulo — ingestor

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `pausa_do_hitl(hitl)` | 50 | `True` → `'manual'`, `False` → `'nunca'`. | — | `_arestas:407`, `_filhas_do_squad:705` |
| `_identidade_de(entidade, doc)` | 62 | Colunas da identidade: `slug`; slice → `chave_slug`+`filename`; artefato → `path`+`category`. | — | `_garantir_identidade:192` |
| `_payload_de(entidade, doc)` | 71 | Colunas da versão por entidade. Expert: sem `avatar_url/group_label/traits`, `tensions: []` fixo; squad: `quality_gate_judge_model: None`, sem `synthesizer_fallback_expert_id`. | — | `_gravar_versao:224` |
| `_chave_de(entidade, doc)` | 119 | Chave natural (`dossier/filename`, `path` ou `slug`). | — | `aplicar:258`, `_garantir_identidade:188`, `montar_alvos:444`, `gravar_slice:1032` |
| `_status_inicial(entidade, doc)` | 127 | Squad `squads-inprogress`/`recipe-template` → `draft`; resto `published`. | — | `montar_alvos:445` |
| `coletar(bundle)` | 134 | Docs por entidade (inclui `expert` = `g.agents`). | — | `aplicar:258`, `montar_alvos:446` |
| `estado_atual(conn)` | 149 | Para as 6 famílias, `max_version`, hash da publicada, rascunho e hash do rascunho; famílias com dono filtram `tenant_id IS NULL`. | `SELECT ... GROUP BY` em cada identidade + versão (+ `dossier` para fatias). | `scripts/ingest_ai_crew.py:75` |
| `_garantir_identidade(conn, entidade, doc, cache)` | 186 | Busca (com `tenant_id IS NULL` para entidades com slug) ou insere a identidade; memoiza em `cache`. | `SELECT` / `INSERT <ident>`. | `aplicar:269` |
| `_gravar_versao(conn, entidade, doc, decisao, identidade_id)` | 222 | `atualizar_rascunho` → `UPDATE <versao> SET payload, content_hash WHERE id`; senão `INSERT <versao>` (com `published_at=now()` se `published`). | `UPDATE`/`INSERT <versao>`. | `aplicar:272`; `gravar_squad:794`; `gravar_dossier:940`; `gravar_slice:1058` |
| `_apontar_publicada(conn, entidade, identidade_id, version_id)` | 248 | `UPDATE <ident> SET published_version_id`. | `UPDATE <ident>`. | `aplicar:275`; `gravar_dossier:941`; `gravar_slice:1059` |
| `aplicar(conn, bundle, plano)` | 256 | Executa o plano na ordem dossier → slice → expert → method → artefato → squad; pula `inalterado`; reaponta só quando `published`; depois `_arestas`. Devolve totais. | Todas as tabelas do schema. | `scripts/ingest_ai_crew.py:80` |
| `_arestas(conn, bundle, cache, versoes, totais)` | 282 | Só para versões tocadas: limpa e reinsere `expert_method`, `expert_dossier_slice` (slice repetida → `SystemExit`), `expert_dossier`, `method_visual_artifact`, `squad_role`, `squad_phase` (sem `task/budget/consolidate/writer`), `squad_expert`, `squad_method`, `squad_visual_artifact`. Funções internas `vid` (l.290), `limpar` (l.293), `conta` (l.296). | `DELETE` + `INSERT` nessas tabelas. | `aplicar:278` |
| `montar_alvos(bundle)` | 442 | Um `Alvo` por doc. | — | `scripts/ingest_ai_crew.py:75` |

#### Funções do módulo — painel (Estúdio)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `hash_do_payload(doc, membros=())` | 565 | SHA-256 canônico de `doc.model_dump()` (sem `content_hash`/`source_path`) + membros. | — | `gravar_squad:756`, `gravar_dossier:910`, `gravar_slice:1030` |
| `_identidade_do_dono(conn, schema, slug, tenant_id)` | 591 | `(id, created_by)` do squad com `tenant_id = :t` exato. | `SELECT squad`. | `gravar_squad:758` |
| `_estado_da_identidade(conn, schema, entidade, identidade_id)` | 605 | `EstadoIdentidade` de UMA identidade (por id). | `SELECT <ident> LEFT JOIN <versao> GROUP BY`. | `gravar_squad:781`, `gravar_dossier:930`, `gravar_slice:1048` |
| `_ref(conn, schema, entidade, slug, tenant_id)` | 646 | Expert → `scoping.resolver_para_elenco` (qualquer dono); dossiê → `scoping.resolver` (tenant ou compartilhado, ativo). `None` → `ReferenciaDesconhecida`. | `SELECT` via `scoping`. | `_filhas_do_squad:717,720` |
| `_filhas_do_squad(conn, schema, version_id, doc, membros, tenant_id)` | 667 | `DELETE squad_expert/squad_role/squad_phase` da versão; `INSERT squad_role`, `squad_phase` (sem `task/budget/consolidate/writer`; `hitl` via `pausa_do_hitl`), `squad_expert`. **Não grava `squad_method` nem `squad_visual_artifact`.** | `DELETE` + `INSERT` em `squad_role`, `squad_phase`, `squad_expert`. | `gravar_squad:795` |
| `gravar_squad(conn, schema, doc, membros, *, tenant_id, created_by)` | 729 | Carimba `origin='panel'`, calcula hash; identidade nova → `INSERT squad (slug, tenant_id, created_by)` + v1 `draft`; existente de outro autor → `SlugEmUso`; senão `plan()`; `inalterado` sai sem escrever; grava versão e filhas. **Nunca publica.** | `SELECT/INSERT squad`, `INSERT/UPDATE squad_version`, filhas. | Studio squad `gravar_squad` (`studio.py:220`, PUT `/squad/studio/squads/{slug}`) |
| `_sempre_publicada(decisao)` | 827 | `replace(decisao, status="published")` se não for. | — | `gravar_dossier:931`, `gravar_slice:1049` |
| `_publicada_corrente(conn, schema, ident, identidade_id)` | 845 | `published_version_id` da identidade. | `SELECT`. | `gravar_dossier:936`, `gravar_slice:1054` |
| `_dossier_do_acervo(conn, schema, slug)` | 858 | `(id, created_by, arquivado)` do dossiê compartilhado, inclusive arquivado. | `SELECT dossier`. | `gravar_dossier:916`, `gravar_slice:1017`, `arquivar_dossier:1186`, `restaurar_dossier:1270` |
| `_so_o_painel_escreve(slug, created_by, arquivado)` | 877 | Arquivado → `DossierArquivado`; `created_by IS NULL` (ingerido) → `DossierDeOutraOrigem`. | — | `gravar_dossier:929`, `gravar_slice:1025` |
| `gravar_dossier(conn, schema, doc, *, created_by)` | 891 | Upsert do dossiê compartilhado; nova identidade → `INSERT dossier (slug, NULL, created_by)` + v1 `published`; existente → recusas + `plan()` + `_sempre_publicada`; `inalterado` sai sem escrever; senão grava versão e reaponta. | `SELECT/INSERT dossier`, `INSERT/UPDATE dossier_version`, `UPDATE dossier`. | Studio dossiês `criar_dossier` (`studio_dossiers.py:362`), `editar_dossier` (`:397`) |
| `slice_do_dossie(conn, schema, dossier_id, filename)` | 949 | id da fatia (arquivada ou não). | `SELECT dossier_slice`. | `gravar_slice:1027`; Studio dossiês `mover_slice` (`studio_dossiers.py:602`) |
| `_ordinal_da_slice(conn, schema, dossier_id, slice_id)` | 970 | Ordinal da publicada corrente da fatia, senão `MAX(ordinal)+1` entre as publicadas do dossiê (inclui arquivadas). | 1-2 `SELECT`s. | `gravar_slice:1028` |
| `gravar_slice(conn, schema, doc)` | 1005 | Dossiê pai precisa existir e ser do painel; atribui ordinal; hash; nova → `INSERT dossier_slice` + v1 `published`; existente → `plan()` + `_sempre_publicada`; `inalterado` sai. **Não checa se a fatia existente está arquivada.** | `SELECT/INSERT dossier_slice`, `INSERT/UPDATE dossier_slice_version`, `UPDATE dossier_slice`. | Studio dossiês `gravar_slice` (`studio_dossiers.py:527`) |
| `_bloqueadores_do_dossie(conn, schema, dossier_id)` | 1091 | Experts (qualquer versão, `expert_dossier`) e squads (qualquer versão, `squad_expert.dossier_id`) que citam o dossiê. | 2 `SELECT`s. | `arquivar_dossier:1195` |
| `_bloqueadores_da_slice(conn, schema, slice_id)` | 1132 | Experts (qualquer versão) via `expert_dossier_slice`. | `SELECT`. | `arquivar_slice:1245` |
| `_dossie_por_id(conn, schema, dossier_id)` | 1149 | `(slug, created_by, arquivado)` pelo id. | `SELECT dossier`. | `arquivar_slice:1227`, `mover_slice:1318` |
| `_recusa_origem(slug, created_by)` | 1158 | Só a recusa de origem (`DossierDeOutraOrigem`). | — | `arquivar_dossier:1191`, `arquivar_slice:1231`, `restaurar_dossier:1275`, `mover_slice:1321` |
| `arquivar_dossier(conn, schema, slug, *, arquivado_por)` | 1170 | Idempotente; devolve bloqueadores (→ 409) ou arquiva dossiê + fatias ativas com o mesmo `now()`. | `UPDATE dossier`, `UPDATE dossier_slice`. | Studio dossiês `arquivar_dossier` (`studio_dossiers.py:424`) |
| `arquivar_slice(conn, schema, dossier_id, filename, *, arquivado_por)` | 1219 | Idem para uma fatia. | `SELECT/UPDATE dossier_slice`. | Studio dossiês `arquivar_slice` (`studio_dossiers.py:564`) |
| `restaurar_dossier(conn, schema, slug)` | 1259 | Restaura as fatias com `archived_at` igual ao do dossiê e depois o dossiê; `False` se não estava arquivado. | 2 `UPDATE`s. | Studio dossiês `restaurar_dossier` (`studio_dossiers.py:450`) |
| `mover_slice(conn, schema, slice_id, destino_id)` | 1297 | Recusa origem/destino ingeridos; mesmo dossiê → no-op; nome ocupado no destino → `FilenameEmUso`; `UPDATE dossier_slice SET dossier_id`. | `SELECT`s + `UPDATE dossier_slice`. | Studio dossiês `mover_slice` (`studio_dossiers.py:606`) |

#### Classes

| Classe / método | Linha | O que faz | Chamado por |
|---|---|---|---|
| `ErroDeGravacao` | 463 | Base das recusas do painel. | — |
| `SlugEmUso.__init__(slug, criado_por)` | 467 / 481 | 409: slug do tenant criado por outra pessoa. | `gravar_squad:776`; capturado em `studio.py:226` |
| `ReferenciaDesconhecida` | 490 | 422/404: agente/dossiê inexistente ou invisível. | `_ref`, `gravar_slice`, `arquivar_*`, `restaurar_dossier`, `mover_slice`; capturado em `studio.py:230`, `studio_dossiers.py:657` |
| `DossierDeOutraOrigem` | 500 | Dossiê ingerido não é editável. | capturado em `studio_dossiers.py:651` |
| `FilenameEmUso` | 516 | 409 no move. | capturado em `studio_dossiers.py:653` |
| `DossierArquivado` | 526 | Dossiê arquivado. | capturado em `studio_dossiers.py:645` |
| `ResultadoGravacao` | 541 | `slug, identidade_id, version_id, version, status, acao` (vocabulário de `plan()`). | retorno de `gravar_*` |
| `Bloqueador` | 1082 | `tipo, slug, name`. | retorno de `arquivar_*` |

---

### `pkg/v3/schemas.py`

> Contratos pydantic da v3: corpo de escrita (`extra="forbid"`), fichas (corpo + `_Meta`, `extra="ignore"`), resumos, respostas e participantes. Sem `model`/`quality_gate_judge_model`; sem `tenant_id/created_by/origin/source_path/content_hash` (422 se enviados); arestas por slug. `Arquetipo`, `TipoDeMetodo`, `Pausa` espelham os `CHECK`s de `models.py`. `_SLUG = ^[a-z0-9][a-z0-9_-]*$` (l.46).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos | Chamado por |
|---|---|---|---|---|
| `_slug_valido(v)` | 55 | Regex de slug; falha → `ValueError` (422). | — | `_Identificado._v_slug` (l.85) |
| `_nome_nao_vazio(v)` | 63 | Nome não vazio, devolve `strip()`. | — | `_Identificado._v_nome` (l.90) |
| `_sem_repetidos(itens, chave, rotulo)` | 69 | Duplicata → `ValueError`. | — | `DossieDoAgente._fatias_unicas`, `AgentCorpo._arestas_unicas`, `DossierCorpo._fatias_unicas`, `SquadCorpo._elenco_coerente` |

#### Classes com métodos

| Classe / método | Linha | O que faz | Chamado por |
|---|---|---|---|
| `_Identificado._v_slug` | 84 | `field_validator("slug")`. | pydantic (corpos v3) |
| `_Identificado._v_nome` | 89 | `field_validator("name")`. | pydantic |
| `DossieDoAgente._fatias_unicas` | 113 | Fatia única por dossiê do agente. | pydantic |
| `AgentCorpo._arestas_unicas` | 147 | Método e dossiê únicos. | pydantic |
| `DossierCorpo._fatias_unicas` | 186 | Fatia única. | pydantic |
| `SquadCorpo._elenco_coerente` | 257 | Papéis, fases e agentes únicos; todo membro aponta papel existente (INV-05 → 422). | pydantic |

#### Classes de dados (sem métodos) e uso

| Classe | Linha | Uso |
|---|---|---|
| `_Corpo` | 49 | base `extra="forbid"` |
| `MetodoDoAgente`, `FatiaDoAgente`, `DossieDoAgente`, `AgentCorpo` | 96-120 | corpo de `agents`; `AgentCorpo.group_label` com `validation_alias=AliasChoices("group","group_label")`, `serialization_alias="group"` (l.137-141); inclui `persona` (l.123) |
| `MethodCorpo` | 156 | corpo de `methods` |
| `FatiaDoDossie`, `DossierCorpo` | 169-177 | corpo de `dossiers` |
| `PapelDoSquad`, `FaseDoSquad`, `MembroDoSquad`, `SquadCorpo` | 194-233 | corpo de `squads`; `FaseDoSquad.hitl: Pausa = "nunca"`, `budget >= 0` |
| `_Meta`, `AgentFicha`, `MethodFicha`, `DossierFicha`, `SquadFicha` | 276-295 | `response_model` de GET `/{slug}` e POST `/restore` (`v3/routes/*.py` → `montar_router`) |
| `_Resumo`, `AgentResumo`, `MethodResumo`, `DossierResumo`, `SquadResumo` | 299-329 | `response_model` de GET lista |
| `RespostaDaGravacao` | 334 | POST/PUT (`_crud.py:26,88`) |
| `Referencia`, `RespostaEmUso` | 342-348 | 409 do DELETE (`_crud.py:42`) |
| `GrupoDoParticipante`, `_Participante`, `ParticipanteAgente`, `Demografia`, `ParticipantePersona`, `Participante` (union discriminada), `RespostaDosParticipantes` | 367-413 | `pkg/v3/routes/participants.py:27,35` |

---

### Diagramas

#### (a) erDiagram — schema `ai_crew` (só o que `models.py` declara)

```mermaid
erDiagram
    expert ||--o{ expert_version : "versoes"
    expert |o--o| expert_version : "published_version_id"
    method ||--o{ method_version : "versoes"
    method |o--o| method_version : "published_version_id"
    dossier ||--o{ dossier_version : "versoes"
    dossier |o--o| dossier_version : "published_version_id"
    dossier ||--o{ dossier_slice : "composicao CASCADE"
    dossier_slice ||--o{ dossier_slice_version : "versoes"
    dossier_slice |o--o| dossier_slice_version : "published_version_id"
    visual_artifact ||--o{ visual_artifact_version : "versoes"
    visual_artifact |o--o| visual_artifact_version : "published_version_id"
    squad ||--o{ squad_version : "versoes"
    squad |o--o| squad_version : "published_version_id"
    expert |o--o{ squad_version : "synthesizer_fallback RESTRICT"
    squad_version ||--o{ squad_role : "CASCADE"
    squad_version ||--o{ squad_phase : "CASCADE"
    squad_version ||--o{ squad_expert : "CASCADE"
    squad_role ||--o{ squad_expert : "fk_squad_expert_papel INV-05"
    expert ||--o{ squad_expert : "RESTRICT"
    dossier |o--o{ squad_expert : "dossier_id RESTRICT"
    expert_version ||--o{ expert_method : "CASCADE"
    method ||--o{ expert_method : "RESTRICT"
    expert_version ||--o{ expert_dossier : "CASCADE"
    dossier ||--o{ expert_dossier : "RESTRICT"
    expert_version ||--o{ expert_dossier_slice : "CASCADE"
    dossier_slice ||--o{ expert_dossier_slice : "RESTRICT"
    method_version ||--o{ method_visual_artifact : "CASCADE"
    visual_artifact ||--o{ method_visual_artifact : "RESTRICT"
    squad_version ||--o{ squad_method : "CASCADE"
    method ||--o{ squad_method : "RESTRICT"
    squad_version ||--o{ squad_visual_artifact : "CASCADE"
    visual_artifact ||--o{ squad_visual_artifact : "RESTRICT"

    expert {
        bigint id PK
        text slug
        text tenant_id
        text created_by
        bigint published_version_id FK
        timestamptz archived_at
        text archived_by
    }
    expert_version {
        bigint id PK
        bigint expert_id FK
        int version
        text status
        text content_hash
        text name
        text archetype
        text model
        text persona
        text avatar_url
        text group_label
        timestamptz published_at
    }
    method {
        bigint id PK
        text slug
        text tenant_id
        bigint published_version_id FK
        timestamptz archived_at
    }
    method_version {
        bigint id PK
        bigint method_id FK
        int version
        text status
        text kind
        text body
    }
    dossier {
        bigint id PK
        text slug
        text tenant_id
        text created_by
        bigint published_version_id FK
        timestamptz archived_at
    }
    dossier_version {
        bigint id PK
        bigint dossier_id FK
        int version
        text status
        text index_body
    }
    dossier_slice {
        bigint id PK
        bigint dossier_id FK
        text filename
        bigint published_version_id FK
        timestamptz archived_at
    }
    dossier_slice_version {
        bigint id PK
        bigint dossier_slice_id FK
        int version
        text status
        text slice
        text body
        int ordinal
    }
    visual_artifact {
        bigint id PK
        text path
        text category
        bigint published_version_id FK
    }
    visual_artifact_version {
        bigint id PK
        bigint visual_artifact_id FK
        int version
        text status
        text html
        text context_schema
    }
    squad {
        bigint id PK
        text slug
        text tenant_id
        text created_by
        bigint published_version_id FK
        timestamptz archived_at
    }
    squad_version {
        bigint id PK
        bigint squad_id FK
        int version
        text status
        text origin
        text recipe_origin
        text quality_gate_judge_model
        bigint synthesizer_fallback_expert_id FK
        text objective_decision
    }
    squad_role {
        bigint squad_version_id PK
        text role_id PK
        text archetype
        int ordinal
    }
    squad_phase {
        bigint squad_version_id PK
        text phase_id PK
        text primitive
        jsonb tasks
        text hitl
        int budget
        int ordinal
    }
    squad_expert {
        bigint squad_version_id PK
        bigint expert_id PK
        text role_id FK
        bigint dossier_id FK
        int ordinal
    }
    expert_method {
        bigint expert_version_id PK
        bigint method_id PK
        text purpose
        int ordinal
    }
    expert_dossier {
        bigint expert_version_id PK
        bigint dossier_id PK
    }
    expert_dossier_slice {
        bigint expert_version_id PK
        bigint dossier_slice_id PK
        text purpose
    }
    method_visual_artifact {
        bigint method_version_id PK
        bigint visual_artifact_id PK
    }
    squad_method {
        bigint squad_version_id PK
        bigint method_id PK
        text link_kind
    }
    squad_visual_artifact {
        bigint squad_version_id PK
        bigint visual_artifact_id PK
        text link_kind
    }
```

#### (b) sequenceDiagram — CRUD v3 (criar, atualizar rascunho ou publicada, arquivar)

> Observação comprovada no código: o CRUD v3 **não** chama `scoping` nem `versioning`. O recorte é `tenant_id IS NULL` fixo em `leitura`/`escrita`, e a decisão de versão é a regra D-8 dentro de `escrita.gravar` (l.183-189). "Publicar" na v3 = criar `vN+1 published` e mover o ponteiro; a publicada anterior não é reescrita.

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant R as "v3/routes/_crud.py"
    participant A as "v3/auth.exigir_mjv_admin"
    participant E as "ai_crew/escrita.py"
    participant L as "ai_crew/leitura.py"
    participant U as "ai_crew/uso.py"
    participant DB as "Postgres schema ai_crew"

    Note over C,DB: Criar - POST /squad/v3/squads
    C->>R: POST corpo SquadCorpo
    R->>A: x-user-sub e x-app-roles
    A-->>R: sub se mjv-admin, senao 401 ou 403
    R->>E: gravar criar=True via db.write
    E->>L: identidade travar=True
    L->>DB: SELECT squad WHERE slug e tenant_id IS NULL FOR UPDATE
    DB-->>E: nenhuma linha
    E->>L: ids_ativos para agentes dossies rubrica
    L->>DB: SELECT slug id WHERE archived_at IS NULL
    E->>DB: INSERT squad slug tenant_id NULL created_by
    E->>DB: SELECT max version mais 1
    E->>DB: INSERT squad_version status published published_at now
    E->>DB: UPDATE squad SET published_version_id
    E->>DB: DELETE e INSERT squad_role squad_phase squad_expert squad_method squad_visual_artifact
    E-->>R: Resultado acao criar_identidade
    R-->>C: 201 RespostaDaGravacao

    Note over C,DB: Atualizar - PUT /squad/v3/squads/slug
    C->>R: PUT corpo
    R->>A: exige mjv-admin
    R->>E: gravar criar=False
    E->>L: identidade travar=True
    E->>L: ficha da versao vigente
    L->>DB: SELECT com JOIN LATERAL vigente e arestas
    E->>E: compara canonico da ficha com canonico do corpo
    alt conteudo igual
        E-->>R: acao inalterado sem escrita
    else vigente em draft
        E->>DB: UPDATE squad_version SET colunas WHERE status draft
        E->>DB: DELETE e INSERT arestas da mesma versao
        E-->>R: acao salvar_rascunho
    else vigente published e imutavel
        E->>DB: INSERT squad_version vN mais 1 published
        E->>DB: UPDATE squad SET published_version_id
        E->>DB: INSERT arestas da nova versao
        E-->>R: acao nova_versao
    end
    R-->>C: 200 RespostaDaGravacao

    Note over C,DB: Arquivar - DELETE /squad/v3/agents/slug
    C->>R: DELETE
    R->>A: exige mjv-admin
    R->>E: arquivar
    E->>L: identidade travar=True
    E->>U: quem_usa
    U->>DB: SELECT referenciadores pela versao vigente de identidades ativas
    alt ha referencias
        E-->>R: EmUso
        R-->>C: 409 RespostaEmUso
    else livre
        E->>DB: UPDATE expert SET archived_at now e archived_by
        R-->>C: 204
    end
```

#### (c) flowchart — scoping por tenant e autoria

```mermaid
flowchart TD
    IN["Requisicao com slug e tenant"] --> Q{"Qual caminho?"}

    Q -->|"v3 CRUD /squad/v3"| V3["leitura e escrita: sempre tenant_id IS NULL"]
    V3 --> V3W{"Escrita?"}
    V3W -->|sim| ADM{"x-app-roles contem mjv-admin?"}
    ADM -->|nao| E403["403"]
    ADM -->|sim| ESC["escrita.gravar ou arquivar ou restaurar"]
    V3W -->|nao| LEIT["leitura.listar ou ficha"]

    Q -->|"Studio resolver de slug"| RES["scoping.resolver"]
    RES --> RQ["WHERE tenant_id IS NULL OR tenant_id = tenant"]
    RQ --> ARQ{"entidade em _ARQUIVAVEIS expert ou dossier?"}
    ARQ -->|sim| ARQF["filtra archived_at IS NULL"]
    ARQ -->|"nao squad ou method"| ARQN["sem filtro de arquivado"]
    ARQF --> ORD["ORDER BY tenant_id IS NOT NULL DESC LIMIT 1"]
    ARQN --> ORD
    ORD --> WIN["o do tenant vence o compartilhado"]

    Q -->|"Studio elenco do squad"| ELE["scoping.resolver_para_elenco"]
    ELE --> ELO["qualquer dono: tenant 0, compartilhado 1, alheio 2"]

    Q -->|"Studio sugestao"| SUG["scoping.experts_do_acervo"]
    SUG --> SUGO["todos os experts ativos, DISTINCT ON slug, mesma ordem do elenco"]

    Q -->|"Studio lista de dossies"| DV["scoping.dossiers_visiveis"]
    DV --> DVO["tenant mais compartilhado, ativos, origin files se created_by IS NULL"]

    Q -->|"v3 participants"| PAR["participantes.listar"]
    PAR --> PE{"escopo.todos?"}
    PE -->|sim| PT["todas as linhas de v_participants"]
    PE -->|nao| PTN["agentes compartilhados mais do tenant e personas do tenant"]

    Q -->|"Studio escrita de squad"| WS["writer._identidade_do_dono"]
    WS --> WSA{"existe squad do tenant com o slug?"}
    WSA -->|nao| WSN["INSERT squad com tenant_id e created_by"]
    WSA -->|sim| WSC{"created_by igual ao sub?"}
    WSC -->|nao| WS409["SlugEmUso 409"]
    WSC -->|sim| WSP["versioning.plan"]

    Q -->|"Studio escrita de dossie"| WD["writer._dossier_do_acervo tenant_id IS NULL"]
    WD --> WDA{"arquivado?"}
    WDA -->|sim| WDX["DossierArquivado"]
    WDA -->|nao| WDO{"created_by IS NULL?"}
    WDO -->|sim| WDY["DossierDeOutraOrigem"]
    WDO -->|nao| WDP["plan mais _sempre_publicada"]
```

#### (d) sequenceDiagram — writer.gravar_squad (squad autorado do Estúdio)

```mermaid
sequenceDiagram
    autonumber
    participant C as Estudio
    participant R as "routes/studio.gravar_squad"
    participant W as "ai_crew/writer.py"
    participant V as "ai_crew/versioning.plan"
    participant S as "ai_crew/scoping.py"
    participant DB as "Postgres schema ai_crew"

    C->>R: PUT /squad/studio/squads/slug com SquadDoPainel
    R->>R: get_resolved_tenant_id e get_current_user_id
    R->>R: _para_documentos gera SquadDoc e membros
    R->>W: gravar_squad via db.write e run_sync
    W->>W: origin = panel e content_hash = hash_do_payload
    W->>DB: SELECT id created_by FROM squad WHERE slug e tenant_id = tenant
    alt identidade nova
        W->>DB: INSERT squad slug tenant_id created_by
        W->>W: Decisao criar_identidade v1 draft
    else existe e outro autor
        W-->>R: SlugEmUso
        R-->>C: 409
    else existe e mesmo autor
        W->>DB: SELECT max_version pub_hash draft_id draft_hash
        W->>V: plan com o alvo e o estado
        V-->>W: inalterado ou atualizar_rascunho ou criar_rascunho
        opt inalterado
            W-->>R: ResultadoGravacao acao inalterado
            R-->>C: 200 sem escrita
        end
    end
    alt atualizar_rascunho
        W->>DB: UPDATE squad_version SET payload WHERE id = draft
    else criar_identidade ou criar_rascunho
        W->>DB: INSERT squad_version status draft
    end
    W->>DB: DELETE squad_expert squad_role squad_phase da versao
    W->>DB: INSERT squad_role e squad_phase
    loop cada membro
        W->>S: resolver_para_elenco do agente
        S->>DB: SELECT expert por slug em qualquer dono
        opt membro com dossie
            W->>S: resolver do dossie
            S->>DB: SELECT dossier do tenant ou compartilhado ativo
        end
        W->>DB: INSERT squad_expert
    end
    W-->>R: ResultadoGravacao status draft
    R-->>C: 200 RespostaDaGravacao
```

---

### Achados relevantes

1. **Índice `ix_*_ativo` declarado duas vezes** em `Expert` e `Dossier`: `_ativo("expert")` (`models.py:246`) e `Index("ix_expert_ativo", ...)` explícito (`models.py:250-254`); idem `models.py:291` e `293-297` para `dossier`. As duas classes também redeclaram `archived_at`/`archived_by` (`models.py:240-242`, `285-287`) que já vêm de `ArquivavelMixin` (`models.py:217-219`). A metadata fica com dois objetos `Index` de mesmo nome na mesma tabela.
2. **`scoping.resolver` não filtra `squad`/`method` arquivados.** `_ARQUIVAVEIS = {"expert","dossier"}` com comentário de que squad e method "NÃO têm a coluna" (`scoping.py:61-67`). Mas `Squad` e `Method` herdam `ArquivavelMixin` (`models.py:258,376`) e a v3 os arquiva (`escrita.py:538-541`); `uso.py:30` e `leitura.py:92` já filtram `archived_at` em squad. Consequência: `routes/studio.py:319` (`_ler_alvo` → `sugerir_experts`) resolve um squad compartilhado arquivado pela v3. `resolver_para_elenco` (`scoping.py:118-128`) também não filtra `archived_at`: o Studio pode sentar um expert arquivado (`writer.py:658`), apesar do docstring de `resolver` (`scoping.py:76-81`) dizer que o arquivado não resolve.
3. **Docstring de `v3/__init__.py` (R-1) desatualizado**: fala em `PUT` que "PROMOVE esse rascunho do ingestor" com `acao: "publicar_rascunho"` e cita `escrita._gravar_versao:246-259`. O código atual (D-8, `escrita.py:5-13,183-189`) não tem essa ação (`escrita.py:90`): se a vigente é publicada, cria `vN+1 published` e deixa o rascunho do ingestor onde está. As linhas citadas hoje são `_reescrever_rascunho`/`_gravar_versao` (246-291).
4. **`persona` (system prompt) sai no GET da ficha para qualquer usuário autenticado.** `ler` e `_ficha` exigem só `get_current_user_id` (`_crud.py:94-96`), e `AgentFicha` herda `persona` de `AgentCorpo` (`schemas.py:123,283`). O gate `mjv-admin` (`v3/auth.py:14-22`) vale só para escrita. O docstring (`schemas.py:19-20`) diz que a persona "só sai quando alguém abre a ficha para editá-la", mas nada na rota restringe isso.
5. **O gate de escrita da v3 depende só do header `x-app-roles`** (`v3/auth.py:18-21`). O próprio `v3/__init__.py` registra que `/squad/*` é publicado pelo ALB sem passar pelo gateway, e que headers forjados ali não encontram barreira.
6. **O Estúdio descarta campos do squad em silêncio.** `_para_documentos` aceita `quality_gate_rubric` e `synthesizer_agent` (`studio.py:158-160`), mas `writer._payload_de` (squad, `writer.py:101-115`) não grava `synthesizer_fallback_expert_id`, e `_filhas_do_squad` (`writer.py:678-726`) não grava `squad_method`, `squad_visual_artifact` nem as colunas `task/budget/consolidate/writer` de `squad_phase`. A v3 grava tudo isso (`escrita.py:457-498`). Como esses campos entram no hash (`writer.py:584`), mudar só eles cria versão nova sem efeito no banco.
7. **O ingestor apaga o "crachá" do agente ao criar versão nova.** `_payload_de("expert")` (`writer.py:72-79`) fixa `tensions: []` e não inclui `avatar_url`, `group_label` nem `traits`. Um `criar_rascunho` do ingestor (`versioning.py:112-114`) nasce sem esses campos. `coletar` continua mandando experts ao ingestor (`writer.py:137`), o que contradiz o comentário de que "a entrega irmã tirou" o expert dele (`writer.py:503`).
8. **`updated_at` não acompanha a edição de rascunho.** Lista e ficha expõem `v.created_at AS updated_at` (`leitura.py:89,183`), e `_reescrever_rascunho` (`escrita.py:246-253`) faz UPDATE in-place sem tocar `created_at`. Um `salvar_rascunho` mantém o mesmo `updated_at`.
9. **Código de versionamento e invariante sem chamador**: `versioning.publish` (`versioning.py:122`), `validators.publish_gate` (INV-11, `validators.py:216`), `scoping.dono` (`scoping.py:170`), `scoping.experts_visiveis` (`scoping.py:204`) e `VersionPlan.por_acao` (`versioning.py:70`). INV-11 não é aplicada em nenhum caminho. `publish` filtra só por `slug`, sem `tenant_id IS NULL` (`versioning.py:137-144`), apesar de o slug ser único só por dono (`models.py:124-154`).
10. **Existem duas políticas de versão no mesmo schema.** Ingestor e Estúdio (squad) usam `versioning.plan` e mudanças viram `draft` (`versioning.py:112-114`, `writer.py:745-749`). A v3 usa a regra própria de `escrita.gravar`, em que a mudança sobre uma publicada já nasce `published` (`escrita.py:183-189`). Dossiês e fatias do Estúdio forçam `published` (`writer.py:827-842`). Além disso, `validators.check` (INV-09, `validators.py:117-131`) confere o ponteiro só de expert, method e squad, e não de dossier, dossier_slice ou visual_artifact.
11. **`leitura.fatias_do_dossie` não filtra fatias arquivadas** (`leitura.py:263-280`). A ficha v3 do dossiê lista fatias que o Estúdio arquivou, e `_conferir_fatias_omitidas` (`escrita.py:375-388`) exige que o PUT as reenvie, porque conta todas as `dossier_slice`, inclusive arquivadas.


## Parte 6 — Persistência, corpus e tenant

Escopo: `pkg/db.py`, `pkg/models.py`, `pkg/store.py`, `pkg/store_catalog.py`, `pkg/store_corpus.py`, `pkg/corpus/{__init__,entities,graph,parser}.py`, `pkg/corpus_contract.py`, `pkg/corpus_files.py`, `pkg/corpus_source.py`, `pkg/tenant.py`, `pkg/user_directory.py` (commit `e73c36ef`, `develop`). `pkg/` = `apps/api-ai-squad/src`.

Convenções desta parte:
- Prefixos de rota (de `pkg/main.py:142-177`): v1 em `/squad`, v2 em `/squad/v2`, v3 em `/squad/v3`.
- "Worker" = thread daemon `_run_session` (`pkg/routes/sessions.py:109`), disparada por `create_session` (`:323`) e `approve_gate` (`:383`); na v2, `_run_session_v2` (`pkg/v2/routes/sessions.py:245`), disparada em `:441` e `:523`.
- As closures internas `_op(s)` das funções de store não aparecem como linhas próprias: são o corpo da função que as contém.

---

### `pkg/db.py`

> **Papel:** engine async (asyncpg) única por processo, fábrica de sessões, helpers `read`/`write` protegidos por `asyncio.shield`, retry de boot e a ponte sync→async `db_call` (worker em thread e gerador SSE síncrono mandam a corrotina para o loop do ASGI).
> **Depende de:** `config.get_settings` (URL async, pool, echo), `sqlalchemy.ext.asyncio`. **Não existe engine síncrona neste módulo**: o lado "sync" é só a ponte `db_call`. (`config.Settings.sync_database_url` existe, mas não é usado aqui.)

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_connect_args(url)` | 46 | Converte os timeouts para kwargs do asyncpg: `timeout=10` e `server_settings.statement_timeout="30000"`. Para outros drivers devolve `{}` | nenhum | `build_engine` |
| `build_engine(url=None)` | 56 | `create_async_engine` com `pool_pre_ping=True`, `pool_size`/`max_overflow`/`pool_recycle`/`echo` vindos do `Settings` | chama `get_settings()` (validação fail-loud da `DATABASE_URL`). Não abre conexão | `get_engine` (e testes) |
| `get_engine()` | 74 | Engine do processo, criada uma única vez (`lru_cache(maxsize=1)`) | cria o pool na 1ª chamada | `get_sessionmaker` |
| `get_sessionmaker()` | 80 | `async_sessionmaker(get_engine(), expire_on_commit=False)` com cache | nenhum além da engine | `read`, `write` |
| `read(fn)` | 95 | Abre `AsyncSession`, roda `fn(session)` e devolve o resultado. Tudo dentro de `asyncio.shield` | uma conexão do pool, **sem** transação explícita | `store.*` (leituras), `store_catalog.*`, `store_corpus.load_*`/`list_*`, `user_directory.SQLAlchemyUserDirectory.*`, `engine/loader.load_run_bundle` (`:203`) e `_run_bundle_de_arquivo` (`:147`), `routes/studio.sugerir_experts` (`:375`, POST `/squad/studio/squads/{slug}/suggest-experts`), `routes/studio_dossiers.listar_dossiers` (`:135`, GET `/squad/studio/dossiers`) e `ler_slice` (`:186`), `v3/routes/_crud._ler` (`:32`, GET da v3), `v3/routes/participants.listar_participantes` (`:40`, GET `/squad/v3/participants`) |
| `write(fn)` | 105 | Igual a `read`, mas dentro de `session.begin()`: commit no fim e rollback se houver exceção | transação + COMMIT | `store.*` (escritas), `routes/studio.gravar_squad` (`:225`, PUT `/squad/studio/squads/{slug}`), `routes/studio_dossiers._grava` (`:638`, usado pelas 7 rotas de escrita de dossiê), `v3/routes/_crud._escrever` (`:36`, POST/PUT/DELETE/restore da v3) |
| `with_boot_retry(op, attempts=5, base_delay=1.0, max_delay=8.0)` | 137 | Repete `op()` em erro transiente (`TimeoutError`, `ConnectionError`, `OSError`, `OperationalError`, `InterfaceError`) com backoff exponencial limitado. Na última tentativa relança a exceção original. Com `attempts=0`, levanta `ValueError` | `asyncio.sleep` entre tentativas; log de warning/error | `main.lifespan` (`:102`, envolvendo `store.reconcile_interrupted`) |
| `set_app_loop(loop)` | 181 | Grava o event loop do ASGI na global `APP_LOOP` | muta o estado global | `main.lifespan` (`:101`) |
| `db_call(coro)` | 187 | Ponte sync→async: `run_coroutine_threadsafe(coro, APP_LOOP).result()`. Levanta `RuntimeError` (depois de `coro.close()`) se o loop ainda não foi registrado ou se a chamada vem de dentro de um loop, o que daria deadlock | bloqueia a thread chamadora **sem timeout** | worker v1 `routes/sessions._run_session` (`:161-238`); `routes/sessions._ao_vivo` (`:568`) e `stream_session.gen` (`:605`, GET `/squad/sessions/{sid}/stream`); `routes/sessions.chat` (`:647-663`, POST `/squad/sessions/{sid}/chat`, handler síncrono); worker v2 `_run_session_v2` (`:298-372`); v2 `_ao_vivo` (`:671`) e `stream_session_v2.gen` (`:709`, GET `/squad/v2/sessions/{sid}/stream`); `engine/loader.load_run_bundle` (`:203`) e `_run_bundle_de_arquivo` (`:147`) |

---

### `pkg/models.py`

> **Papel:** modelos ORM do SQLAlchemy. Todas as tabelas ficam no schema de `CREW_DB_SCHEMA`, que é obrigatória: sem ela o import levanta `RuntimeError` (`:52-58`). Há duas convenções de integridade no mesmo arquivo: as 10 tabelas de sessão e de catálogo têm só "FK lógico" (um comentário ao lado da coluna), e as 14 tabelas `crew_*` têm FK reais com `ON DELETE` explícito.
> **Depende de:** `sqlalchemy`, `os.environ`. **Importado por:** `store.py`, `store_catalog.py`, `store_corpus.py`, `alembic/env.py`, `scripts/ingest_crew_data.py`, `scripts/sync_catalog_vitrine.py`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_fk(alvo, *, name, ondelete)` | 267 | `ForeignKey(f"{SCHEMA}.{alvo}")` com nome explícito e `ondelete` | nenhum (DDL declarativa) | colunas `crew_*` deste módulo |

Constantes: `SCHEMA` (`:52`), `FK_AGENTE="crew_agents.slug"` (`:277`), `FK_DOSSIE` (`:278`), `FK_RECEITA` (`:279`). Base: `ORMBase` (`:61`, `MetaData(schema=SCHEMA)`).

#### Tabelas de sessão (sem FK no banco)

| Classe | Linha | Tabela | PK | Colunas principais | Relações |
|---|---|---|---|---|---|
| `SessionORM` | 66 | `{schema}.sessions` | `id` (Text) | `squad` (nome de exibição), `recipe`, `challenge`, `status` (idx), `error`, `readout`, `created` (Text ISO, idx), `readout_format`, `degraded`/`panel_ok`/`panel_total` (Integer 0/1), `deliverable_data` (JSON em Text), `gate_kind`, `gate_phase_id`, `hitl`, `gate_adjustments` (JSON), `squad_slug`, `models` (JSON, legado), `models_effective` (JSON), `client_key` (idx), **`tenant_id` NOT NULL, idx, sem server_default** (`:120`) | nenhuma FK. `tenant_id` aponta logicamente para o tenant/cliente de `public.*` |
| `ArtifactORM` | 123 | `{schema}.artifacts` | `id` autoincrement | `session_id` (idx), `ordinal`, `phase_id`, `name`, `primitive`, `text`, `contributors` (JSON), `contributors_ok`, `contributors_total`, `phase_ok` | FK lógico `session_id` → `sessions.id`. Não há unique em `(session_id, ordinal)` |
| `ChatORM` | 141 | `{schema}.chat` | `id` autoincrement | `session_id` (idx), `ordinal`, `role`, `text` | FK lógico `session_id` → `sessions.id` |

#### Tabelas de catálogo (sem FK no banco)

| Classe | Linha | Tabela | PK | Colunas principais | Relações |
|---|---|---|---|---|---|
| `ExpertORM` | 158 | `experts` | `id` (slug) | `name`, `role`, `description`, `traits` (JSON), `kind`, `group`, `recipe_role`, `archetype`, `avatar_url`, `knowledge_ids` (JSON), `sexo`, `idade`, `tone`, `ordinal` (idx), `deleted` | — |
| `ExpertSkillORM` | 179 | `expert_skills` | `(expert_id, id)` | `name`, `description`, `icon`, `aira_native`, `files` (JSON), `folders` (JSON), `ordinal` | FK lógico `expert_id` → `experts.id` |
| `SquadORM` | 196 | `squads` | `id` | `name`, `mission`, `status` (live/preview), `category`, `lead_id`, `lead_title`, `keywords` (JSON), `knowledge_ids`, `engine_slug`, `ordinal` (idx), `deleted` | FK lógico `lead_id` → `experts.id`. `engine_slug` → slug do manifesto (sem FK) |
| `SquadMemberORM` | 213 | `squad_members` | `id` autoincrement | `squad_id` (idx), `expert_id`, `skill_ids` (JSON), `ordinal` | FK lógico → `squads.id`, `experts.id` |
| `SquadSuggestionORM` | 223 | `squad_suggestions` | `id` | `squad_id`, `message`, `active` | FK lógico → `squads.id` |
| `TriageScriptLineORM` | 232 | `triage_script_lines` | `id` | `phase` (idx), `ordinal`, `template` | — |
| `SquadEditGrantORM` | 241 | `squad_edit_grants` | `user_sub` | `granted` | — |

#### Tabelas do corpus `crew_*` (com FK reais)

| Classe | Linha | Tabela | PK | Colunas principais | FKs (alvo, ON DELETE) / constraints |
|---|---|---|---|---|---|
| `CrewVisualArtifactORM` | 282 | `crew_visual_artifacts` | `path` | `filename`, `category`, `html`, `context_schema` (JSON), `source_path`, `content_hash` | CHECK `category IN (method, readout, partial)` |
| `CrewAgentORM` | 304 | `crew_agents` | `slug` | `name`, `archetype`, `description`, **`model` (sensível)**, `uses_methods/dossiers/datasets`, `default_knowledge` (JSON), **`persona` (sensível)**, `source_path`, `content_hash` | CHECK `archetype IN (expert, thinking-lens, stakeholder, evaluator, synthesizer)` |
| `CrewMethodORM` | 335 | `crew_methods` | `slug` | `name`, `kind`, `description`, `sources`, `visual_artifact_path`, `modes`, `body`, `source_path`, `content_hash` | `visual_artifact_path` → `crew_visual_artifacts.path` RESTRICT. CHECK `kind` |
| `CrewDossierORM` | 363 | `crew_dossiers` | `slug` | `name`, `description`, `sources`, `index_body`, `source_path`, `content_hash` | — |
| `CrewDossierSliceORM` | 377 | `crew_dossier_slices` | `(dossier_slug, slice)` | `filename`, `sources`, `body`, `ordinal`, `content_hash` | `dossier_slug` → `crew_dossiers.slug` CASCADE |
| `CrewRecipeORM` | 398 | `crew_recipes` | `slug` | `name`, `backbone`, `readout_template`, `body`, `source_path`, `content_hash` | `readout_template` → `crew_visual_artifacts.path` RESTRICT |
| `CrewRecipeRoleORM` | 419 | `crew_recipe_roles` | `(recipe_slug, role_id)` | `archetype`, `hint`, `min_count`, `max_count`, `ordinal` | `recipe_slug` → `crew_recipes` CASCADE |
| `CrewRecipePhaseORM` | 440 | `crew_recipe_phases` | `(recipe_slug, phase_id)` | `name`, `primitive`, `participants`, `tasks`, `rounds`, `slots`, `artifact`, `variant`, `gate`, `hitl`, `ordinal` | `recipe_slug` → `crew_recipes` CASCADE |
| `CrewAgentTensionORM` | 469 | `crew_agent_tensions` | `(agent_slug, tension_slug)` | `ordinal` | as duas colunas → `crew_agents.slug` CASCADE. CHECK `agent_slug <> tension_slug` |
| `CrewAgentMethodORM` | 492 | `crew_agent_methods` | `(agent_slug, method_slug)` | `purpose`, `modes`, `ordinal` | `agent_slug` → agents CASCADE; `method_slug` → methods RESTRICT |
| `CrewAgentDossierORM` | 517 | `crew_agent_dossiers` | `(agent_slug, ordinal)` | `dossier_slug`, `files`, `purpose` | `agent_slug` → agents CASCADE; `dossier_slug` → dossiers RESTRICT |
| `CrewSquadManifestORM` | 543 | `crew_squad_manifests` | `slug` | `name`, `recipe_slug`, `description`, `language`, `orchestrator_title`, `synthesizer_agent`, `quality_gate_enabled`, `quality_gate_rubric`, `context`, `posture`, `source_path`, `content_hash` | `recipe_slug` → recipes RESTRICT; `synthesizer_agent` → agents RESTRICT; `quality_gate_rubric` → methods RESTRICT. UNIQUE `(slug, recipe_slug)` como alvo da FK composta |
| `CrewSquadManifestMemberORM` | 587 | `crew_squad_manifest_members` | `(manifest_slug, ordinal)` | `recipe_slug` (denormalizado), `role`, `agent_slug`, `dossier_slug` | `(manifest_slug, recipe_slug)` → manifests CASCADE; `(recipe_slug, role)` → `crew_recipe_roles` RESTRICT; `agent_slug` → agents RESTRICT; `dossier_slug` → dossiers RESTRICT |
| `CrewIngestRunORM` | 632 | `crew_ingest_runs` | `id` | `started`, `finished`, `source_dir`, `squads_dir`, `status`, `error`, `totals` (JSON), `corpus_hash` | — (gravada por `scripts/ingest_crew_data.py:338`) |

---

### `pkg/store.py`

> **Papel:** persistência de sessões, artefatos de fase e chat (tabelas `sessions`/`artifacts`/`chat`) via `db.read`/`db.write`. As funções que uma rota HTTP alcança recebem `tenant_id` e filtram por ele. As do worker e do SSE trabalham só com `sid`, sem escopo, porque já foram autorizadas antes (tabela no docstring, `:21-36`).
> **Depende de:** `db`, `models.{SessionORM,ArtifactORM,ChatORM}`, `engine.models.{Deliverable,PausedGate,PhaseArtifact,SessionResult}`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_now_iso()` | 52 | `datetime.now().isoformat(timespec="seconds")` | relógio local | `create_session` |
| `reconcile_interrupted()` | 56 | Marca como `error` as sessões que estavam `running` quando o processo caiu e devolve a contagem | `UPDATE sessions SET status='error', error=... WHERE status='running'` | `main.lifespan` (`:102`, via `with_boot_retry`) |
| `create_session(sid, squad, recipe, challenge, tenant_id, hitl=False, squad_slug="", client_key=None, models_effective=None)` | 71 | Cria a sessão `running` carimbada com o tenant. `tenant_id` é posicional e obrigatório | `INSERT sessions` | `routes/sessions.create_session` (`:311`, POST `/squad/sessions`); `v2 create_session_v2` (`:431`, POST `/squad/v2/sessions`) |
| `find_alive_by_client_key(client_key, tenant_id)` | 124 | Sessão viva (`running`/`awaiting`) mais recente com a chave de idempotência, dentro do tenant | `SELECT id,status FROM sessions WHERE client_key AND tenant_id AND status IN (...) ORDER BY created DESC LIMIT 1` | `routes/sessions.create_session` (`:294`); `v2 create_session_v2` (`:412`) |
| `get_resume_info(sid, tenant_id)` | 153 | `{squad_slug, challenge}` para a retomada, ou `None` se a sessão não existe ou é de outro tenant | `SELECT ... WHERE id AND tenant_id` | `routes/sessions.approve_gate` (`:378`, POST `/squad/sessions/{sid}/approve`); `v2 rerun_session_v2` (`:491`, POST `/squad/v2/sessions/{sid}/rerun`) |
| `set_status(sid, status, error=None)` | 174 | Atualiza status e erro, sem escopo de tenant | `UPDATE sessions` | worker v1 `_run_session` (`:212,232,238`); `approve_gate` (`:377`); worker v2 `_run_session_v2` (`:341,352,367,372`); `v2 rerun_session_v2` (`:516`) |
| `set_gate(sid, kind, phase_id)` | 183 | Registra o gate pendente | `UPDATE sessions SET gate_kind, gate_phase_id` | worker v1 `_run_session` (`:211`) |
| `clear_gate(sid)` | 193 | Limpa o gate | `UPDATE sessions SET gate_*=NULL` | `approve_gate` (`:376`) |
| `get_hitl(sid)` | 203 | Lê a flag `hitl` (False se a sessão não existe) | `SELECT hitl` | `approve_gate` (`:381`) |
| `set_hitl(sid, value, tenant_id)` | 212 | Troca o modo auto/manual. Devolve False quando nenhuma linha casou | `UPDATE sessions SET hitl WHERE id AND tenant_id` | `routes/sessions.patch_hitl` (`:461`, PATCH `/squad/sessions/{sid}/hitl`) |
| `add_adjustment(sid, phase_id, text)` | 230 | Faz merge de `{phase_id: texto}` no JSON `gate_adjustments` (lê, altera e grava) | `SELECT` + `UPDATE sessions` na mesma transação | `approve_gate` (`:375`) |
| `fetch_adjustments(s, sid)` | 247 | Lê os ajustes usando a sessão recebida, sem abrir outra | `SELECT gate_adjustments` | `get_adjustments`; `engine/loader._estado_da_retomada` (`:101`) e `_run_bundle_de_arquivo` (`:144`) |
| `get_adjustments(sid)` | 255 | `db.read` + `fetch_adjustments` | leitura | **sem chamador em src** |
| `set_readout(sid, readout)` | 260 | Grava o readout | `UPDATE sessions SET readout` | worker v1 (`:217`); worker v2 (`:325`) |
| `set_deliverable(sid, fmt, degraded, panel_ok, panel_total, data=None)` | 267 | Grava os metadados do entregável estruturado | `UPDATE sessions SET readout_format, degraded, panel_*, deliverable_data` | worker v1 (`:225`); worker v2 (`:333`) |
| `rename_session(sid, challenge, tenant_id)` | 291 | Renomeia o desafio dentro do tenant e devolve um bool | `UPDATE sessions SET challenge WHERE id AND tenant_id` | `routes/sessions.rename_session` (`:434`, PATCH `/squad/sessions/{sid}`) |
| `delete_session(sid, tenant_id)` | 304 | Apaga a sessão do tenant. Só se ela casar, apaga também os artefatos e o chat (cascata manual) | `DELETE sessions` → `DELETE artifacts` → `DELETE chat` na mesma transação | `routes/sessions.delete_session` (`:471`, DELETE `/squad/sessions/{sid}`) |
| `add_artifact(sid, a)` | 328 | Insere um artefato com `ordinal = COUNT(*)` dos artefatos da sessão | `SELECT count(*)` + `INSERT artifacts` | worker v1 `on_phase` (`:161`); worker v2 `on_phase` (`:298`) |
| `_artefatos_de(arts)` | 353 | Linhas ORM → `list[PhaseArtifact]`, desserializando `contributors` | nenhum | `fetch_session` |
| `_gate_de(row)` | 371 | `PausedGate` só quando `status=='awaiting'` e existe `gate_kind` | nenhum | `fetch_session` |
| `_deliverable_de(row, fmt)` | 378 | `Deliverable` só quando `fmt=='html'` | nenhum | `fetch_session` |
| `fetch_session(s, sid, tenant_id=None)` | 392 | `s.get(SessionORM)` + artefatos ordenados → `SessionResult`. Com `tenant_id=None`, não aplica escopo | `SELECT sessions` por PK + `SELECT artifacts ORDER BY ordinal` | `get_session`, `get_session_sem_escopo`; `engine/loader._estado_da_retomada` (`:99`), `_run_bundle_de_arquivo` (`:141`) |
| `get_session(sid, tenant_id)` | 431 | Versão segura: devolve `None` se a sessão não existe ou é de outro tenant | leitura | `routes/sessions.get_session` (`:409`, GET `/squad/sessions/{sid}`), `approve_gate` (`:352`), `mint_stream_ticket` (`:485`, POST `/squad/sessions/{sid}/stream/ticket`), `chat` (`:647`); v2 `rerun_session_v2` (`:483`), `cancel_session_v2` (`:560`, POST `/squad/v2/sessions/{sid}/cancel`), `mint_stream_ticket_v2` (`:585`) |
| `get_session_sem_escopo(sid)` | 438 | Sem verificação de tenant. Só para o SSE autorizado por ticket e para o worker | leitura | v1 `_ao_vivo` (`:568`), `stream_session.gen` (`:605`); v2 `_ao_vivo` (`:671`), `stream_session_v2.gen` (`:709`) |
| `list_sessions(tenant_id)` | 454 | Biblioteca de sessões do tenant, em `created DESC` | `SELECT ... WHERE tenant_id ORDER BY created DESC` | `routes/sessions.list_sessions` (`:417`, GET `/squad/sessions`) |
| `add_chat(sid, role, text)` | 503 | Insere uma mensagem com `ordinal = COUNT(*)` | `SELECT count(*)` + `INSERT chat` | `routes/sessions.chat` (`:662-663`, POST `/squad/sessions/{sid}/chat`) |
| `get_chat(sid, tenant_id)` | 515 | Histórico de chat. Devolve `None` se a sessão não é do tenant e `[]` se é do tenant mas não tem mensagens | `SELECT sessions.id WHERE id AND tenant_id` + `SELECT chat ORDER BY ordinal` | `routes/sessions.chat` (`:657`); `routes/sessions.session_chat_history` (`:678`, GET `/squad/sessions/{sid}/chat`) |

---

### `pkg/store_catalog.py`

> **Papel:** leitura do catálogo da vitrine (experts, squads e tabelas satélite) devolvendo dicts em camelCase no formato do front. Campos JSON são desserializados, flags 0/1 viram bool e opcionais ausentes são omitidos.
> **Depende de:** `db.read`, `models` (7 ORMs de catálogo). Só leitura.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_jarr(value)` | 35 | JSON em Text → list, ou `[]` | nenhum | helpers deste módulo |
| `_skill_dict(row)` | 43 | Skill → dict, com `airaNative` só quando verdadeiro | nenhum | `_expert_dict` |
| `_expert_dict(row, skills)` | 57 | Expert → dict, omitindo opcionais nulos | nenhum | `list_experts`, `get_expert` |
| `list_experts()` | 86 | Experts com `deleted=0` por `ordinal`, mais todas as skills, agrupadas em memória | `SELECT experts` + `SELECT expert_skills` | `routes/catalog.list_experts` (`:34`, GET `/squad/catalog/experts`); `catalog_profiles.list_profiles` (`:191`, só no modo db) → GET `/squad/catalog/profiles` |
| `get_expert(expert_id)` | 106 | Um expert com as skills dele, ou `None` (inexistente ou deletado) | `SELECT` por PK + `SELECT expert_skills WHERE expert_id` | `routes/catalog.get_expert` (`:56`, GET `/squad/catalog/experts/{expert_id}`) |
| `_squad_dict(row, members)` | 126 | Squad → dict (`engineSlug` é campo extra em relação ao tipo do front) | nenhum | `list_squads`, `get_squad` |
| `list_squads(status="live")` | 149 | Squads com `deleted=0` filtrados por status (`all` desliga o filtro), com os membros | `SELECT squads` + `SELECT squad_members` | `routes/catalog.list_squads` (`:68`, GET `/squad/catalog/squads`); `routes/triage.suggest_squads` (`:158`, POST `/squad/triage/suggest`); `triage_catalog.build_catalog` (`:44`) → `routes/triage_v2.suggest_squads_v2` (POST `/squad/triage/suggest/v2`) |
| `get_squad(squad_id)` | 168 | Um squad com os membros dele | `SELECT` por PK + membros | `routes/catalog.get_squad` (`:73`, GET `/squad/catalog/squads/{squad_id}`) |
| `get_active_suggestion()` | 188 | Primeira sugestão com `active=1` (menor `id`) | `SELECT squad_suggestions LIMIT 1` | `routes/catalog.get_suggestion` (`:110`, GET `/squad/catalog/suggestion`) |
| `get_triage_script()` | 206 | Templates agrupados por fase. `checkpoint` vira uma string única | `SELECT triage_script_lines ORDER BY phase, ordinal` | `routes/catalog.get_triage_script` (`:119`, GET `/squad/catalog/triage-script`) |
| `get_edit_grant(user_sub)` | 240 | Bool da capability de edição (False quando não há linha) | `SELECT squad_edit_grants` por PK | `routes/catalog.squad_editing_capability` (`:127`, GET `/squad/capabilities/squad-editing`) |

---

### `pkg/store_corpus.py`

> **Papel:** adaptador de banco do corpus. Lê as tabelas `crew_*` e traduz para tipos de domínio (`engine.models`), em modo fail-loud (`CorpusNotFound`). Cada leitura tem duas funções: `fetch_x(s, …)` usa a sessão recebida, e o motor junta várias numa sessão só em `engine/loader.load_run_bundle`; `load_x(…)` abre a própria sessão com `db.read`. O módulo é a barreira de segurança: `model`, `source_path` e `content_hash` não são copiados para `Agent`.
> **Depende de:** `db.read`, `models` (11 ORMs `crew_*`), `corpus_contract` (reexporta `CorpusNotFound`, `AgentProfile`, `format_dossier_parts`), `engine.models`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_jarr(value)` | 89 | JSON list → list | nenhum | fetchers |
| `_jobj(value)` | 94 | JSON object → dict | nenhum | `fetch_recipe`, `fetch_visual_bundle` |
| `fetch_recipe(s, slug)` | 102 | Receita + papéis + fases (por `ordinal`) → `Recipe`. Slug ausente levanta `CorpusNotFound("receita")` | `SELECT crew_recipes` por PK, `crew_recipe_roles`, `crew_recipe_phases` | `load_recipe`; `engine/loader.load_run_bundle` (`:178`) |
| `load_recipe(slug)` | 147 | `db.read` + `fetch_recipe` | leitura | `corpus_source.load_recipe` → `routes/squads.get_squad` (GET `/squad/squads/{slug}`) |
| `fetch_agent(s, slug)` | 159 | `crew_agents` → `Agent` (slug, name, archetype, description, persona). Não copia `model` | `SELECT crew_agents` por PK | `load_agent`; `engine/loader._agentes_do_manifesto` (`:70,74`) |
| `load_agent(slug)` | 173 | `db.read` + `fetch_agent` | leitura | `corpus_source.load_agent` (**sem chamador em src** acima dele) |
| `fetch_agent_profiles(s)` | 188 | Agentes + vínculos + métodos → `list[AgentProfile]`. Vínculo órfão só gera warning | `SELECT crew_agents`, `crew_agent_methods`, `crew_methods` | `list_agent_profiles` |
| `list_agent_profiles()` | 243 | `db.read(fetch_agent_profiles)` | leitura | `corpus_source.list_agent_profiles` → `catalog_profiles.list_profiles` (`:185`) → GET `/squad/catalog/profiles` |
| `fetch_squad(s, slug)` | 253 | Manifesto + membros (por `ordinal`) → `Squad`. Monta `QualityGate` só se houver `enabled` ou `rubric` | `SELECT crew_squad_manifests` por PK + `crew_squad_manifest_members` | `load_squad`; `engine/loader.load_run_bundle` (`:177`) |
| `load_squad(slug)` | 289 | `db.read` + `fetch_squad` | leitura | `corpus_source.load_squad` → `routes/squads.get_squad`, `routes/sessions.create_session` (`:284`, POST `/squad/sessions`) |
| `list_squads()` | 298 | `[{slug,name,recipe,description}]` por slug. Tabela vazia gera warning | `SELECT crew_squad_manifests ORDER BY slug` | `corpus_source.list_squads` → `routes/squads.list_squads` (GET `/squad/squads`), `triage_catalog.build_catalog` (`:45`) → POST `/squad/triage/suggest/v2` |
| `fetch_dossier_parts(s, slug)` | 336 | Dossiê + slices → partes formatadas por `format_dossier_parts` | `SELECT crew_dossiers` por PK + `crew_dossier_slices` | `load_dossier_parts`; `engine/loader._dossies_por_agente` (`:89`) |
| `load_dossier_parts(slug)` | 357 | `db.read` + `fetch_dossier_parts` | leitura | `corpus_source.load_dossier_parts` (**sem chamador em src** acima dele) |
| `fetch_rubric(s, slug)` | 397 | `crew_methods.body`. Com slug None devolve None. Slug inexistente levanta erro | `SELECT crew_methods` por PK | `load_rubric`; `engine/loader.load_run_bundle` (`:182`) |
| `load_rubric(slug)` | 407 | Com slug None devolve None sem abrir sessão; senão `db.read` | leitura | `corpus_source.load_rubric` (**sem chamador em src** acima dele) |
| `fetch_visual_bundle(s, path)` | 424 | Template alvo + todos os partials → `VisualBundle`, com chaves duplas (path e basename). Basename ambíguo com HTML diferente levanta `CorpusNotFound`. Alvo ausente devolve `None` | `SELECT crew_visual_artifacts` por PK + `WHERE category='partial'` | `load_visual_bundle`; `engine/loader.load_run_bundle` (`:188`) |
| `load_visual_bundle(path)` | 455 | `db.read` + `fetch_visual_bundle` | leitura | `corpus_source.load_visual_bundle` (**sem chamador em src** acima dele) |

---

### `pkg/corpus_source.py`

> **Papel:** porta assíncrona do corpus para quem roda no event loop (rotas e triagem). Decide a origem a cada chamada lendo `config.CORPUS_SOURCE` (`"files"` ou `"db"`). No modo `files`, a leitura síncrona de arquivo vai para `asyncio.to_thread`. A porta irmã para quem roda em thread é `engine/loader.py`.
> **Depende de:** `config`, `corpus_files`, `store_corpus`, `corpus_contract` (reexporta `AgentProfile`, `CorpusNotFound`). `FUNCOES` (`:33`) lista a superfície que os testes comparam entre os dois adaptadores.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_do_arquivo()` | 45 | `config.CORPUS_SOURCE == "files"` | nenhum | todas as funções abaixo |
| `load_recipe(slug)` | 51 | Despacha para `corpus_files.load_recipe` (em thread) ou `store_corpus.load_recipe` | arquivo `engine/session-recipes/{slug}.md` ou `crew_recipes*` | `routes/squads.get_squad` (`:29`, GET `/squad/squads/{slug}`) |
| `load_agent(slug)` | 57 | idem para agente | arquivo `library/agents/{slug}.md` ou `crew_agents` | **sem chamador em src** |
| `load_squad(slug)` | 63 | idem para manifesto | `squads/{slug}.yaml` ou `crew_squad_manifests*` | `routes/squads.get_squad` (`:28`); `routes/sessions.create_session` (`:284`, POST `/squad/sessions`) |
| `list_squads()` | 69 | idem para o catálogo de times | pasta `squads/` ou `crew_squad_manifests` | `routes/squads.list_squads` (`:20`, GET `/squad/squads`); `triage_catalog.build_catalog` (`:45`) |
| `load_dossier_parts(slug)` | 75 | idem para dossiê | pasta do dossiê ou `crew_dossiers*` | **sem chamador em src** |
| `load_rubric(slug)` | 81 | idem para rubrica | `methods/{slug}.md` ou `crew_methods` | **sem chamador em src** |
| `load_visual_bundle(path)` | 87 | idem para o bundle visual | `library/visual-artifacts/` ou `crew_visual_artifacts` | **sem chamador em src** |
| `list_agent_profiles()` | 93 | idem para os perfis | `library/agents/*.md` + métodos, ou 3 tabelas | `catalog_profiles.list_profiles` (`:185`) → GET `/squad/catalog/profiles` |

---

### `pkg/corpus_contract.py`

> **Papel:** tipos e formatação compartilhados pelos dois adaptadores (banco e arquivo), para que nenhum dependa do outro: `format_dossier_parts`, `CorpusNotFound`, `AgentProfileMethod`, `AgentProfile`. `AgentProfile` não tem `persona`, `model`, `source_path` nem `content_hash`, e é isso que impede o vazamento: o tipo de destino não aceita esses campos.
> **Depende de:** `pydantic`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `format_dossier_parts(index_body, slices)` | 21 | Monta as partes `### INDEX.md` e `### {filename}` (com `_Fontes: …_`) e ignora corpo vazio. Não corta o texto | nenhum | `store_corpus.fetch_dossier_parts` (`:352`); `corpus_files.load_dossier_parts` (`:352`) |

#### Classe `CorpusNotFound(LookupError)` (`:64`)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(entidade, slug)` | 73 | Guarda `entidade`/`slug` e monta a mensagem | nenhum | levantada por `store_corpus.fetch_*`, `corpus_files._abrir`/`load_dossier_parts`/`load_rubric`; capturada em `routes/squads.get_squad` (404), `routes/sessions.create_session` (404) e `corpus_files._agentes_do_manifesto` (synthesizer em modo fail-soft) |

Modelos pydantic sem métodos: `AgentProfileMethod` (`:79`: slug, name, purpose, modes) e `AgentProfile` (`:89`: slug, name, archetype, description, methods).

---

### `pkg/corpus_files.py`

> **Papel:** adaptador de arquivo do corpus (`CREW_CORPUS_SOURCE=files`). Lê `CREW_SKILL_DIR` (`crew_data/`) e `SQUADS_DIR` (`crew_data/squads/`, `config.py:498`) e produz os mesmos tipos de domínio do adaptador de banco. Também monta o `RunBundle` do modo arquivo. Reusa `corpus.parser` em agentes, dossiês e métodos para garantir que as duas origens produzam o mesmo texto.
> **Depende de:** `config`, `yaml`, `corpus.parser.{parse_agent,parse_dossier,parse_method}`, `corpus.entities.CorpusError`, `corpus_contract`, `engine.models`. Tudo síncrono.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `skill_path(rel)` | 58 | Junta `CREW_SKILL_DIR` com o caminho relativo | nenhum | `load_context_example`, `load_visual_bundle` |
| `_abrir(caminho, entidade, slug)` | 63 | Lê o arquivo e converte `FileNotFoundError`/`NotADirectoryError`/`IsADirectoryError` em `CorpusNotFound` | leitura de arquivo | `load_recipe`, `load_agent`, `load_squad` |
| `load_context_example(rel)` | 77 | `readout-x.html` → JSON de `readout-x.context.json`, ou `None` | lê o `.context.json` | `load_visual_bundle` |
| `load_visual_bundle(path)` | 90 | Template alvo + partials `_*` da pasta `library/visual-artifacts` → `VisualBundle`. Devolve `None` se o alvo não existe. Usa o helper interno `_add` (`:114`) | lê vários `.html`/`.css` e lista a pasta | `corpus_source.load_visual_bundle`; `run_bundle_from_files` (`:494`); alias `bundle_from_files` (`:134`, **sem chamador em src**) |
| `_split_frontmatter(text)` | 150 | Frontmatter leniente: devolve `{}` quando falta | nenhum | `load_recipe`, `load_agent` |
| `_first_heading(body)` | 160 | Primeiro `# ` do corpo | nenhum | `load_agent` |
| `load_recipe(slug)` | 168 | `engine/session-recipes/{slug}.md` → `Recipe` | leitura de arquivo | `corpus_source.load_recipe`; `run_bundle_from_files` (`:485`) |
| `load_agent(slug)` | 206 | `library/agents/{slug}.md` → `Agent` | leitura de arquivo | `corpus_source.load_agent`; `_agentes_do_manifesto` |
| `list_agent_profiles()` | 219 | Agentes via `parse_agent` e nomes de métodos via `parse_method` (cache em `_nome_do_metodo`, `:250`) → `AgentProfile`. Pasta ausente levanta `CorpusError`; pasta vazia devolve `[]` com warning | lista a pasta e lê cada `.md` | `corpus_source.list_agent_profiles`; `catalog_squads._montar_do_disco` (`:191`) → `routes/catalog.list_library_squads` (GET `/squad/catalog/library-squads`) |
| `load_squad(slug)` | 288 | YAML → `Squad`. Arquivo ausente vira `CorpusNotFound`; YAML ilegível vira `CorpusError` | leitura de arquivo | `corpus_source.load_squad`; `list_squads` (`:381`); `run_bundle_from_files` (`:484`); `catalog_squads._montar_do_disco` (`:197`) |
| `load_dossier_parts(slug)` | 332 | Pasta do dossiê → `parse_dossier` → `format_dossier_parts`. Pasta ausente levanta `CorpusNotFound` | lê o INDEX e as slices | `corpus_source.load_dossier_parts`; `_dossies_por_agente` |
| `list_squads()` | 357 | Catálogo de times a partir de `SQUADS_DIR`. Manifesto inválido levanta erro | lista a pasta e lê cada YAML | `corpus_source.list_squads`; `catalog_squads._montar_do_disco` (`:190`) |
| `load_rubric(slug)` | 389 | Corpo do método via `parse_method` (sem frontmatter) | leitura de arquivo | `corpus_source.load_rubric`; `run_bundle_from_files` (`:492`) |
| `_agentes_do_manifesto(squad)` | 417 | Carrega os agentes dos membros sem repetir (fail-loud). O synthesizer é fail-soft: warning e segue | leitura de arquivo | `run_bundle_from_files` |
| `_dossies_por_agente(squad, cap)` | 444 | `{agente: cap(partes)}` | leitura de arquivo | `run_bundle_from_files` |
| `run_bundle_from_files(slug, *, cap=None, done_artifacts=None, adjustments=None)` | 457 | Monta o `RunBundle` completo dos arquivos. `cap` padrão = `engine.loader.cap_dossier` (import tardio) | só arquivos | `engine/loader._run_bundle_de_arquivo` (`:149`) ← `load_run_bundle` ← worker v1 `_run_session` (`:137`) |

---

### `pkg/corpus/__init__.py`

> **Papel:** docstring do pacote, sem código. Declara que nada aqui importa SQLAlchemy ou `db`, e que só o ingestor junta este pacote ao banco. ⚠ A frase "este pacote NÃO está no caminho de execução de sessão" (`:12-14`) não vale mais (ver Achados).

#### Funções do módulo

Nenhuma.

---

### `pkg/corpus/entities.py`

> **Papel:** 14 entidades pydantic, uma por tabela `crew_*`, com `extra="forbid"`. Define `CorpusError` e os `Literal` de arquétipo, tipo de método e categoria de artefato. `SENSITIVE_AGENT_FIELDS = {"model","persona"}` (`:29`).
> **Depende de:** `pydantic`. **Usado por:** `corpus.parser`, `corpus.graph`, `corpus_files`, `routes/studio` (`ManifestMemberDoc`, `RecipePhaseDoc`, `RecipeRoleDoc`), `ai_crew.{entities,absorb,loader}`, `scripts/ingest_crew_data.py`, `scripts/sync_catalog_vitrine.py`.

#### Classe `CorpusError(Exception)` (`:44`)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(message, *, origin, field=None)` | 53 | Mensagem `"{origin}[:{field}]: {message}"` | nenhum | levantada pelo parser, pelo grafo, por `corpus_files` e por `ai_crew.*`; capturada em `scripts/ingest_crew_data.py:371`, `scripts/sync_catalog_vitrine.py:484` e `corpus_files.load_squad:326` (relança) |

#### Classes de entidade (validadores)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `AgentTension._sem_auto_tensao` | 119 | Recusa uma tensão do agente consigo mesmo | nenhum | pydantic, ao instanciar (`parser.parse_agent`) |
| `MethodDoc._none_literal_vira_null` | 177 | Converte `visual-artifact: "none"` em `None` | nenhum | pydantic (`parser.parse_method`) |
| `RecipePhaseDoc._string_vira_lista` | 250 | Converte `participants` escalar em lista | nenhum | pydantic (`parser.parse_recipe`) |

Entidades sem métodos: `VisualArtifactDoc` (`:69`), `AgentDoc` (`:90`), `AgentMethodBinding` (`:126`), `AgentDossierBinding` (`:139`), `DossierDoc` (`:184`), `DossierSliceDoc` (`:196`), `RecipeRoleDoc` (`:211`), `RecipeDoc` (`:255`), `ManifestMemberDoc` (`:271`), `ManifestDoc` (`:291`), `IngestRun` (`:314`).

---

### `pkg/corpus/graph.py`

> **Papel:** `CorpusGraph` agrega as 13 coleções do corpus e o índice `methods/INDEX.md`. `validate()` acumula **todas** as violações de integridade referencial e levanta um único `CorpusError`.
> **Depende de:** `corpus.entities`. **Usado por:** `corpus.parser.load_corpus`, `ai_crew.loader`, `ai_crew.entities`, `scripts/ingest_crew_data.py`, `scripts/sync_catalog_vitrine.py`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_exige_em(v)` | 73 | Cria a função `exige(valor, universo, …)` (`:83`), que acrescenta uma violação em `v` quando a referência não existe (`None` passa) | muta a lista `v` | os quatro `_violacoes_*` de referência |

`_Universos` (`:55`): dataclass imutável com os conjuntos de slugs válidos.

#### Classe `CorpusGraph` (`:90`)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `counts()` | 113 | Totais por coleção | nenhum | `ai_crew/entities.AiCrewBundle.counts` (`:140`) → `scripts/ingest_ai_crew.py:71` |
| `_universos()` | 133 | Calcula os conjuntos (agentes, métodos, dossiês, receitas, artefatos, manifestos, sockets e papéis por receita) | nenhum | `validate` |
| `validate()` | 149 | Roda as cinco verificações e levanta um `CorpusError` com todas as violações | nenhum (puro) | `corpus/parser.load_corpus` (`:720`); `ai_crew/loader.load_ai_crew` (`:66`) |
| `_violacoes_de_agentes(v, u)` | 174 | Instrumentos, dossiês e tensões dos agentes, e slices órfãs | muta `v` | `validate` |
| `_violacoes_de_metodos_e_receitas(v, u)` | 201 | `visual-artifact` e `readout-template` precisam existir | muta `v` | `validate` |
| `_violacoes_de_papeis_e_fases(v, u)` | 213 | Papéis e fases órfãos. `participants`/`tasks` precisam ser papéis da receita ou estar em `ROLE_ALLOWLIST` | muta `v` | `validate` |
| `_violacoes_de_manifestos(v, u)` | 239 | Receita, synthesizer e rubrica do manifesto. Membro: agente, dossiê e `(recipe, role)` como socket válido | muta `v` | `validate` |
| `_violacoes_do_index()` | 268 | `methods/INDEX.md` contra os cards: presença, `visual_artifact` e `modes` | nenhum | `validate` |

---

### `pkg/corpus/parser.py`

> **Papel:** parser **endurecido** do filesystem para as entidades. Frontmatter ausente ou inválido levanta erro, tabelas markdown do corpo viram bindings e o `content_hash` é SHA-256. `load_corpus` varre tudo, recusa corpus vazio (proteção contra a ingestão apagar as tabelas) e valida o grafo.
> **Depende de:** `yaml`, `hashlib`, `corpus.entities`, `corpus.graph` (import tardio).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `content_hash(path)` | 56 | SHA-256 hex do arquivo, lido em blocos de 64 KiB | leitura de arquivo | todos os `parse_*` |
| `split_frontmatter(text, *, origin)` | 65 | Separa o YAML do corpo. Levanta `CorpusError` se estiver ausente, sem fechamento, inválido ou vazio | nenhum | `parse_agent`, `parse_method`, `parse_dossier`, `parse_recipe`, `parse_methods_index` |
| `first_heading(body)` | 88 | Primeiro `# ` | nenhum | `parse_agent` |
| `_section(body, heading)` | 97 | Recorta `## heading` até o próximo `## ` | nenhum | `parse_table` |
| `parse_table(body, heading, *, columns, origin, required=True)` | 106 | Tabela markdown → dicts. A 1ª célula precisa ser slug entre crases. Número de colunas errado levanta erro | nenhum | `parse_agent` |
| `_rel(path, root)` | 158 | Caminho relativo com `/` | nenhum | `parse_*` |
| `_lista(valor)` | 163 | Normaliza escalar ou lista para `list[str]` | nenhum | `parse_*` |
| `_csv(celula)` | 172 | Divide por vírgula | nenhum | `parse_agent`, `parse_methods_index` |
| `_arquivos(celula)` | 177 | Nomes entre crases | nenhum | `parse_agent` |
| `_exige_type(meta, esperado, *, origin)` | 182 | `type:` diferente do esperado levanta erro | nenhum | `parse_agent`, `parse_method`, `parse_dossier`, `parse_recipe` |
| `_entidade(modelo, dados, *, origin)` | 191 | Instancia o modelo e converte `ValidationError` em `CorpusError` | nenhum | `parse_*` |
| `parse_agent(path, *, root)` | 202 | Agente + instrumentos (`## Seus instrumentos`, obrigatória) + dossiês (`## Seus dossiês`, opcional) + tensões | leitura de arquivo | `load_corpus` (`:655`); `corpus_files.list_agent_profiles` (`:261`) |
| `parse_method(path, *, root)` | 290 | Card de método (`type: knowledge`) | leitura de arquivo | `load_corpus` (`:661`); `corpus_files.list_agent_profiles` (`:254`), `corpus_files.load_rubric` (`:410`) |
| `parse_dossier(folder, *, root)` | 319 | INDEX.md é obrigatório (pai) e os demais `.md` são slices ordenadas | lê a pasta | `load_corpus` (`:668`); `corpus_files.load_dossier_parts` (`:351`) |
| `parse_recipe(path, *, root)` | 378 | Receita + papéis + fases | leitura de arquivo | `load_corpus` (`:674`) |
| `parse_manifest(path, *, root)` | 446 | YAML do manifesto. Exige `name`/`recipe`; membros recebem `recipe_slug` denormalizado | leitura de arquivo | `load_corpus` (`:685`); `ai_crew/loader._manifestos_da_gaveta` (`:33`) |
| `parse_visual_artifacts(folder, *, root)` | 505 | `.html`/`.css` + `.context.json` irmão. Categoria pelo prefixo do nome. Readout sem contrato ou contrato órfão levanta erro | lê a pasta | `load_corpus` (`:679`) |
| `parse_methods_index(path, *, root)` | 581 | `methods/INDEX.md` → `{slug: {kind, visual_artifact, modes}}`, com 4 colunas e sem slug repetido | leitura de arquivo | `load_corpus` (`:718`) |
| `_exige_pasta(path, rotulo)` | 616 | Levanta erro se não for diretório | `os.path.isdir` | `load_corpus` |
| `load_corpus(skill_dir, squads_dir)` | 621 | Varre as 5 pastas e os manifestos, recusa corpus vazio, monta o `CorpusGraph` e chama `validate()`. Usa o helper interno `_cards` (`:650`) | lê o corpus inteiro | `scripts/ingest_crew_data.py:370`; `scripts/sync_catalog_vitrine.py:483`; `ai_crew/loader.load_ai_crew` (`:45`) → `scripts/ingest_ai_crew.py:70` |

---

### `pkg/tenant.py`

> **Papel:** fronteira de autorização. Resolve o **tenant efetivo** a partir dos headers do gateway (`x-user-sub`, `x-app-roles`, `x-customer-id`, `x-tenant-id`), sem honrar o `x-tenant-id` para MJV que tem cliente selecionado, e rejeita o tenant de bypass `00000000-…` (`:86`). Expõe as dependencies FastAPI de tenant, de identidade (`sub` = `public.users.id`), de gate `mjv-admin` e de escopo de leitura ("tudo" ou um tenant).
> **Depende de:** `fastapi`, `sqlalchemy.exc.OperationalError`, `user_directory` (import local em `get_user_directory`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `get_user_directory()` | 112 | Ponto de composição que devolve `SQLAlchemyUserDirectory()` (os testes o sobrescrevem) | import tardio | `Depends` em `get_resolved_tenant_id` e `get_escopo_de_leitura` |
| `_tenant_do_token(request)` | 124 | `x-tenant-id`. Ausente ou igual ao bypass → 401 "Tenant não determinado" | nenhum | `_resolve_tenant_id` |
| `_resolve_tenant_id(request, directory)` | 136 | Sem `x-user-sub` → 401. MJV com `x-customer-id`: admin aceita direto, member exige atribuição (senão 403). MJV sem cliente usa `customer_default_mjv` e, se não houver, cai para o token. Não MJV usa o token. `OperationalError` → 503 | 0 a 1 SELECT em `public.mjv_customer_assignments` (via directory) | `get_resolved_tenant_id`, `get_escopo_de_leitura` |
| `get_current_user_id(request)` | 173 | `x-user-sub` sem tocar o banco. Ausente → 401 | nenhum | `require_mjv_admin`; `v3/auth.exigir_mjv_admin`; `v3/routes/_crud.listar`/`ler` (GET `/squad/v3/{squads,agents,methods,dossiers}[/{slug}]`); `routes/triage.suggest_squads`; `routes/triage_v2.suggest_squads_v2`; `routes/studio.gravar_squad`, `sugerir_experts`; `v2 create_session_v2`, `rerun_session_v2` |
| `require_mjv_admin(request, sub)` | 203 | 403 "acesso restrito à curadoria da MJV" se `mjv-admin` não está em `x-app-roles` | nenhum | `routes/studio_dossiers.criar_dossier`, `editar_dossier`, `arquivar_dossier`, `restaurar_dossier`, `gravar_slice`, `arquivar_slice`, `mover_slice` (as 7 escritas sob `/squad/studio/dossiers`) |
| `get_resolved_tenant_id(request, directory)` | 242 | Dependency pública → `_resolve_tenant_id` | idem | `routes/sessions`: `create_session`, `approve_gate`, `get_session`, `list_sessions`, `rename_session`, `patch_hitl`, `delete_session`, `mint_stream_ticket`, `chat`, `session_chat_history`; v2: `create_session_v2`, `rerun_session_v2`, `cancel_session_v2`, `mint_stream_ticket_v2`; `routes/triage.suggest_squads`; `routes/triage_v2.suggest_squads_v2`; `routes/studio.gravar_squad`, `sugerir_experts`; `routes/studio_dossiers` (as 9 rotas) |
| `get_escopo_de_leitura(request, directory)` | 285 | Sem `sub` → 401. `mjv-admin` sem `x-customer-id` → `todos_os_tenants()`. Nos demais casos, `EscopoDeLeitura(_resolve_tenant_id)` | idem | `v3/routes/participants.listar_participantes` (GET `/squad/v3/participants`) |

#### Classe `UserDirectory(Protocol)` (`:93`)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `mjv_atribuido(user_id, customer_id)` | 107 | Assinatura do contrato | — | `_resolve_tenant_id` (`:157`) |
| `customer_default_mjv(user_id)` | 109 | Assinatura do contrato | — | `_resolve_tenant_id` (`:163`) |

#### Classe `EscopoDeLeitura` (dataclass frozen, `:256`)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__post_init__()` | 272 | Recusa `tenant_id` vazio (só `None` significa "tudo") | nenhum | construtor |
| `todos_os_tenants()` (classmethod) | 277 | `cls(tenant_id=None)` | nenhum | `get_escopo_de_leitura` (`:308`) |
| `todos` (property) | 281 | `tenant_id is None` | nenhum | `ai_crew/participantes.listar` (consumidor do escopo) |

---

### `pkg/user_directory.py`

> **Papel:** implementação concreta de `tenant.UserDirectory`. Faz as consultas do ramo MJV em `public.mjv_customer_assignments` (cross-schema, no mesmo `airadb`), usando `db.read` por causa do `shield`. `sub` é comparado direto com `mjv_user_id` via `CAST(:sub AS uuid)`. Os dois métodos **engolem qualquer exceção** e devolvem `False`/`None`.
> **Depende de:** `db`, `sqlalchemy.text`.

#### Classe `SQLAlchemyUserDirectory` (`:46`)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `mjv_atribuido(user_id, customer_id)` | 49 | Verifica se o usuário MJV está atribuído ao customer | `SELECT 1 FROM public.mjv_customer_assignments WHERE mjv_user_id = CAST(:sub AS uuid) AND customer_id = CAST(:customer AS uuid) LIMIT 1`. `except Exception` → log + False | `tenant._resolve_tenant_id` (`:157`), via `get_user_directory` |
| `customer_default_mjv(user_id)` | 81 | Customer atribuído mais recentemente | `SELECT customer_id … ORDER BY assigned_at DESC LIMIT 1`. `except Exception` → log + None | `tenant._resolve_tenant_id` (`:163`) |

---

### Diagramas

#### (a) Modelo de dados — sessões, catálogo e corpus `crew_*`

Linhas tracejadas (`..`) = FK lógico, só comentário no código, sem constraint. Linhas cheias (`--`) = FK real no banco.

```mermaid
erDiagram
    sessions {
        text id PK
        text tenant_id "NOT NULL idx"
        text squad
        text squad_slug
        text recipe
        text challenge
        text status "idx"
        text created "idx ISO"
        text client_key "idx"
        int hitl
        text gate_kind
        text gate_phase_id
        text gate_adjustments "JSON"
        text readout
        text readout_format
        text deliverable_data "JSON"
        text models_effective "JSON"
    }
    artifacts {
        int id PK
        text session_id "idx"
        int ordinal
        text phase_id
        text primitive
        text contributors "JSON"
        int phase_ok
    }
    chat {
        int id PK
        text session_id "idx"
        int ordinal
        text role
        text text
    }
    experts {
        text id PK
        text name
        text archetype
        int ordinal
        int deleted
    }
    expert_skills {
        text expert_id PK
        text id PK
        int ordinal
    }
    squads {
        text id PK
        text lead_id
        text engine_slug
        text status
        int ordinal
        int deleted
    }
    squad_members {
        int id PK
        text squad_id "idx"
        text expert_id
        int ordinal
    }
    squad_suggestions {
        int id PK
        text squad_id
        int active
    }
    triage_script_lines {
        int id PK
        text phase "idx"
        int ordinal
    }
    squad_edit_grants {
        text user_sub PK
        int granted
    }
    crew_visual_artifacts {
        text path PK
        text category "method readout partial"
        text html
        text context_schema
    }
    crew_agents {
        text slug PK
        text archetype
        text model "SENSIVEL"
        text persona "SENSIVEL"
    }
    crew_methods {
        text slug PK
        text kind
        text visual_artifact_path FK
        text body
    }
    crew_dossiers {
        text slug PK
        text index_body
    }
    crew_dossier_slices {
        text dossier_slug PK
        text slice PK
        int ordinal
    }
    crew_recipes {
        text slug PK
        text readout_template FK
    }
    crew_recipe_roles {
        text recipe_slug PK
        text role_id PK
        int ordinal
    }
    crew_recipe_phases {
        text recipe_slug PK
        text phase_id PK
        int ordinal
    }
    crew_agent_tensions {
        text agent_slug PK
        text tension_slug PK
    }
    crew_agent_methods {
        text agent_slug PK
        text method_slug PK
    }
    crew_agent_dossiers {
        text agent_slug PK
        int ordinal PK
        text dossier_slug FK
    }
    crew_squad_manifests {
        text slug PK
        text recipe_slug FK
        text synthesizer_agent FK
        text quality_gate_rubric FK
    }
    crew_squad_manifest_members {
        text manifest_slug PK
        int ordinal PK
        text recipe_slug FK
        text role FK
        text agent_slug FK
        text dossier_slug FK
    }
    crew_ingest_runs {
        int id PK
        text status
        text corpus_hash
    }

    sessions ||..o{ artifacts : "session_id logico"
    sessions ||..o{ chat : "session_id logico"
    experts ||..o{ expert_skills : "expert_id logico"
    squads ||..o{ squad_members : "squad_id logico"
    experts ||..o{ squad_members : "expert_id logico"
    experts ||..o{ squads : "lead_id logico"
    squads ||..o{ squad_suggestions : "squad_id logico"

    crew_visual_artifacts ||--o{ crew_methods : "RESTRICT"
    crew_visual_artifacts ||--o{ crew_recipes : "RESTRICT"
    crew_dossiers ||--o{ crew_dossier_slices : "CASCADE"
    crew_recipes ||--o{ crew_recipe_roles : "CASCADE"
    crew_recipes ||--o{ crew_recipe_phases : "CASCADE"
    crew_agents ||--o{ crew_agent_tensions : "agent e tension CASCADE"
    crew_agents ||--o{ crew_agent_methods : "CASCADE"
    crew_methods ||--o{ crew_agent_methods : "RESTRICT"
    crew_agents ||--o{ crew_agent_dossiers : "CASCADE"
    crew_dossiers ||--o{ crew_agent_dossiers : "RESTRICT"
    crew_recipes ||--o{ crew_squad_manifests : "recipe RESTRICT"
    crew_agents ||--o{ crew_squad_manifests : "synthesizer RESTRICT"
    crew_methods ||--o{ crew_squad_manifests : "rubric RESTRICT"
    crew_squad_manifests ||--o{ crew_squad_manifest_members : "slug e recipe CASCADE"
    crew_recipe_roles ||--o{ crew_squad_manifest_members : "recipe e role RESTRICT"
    crew_agents ||--o{ crew_squad_manifest_members : "agent RESTRICT"
    crew_dossiers ||--o{ crew_squad_manifest_members : "dossier RESTRICT"
```

#### (b) Decisão de origem do corpus (`CREW_CORPUS_SOURCE`)

```mermaid
flowchart TD
    boot["Boot: config.CORPUS_SOURCE = _required_one_of CREW_CORPUS_SOURCE db ou files"] --> chk{"files?"}
    chk -- "sim" --> dirs["config valida CREW_SKILL_DIR e SQUADS_DIR como diretorios"]
    chk -- "nao" --> dbmode["modo db"]

    rota["Rota async: routes/squads, routes/sessions.create_session, triage_catalog, catalog_profiles"] --> cs["corpus_source.load_x ou list_x"]
    cs --> isf{"_do_arquivo lido a cada chamada"}
    isf -- "files" --> thr["asyncio.to_thread"] --> cf["corpus_files.load_x: le crew_data e crew_data/squads"]
    isf -- "db" --> sc["store_corpus.load_x: db.read nas tabelas crew_*"]

    worker["Worker thread _run_session"] --> lrb["engine/loader.load_run_bundle"]
    lrb --> isf2{"loader._do_arquivo"}
    isf2 -- "files" --> rbf["corpus_files.run_bundle_from_files"]
    isf2 -- "db" --> fetch["db.db_call de db.read com store_corpus.fetch_* numa sessao so"]
    rbf -.->|"retomada: estado da sessao"| sess["db.db_call de db.read com store.fetch_session e fetch_adjustments"]
    fetch --> sess2["store.fetch_session e fetch_adjustments, mesma sessao, so na retomada"]

    lib["GET /squad/catalog/library-squads"] --> fixo["catalog_squads: sempre corpus_files, ignora a flag de proposito"]
    v2["POST /squad/v2/sessions"] --> v2l["v2.engine.loader: arquivo, fora da porta corpus_source"]
```

#### (c) Resolução de tenant e identidade a partir dos headers do gateway

```mermaid
sequenceDiagram
    autonumber
    participant GW as Gateway ou ALB
    participant FA as FastAPI Depends
    participant T as tenant._resolve_tenant_id
    participant UD as SQLAlchemyUserDirectory
    participant DB as public.mjv_customer_assignments
    participant R as Handler da rota
    participant ST as store

    GW->>FA: headers x-user-sub, x-app-roles, x-customer-id, x-tenant-id
    FA->>T: get_resolved_tenant_id com get_user_directory
    alt x-user-sub ausente
        T-->>GW: 401 identidade ausente
    else roles contem mjv-admin ou mjv-member
        alt x-customer-id presente e mjv-admin
            T-->>FA: tenant = x-customer-id sem validar
        else x-customer-id presente e mjv-member
            T->>UD: mjv_atribuido sub e customer
            UD->>DB: SELECT 1 WHERE mjv_user_id e customer_id via CAST uuid
            DB-->>UD: linha ou nada
            UD-->>T: True ou False, excecao vira False
            alt nao atribuido
                T-->>GW: 403 nao atribuido a este customer
            else atribuido
                T-->>FA: tenant = x-customer-id
            end
        else sem x-customer-id
            T->>UD: customer_default_mjv sub
            UD->>DB: SELECT customer_id ORDER BY assigned_at DESC LIMIT 1
            UD-->>T: customer ou None, excecao vira None
            alt customer encontrado
                T-->>FA: tenant = customer padrao
            else nenhum
                T->>T: _tenant_do_token
            end
        end
    else nao MJV
        T->>T: _tenant_do_token
    end
    Note over T: _tenant_do_token usa x-tenant-id, vazio ou bypass 0000 gera 401
    FA->>R: tenant_id resolvido e sub via get_current_user_id
    R->>ST: store.get_session sid e tenant_id
    ST->>ST: db.read SELECT sessions WHERE id e tenant_id
    ST-->>R: SessionResult ou None
    R-->>GW: 200 ou 404 sem distinguir inexistente de alheia
```

#### (d) `db.py`: engine async, sessão, `db_call` e retry de boot

```mermaid
sequenceDiagram
    autonumber
    participant L as main.lifespan
    participant D as db
    participant E as AsyncEngine asyncpg
    participant W as Thread worker ou gerador SSE
    participant EL as Event loop ASGI
    participant S as AsyncSession
    participant PG as Postgres schema crew

    L->>D: set_app_loop com o loop corrente
    L->>D: with_boot_retry de store.reconcile_interrupted
    loop ate 5 tentativas, backoff 1s 2s 4s 8s
        D->>D: write abre sessao e transacao
        D->>E: get_engine lru_cache, build_engine com pool_pre_ping e timeouts
        E->>PG: connect com timeout 10 e statement_timeout 30000
        PG-->>E: conexao ou erro transiente
    end
    D-->>L: numero de sessoes reconciliadas ou excecao original

    Note over W,EL: Contexto sincrono
    W->>D: db_call de store.set_status
    D->>D: recusa se APP_LOOP vazio ou se ja ha loop rodando
    D->>EL: run_coroutine_threadsafe
    EL->>D: write via asyncio.shield
    D->>S: get_sessionmaker com expire_on_commit False
    S->>PG: BEGIN, UPDATE, COMMIT
    PG-->>S: ok
    S-->>EL: resultado
    EL-->>W: Future.result sem timeout

    Note over EL,S: Contexto async de rota
    EL->>D: await read de fn
    D->>S: sessao sem begin explicito
    S->>PG: SELECT
    PG-->>S: linhas
    S-->>EL: resultado, conexao devolvida mesmo se a task for cancelada
```

---

### Achados relevantes

1. **O 503 de `tenant.py` é inalcançável com o diretório real.** `_resolve_tenant_id` só converte `OperationalError` em 503 (`tenant.py:164-165`), mas `SQLAlchemyUserDirectory.mjv_atribuido` e `customer_default_mjv` capturam `except Exception` e devolvem `False`/`None` (`user_directory.py:75-79`, `:105-109`). Com o banco fora, um `mjv-member` com `x-customer-id` recebe **403** (`tenant.py:157-161`), e um MJV sem cliente cai silenciosamente no `x-tenant-id` (`tenant.py:166-170`). O docstring do Protocol (`tenant.py:103-104`) descreve as duas coisas, tolerar falha e responder 503, e elas não convivem.
2. **Há um segundo leitor de `x-app-roles`, e o próprio `tenant.py` alerta contra isso.** `require_mjv_admin` avisa que "Um SEGUNDO leitor do mesmo header em outro arquivo é a semente de dois critérios de 'é admin' que divergem" (`tenant.py:219-223`). Mesmo assim, `v3/auth.exigir_mjv_admin` refaz o parse em outro arquivo (`v3/auth.py:19-21`) e com outro `detail` no 403 ("requer mjv-admin" contra "acesso restrito à curadoria da MJV", `tenant.py:238`). Dentro do próprio `tenant.py` o parse se repete três vezes (`:145`, `:233`, `:305`).
3. **`mjv-admin` vale pelo header, sem validação.** Com `mjv-admin` em `x-app-roles`, qualquer `x-customer-id` vira o tenant sem consulta (`tenant.py:154-155`). Sem `x-customer-id`, a leitura de participantes abrange todos os tenants (`tenant.py:307-308`). O módulo reconhece que um header forjado direto no ALB passa (`tenant.py:58-62`, `:225-230`).
4. **`db_call` bloqueia sem timeout.** `asyncio.run_coroutine_threadsafe(coro, APP_LOOP).result()` não recebe timeout (`db.py:217`). Se o loop do app travar, o worker e o gerador SSE ficam presos indefinidamente.
5. **A engine nunca é descartada no shutdown.** O `finally` do `lifespan` só fecha o sink de usage (`main.py:114-127`), e não existe `dispose` em `src/`. Só os scripts chamam `engine.dispose()` (`scripts/ingest_crew_data.py:405`, `scripts/sync_catalog_vitrine.py:509`).
6. **`ordinal` de artefatos e chat é calculado com `COUNT(*)` e sem unicidade.** `add_artifact` (`store.py:330-338`) e `add_chat` (`store.py:505-510`) leem a contagem e inserem em seguida, e não há `UniqueConstraint(session_id, ordinal)` em `ArtifactORM`/`ChatORM` (`models.py:123-148`). Duas escritas concorrentes na mesma sessão (por exemplo, dois POST `/chat`) podem gravar o mesmo `ordinal`.
7. **As tabelas de sessão não têm FK, e a cascata é manual.** `artifacts.session_id` e `chat.session_id` não têm constraint (`models.py:24-29`, `:127`, `:145`). A integridade depende de `delete_session` apagar os filhos na mesma transação, condicionado ao tenant (`store.py:313-323`).
8. **Docstrings divergem do código.**
   - `store.create_session` cita "O `server_default` da coluna existe para o backfill" (`store.py:87-89`), mas a coluna é NOT NULL **sem** server_default (`models.py:106-120`).
   - `store.set_hitl` diz que "O runner re-lê get_hitl a cada gate" (`store.py:213-214`), mas o worker lê de `session_live` (`session_live.py:5-6`; `routes/sessions.py:461-462` grava nos dois lugares).
   - `models.py:1` e `store.py:2-3` falam em "schema default `crew`", mas não há default (`models.py:49-58`).
   - `_artefatos_de` cita "Linhas de `crew_artifacts`" (`store.py:354`), mas a tabela é `artifacts` (`models.py:124`).
9. **O docstring do pacote `corpus` está defasado.** Ele diz que o pacote "NÃO está no caminho de execução de sessão" e que o motor "continua lendo o filesystem" (`corpus/__init__.py:12-14`). Hoje o motor lê do banco no modo `db` (`engine/loader.py:177-188`) e, no modo `files`, o runtime usa `corpus.parser` (`corpus_files.py:39`, `:261`, `:351`, `:410`). Também `parser.load_corpus` diz que `squads_dir` "vive fora" do `crew_data/` (`corpus/parser.py:624-625`, `:681`), mas `SQUADS_DIR = CREW_SKILL_DIR/squads` (`config.py:498`).
10. **`SENSITIVE_AGENT_FIELDS` não é usado.** O conjunto é definido com a instrução de que "qualquer serializador de agente precisa consultar este conjunto" (`corpus/entities.py:26-29`), mas não há nenhuma referência a ele em `src/` nem em `scripts/`. A proteção real é estrutural: `Agent`/`AgentProfile` não têm esses campos (`store_corpus.py:164-170`, `corpus_contract.py:89-104`).
11. **Nem tudo segue `CREW_CORPUS_SOURCE`.** `GET /squad/catalog/library-squads` lê sempre de arquivo, de propósito (`catalog_squads.py:7-20`, `:190-197`). `POST /squad/v2/sessions` usa o loader de arquivo da v2, fora da porta (`v2/routes/sessions.py:401-407`). Já na v1, numa retomada em modo `files`, o estado da sessão continua vindo do banco (`engine/loader.py:138-147`).
12. **Código sem chamador em `src`:**
    - `store.get_adjustments` (`store.py:255`).
    - `corpus_source.load_agent`, `load_dossier_parts`, `load_rubric`, `load_visual_bundle` (`corpus_source.py:57,75,81,87`), e com eles os `store_corpus.load_*` correspondentes. Existem para manter a mesma superfície nos dois adaptadores (`FUNCOES`, `corpus_source.py:33-42`).
    - O alias `corpus_files.bundle_from_files` (`corpus_files.py:134`).
13. **Comportamentos diferentes entre as duas origens, por construção.**
    - Em `list_agent_profiles`, o modo `files` chama `parse_method`, que é fail-loud: um card de método com frontmatter quebrado derruba a rota (`corpus_files.py:254`). O modo `db` só omite o vínculo com um warning (`store_corpus.py:212-221`).
    - A checagem de basename ambíguo existe só no banco (`store_corpus.py:439-444`). O arquivo a dispensa porque lê de uma pasta plana (`corpus_files.py:102-105`).


## Parte 7 — Boot, configuração, LLM e scripts

> Escopo: `pkg/config.py`, `pkg/adapters/config/*.py`, `pkg/llm/provider.py`, `pkg/llm/usage.py` e `apps/api-ai-squad/scripts/*.py`. Referência: commit `e73c36ef` (branch `develop`). `pkg/` = `apps/api-ai-squad/src`.
> "Chamado por" vem de grep em `src/` e `scripts/`, sem contar os testes. Quando a cadeia chega a uma rota, o handler aparece entre parênteses. Os prefixos das rotas são os do `include_router(..., prefix=API_PREFIX)` em `pkg/main.py:146-155`.
> **Atenção:** o motor v2 (`pkg/v2/**`) importa `from v2 import config`, um módulo **diferente** (`pkg/v2/config.py`), e não o `pkg/config.py` documentado aqui. O `llm/provider.py` usa sempre o `pkg/config.py`.

---

### `pkg/config.py`

> **Papel:** é a config de boot do Crew Engine. No import, (1) carrega o `.env` da raiz do app (`load_dotenv(..., override=False)`, l.45), (2) busca o secret JSON no AWS Secret Manager e copia as chaves dele para `os.environ` com `setdefault` (`_inject_secret_env`, l.235/290), (3) lê as constantes de módulo `CREW_*`/LLM/infra **sem default**, acumulando os erros, e (4) falha uma vez só, com a lista de nomes de chave (`_raise_on_config_errors`, l.614). O banco é a exceção: vem pela classe pydantic `Settings` (l.621), cuja `database_url` só pode chegar pelo Secret Manager (ou por `AI_SQUAD_TEST_DB` nos testes).
> **Dependências:** `python-dotenv`, `pydantic`/`pydantic-settings`, `adapters.config.*` (`AwsSecretSource`, `_load_aws_secret`, `_region_from_secret_arn`, `ExcludeFieldsSource`, `TestDbUrlSource`). O `boto3` entra de forma lazy, por `_load_aws_secret`.
> **Efeito de import:** faz I/O de rede (AWS Secrets Manager `GetSecretValue`), exceto sob pytest (l.252). Lança `ConfigError` se faltar config.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O (rede, secret manager, env, DB) | Chamado por |
|---|---|---|---|---|
| `class ConfigError(RuntimeError)` | 65 | Erro de config de boot. Por contrato, a mensagem só leva nomes de chave. | — | `_raise_on_config_errors`, `_inject_secret_env`, `active_model` |
| `_raw(name)` | 69 | `os.environ.get(name)`. Distingue `None` (env ausente) de `""` (env vazia). | lê env | helpers `_required*`, `_provider_env`, `_resolve_aws_region`, `API_APP_INTERNAL_URL` (l.580) |
| `_required(name)` | 75 | Env obrigatória e não vazia. Se faltar, registra o erro em `_config_errors` e devolve `""`. | lê env, muta `_config_errors` | constantes de módulo (l.300-363, 488, 601) |
| `_required_defined(name)` | 85 | Env que precisa existir mas pode estar vazia. | lê env, muta `_config_errors` | l.465 (`CREW_OLLAMA_REASONING_EFFORT`), l.467 (`ANTHROPIC_BASE_URL`) |
| `_required_int(name)` | 96 | `_required` mais `int()`. Valor inválido registra erro sem ecoar o valor. | idem | l.301, 313, 325, 328, 336, 340, 344-345, 353, 362-363, 552-553, 607-609 |
| `_required_float(name)` | 107 | `_required` mais `float()`. | idem | l.324, 331, 357-358 |
| `_required_bool(name)` | 118 | Aceita `1/true/yes/on` e `0/false/no/off`. | idem | l.610 (`CREW_DB_ECHO_SQL`) |
| `_required_one_of(name, allowed)` | 130 | Obrigatória, restrita a um conjunto e passada para minúsculas. | idem | l.323, 351, 509 |
| `_required_first_of(*names)` | 140 | Obrigatória, com aliases. Falha só se nenhum dos nomes estiver preenchido. | idem | l.316 (`REDIS_URL`/`CREW_REDIS_URL`) |
| `_provider_env(name)` | 151 | Env de um bloco de provider, lida sem exigir nada. Só o bloco do provider selecionado é cobrado depois. | lê env | l.371-399 |
| `_require_provider_block(role, provider, required)` | 158 | Registra como erro cada env vazia do bloco do provider selecionado. | muta `_config_errors` | l.458, l.460 |
| `_raise_on_config_errors()` | 166 | Se houver erros acumulados, lança `ConfigError` com todos eles (só nomes). | lança exceção | `_inject_secret_env` (l.262), fim do módulo (l.614) |
| `_secret_pointer()` | 195 | Devolve `AWS_SECRET_ARN` ou `AWS_SECRET_NAME`. | lê env | `_inject_secret_env`, l.606 |
| `_resolve_aws_region(pointer)` | 202 | Região: `AWS_REGION` > `AWS_DEFAULT_REGION` > 4º campo da ARN. Sem nenhuma das três, registra erro. | lê env, muta `_config_errors` | `_inject_secret_env` (l.261), l.606 |
| `_inject_secret_env()` | 235 | Sob pytest não faz nada. Fora dele, exige o ponteiro do secret, resolve a região, faz `setdefault(AWS_REGION)`, busca o secret e aplica no env. Qualquer falha vira `ConfigError` (fail-loud). | **rede: Secrets Manager `GetSecretValue`**, escreve `os.environ` | import do módulo (l.290) |
| `_apply_secret_to_env(secret)` | 280 | `os.environ.setdefault(k, str(v))` para cada chave. O env existente vence. Pula `_SECRET_ENV_SKIP` (`DATABASE_URL`, `AWS_*` de bootstrap e credenciais, l.182-192) e valores `None`. | escreve `os.environ` | `_inject_secret_env` (l.277) |
| `_ollama_requirements(*, synth)` | 402 | Envs exigidas pelo Ollama. Nas fases são `CREW_OLLAMA_BASE_URL`+`CREW_OLLAMA_MODEL`; na síntese, `CREW_SYNTH_BASE_URL`. | — | `_provider_requirements` |
| `_provider_requirements(provider, *, synth)` | 413 | Tabela provider → credenciais, mais o modelo das fases (que não é cobrado na síntese). Para `stub` ou provider desconhecido devolve `{}`. | — | l.458, l.461 |
| `active_model()` | 470 | Modelo do provider das fases. Lança `ConfigError` se o provider não tiver modelo. | — | `routes/sessions.py:_effective_models` (l.269), chamado em `create_session` (`POST /sessions`) e no worker `_run_session` (l.251). Também `routes/triage.py:172` (`suggest_squads`, `POST /triage/suggest`), `routes/triage_v2.py:92` (`suggest_squads_v2`) e `routes/studio.py:389` (`sugerir_experts`). *A v2 usa o `active_model` de `v2/config.py`.* |
| `_require_corpus_dir(rotulo, caminho)` | 512 | Com `CREW_CORPUS_SOURCE=files`, exige que o diretório exista. A mensagem cita o caminho resolvido. | `os.path.isdir`, muta `_config_errors` | l.533-534 |
| `corpus_backend_log()` | 537 | String que descreve a origem do corpus, para o log de boot. | — | `main.py:108` (`lifespan`) |
| `_with_driver(url, driver)` | 708 | Troca o scheme por `postgresql[+driver]://`. | — | `Settings.async_database_url`, `Settings.sync_database_url` |
| `class DatabaseUrlError(ValueError)` | 719 | URL ausente ou que não é Postgres. | — | `require_valid_database_url` |
| `require_valid_database_url(url)` | 723 | Valida a URL fora do pydantic, sem ecoar o valor. | lança exceção | `get_settings` |
| `get_settings()` *(lru_cache)* | 744 | Instancia `Settings()` (o que dispara as fontes) e valida a URL. | **rede: Secrets Manager** (via `AwsSecretSource`), lê env/`.env` | `db.py:59` (`build_engine` async), `main.py:100` (`lifespan`), `alembic/env.py:50`, `scripts/ingest_crew_data.py:354`, `scripts/sync_catalog_vitrine.py:465`, `scripts/ingest_ai_crew.py:57` |

#### Constantes de módulo (env → constante), agrupadas

Nenhuma dessas constantes tem default, com uma exceção: `API_APP_INTERNAL_URL`. As do bloco "Providers" só são exigidas quando o provider correspondente está selecionado nas fases ou na síntese (l.457-467).

| Grupo | Constante | Env | Obrigatória? | Uso (consumidores v1) |
|---|---|---|---|---|
| Servidor | `CREW_API_HOST` / `CREW_API_PORT` | `CREW_API_HOST` / `CREW_API_PORT` | sim | `main.py:209-210` (`uvicorn.run`) |
| SSE ticket | `SSE_TICKET_SECRET`, `SSE_TICKET_TTL` | `CREW_SSE_TICKET_SECRET`, `CREW_SSE_TICKET_TTL` | sim | `stream_ticket.py` |
| SSE ticket | `REDIS_URL` | `REDIS_URL` ou `CREW_REDIS_URL` | uma das duas | `stream_ticket.py` |
| LLM fases | `LLM_PROVIDER` | `CREW_LLM_PROVIDER` ∈ `ollama/groq/openai/anthropic/azure/stub` | sim | `llm/provider.py`, `main.py`, rotas triage/studio/sessions |
| LLM fases | `LLM_TEMPERATURE`, `LLM_MAX_TOKENS`, `LLM_MAX_RETRIES`, `LLM_TIMEOUT` | `CREW_LLM_TEMPERATURE`, `CREW_LLM_MAX_TOKENS`, `CREW_LLM_MAX_RETRIES`, `CREW_LLM_TIMEOUT` | sim | `llm/provider.py`, `run_trace.py` |
| Motor | `MAX_WORKERS`, `MAX_CONCURRENT_SESSIONS` | `CREW_MAX_WORKERS`, `CREW_MAX_CONCURRENT_SESSIONS` | sim | `engine/runner.py`, `routes/sessions.py`, `run_trace.py` |
| Motor | `ORCH_SECTION_MAX_CHARS`, `ORCH_CONTEXT_MAX_CHARS` | `CREW_ORCH_*` | sim | `engine/runner.py`, `run_trace.py` |
| Síntese | `SYNTH_PROVIDER`, `SYNTH_MODEL`, `SYNTH_MAX_TOKENS`, `SYNTH_TEMPERATURE`, `SYNTH_TIMEOUT` | `CREW_SYNTH_*` | sim | `llm/provider.get_synth_provider`, `routes/sessions.py` |
| Síntese | `SYNTH_PRIOR_SECTION_MAX_CHARS`, `SYNTH_PRIOR_MAX_CHARS` | `CREW_SYNTH_PRIOR_*` | sim | `engine/deliverable.py`, `engine/verification.py` |
| Providers | `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_REASONING_EFFORT`, `SYNTH_BASE_URL` | `CREW_OLLAMA_BASE_URL`, `CREW_OLLAMA_MODEL`, `CREW_OLLAMA_REASONING_EFFORT` (precisa estar definida, pode ser vazia), `CREW_SYNTH_BASE_URL` | se ollama | `llm/provider.py` |
| Providers | `GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL` | `CREW_GROQ_*` | se groq | `llm/provider.py` |
| Providers | `OPENAI_API_KEY`, `OPENAI_MODEL` | `OPENAI_API_KEY`, `CREW_OPENAI_MODEL` | se openai | `llm/provider.py` |
| Providers | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_BASE_URL` | `ANTHROPIC_API_KEY`, `CREW_ANTHROPIC_MODEL`, `ANTHROPIC_BASE_URL` (precisa estar definida, pode ser vazia) | se anthropic | `llm/provider.py` |
| Providers | `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION`, `AZURE_OPENAI_MODEL` | mesmos nomes, sendo `CREW_AZURE_OPENAI_MODEL` o deployment | se azure | `llm/provider.py` |
| Corpus | `CREW_SKILL_DIR` (abs., resolvido contra a raiz do app), `SQUADS_DIR` (derivado: `<CREW_SKILL_DIR>/squads`) | `CREW_SKILL_DIR` | sim | `corpus_files.py`, scripts `ingest_crew_data`/`sync_catalog_vitrine` |
| Corpus | `CORPUS_SOURCE` | `CREW_CORPUS_SOURCE` ∈ `db/files` | sim | `corpus_source.py`, `catalog_squads.py`, `catalog_profiles.py`, `engine/loader.py` |
| Dossiês | `DOSSIER_FILE_MAX_CHARS`, `DOSSIER_MAX_CHARS` | `CREW_DOSSIER_*` | sim | `engine/loader.py` |
| Usage | `API_APP_INTERNAL_URL` | `CREW_API_APP_INTERNAL_URL` | **não** (default `http://localhost:3001`, l.578) | `main.py:71` → `init_usage_sink` |
| Usage | `LLM_USAGE_STRICT` | — (constante `False`) | — | `llm/provider._publica_usage` (l.464) |
| Banco | `CREW_DB_SCHEMA`, `AWS_REGION`, `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `DB_POOL_RECYCLE`, `DB_ECHO_SQL` | `CREW_DB_SCHEMA`, região resolvida, `CREW_DB_POOL_SIZE`, `CREW_DB_MAX_OVERFLOW`, `CREW_DB_POOL_RECYCLE`, `CREW_DB_ECHO_SQL` | sim | entram como default dos campos de `Settings` |

#### Classe `Settings(BaseSettings)` — l.621

`model_config`: `env_file=<app>/.env`, `extra="ignore"`, `case_sensitive=False`, `populate_by_name=False`.

| Campo | Linha | Env / alias | Obrigatório? | Uso |
|---|---|---|---|---|
| `aws_secret_arn` | 636 | `validation_alias=AliasChoices("AWS_SECRET_ARN","AWS_SECRET_NAME")` | não (default `""`) | ponteiro do secret. Não é lido pelo código de `Settings` (o `AwsSecretSource` relê o env por conta própria) |
| `aws_region` | 642 | `AWS_REGION` (default = constante `AWS_REGION`) | efetivamente sim (cobrado na l.606) | informativo |
| `aws_endpoint_url` | 643 | `AWS_ENDPOINT_URL` | não (default `""`, que significa AWS real) | informativo (o `AwsSecretSource` lê o env direto) |
| `database_url` | 649 | **só** Secret Manager (chave `DATABASE_URL` em minúsculas) ou `AI_SQUAD_TEST_DB`. É filtrada do env e do `.env` | validada por `require_valid_database_url` | `async_database_url` → `db.py`, `sync_database_url` → Alembic e scripts |
| `db_schema` | 653 | default = `CREW_DB_SCHEMA`. Filtrada do env e do `.env` (para não casar com um `DB_SCHEMA` de outro app) | sim (via constante) | `database_backend_log` |
| `pool_size` / `max_overflow` / `pool_recycle` / `echo_sql` | 656-659 | defaults = constantes `CREW_DB_*` | sim (via constante) | `db.py` (engine async) |

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `async_database_url` *(property)* | 662 | URL com `postgresql+asyncpg://`. | — | `db.py:61` |
| `sync_database_url` *(property)* | 667 | URL com `postgresql://` (psycopg2). | — | `alembic/env.py:71`, os 3 scripts `build_engine` |
| `database_backend_log` *(property)* | 672 | `host:port/db, schema=…`, sem a senha. | — | `main.py:103` (`lifespan`) |
| `settings_customise_sources(...)` *(classmethod)* | 678 | Define a precedência: `init > AwsSecretSource > TestDbUrlSource > ExcludeFields(env) > ExcludeFields(.env) > file_secret`, filtrando `database_url` e `db_schema`. | constrói as fontes | pydantic-settings, ao instanciar `Settings()` (`get_settings`) |

---

### `pkg/adapters/config/__init__.py`

> **Papel:** reexporta as três fontes e `_load_aws_secret` (`__all__`, l.13-18). Não tem lógica.

---

### `pkg/adapters/config/aws_secret_source.py`

> **Papel:** fonte pydantic-settings que injeta o secret JSON do AWS Secrets Manager. É no-op quando não há ponteiro. Aceita LocalStack via `AWS_ENDPOINT_URL`. **Dependências:** `boto3` (lazy), `pydantic_settings`.
> `_BOOTSTRAP_FIELDS` (l.23): `aws_secret_arn`, `aws_secret_name`, `aws_region` e `aws_endpoint_url` nunca vêm do secret.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_region_from_secret_arn(pointer)` | 28 | Extrai a região do 4º campo da ARN `arn:aws:secretsmanager:…`. Para qualquer outra coisa devolve `""`. | — | `config._resolve_aws_region` (l.223), `AwsSecretSource.__call__` (l.120) |
| `_load_aws_secret(name, region, endpoint_url="")` | 43 | `boto3.client("secretsmanager").get_secret_value(SecretId=name)` → `json.loads(SecretString)`. Uma falha vira `RuntimeError` com o nome do secret, sem o conteúdo. | **rede: Secrets Manager** (ou LocalStack) | `config._inject_secret_env` (l.269), `AwsSecretSource.__call__` (l.130) |

#### Classe `AwsSecretSource(PydanticBaseSettingsSource)` — l.67

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(settings_cls, env_source, dotenv_source)` | 73 | Guarda as fontes env e dotenv para o bootstrap. | — | `Settings.settings_customise_sources` (config l.700) |
| `get_field_value(...)` | 83 | Stub do contrato da base. Devolve `(None, name, False)`. | — | pydantic-settings |
| `_bootstrap()` | 87 | Junta a saída de dotenv e env (o env vence), em chaves minúsculas. | lê env/`.env` | `__call__` |
| `__call__()` | 99 | Resolve o ARN (bootstrap ou `os.getenv`). Sem ARN devolve `{}`. Resolve a região sem default e lança `RuntimeError` se não conseguir. Resolve o endpoint, busca o secret e devolve as chaves em minúsculas menos `_BOOTSTRAP_FIELDS`. | **rede: Secrets Manager** | pydantic-settings, ao instanciar `Settings()` |

---

### `pkg/adapters/config/exclude_fields_source.py`

> **Papel:** wrapper que remove chaves (case-insensitive) da saída de uma fonte. Serve para tirar `database_url` e `db_schema` do alcance do env e do `.env`.

#### Classe `ExcludeFieldsSource(PydanticBaseSettingsSource)` — l.27

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(settings_cls, inner, excluded)` | 30 | Guarda a fonte interna e o conjunto de excluídas em minúsculas. | — | `Settings.settings_customise_sources` (l.702-703) |
| `get_field_value(...)` | 40 | Stub do contrato. | — | pydantic-settings |
| `__call__()` | 44 | Chama `inner()` e filtra as chaves excluídas. | lê env/`.env` (via `inner`) | pydantic-settings |

---

### `pkg/adapters/config/test_db_url_source.py`

> **Papel:** escape hatch para os testes. Lê `AI_SQUAD_TEST_DB` como `database_url`. Fica abaixo do `AwsSecretSource` na precedência.

#### Classe `TestDbUrlSource(PydanticBaseSettingsSource)` — l.32

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `get_field_value(...)` | 35 | Stub do contrato. | — | pydantic-settings |
| `__call__()` | 39 | Devolve `{"database_url": os.getenv("AI_SQUAD_TEST_DB")}` se a env existir, ou `{}`. | lê env | pydantic-settings (`Settings.settings_customise_sources` l.701) |

---

### `pkg/llm/provider.py`

> **Papel:** fábrica e implementações dos providers de LLM, com a interface `complete(system, user) -> str` mais `complete_tools`, `structured`, streaming com separação de `<think>`, sanitização da saída (remove `<think>`, a cerca de documento e o travessão) e a coleta de consumo (`_emit_usage`, com 3 coletores: `medindo()` local, ledger remoto via `usage.py` e callback `on_usage`).
> **Providers existentes:** `azure` (`openai.AzureOpenAI`), `openai`, `groq`, `ollama` (os três via `openai.OpenAI` compat), `anthropic` (SDK `anthropic`) e `stub`. **Não há Bedrock.** **Não há fallback entre providers**: o `FallbackProvider` foi removido (comentário l.1356-1361). "Fallback" aqui quer dizer o fallback de *structured output* (JSON manual).
> **Dependências:** `config` (o v1), `llm.usage`, `openai`, `anthropic` (lazy), `v2.engine.timing` (import tardio e tolerante dentro de `medindo`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `is_reasoning_model(model)` | 38 | True para `o1/o3/o4/gpt-5*`. | — | `OpenAICompatProvider.is_reasoning` |
| `_is_responses_api_model(model)` | 47 | True para `gpt-N` com N ≥ 5. | — | `OpenAICompatProvider._structured_once` |
| `_normalize_endpoint(endpoint)` | 53 | Corta o `/openai/…` e garante a barra final. | — | `_azure_client` |
| `_parse_json_response(texto)` | 58 | Remove a cerca ```` ``` ````/`json` do início e faz `json.loads`. | — | `_json_from_text`, `OpenAICompatProvider._structured_once`, `_via_responses_api` |
| `_json_from_text(text)` | 72 | Tenta o parse fiel. Se falhar, varre as chaves balanceadas a partir do primeiro `{`. | — | `LLMProvider._structured_once`, `_structured_fallback` |
| `_strict_response_format(model_cls)` | 98 | Monta o `response_format` json_schema strict pela API interna do SDK openai e força `additionalProperties=false` (função interna `_ensure_strict`, l.109). Devolve `None` se o helper interno do SDK não existir. | — | `OpenAICompatProvider._structured_once` |
| `_strip_think(text)` | 126 | Remove os blocos `<think>…</think>`. | — | `_sanitize` |
| `_strip_doc_fence(text)` | 137 | Tira a cerca de código que envolve o documento inteiro. | — | `_sanitize` |
| `_clean_dash(text)` | 154 | Troca o travessão `—`/`―` por vírgula. | — | `_sanitize` |
| `_sanitize(text)` | 163 | `_clean_dash(_strip_doc_fence(_strip_think(...)))`. | — | todos os `complete`/`complete_tools` dos providers reais |
| `_emit_usage(on_usage, usage, *, provider, model, response_id)` | 218 | Choke point da medição. Na ordem: `_acumular_usage` → `_publica_usage` → `on_usage({prompt_tokens, completion_tokens})`. Engole as exceções, exceto o `RuntimeError` do modo strict. | muta `threading.local`, enfileira no sink | `OpenAICompatProvider.complete` (l.993, 1031), `complete_tools._criar` (l.1093), `_structured_once` (l.1156), `_via_responses_api` (l.1198), `AnthropicProvider.complete` (l.1301, 1316), `StubProvider.complete` (l.1352) |
| `_extrai_tokens(usage)` | 273 | Extrai `input/output/cached/cache_write/reasoning_tokens` aceitando os nomes de chat.completions, da Responses API e da Anthropic. O que estiver ausente vira `None`. | — | `_monta_evento` |
| `_origem_do_provider(resp, modelo_configurado)` | 346 | Devolve `model` (de preferência o que a resposta trouxe) e `response_id`. | — | todos os call sites de `_emit_usage`, menos o stub |
| `_monta_evento(usage, identidade, provider, model, response_id)` | 367 | Monta o `UsageEvent`. Se `input` ou `output` vierem `None`, ou `provider`/`model` vazios, devolve `None` e loga error. | log | `_publica_usage` |
| `_publica_usage(usage, *, provider, model, response_id)` | 424 | Guardas: `usage None` → sai; `sink None` → sai; sem `identidade` no `threading.local` → lança `RuntimeError` se strict, senão loga `usage_scope_missing` e sai. No resto, monta o evento e chama `sink.enqueue`. | enfileira (não bloqueia) | `_emit_usage` |
| `_is_param_error(exc)` | 490 | Heurística textual para "parâmetro desconhecido" (`stream_options`, unknown/unsupported…). | — | `OpenAICompatProvider._open_stream` |
| `class ProviderUnavailable(RuntimeError)` | 538 | Indica que o provider não atende mais nada nesta sessão. | — | `raise_if_terminal`; capturado em `v2/routes/sessions.py:355` (`_run_session_v2`, worker de `POST /v2…/sessions` e `/rerun`) |
| `is_terminal_provider_error(exc)` | 545 | True se for `ProviderUnavailable`, se o texto tiver `insufficient_quota`/`billing_hard_limit_reached`/`account_deactivated`/`invalid_api_key`, ou se `status_code` for 401/403. | — | `raise_if_terminal` |
| `raise_if_terminal(exc, *, onde)` | 556 | Converte a falha terminal em `ProviderUnavailable`. | lança exceção | `v2/engine/runner.py:2208, 2480, 3007, 3046`, `v2/engine/deliverable.py:2615`, `v2/engine/verification.py:254` |
| `_acumular_usage(usage)` | 591 | Soma `rodadas`/`prompt_tokens`/`completion_tokens` no `alvo` da thread. | muta `threading.local` | `_emit_usage` |
| `medindo(usage_id=None, **contexto)` *(contextmanager)* | 609 | Abre o escopo de medição da thread com `alvo` e `identidade`. Ao sair, restaura o escopo anterior e, se `rodadas > 0`, grava `timing.record(kind="usage")`. | `threading.local`, disco via `v2.engine.timing` | `routes/triage.py:197` (`suggest_squads`), `routes/triage_v2.py:118` (`suggest_squads_v2`), `routes/studio.py:406` (`sugerir_experts`), `v2/engine/runner.py:2433, 2468, 3000, 3040`, `v2/engine/deliverable.py:2604`, `v2/engine/verification.py:493, 738`. **Não é usado em `src/engine/` (motor v1)** |
| `_named(provider, name)` | 672 | Carimba `provider_name` na instância. | muta a instância | todas as fábricas |
| `_mensagem_do_assistente(texto, chamadas)` | 852 | Monta a mensagem `assistant` com `tool_calls` para o histórico. | — | `OpenAICompatProvider.complete_tools` |
| `_mensagens_das_ferramentas(chamadas, dispatch, on_delta)` | 868 | Executa `dispatch` para cada tool call, anuncia em `on_delta("reasoning")` e devolve as mensagens `tool`. | chama `dispatch` (toolbox v2) | `OpenAICompatProvider.complete_tools` |
| `_anthropic_usage(msg)` | 1233 | Converte o usage da Anthropic para `_Usage` (os campos de cache ficam separados). | — | `AnthropicProvider.complete` |
| `_text_of(msg)` | 1262 | Concatena os blocos `type=="text"`. | — | `AnthropicProvider.complete` |
| `get_llm_provider(provider=None)` | 1364 | `_make_provider(provider or config.LLM_PROVIDER)`. | constrói o cliente | `engine/runner.py:219` (`CrewRunner.__init__` v1 → `routes/sessions.py:_run_session` [`create_session`, `approve_gate`] e `chat` [`POST /sessions/{sid}/chat`]), `v2/engine/runner.py:850` (→ `v2/routes/sessions.py:_run_session_v2` [`create_session_v2`, `rerun_session_v2`]), `routes/triage.py:170` (`suggest_squads`), `routes/triage_v2.py:90` (`suggest_squads_v2`), `routes/studio.py:387` (`sugerir_experts`) |
| `_anthropic_client(*, timeout)` | 1369 | `anthropic.Anthropic(api_key, max_retries=LLM_MAX_RETRIES, timeout, base_url?)`. Sem key, lança `RuntimeError`. | import lazy, lê config | `_make_provider`, `build_provider`, `get_synth_provider` |
| `_azure_client(*, timeout)` | 1387 | `AzureOpenAI(api_key, azure_endpoint normalizado, api_version, max_retries, timeout)`. | lê config | `_make_provider`, `_client_for`, `get_synth_provider` |
| `_make_provider(provider)` | 1413 | Seleciona e constrói o provider: `stub`, `azure` (stream_usage=True), `anthropic`, `groq` (True), `openai` (True) ou `ollama` (com `reasoning_effort`). Para qualquer outro valor lança `UnknownProviderError`. | constrói o cliente e loga provider/modelo | `get_llm_provider` |
| `_model_for(provider)` | 1512 | Modelo configurado de um provider. Para um desconhecido lança `UnknownProviderError`. | — | `build_provider` |
| `_client_for(provider, *, timeout)` | 1527 | Cliente OpenAI-compat de um provider. | constrói o cliente | `build_provider` |
| `build_provider(spec)` | 1558 | Faz o parse de `provider[:modelo]` (split no 1º `:`). Spec vazio lança erro. `stub` vira `StubProvider`, `anthropic` vira `AnthropicProvider` e o resto vira `OpenAICompatProvider`. | constrói o cliente | `engine/runner.py:231` (synth override), `engine/runner.py:807` (cache por spec), `v2/engine/runner.py:872, 1448` (juiz do quality gate), `v2/engine/runner.py:2947` |
| `get_synth_provider()` | 1607 | Provider da estruturação: `SYNTH_PROVIDER`/`SYNTH_MODEL`/`SYNTH_TIMEOUT`/`SYNTH_TEMPERATURE`/`SYNTH_MAX_TOKENS`. No Ollama usa `SYNTH_BASE_URL`. | constrói o cliente | `engine/runner.py:233`, `v2/engine/runner.py:876` |

#### Classe `_ThinkStream` — l.169

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(on_delta)` | 178 | Estado do parser: `in_think`, buffer e `raw`. | — | `OpenAICompatProvider.complete` (streaming) |
| `feed(text)` | 184 | Acumula em `raw` e emite `('content'|'reasoning', delta)`, guardando a cauda que pode ser início de tag. | chama `on_delta` | `OpenAICompatProvider.complete` |
| `_hold(s, tag)` *(static)* | 204 | Separa o trecho emitível da cauda que é prefixo da tag. | — | `feed` |
| `finish()` | 212 | Emite o que sobrou no buffer. | chama `on_delta` | `OpenAICompatProvider.complete` |

#### Classe `LLMProvider` (base) — l.681

Atributos de classe: `provider_name=""`, `default_retries=None` (com `None`, usa `config.LLM_MAX_RETRIES`), `retry_sleep_seconds=1.0`, `sem_fallback=""`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `complete(system, user, *, temperature, max_tokens, on_delta, on_usage, response_format)` | 711 | Abstrato: `NotImplementedError`. | — | subclasses. Callers: `engine/runner.py:645, 725, 840, 860`, `engine/deliverable.py:558`, `v2/engine/runner.py` (5×), `v2/engine/deliverable.py`, `v2/engine/verification.py` (4×) |
| `supports_tools()` | 720 | `False`. | — | `v2/engine/runner.py:1984` (via getattr) |
| `supports_json_schema()` | 725 | `False`. | — | `v2/engine/runner.py:2127`, `v2/engine/verification.py:1011` |
| `complete_tools(...)` | 731 | Degrada para `complete()` e loga debug se recebeu tools. | log | `v2/engine/runner.py:2038, 2171` |
| `is_reasoning()` | 772 | `False`. | — | `_create_kwargs`, `_structured_kwargs` (em OpenAICompat) |
| `structured(system, user, response_model, *, temperature, retries)` | 777 | Laço de `retries` tentativas de `_structured_once`, com `time.sleep(retry_sleep_seconds)` entre elas. Na última falha, chama `_structured_fallback` uma vez. | rede (via subclasses), sleep | `routes/triage.py:199` (`suggest_squads`), `routes/triage_v2.py:120` (`suggest_squads_v2`), `routes/studio.py:407` (`sugerir_experts`), `engine/verification.py:160` |
| `_structured_once(...)` | 825 | Default: `complete()` + `_json_from_text` + `model_validate`. | rede | `structured` |
| `_structured_fallback(...)` | 837 | `complete()` com o schema JSON anexado ao prompt do usuário, depois parse. | rede | `structured` |

#### Classe `OpenAICompatProvider(LLMProvider)` — l.890

Serve Azure, OpenAI, Groq e Ollama.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(client, model, temperature, max_tokens, reasoning_effort="", stream_usage=False)` | 893 | Guarda o cliente e os parâmetros. `stream_usage` liga o `stream_options.include_usage`. | — | `_make_provider`, `build_provider`, `get_synth_provider` |
| `is_reasoning()` | 908 | `is_reasoning_model(self.model)`. | — | `_create_kwargs`, `_structured_kwargs` |
| `_extra` *(property)* | 911 | `{"extra_body": {"reasoning_effort": …}}` quando o valor não é vazio. | — | `_create_kwargs` |
| `supports_tools()` | 920 | `True`. | — | `v2/engine/runner.py:1984` |
| `supports_json_schema()` | 926 | `True`. | — | `v2/engine/runner.py:2127`, `v2/engine/verification.py:1011` |
| `_create_kwargs(messages, temp, maxt, *, stream, tools, tool_choice, response_format)` | 929 | Em reasoning model: sem `temperature`, com `max_completion_tokens`. Nos demais: `temperature`+`max_tokens`. `tools`/`tool_choice`/`response_format` só entram se forem passados. | — | `complete`, `_open_stream`, `complete_tools._criar` |
| `_open_stream(messages, temp, maxt)` | 958 | Abre o stream com `stream_options={"include_usage": True}` se `_stream_usage`. Se o erro for de parâmetro, reabre sem a opção e desliga a captura na instância. | **rede: chat.completions (stream)** | `complete` |
| `complete(...)` | 981 | Sem `on_delta`: `create` → `_emit_usage` → `_sanitize`. Com `on_delta`: lê o stream, separa reasoning e content, captura o usage do chunk final e o id/modelo do 1º chunk → `_emit_usage` → `_sanitize(raw)`. | **rede**, callbacks, usage | ver base |
| `_rodada_com_ferramenta(criar, tools, escolha)` | 1038 | Chama `criar(tools, tool_choice)`. Se der erro mencionando `tool_choice`, repete sem ele (modo livre). | rede, log | `complete_tools` |
| `complete_tools(...)` | 1057 | Laço de até `max_rounds` rodadas: o modelo pede tools, o `dispatch` responde. Ao esgotar as rodadas, fecha sem tools. Emite usage por rodada e o texto final em `on_delta("content")`. | **rede (N chamadas)**, `dispatch` | `v2/engine/runner.py:2038, 2171` |
| `_structured_once(...)` | 1121 | gpt-5+ com `client.responses` vai para `_via_responses_api`. Nos demais, `chat.completions.create` com o json_schema strict, ou `beta.chat.completions.parse` se o helper sumir. Faz `_emit_usage(None, …)`, levanta se houver `refusal`, e usa `parsed` ou o parse manual. | **rede** | `LLMProvider.structured` |
| `_structured_kwargs(messages, temp, *, response_format)` | 1170 | kwargs comuns. Sem `temperature` em reasoning. | — | `_structured_once` |
| `_via_responses_api(messages, response_model)` | 1181 | `client.responses.parse(..., reasoning={"effort":"low"}, text={"verbosity":"low"})`. Emite o usage antes do parse. | **rede: Responses API** | `_structured_once` |

#### Classe `_Usage` — l.1209

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(prompt_tokens, completion_tokens, *, cached_tokens, cache_write_tokens)` | 1225 | Forma comum de usage. | — | `_anthropic_usage` |

#### Classe `AnthropicProvider(LLMProvider)` — l.1269

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(client, model, max_tokens)` | 1282 | — | — | `_make_provider`, `build_provider`, `get_synth_provider` |
| `complete(...)` | 1287 | `messages.create`, ou `messages.stream` com `text_stream` + `get_final_message`. Não envia `temperature` e ignora `response_format`. Faz `_emit_usage` com `_anthropic_usage`. Herda `structured` (laço + JSON por texto) e `complete_tools` (degradado). | **rede: Anthropic Messages API** | ver base |

#### Classe `StubProvider(LLMProvider)` — l.1324

`provider_name="stub"`, `default_retries=1`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `complete(...)` | 1339 | Devolve `"[STUB] <1ª linha do system>\n› <user>"` truncado. `_emit_usage(on_usage, None)`. | callback | fábricas com `stub` |

#### Classe `UnknownProviderError(ValueError)` — l.1501

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(provider)` | 1504 | Mensagem que lista `config.PROVIDERS`. | — | `_make_provider`, `_model_for`, `_client_for`, `get_synth_provider` |

---

### `pkg/llm/usage.py`

> **Papel:** tipos, taxonomia (`OP_*`, l.61-90) e transporte do consumo de LLM para o ledger do `api-app`: `POST {API_APP_INTERNAL_URL}/internal/llm-usage`. O transporte é uma fila mais uma thread daemon, com retry (3 tentativas, backoff de 0,25 e 0,75 s) e circuit breaker (abre com 5 falhas, por 30 s). Por design, não importa `config`/`provider`.
> **Headers:** o `httpx.Client` é criado só com `timeout` e `transport` (l.347) e o POST usa `json=payload` (l.457). Portanto só vão os headers padrão do httpx mais `Content-Type: application/json`. **Não há header de autenticação nem de tenant**: tenant e usuário viajam no corpo. Do lado do receptor, o controller está marcado `@Public()` (`apps/api-app/src/presentation/internal/llm-usage.controller.ts:8-9`).
> **Dependências:** `httpx`, stdlib (`queue`, `threading`, `uuid`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `user_id_do_sub(sub)` | 96 | Devolve o `x-user-sub` como `user_id` se for UUID válido (sem normalizar). Se não for, loga warning e devolve `None`. | log | `routes/triage.py:183` (`suggest_squads`), `routes/triage_v2.py:103` (`suggest_squads_v2`), `routes/studio.py:397` (`sugerir_experts`), `v2/routes/sessions.py:447` (`create_session_v2`), `:532` (`rerun_session_v2`) |
| `agora_utc()` | 245 | `datetime.now(timezone.utc)`. | — | `provider._monta_evento` |
| `event_key_de(provider, response_id)` | 255 | `"{provider}:{id}"` ou, sem id, `"{provider}:call:{uuid4}"`. | — | `provider._monta_evento` |
| `init_usage_sink(base_url, **kwargs)` | 600 | Sob lock, fecha o sink anterior e cria o singleton `UsageSink`. | sobe uma thread, cria o cliente HTTP | `main.py:71` (`_sobe_coleta_de_usage` no `lifespan`) |
| `get_usage_sink()` | 619 | Devolve o singleton, sem lock. | — | `provider._publica_usage` (l.458) |
| `close_usage_sink(timeout=3.0)` | 635 | Sob lock, fecha e zera o singleton. | join da thread, fecha o HTTP | `main.py:121` (`lifespan`, `finally`) |

#### Classe `UsageIdentity` (dataclass frozen) — l.141

Campos: `tenant_id`, `correlation_id`, `operation`, `user_id=None`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `com_operacao(operation)` | 162 | Cópia com outra `operation`. | — | `v2/engine/verification.py:494, 738`, `v2/engine/deliverable.py:2604` |

#### Classe `UsageEvent` (dataclass frozen) — l.178

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `to_payload()` | 201 | Corpo do POST. `total_tokens = input + output` é sempre calculado aqui. `occurred_at` ingênuo é tratado como UTC. | — | `UsageSink._post_com_retry` |

#### Classe `UsageSink` — l.298

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(base_url, *, timeout=2.0, maxsize=1000, sleep, monotonic, transport)` | 306 | URL `…/internal/llm-usage`, `queue.Queue`, `httpx.Client` e a thread daemon `llm-usage-sink`. | **sobe uma thread**, cria o cliente HTTP | `init_usage_sink` |
| `enqueue(event)` | 364 | `put_nowait`. Com a fila cheia, descarta o evento novo. Nunca levanta. | fila | `provider._publica_usage` (l.484) |
| `_registrar_fila_cheia()` | 379 | Conta o descarte e loga no máximo 1 vez a cada 30 s. | log | `enqueue` |
| `_dispatch_loop()` | 399 | `get(timeout=0.02)` até `_encerrando` e a fila vazia. Despacha e engole exceções. | thread | thread daemon |
| `_despachar(event)` | 422 | Se `tenant_id` estiver vazio, descarta. Se o circuito estiver aberto, descarta sem I/O. Senão chama `_post_com_retry`. | log | `_dispatch_loop` |
| `_post_com_retry(event)` | 447 | Até 3 POSTs. 200/201 conta como sucesso. Um 4xx desiste na hora. Erro de rede ou 5xx espera o backoff e repete. Cada passagem conta 1 falha para o breaker. | **rede: HTTP POST para o api-app** | `_despachar` |
| `_esperar_ou_desistir(tentativa)` | 519 | Dorme `BACKOFF_SEGUNDOS[tentativa]` ou devolve False. | sleep | `_post_com_retry` |
| `_circuito_aberto()` | 539 | `monotonic() < _aberto_ate`. | — | `_despachar` |
| `_registrar_sucesso()` | 543 | Zera o contador de falhas e fecha o circuito. | — | `_post_com_retry` |
| `_registrar_falha(event_key)` | 548 | Incrementa o contador. Na 5ª falha, abre o circuito por 30 s. | log | `_post_com_retry` |
| `close(timeout=3.0)` | 562 | Seta `_encerrando`, faz join com timeout e fecha o `httpx.Client`. | encerra a thread e o socket | `init_usage_sink`, `close_usage_sink` |

---

### `apps/api-ai-squad/scripts/add_ai_crew_schema_ao_secret.py`

> **Papel:** script top-level (sem funções e sem guarda `if __name__`). Faz read-modify-write no secret compartilhado de dev para acrescentar a chave `AI_CREW_DB_SCHEMA`. É dry-run por padrão e grava com `--apply`. O ARN completo do secret de dev (com ID de conta) está fixo no código (l.22), assim como o profile `aws_aira_plataform` e a região `us-east-1` (l.26).
> **I/O:** `secretsmanager:GetSecretValue` (l.27). Com `--apply`, também `PutSecretValue` (l.41). O stdout só mostra a contagem de chaves e o `VersionId`.

| Bloco | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| *(módulo)* | 19-43 | Lê o secret. Se a chave já existe, sai com 0. Sem `--apply`, sai com 0. Com `--apply`, acrescenta a chave e faz `put_secret_value`. | **rede: Secrets Manager (leitura e escrita)** | CLI manual. Sem chamador em src |

### `apps/api-ai-squad/scripts/ingest_ai_crew.py`

> **Papel:** CLI que ingere o corpus versionado `crew_data/` no schema `ai_crew`. É aditivo e imutável: não apaga nada. A mecânica de escrita vive em `ai_crew/writer.py`. Usa engine síncrona (psycopg2).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `build_engine()` | 56 | `create_engine(get_settings().sync_database_url)`. O import de `config` é tardio, mas `ai_crew.*` é importado no topo. | **Secrets Manager** (config/Settings), engine DB | `main` |
| `main(argv)` | 62 | Args `--dry-run`, `--skill-dir` (default: env `CREW_SKILL_DIR` cru ou `"crew_data"`), `--squads-dir`/`--inprogress-dir` (relativos ao CWD). Em seguida: `absorb(load_ai_crew(...))`, e numa transação `plan(montar_alvos, estado_atual)`. No dry-run faz rollback. Fora dele, `aplicar` + `validators.check`, e se houver violação lança `SystemExit` (o que faz rollback). | **DB: SELECT/INSERT/UPDATE em `ai_crew`**, leitura de disco | CLI (`__main__`). Sem chamador em src |

### `apps/api-ai-squad/scripts/ingest_crew_data.py`

> **Papel:** CLI que mantém as tabelas `crew_*` (schema do serviço) como espelho do corpus. Insere, atualiza e **remove** o que sumiu do disco, numa transação única, e registra a execução em `crew_ingest_runs` (inclusive quando falha).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_j(valor)` | 47 | Converte lista ou dict em JSON (`None` se vazio). | — | `_linha_*`, `auditar` |
| `_b(valor)` | 52 | Converte bool em 0/1. | — | `_linha_agente`, `_linha_fase`, `_linha_manifesto` |
| `_linha_artefato` / `_linha_agente` / `_linha_dossie` / `_linha_metodo` / `_linha_receita` / `_linha_slice` / `_linha_papel` / `_linha_fase` / `_linha_tensao` / `_linha_instrumento` / `_linha_dossie_do_agente` / `_linha_manifesto` / `_linha_membro` | 70, 76, 83, 88, 95, 101, 107, 112, 119, 123, 128, 133, 142 | Mapeiam cada entidade do grafo para um dict de colunas (13 funções). | — | lambdas de `FAMILIAS` (l.150-177) |
| `Plano.mudou` *(property)* | 194 | Indica se há insert, update ou remove. | — | sem chamador em src/scripts |
| `Plano.resumo()` | 197 | `+i ~u -r =n`. | — | sem chamador em src/scripts |
| `diff(desejado, atual, *, chave)` | 202 | Calcula o plano por família (o parâmetro `chave` não é usado no corpo). | — | `planejar` |
| `_mudou(nova, antiga)` | 223 | Compara `content_hash` quando existe. Senão, compara a linha inteira. | — | `diff` |
| `_estado_atual(conn, familia)` | 232 | SELECT da tabela inteira, indexado pela chave. | **DB: SELECT** | `planejar` |
| `planejar(grafo, conn)` | 241 | Plano para as 13 famílias. | DB SELECT | `main` |
| `relatorio(planos)` | 254 | Tabela de texto com o total. | — | `main` |
| `aplicar(conn, planos, *, _falhar_em=None)` | 270 | DELETE na ordem topológica inversa, depois INSERT/UPDATE na ordem direta. | **DB: DELETE/INSERT/UPDATE** | `main` |
| `corpus_hash(grafo)` | 310 | sha256 dos `content_hash` das raízes, ordenados. | — | `auditar` |
| `auditar(conn, grafo, planos, skill_dir, squads_dir, *, status, started, error)` | 324 | INSERT em `crew_ingest_runs`. | **DB: INSERT** | `main` |
| `build_engine()` | 352 | Engine síncrona via `config.get_settings()`. | Secrets Manager, DB | `main` |
| `main(argv)` | 357 | `load_corpus` (se `CorpusError`, sai com 2). Dry-run: só planeja. Fora dele, numa transação, planeja, aplica e audita com `ok`. Em erro, nova transação audita com `error` e sai com 1. | DB, disco | CLI. Sem chamador em src |

### `apps/api-ai-squad/scripts/sync_catalog_vitrine.py`

> **Papel:** CLI que reconcilia a vitrine (`experts`, `squads`, `squad_members`) com o corpus. É aditivo em `experts`/`squads` (só escreve o `status` em linhas existentes). A única remoção que faz é em `squad_members` de card `live` que tem manifesto (regra 4).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_j(valor)` | 98 | Lista ou dict em JSON. | — | `planejar` |
| `Plano.mudou` *(property)* | 122 | Indica se há mudança. | — | sem chamador em src/scripts |
| `Plano.total` *(property)* | 126 | Soma das 4 listas. | — | `relatorio` |
| `_linhas(conn, orm)` | 133 | SELECT da tabela inteira como lista de dicts. | **DB: SELECT** | `planejar` |
| `_skills_por_agente(grafo)` | 144 | Agente → métodos, ordenados por ordinal. | — | `planejar` |
| `_agentes_do_manifesto(grafo, slug)` | 156 | Membros em ordem, com o `synthesizer_agent` no fim. | — | `planejar` |
| `_skills_do_lead(grafo, manifesto)` | 178 | Devolve `[rubrica]` se a rubrica do quality gate for método do corpus. | — | `planejar` |
| `planejar(grafo, conn)` | 191 | Regras 1-4: (1) card live órfão vira preview; (2) card novo `squad-<slug>` com lead `facilitador` (lança `SyncError` se o id colidir); (3) expert novo; (4) espelho dos membros, preservando `skill_ids` curados. | DB SELECT | `main` |
| `aplicar(conn, plano)` | 380 | INSERT de experts, INSERT de cards e membros, DELETE+INSERT dos membros (regra 4), UPDATE de `status='preview'`. | **DB: INSERT/DELETE/UPDATE** | `main` |
| `relatorio(plano)` | 424 | Texto com entradas, saídas e avisos. | — | `main` |
| `build_engine()` | 463 | Engine síncrona via `config.get_settings()`. | Secrets Manager, DB | `main` |
| `main(argv)` | 468 | `load_corpus` (se falhar, sai com 2). Dry-run só planeja. Fora dele, planeja e aplica numa transação (em erro, sai com 1). | DB, disco | CLI. Sem chamador em src |

---

### Diagramas

#### (a) Boot de configuração

```mermaid
sequenceDiagram
    autonumber
    participant Proc as "Processo (import config)"
    participant Env as "os.environ e .env"
    participant Cfg as "config.py (módulo)"
    participant SM as "AWS Secrets Manager"
    participant Main as "main.py lifespan"
    participant St as "Settings (pydantic)"
    participant Aws as AwsSecretSource
    participant Tdb as TestDbUrlSource
    participant Exc as "ExcludeFieldsSource x2"

    Proc->>Env: load_dotenv da raiz do app com override False
    Proc->>Cfg: _inject_secret_env
    alt sob pytest
        Cfg-->>Proc: no-op
    else processo normal
        Cfg->>Env: le AWS_SECRET_ARN ou AWS_SECRET_NAME
        Cfg->>Cfg: _resolve_aws_region - AWS_REGION, AWS_DEFAULT_REGION ou ARN
        Cfg->>Env: setdefault AWS_REGION
        Cfg->>SM: GetSecretValue pelo ARN
        SM-->>Cfg: SecretString JSON
        Cfg->>Env: setdefault de cada chave exceto DATABASE_URL e AWS_*
    end
    Cfg->>Env: le CREW_* e blocos do provider selecionado
    Cfg->>Cfg: _raise_on_config_errors - ConfigError com lista de nomes
    Main->>Cfg: get_settings - lru_cache
    Cfg->>St: Settings()
    St->>Aws: chamada da fonte
    Aws->>Env: bootstrap de env e .env
    Aws->>SM: GetSecretValue de novo - segunda leitura
    SM-->>Aws: JSON com chaves em minusculas sem bootstrap
    St->>Tdb: chamada da fonte
    Tdb->>Env: le AI_SQUAD_TEST_DB
    St->>Exc: env e .env sem database_url e db_schema
    St-->>Cfg: Settings mesclado - init, secret, test_db, env, dotenv
    Cfg->>Cfg: require_valid_database_url - DatabaseUrlError sem ecoar valor
    Cfg-->>Main: settings
    Main->>Main: log db=host:porta e corpus=origem
```

#### (b) Chamada LLM, do runner ao ledger

```mermaid
sequenceDiagram
    autonumber
    participant Rt as "Rota ou runner v1/v2"
    participant Fac as "provider.py fabricas"
    participant Prov as "LLMProvider concreto"
    participant Api as "Azure / OpenAI / Groq / Ollama / Anthropic"
    participant Em as "_emit_usage"
    participant Tl as "threading.local medindo"
    participant Sink as "UsageSink fila e thread"
    participant App as "api-app POST /internal/llm-usage"

    Rt->>Fac: get_llm_provider ou get_synth_provider ou build_provider spec
    Fac->>Fac: escolhe pelo CREW_LLM_PROVIDER ou spec provider:modelo
    Note over Fac: provider desconhecido gera UnknownProviderError, sem fallback de provider e sem Bedrock
    Fac-->>Rt: provider com provider_name carimbado
    Rt->>Tl: with medindo usage_id - so v2, triagem e studio
    alt structured
        Rt->>Prov: structured system user Model
        loop ate retries = CREW_LLM_MAX_RETRIES
            Prov->>Api: responses.parse gpt-5+ ou create com json_schema strict ou beta.parse
            Note over Prov,Api: o SDK tambem repete ate max_retries por chamada
            Api-->>Prov: resposta e usage
            Prov->>Em: usage, provider, model, response_id
            Prov->>Prov: sleep de 1s se falhou
        end
        Prov->>Api: fallback - complete com schema no prompt e parse manual
    else complete ou complete_tools
        Rt->>Prov: complete ou complete_tools
        Prov->>Api: chat.completions ou messages, stream com include_usage se suportado
        Api-->>Prov: texto, tool_calls e usage
        Prov->>Em: usage por resposta ou por rodada
        Prov-->>Rt: texto sanitizado sem think, cerca e travessao
    end
    Em->>Tl: _acumular_usage
    Em->>Em: _publica_usage - sem usage, sem sink ou sem identidade sai
    Note over Em: sem identidade loga usage_scope_missing e nao publica
    Em->>Sink: enqueue UsageEvent, put_nowait
    Em->>Rt: on_usage com prompt e completion tokens
    Sink->>Sink: descarta se tenant vazio ou circuito aberto
    Sink->>App: POST JSON, so Content-Type, sem header de auth ou tenant
    App-->>Sink: 200/201 ok, 4xx desiste, 5xx ou rede repete 3x com backoff
    Note over Sink: 5 falhas seguidas abrem o circuito por 30s
```

#### (c) Scripts

```mermaid
flowchart TD
    subgraph s1 ["add_ai_crew_schema_ao_secret.py"]
        a1["ARN fixo de dev e profile aws_aira_plataform"] --> a2["GetSecretValue"]
        a2 --> a3{"AI_CREW_DB_SCHEMA existe?"}
        a3 -- sim --> a4["sai 0"]
        a3 -- nao --> a5{"--apply?"}
        a5 -- nao --> a6["dry-run, sai 0"]
        a5 -- sim --> a7["PutSecretValue com a chave nova"]
    end
```

```mermaid
flowchart TD
    subgraph s2 ["ingest_ai_crew.py"]
        b1["Le crew_data, squads e squads-inprogress do disco"] --> b2["absorb e load_ai_crew"]
        b2 --> b3["get_settings: Secrets Manager e DATABASE_URL"]
        b3 --> b4["estado_atual: SELECT no schema ai_crew"]
        b4 --> b5["versioning.plan"]
        b5 --> b6{"--dry-run?"}
        b6 -- sim --> b7["rollback"]
        b6 -- nao --> b8["writer.aplicar: INSERT e UPDATE em ai_crew"]
        b8 --> b9{"validators.check ok?"}
        b9 -- nao --> b10["SystemExit e rollback"]
        b9 -- sim --> b11["commit"]
    end
```

```mermaid
flowchart TD
    subgraph s3 ["ingest_crew_data.py"]
        c1["load_corpus de CREW_SKILL_DIR e SQUADS_DIR"] --> c2{"CorpusError?"}
        c2 -- sim --> c3["sai 2, nada escrito"]
        c2 -- nao --> c4["get_settings e engine psycopg2"]
        c4 --> c5["planejar: SELECT das 13 tabelas crew_*"]
        c5 --> c6{"--dry-run?"}
        c6 -- sim --> c7["imprime relatorio"]
        c6 -- nao --> c8["aplicar: DELETE inverso e INSERT/UPDATE direto"]
        c8 --> c9["auditar: INSERT crew_ingest_runs status ok"]
        c8 -- erro --> c10["nova transacao: INSERT crew_ingest_runs status error, sai 1"]
    end
```

```mermaid
flowchart TD
    subgraph s4 ["sync_catalog_vitrine.py"]
        d1["load_corpus de CREW_SKILL_DIR e SQUADS_DIR"] --> d2{"CorpusError?"}
        d2 -- sim --> d3["sai 2"]
        d2 -- nao --> d4["SELECT squads, experts e squad_members"]
        d4 --> d5["planejar regras 1 a 4"]
        d5 --> d6{"--dry-run?"}
        d6 -- sim --> d7["imprime relatorio"]
        d6 -- nao --> d8["INSERT experts"]
        d8 --> d9["INSERT squads e squad_members dos cards novos"]
        d9 --> d10["DELETE e INSERT squad_members da regra 4"]
        d10 --> d11["UPDATE squads status preview dos orfaos"]
        d5 -- SyncError --> d12["rollback, sai 1"]
    end
```

---

### Achados relevantes

1. **O motor v1 não gera evento de custo.** Não há nenhum `medindo(` em `src/engine/` (grep vazio). Nesse caso `_publica_usage` encontra `identidade is None` e só loga `usage_scope_missing` (`llm/provider.py:462-477`). Resultado: as chamadas LLM das rotas v1 `POST /sessions`, `/sessions/{sid}/approve` e `/sessions/{sid}/chat` (`routes/sessions.py:123, 659`) e o `structured` de `engine/verification.py:160` não chegam ao ledger `llm_usage`. Cada resposta gera uma linha de log ERROR.
2. **O POST de usage sai sem autenticação.** O `httpx.Client` é criado sem headers (`llm/usage.py:347`) e o POST manda só o JSON (`usage.py:457`). `tenant_id` e `user_id` vão no corpo. O endpoint receptor está `@Public()` (`apps/api-app/src/presentation/internal/llm-usage.controller.ts:8-9`).
3. **O destino do usage tem default de localhost, apesar da regra "nada default".** `CREW_API_APP_INTERNAL_URL` é opcional, com default `http://localhost:3001` (`config.py:578-581`). Se a env faltar no Fargate, o sink publica para localhost, falha, abre o breaker e descarta os eventos. O único sinal é a URL no log de boot (`main.py:83`).
4. **O secret é lido duas vezes no boot.** A primeira leitura é `_inject_secret_env` no import (`config.py:269`). A segunda acontece quando `Settings()` chama `AwsSecretSource.__call__` (`adapters/config/aws_secret_source.py:130`), pela primeira chamada de `get_settings()` (`main.py:100`). São dois `GetSecretValue` por processo.
5. **Os retries se multiplicam.** `CREW_LLM_MAX_RETRIES` é usado tanto como `max_retries` do SDK (`provider.py:1379, 1400, 1449, 1468, 1484`) quanto como número de tentativas do laço de `structured` (`provider.py:798-803`), com sleep fixo de 1 s (`provider.py:703, 815`). No pior caso, um `structured` faz N tentativas × (N+1) chamadas HTTP, mais o fallback. Com `CREW_LLM_MAX_RETRIES=0`, que `_required_int` aceita, `range(0)` não executa nada e `structured` lança `RuntimeError` sem tentar nenhuma vez (`provider.py:823`).
6. **`pkg/v2/config.py` ainda tem defaults.** O arquivo mantém defaults como `CREW_LLM_PROVIDER="ollama"`, `CREW_OLLAMA_BASE_URL="http://localhost:11434/v1"` e `CREW_SYNTH_PROVIDER="ollama"` (`v2/config.py:42, 92, 133`), em contraste com a regra "nenhum default" de `config.py:48-53`. O provider em si é construído pelo `config` v1 (`llm/provider.py:22`). Porém o `_modelos_efetivos` gravado na sessão v2 usa `v2.config.active_model` (`v2/routes/sessions.py:75, 119-126`).
7. **`sem_fallback` nunca é preenchido.** O atributo vale `""` na classe (`provider.py:709`) e não há atribuição em `src/`, então o ramo de degradação do runner v2 (`v2/engine/runner.py:940-943`) não dispara.
8. **Docstrings e mensagens desatualizadas sobre `DATABASE_URL` e default.** `ingest_crew_data.py:21-22`, `ingest_ai_crew.py:24-25` e `sync_catalog_vitrine.py:59-61` mandam exportar `DATABASE_URL` ou dizem que o `.env` aponta para ela. Só que `database_url` é filtrada do env e do `.env` (`config.py:697-703`), e o próprio erro diz "Exportar DATABASE_URL no ambiente não tem efeito" (`config.py:733-734`). O caminho local é `AI_SQUAD_TEST_DB`. Além disso, o `sync_catalog_vitrine` promete "confira o host no cabeçalho da saída" (l.60-61), mas `main` não imprime host nenhum (l.468-509). Em `provider.py:6` e `:1464`, "ollama (default)" ainda aparece, embora o default não exista mais.
9. **`ingest_ai_crew.py` resolve os caminhos pelo CWD.** `--skill-dir` usa o env cru ou `"crew_data"`, e `--squads-dir`/`--inprogress-dir` são relativos ao diretório corrente (`ingest_ai_crew.py:65-67`). Já `config.CREW_SKILL_DIR` resolve contra a raiz do app (`config.py:488`), como fazem os outros dois scripts (`ingest_crew_data.py:361-364`, `sync_catalog_vitrine.py:474-477`).
10. **`add_ai_crew_schema_ao_secret.py` grava num secret compartilhado com destino fixo.** O ARN de dev (com ID de conta) e o profile AWS estão fixos (l.22, 26), e o arquivo não tem guarda `if __name__` (o efeito acontece no import). Com `--apply`, faz `PutSecretValue` no secret compartilhado da plataforma (l.41).
11. **`active_model` não é usado onde a docstring diz.** A docstring fala em "/health" (`config.py:471`), mas `routes/health.py` não usa o valor (comentário em l.10-13). Os únicos consumidores são `_effective_models` e as rotas de triagem e studio.


