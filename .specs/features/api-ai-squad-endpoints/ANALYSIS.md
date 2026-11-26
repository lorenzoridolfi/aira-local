# api-ai-squad — Análise Técnica Profunda dos Endpoints

> Análise derivada **exclusivamente do código-fonte** de `apps/api-ai-squad`. Documento
> companheiro de [`ENDPOINTS.md`](./ENDPOINTS.md) (a listagem). Cada seção cobre um
> endpoint com: **propósito**, **contrato de requisição/resposta**, **diagrama de
> sequência (participantes SOMENTE internos à API)**, **invariantes e decisões de
> projeto** e **matriz de erros/status**.
>
> **Convenção dos diagramas:** as raias são componentes internos ao processo da API
> (handler, dependências, serviços de aplicação, portas/adapters). Saídas externas
> (LLM na rede, Postgres/RDS) aparecem apenas como `Note` na borda do adapter — nunca
> como participante próprio. Web, gateway, Azure e RDS estão **fora** da fronteira e
> não são raias.

---


## Índice

**Health / diagnóstico**

- [#1 GET /health](#1-get-health--liveness-healthpy)
- [#2 GET /health/ready](#2-get-healthready--readiness-healthpy)
- [#3 GET /squad/health](#3-get-squadhealth--health-informativo-do-motor-healthpy)

**Ciclo de vida da sessão (SSE)**

- [#4 POST /squad/sessions/analyze](#4-post-squadsessionsanalyze--triagem-analyzepy)
- [#5 POST /squad/sessions/{session_id}/select-squad](#5-post-squadsessionssession_idselect-squad--select_squad-squadpy)
- [#6 POST /squad/sessions/{session_id}/plan](#6-post-squadsessionssession_idplan--plan-workpy)
- [#7 POST /squad/sessions/{session_id}/resume](#7-post-squadsessionssession_idresume--retoma-sessão-pausada-num-hitl-workpy)

**Leitura de sessão / entregável (JSON)**

- [#8 GET /squad/sessions/{session_id}/deliverable](#8-get-squadsessionssession_iddeliverable--deliverable-deliverablepy)
- [#9 GET /squad/sessions](#9-get-squadsessions--list_sessions-sessionspy)

**Catálogo — leitura (JSON)**

- [#10 GET /squad/teams](#10-get-squadteams--list_teams-teamspy)
- [#11 GET /squad/teams/{slug}](#11-get-squadteamsslug--detalhe-do-time-teamspy)
- [#12 GET /squad/experts](#12-get-squadexperts--list_experts-catalogpy)
- [#13 GET /squad/recipes](#13-get-squadrecipes--list_recipes-catalogpy)

**Catálogo — escrita / CRUD (JSON)**

- [#14 POST /squad/teams](#14-post-squadteams--create_team-catalogpy)
- [#15 PUT /squad/teams/{slug}](#15-put-squadteamsslug--update_team-catalogpy)
- [#16 DELETE /squad/teams/{slug}](#16-delete-squadteamsslug--delete_team-catalogpy)
- [#17 POST /squad/experts](#17-post-squadexperts--create_expert-catalogpy)
- [#18 PUT /squad/experts/{slug}](#18-put-squadexpertsslug--update_expert-catalogpy)
- [#19 DELETE /squad/experts/{slug}](#19-delete-squadexpertsslug--delete_expert-catalogpy)

---

## #1 `GET /health` — Liveness (health.py)

### Propósito
Prova de vida (liveness) do processo: responde que o worker FastAPI está de pé e atendendo. É o handler mais barato da API — não depende de `AppState`, não força o boot (`lifespan`), não toca LLM nem banco, não valida identidade. Retorna um dict literal fixo. Montado na raiz (sem prefixo `/squad`) via `app.include_router(health.router)`, para consumo direto pelo ALB/gateway.

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum
- Headers de identidade: não exige identidade (não usa `require_owner`)
- Body: nenhum

**Saída**
- Status / media type: `200 application/json`
- Corpo/frames: `{"status": "ok"}` (`dict[str, str]`, sempre estático)

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router (health.router)
    participant H as health()
    R->>H: GET /health
    H-->>R: {"status": "ok"} (200)
```

### Invariantes e decisões de projeto
- Liveness ≠ readiness: este endpoint só afirma que o processo responde; quem verifica se o boot montou o `AppState` (Settings/Registry) é o `GET /health/ready`, que devolve 503 se `app.state.deps` não existir.
- Não força boot: o handler é declarado sem `Depends(get_app_state)`, então nunca dispara a inicialização preguiçosa nem falha se o corpus/LLM estiverem indisponíveis.
- Montado na raiz, fora do prefixo `/squad`, para o health-check do ALB/gateway bater direto (aditivo ao roteamento por prefixo).
- Resposta constante e sem efeitos colaterais: mesmo corpo em qualquer estado do serviço, sem I/O de rede ou banco.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Processo de pé; retorna `{"status":"ok"}` | handler `health()` |


## #2 `GET /health/ready` — Readiness (health.py)

### Propósito
Readiness probe montado na raiz (para ALB/gateway). Verifica se o boot assíncrono (`lifespan`) concluiu e populou `app.state.deps` com o `AppState` (Settings/Registry/pools). Responde 200 quando o boot ocorreu, 503 caso contrário. Não usa `Depends(get_app_state)`, não constrói nada e não toca LLM nem banco — apenas inspeciona um atributo já setado.

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum
- Headers de identidade: não exige identidade (não chama `require_owner`; é probe de infraestrutura)
- Body: nenhum

**Saída**
- Status / media type: `200 application/json` (pronto) ou `503 application/json` (não pronto) — via `JSONResponse`
- Corpo/frames:
  - 200: `{"status": "ready"}`
  - 503: `{"status": "not ready"}`

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router raiz (health_ready)
    participant S as app.state (AppState)
    Note over R,S: AppState é montado UMA vez pelo lifespan no boot<br/>ausente se o boot falhou (ex.: corpus/Settings indisponíveis)
    R->>S: getattr(app.state, "deps", None)
    alt deps existe (boot concluído)
        S-->>R: AppState
        R-->>R: JSONResponse 200 {"status":"ready"}
    else deps é None (boot não concluído)
        S-->>R: None
        R-->>R: JSONResponse 503 {"status":"not ready"}
    end
```

### Invariantes e decisões de projeto
- Readiness ≠ liveness: `/health` (liveness) responde `{"status":"ok"}` sem olhar `AppState` (não força boot); `/health/ready` só fica verde depois que o `lifespan` montou o `AppState`.
- Sinal de prontidão é a mera existência de `app.state.deps`: o `lifespan` faz `app.state.deps = AppState(...)` como último passo do boot bem-sucedido; enquanto isso não acontece, o atributo não existe e o `getattr(..., None)` devolve `None`.
- Boot fail-fast: o `lifespan` constrói `Settings`/`Registry` de forma fail-fast — sem corpus (`CREW_CONTENT`) / config (`CREW_CONFIG`) o boot lança antes de setar `deps`, logo o readiness reflete 503 (o motor "não tem o que servir").
- Leitura defensiva, sem `Depends`: usa `getattr(request.app.state, "deps", None)` em vez de `get_app_state` justamente para poder responder 503 em vez de estourar erro quando `deps` ainda não existe.
- Não gasta recursos: nenhuma chamada a LLM, banco ou catálogo — é seguro para polling frequente do ALB/gateway.
- Distinto do `/squad/health` informativo, que exige `AppState` via `Depends`, expõe provider e lista de times do catálogo vivo e serve a diagnóstico, não a readiness de infraestrutura.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | `app.state.deps` presente (boot do `lifespan` concluído) | `health_ready` |
| 503 | `app.state.deps` ausente/`None` (boot não ocorreu ou falhou — corpus/Settings indisponíveis) | `health_ready` |

---


## #3 `GET /squad/health` — Health informativo do motor (health.py)

### Propósito
Prova que o boot do motor funcionou sem gastar token de LLM: força a materialização do `AppState` (via `get_app_state`), lê o `provider` do modelo `default` já resolvido e devolve a lista de times que o motor consegue **executar agora**. A lista vem do `catalog_view()` — o catálogo VIVO (T22), reconsultado por request — e não do retrato de boot, justamente para não diagnosticar com um catálogo de horas atrás um time recém-criado pela tela. Não toca LLM; toca o banco apenas de forma indireta (o `SELECT version` do holder, e um rebuild só se a versão mudou).

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum
- Headers de identidade: não exige identidade — o handler não depende de `require_owner`; é leitura informativa sem escopo por tenant/sub
- Body: nenhum

**Saída**
- Status / media type: `200 application/json`
- Corpo (`dict[str, Any]`):
  - `status`: `str` — constante `"ok"` (prova de boot; não reflete saúde de dependências externas)
  - `provider`: `str` — `state.settings.models.default.provider` (ex.: `"azure_openai"` ou `"openai"`)
  - `config_path`: `str` — `str(state.settings.config_path)` (o caminho do YAML setado fora do YAML, default `config.yaml`)
  - `teams`: `list[str]` — `sorted(view.registry.teams)`, ou seja os slugs dos times executáveis do catálogo vivo, em ordem alfabética

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as info_router (health_info)
    participant S as AppState
    participant H as RegistryHolder
    R->>S: Depends(get_app_state) → app.state.deps
    R->>S: settings.models.default.provider
    R->>S: await catalog_view()
    alt catalog (holder) presente
        S->>H: get()
        Note over H: SELECT catalog_version (borda do DbCatalogSource → Postgres)
        alt versão mudou vs. cache
            Note over H: rebuild: load_snapshot + build_registry (corpus + banco)
        else versão igual
            H-->>S: CatalogView em cache (sem I/O de conteúdo)
        end
        H-->>S: CatalogView
    else sem holder (AppState fake / sem banco)
        S-->>S: CatalogView(version=-1) dos campos estáticos do boot
    end
    S-->>R: CatalogView
    R-->>R: {status, provider, config_path, teams=sorted(registry.teams)}
```

### Invariantes e decisões de projeto
- **Prova de boot sem custo de LLM**: só materializa `AppState` e lê config/catálogo; nunca chama `LLMPort`. É o health "informativo" (FR-HTTP-2), distinto do liveness (`GET /health`) e do readiness (`GET /health/ready`) que ficam na raiz para ALB/gateway.
- **Catálogo vivo, não retrato de boot**: usa `state.catalog_view()`, não `state.registry`. Com holder, isso é um `SELECT` do contador `catalog_version` e rebuild só quando ele mudou — um time criado por outra task do Fargate aparece aqui na request seguinte (SQCP-07).
- **Degradação sem holder**: se `state.catalog` é `None` (testes de rota com `AppState` fake, sem Postgres), `catalog_view()` cai nos campos estáticos e devolve `CatalogView(version=-1)` com o registry do boot — o endpoint responde 200 mesmo assim, sem exigir banco.
- **`teams` ordenado**: `sorted(...)` dá saída determinística, útil para diff/diagnóstico; itera as chaves de `registry.teams` (só os times com binding válido que o motor consegue executar), não o snapshot cru.
- **`provider` do papel `default`**: lê `models.default` (não um papel específico); reflete o provider resolvido no boot a partir da env (`azure_openai`/`openai`).
- **Força boot ao contrário do liveness**: `get_app_state` acessa `request.app.state.deps` diretamente; se o boot não montou o `AppState`, isso estoura (sem o 503 gracioso do `/health/ready`) — este endpoint pressupõe um serviço já pronto.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Boot ok; provider e catálogo vivo resolvidos | `health_info` |
| 500 | `app.state.deps` ausente (boot não concluído) → `AttributeError` em `get_app_state` | `get_app_state` (FastAPI converte exceção não tratada) |
| 500 | Falha ao reconsultar catálogo (erro no `SELECT version`/rebuild do holder) | `catalog_view()` → `RegistryHolder.get` (borda do `DbCatalogSource`) |

---


## #4 `POST /squad/sessions/analyze` — Triagem (analyze.py)

### Propósito
Recebe o desafio do usuário, cunha o `session_id` (`dispatch_thread_id` = `dispatch-<slug>-<timestamp>`) e roda a triagem `run_triage` (montagem de prompt no domínio + **1 única chamada de LLM** `invoke_triage` + guardrail puro `resolve_choice`). O `session_id` nasce aqui e é simultaneamente a chave do checkpoint do grafo e o nome da pasta em disco. Responde em SSE: os passos `stage` do roteiro "Análise" são pura narração de UI (DR-HTTP-1) envolvendo aquela chamada; o `result` carrega o `Roteiro` final + `analysis` (a decisão: `selected` ou `options`).

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum.
- Headers de identidade (`require_owner`, exigidos — senão 401): `x-tenant-id` (normalizado para UUID canônico) e `x-user-sub` (o `sub` do Keycloak). Ambos são injetados/saneados pelo gateway.
- Body (`AnalyzeBody`): `challenge: str`.

**Saída**
- Status / media type: `200` `text/event-stream` (`MEDIA_SSE`). Mesmo o erro do motor sai como `200`, não como status HTTP de falha.
- Frames SSE emitidos, em ordem:
  1. `event: meta` → `{"session_id": "<id>"}`
  2. `event: stage` → etapa `1` `active` ("Análise do desafio…")
  3. `event: stage` → etapa `1.a` `active` ("Interpretando o desafio")
  4. *(trabalho real: `catalog_view()` + `run_triage`/LLM acontecem aqui, entre o `active` e o `done` do `1.a`)*
  5. `event: stage` → `1.a` `done`
  6. `event: stage` → `1.b` `active` ("Identificando disciplinas e contexto envolvidos")
  7. `event: stage` → `1.b` `done`
  8. `event: stage` → `1.c` `active` ("Mapeando o desafio para o catálogo de especialidades")
  9. `event: stage` → `1.c` `done`
  10. `event: stage` → `1` `done`
  11. `event: result` → `Roteiro` final + `analysis`
  - Caminho de falha (em vez do `result`): `event: error` → `{"message": "<str(exc)>"}`.
- Payload de `result` (`RoteiroEmitter.result`): o snapshot do roteiro `{session_id, steps: [{id, description, status, title?, content?}, …]}` acrescido de `analysis`, produzido por `project_outcome(outcome, view.team_names())`:
  - Decisão automática (`AutoChosen`, 1 candidato): `analysis = {"selected": {"team": "<slug>", "name": "<nome de exibição>"}}`.
  - Ambíguo/sem match (`TeamChoiceRequest`, 2+ ou 0 candidatos): `analysis = {"prompt": "<texto>", "options": [{"team": "<slug>", "name": "<nome>", "reason": "<razão>"}, …]}`. `name` cai no próprio slug quando o time não está no Registry.

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant H as analyze() (Router/handler)
    participant Auth as require_owner
    participant St as AppState (get_app_state)
    participant Trk as SessionTracker
    participant Em as RoteiroEmitter
    participant CV as CatalogView (state.catalog_view)
    participant RT as run_triage (application)
    participant LLM as LLMPort (adapter)

    H->>Auth: resolve dono da request
    Auth-->>H: SessionOwner(tenant_id, user_sub) — ou 401
    H->>St: get_app_state (Depends)
    St-->>H: AppState
    H->>H: dispatch_thread_id(challenge, now) → session_id
    Note over H,Em: session_id cunhado aqui = chave de checkpoint e nome da pasta
    H->>Em: RoteiroEmitter("analyze", session_id)
    H->>Trk: session_tracker(state, owner)

    Note over H: início do StreamingResponse gen()
    H->>Trk: create(session_id, challenge, status="running")
    Note right of Trk: INSERT em ai_squad.sessions (SessionRepository)<br/>falha vira log, nunca derruba o stream
    H-->>H: yield event: meta {session_id}
    H-->>H: yield stage 1 active
    H-->>H: yield stage 1.a active

    H->>CV: catalog_view()
    Note right of CV: com holder, SELECT catalog_version + rebuild se mudou
    CV-->>H: view (team_catalog, team_names)
    H->>RT: run_triage(llm, content, intake, root, catalog=view.team_catalog.values())
    RT->>RT: build_triage_prompt(intake, catalog)
    RT->>LLM: invoke_triage(role="dispatcher", prompt)
    Note right of LLM: única chamada de LLM na rede (Azure)
    LLM-->>RT: TriageMatches
    RT->>RT: resolve_choice(matches, catalog)
    RT-->>H: ChoiceOutcome (AutoChosen | TeamChoiceRequest)

    H-->>H: yield stage 1.a done
    H-->>H: yield stage 1.b active / done
    H-->>H: yield stage 1.c active / done
    H-->>H: yield stage 1 done
    H->>Em: result(analysis=project_outcome(outcome, view.team_names()))
    H-->>H: yield event: result {roteiro + analysis}

    alt exceção durante a triagem
        H-->>H: yield event: error {message}
        H->>Trk: set_status(session_id, "error")
        Note right of Trk: UPDATE status — única marca durável da falha
    end
```

### Invariantes e decisões de projeto
- **A sessão nasce na rota (SQSP-03).** `session_id = dispatch_thread_id(challenge, datetime.now())` é cunhado no handler, antes de qualquer trabalho, e é a mesma chave usada pelo checkpoint do grafo e pela pasta em disco. Ele existe em `t0`, deliberadamente independente do nome da pasta de sessão (que depende do time, só conhecido após a triagem).
- **Status `running` desde o primeiro passo.** `tracker.create(..., status="running")` roda antes dos frames; se a triagem morrer, o `except` chama `set_status(session_id, "error")` — a sessão nunca fica presa sem status coerente.
- **Erro do motor é evento no stream, não HTTP 500.** O `except Exception` (BLE001 intencional) emite `event: error` dentro de um stream que já respondeu `200`. Como o corpo já saiu com `200`, o `set_status("error")` é a única marca durável de que a triagem falhou.
- **Escrita de metadado nunca derruba o stream.** `SessionTracker._guard` engole exceções do repositório (banco fora, deadlock) e vira `log.warning`; o produto da rota é a execução, não a observabilidade.
- **Toda sessão tem dono; sem identidade, 401.** `require_owner` exige `x-tenant-id` + `x-user-sub`; tenant ilegível é 401 (não 422), porque o header é derivado do JWT pelo gateway, não entrada do cliente. Não existe usuário anônimo (SQSP-09). O tracker é no-op apenas quando o repositório está ausente (boot sem banco), nunca por falta de identidade.
- **Um retrato do catálogo por request; catálogo vivo tem precedência (T23/SQCP-05).** `state.catalog_view()` fornece a lista de times sobre a qual o prompt é montado E os nomes de exibição da projeção — a MESMA `CatalogView`. Como `run_triage` recebe `catalog=` já materializado, `content.load_team_catalog` NÃO é chamado nesta rota (a `ContentSource` é passada mas não acionada); isso impede a triagem e os nós `handoff_<team>` do dispatcher de divergirem.
- **Guardrail `resolve_choice` (domínio puro).** 1 candidato → `AutoChosen` (roteia direto); 2+ candidatos → `TeamChoiceRequest` (nunca resolve sozinho, sempre pausa para o usuário); 0 candidatos → `TeamChoiceRequest` com o catálogo INTEIRO — nunca inventa time novo.
- **Passos `stage` são cosméticos (DR-HTTP-1).** O motor não conhece os passos `1`/`1.a`/`1.b`/`1.c`; o `RoteiroEmitter` os emite `active`→`done` envolvendo o trabalho real, que ocorre inteiramente entre o `active` e o `done` de `1.a`.
- **A decisão viaja junto ao roteiro, não no lugar dele (DR-HTTP-4).** `result` = snapshot do `Roteiro` + `analysis` como campo extra. `project_outcome` inclui `name` (nome de exibição) ao lado do slug nos dois ramos, com fallback ao slug quando catálogo e Registry divergem.
- **Rota síncrona com gerador assíncrono.** O handler é `def` (não `async`); o `StreamingResponse` recebe o async-gen `gen()`. Esta rota dirige os frames manualmente e NÃO usa `sse_drive`/`sse_resume` (o loop `_drive_loop` de `sse.py` serve as rotas que consomem `RunEvent` do motor de sessão).

### Como o cliente lê a decisão (`stage`/`done` ≠ portador do `analysis`)
Ponto que confunde na leitura do stream: **o `status: "done"` NÃO carrega a decisão.** Ele é o campo de estado dos eventos `stage` (`StageStatus: "active" → "done"`), que são pura narração de UI (ver invariante DR-HTTP-1 acima) — o `1.a done`, `1.b done` etc. só fecham a timeline cosmética. O `analysis` chega num evento **`result` separado**, emitido no fim, depois de todos os `stage` terem passado a `done`. São dois frames com propósitos distintos, e o front os lê por handlers distintos (`ai-squad-engine.ts:383-392`):
- `event: stage` → `onStage` (atualiza a timeline de etapas).
- `event: result` → `onResult`, que expõe `{ sessionId, steps, analysis }`. É **aqui**, e só aqui, que a decisão da triagem aparece.

**O "id do team sugerido" existe em UM dos dois ramos do `analysis`** (o mesmo union do contrato acima, `AnalyzeAnalysis` em `ai-squad-engine.ts:73`):
- `{ selected: { team, name } }` (`AutoChosen`) → **tem** o id sugerido: `analysis.selected.team` é o **slug do time no Registry do motor** (ex.: `innovation-crew-v3`). O front já o pré-seleciona sem esperar o usuário (`AiSquadTriageView.tsx:125` → `setChosenTeam(r.analysis.selected.team)`).
- `{ prompt, options: [...] }` (`TeamChoiceRequest`) → **NÃO há** um único id sugerido; o guardrail se recusou a auto-escolher (0 ou 2+ candidatos) e devolve uma **lista de opções** (`options[].team`) para o usuário decidir (`AiSquadTriageView.tsx:127-131`).

**O `team` do `analysis` é o slug real do motor, não o id de mock do hub.** `project_outcome` devolve `outcome.team` (slug vindo da `CatalogView`/Registry), então este fluxo já opera em slugs do catálogo real e **não passa** pelo mapeamento `engineSquadFor` (`squad-innovation-v3` → `innovation-crew-v3`) do front — esse mapa só atua no caminho do card de sugestão proativa (mock) do `CanvasView`, não na triagem.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 401 `Não autenticado` | `x-tenant-id` ou `x-user-sub` ausente/vazio | `require_owner` (`auth.py`) |
| 401 `Identidade inválida` | `x-tenant-id` presente mas não é UUID válido | `_canonical_tenant` (`auth.py`) |
| 422 | Body sem `challenge` (validação Pydantic de `AnalyzeBody`) | FastAPI / `schemas.py` |
| 200 `text/event-stream` (sucesso) | Fluxo completo até `event: result` | handler `gen()` |
| 200 + `event: error` no stream | Qualquer exceção durante `catalog_view()`/`run_triage`/LLM após o `200` já emitido; simultaneamente `set_status(session_id, "error")` | `except` do handler (`analyze.py`) |

---


## #5 `POST /squad/sessions/{session_id}/select-squad` — select_squad (squad.py)

### Propósito
Confirma o squad de uma sessão: o front-end já resolveu a ambiguidade da EP-1 (quando o guardrail recusou auto-escolha) e envia aqui um `team` único. O handler valida o slug contra o catálogo VIVO, grava `team_slug` na linha da sessão (best-effort) e narra um roteiro cosmético de seleção via SSE, carregando o nome real do squad no passo `1.c`. Toca o banco duas vezes (resolução de versão do catálogo e `set_team`); **não** invoca LLM — nenhuma auto-escolha acontece aqui.

### Contrato de requisição/resposta
**Entrada**
- Path params: `session_id: str`
- Headers de identidade: `require_owner` exige `x-tenant-id` (uuid canônico) e `x-user-sub`; ausência/uuid ilegível → 401
- Body: `SelectBody` — `team: str` (slug do time confirmado)

**Saída**
- Status / media type: `200 text/event-stream` (`StreamingResponse`, `MEDIA_SSE`)
- Frames, na ordem real emitida por `gen()`:
  1. `event: meta` — `{"session_id"}`
  2. `event: stage` — `1` active (`Seleção do squad`)
  3. `event: stage` — `1.a` active (`Avaliando os squads do catálogo…`)
  4. `event: stage` — `1.a` done
  5. `event: stage` — `1.b` active (`Cruzando especialidades com o desafio…`)
  6. `event: stage` — `1.b` done
  7. `event: stage` — `1.c` active com label sobrescrito `Squad selecionado: <nome real>`
  8. `event: stage` — `1.c` done
  9. `event: stage` — `1.d` active (`Retornando o squad sugerido`)
  10. `event: stage` — `1.d` done
  11. `event: stage` — `1` done
  12. `event: result` — snapshot do `Roteiro` (`session_id` + `steps[]` com `id`/`description`/`status`) + `selected: {team, name}`

  Cada `stage` carrega o `Etapa.model_dump()` (`id`, `description`, `status`, `title=null`, `content=null`).

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router select_squad
    participant Auth as require_owner
    participant Access as ensure_session_owner
    participant State as AppState
    participant View as CatalogView
    participant Emit as RoteiroEmitter
    participant Trk as SessionTracker
    R->>Auth: resolve dono (headers)
    Auth-->>R: SessionOwner ou 401
    R->>Access: ensure_session_owner(must_exist=False)
    Access->>State: sessions.get(session_id)
    Note over State: leitura no SessionRepository (banco)
    alt sem repo (boot sem DATABASE_URL)
        Access-->>R: no-op (dispensa checagem)
    else linha existe e é de OUTRO dono
        Access-->>R: HTTPException 404
    else não existe ou é do dono
        Access-->>R: ok
    end
    R->>State: await catalog_view()
    Note over State,View: resolução de versão consulta o banco (catálogo VIVO)
    R->>View: registry.teams.get(body.team)
    alt time desconhecido
        View-->>R: None -> HTTPException 404 (SQCP-08)
    else manifesto encontrado
        View-->>R: manifest (name)
    end
    R->>Emit: RoteiroEmitter("select", session_id)
    R->>Trk: session_tracker(state, owner)
    Note over R: StreamingResponse inicia gen()
    R->>Trk: set_team(session_id, body.team)
    Note over Trk: set_team no repositório (best-effort, falha vira log)
    R->>Emit: meta / stage 1,1.a,1.b,1.c(nome),1.d / result
    Emit-->>R: frames SSE (yield)
```

### Invariantes e decisões de projeto
- **Autorização ANTES do stream (SQSP-09).** `ensure_session_owner` roda antes do primeiro `yield`; depois disso a resposta já é 200 e um erro de autorização viraria `event: error` no meio do SSE — status errado. Confirmar squad de sessão alheia gravaria `team_slug` na linha do outro.
- **`must_exist=False` para select-squad.** A linha da sessão pode ainda não existir (o `plan` consegue nascer sozinho quando o front pula a triagem), e nesse caso `set_team` é no-op — "não existe" é um começo legítimo, não recusa. O que sempre se recusa é seguir sobre uma linha que existe e é de OUTRO dono.
- **404, nunca 403, com corpo único.** Tanto "não existe" quanto "não é seu" retornam o mesmo `_NOT_FOUND` — um 403 ou mensagens distintas devolveriam pelo corpo a existência que o status esconde.
- **Sem repositório (boot sem `DATABASE_URL`), a checagem de dono é dispensada** — sem banco não há linha de sessão, logo não há dono de quem vazar. Difere do `deliverable`, que responde 503 porque LER sem banco devolveria dado de dono desconhecido.
- **Catálogo VIVO, não retrato de boot (T22/SQCP-08).** `await state.catalog_view()` resolve a versão consultando o banco; um time criado pela tela em outra task do Fargate tem de ser selecionável na request seguinte. Ler `state.registry` (retrato de boot) causava 404 aqui embora o time aparecesse na biblioteca (colisão C3). O `await` é o que obriga o handler a ser `async`.
- **Nunca se grava um slug inexistente.** `set_team` só é chamado depois de validar `body.team` contra `view.registry.teams`; o `team_slug` "nasce nulo" (design §3) e só é conhecido aqui.
- **Escrita nunca derruba stream (SQSP-03).** `SessionTracker._guard` engole exceção de `set_team` (banco fora, deadlock) e a transforma em `warning` — observabilidade não pode ser mais frágil do que o que observa.
- **`1.c` carrega o nome real do squad.** `RoteiroEmitter.active("1.c", label=f"Squad selecionado: {name}")` sobrescreve o `description` verbatim; `name` vem de `manifest.name`. O mesmo `name` acompanha o slug no `result.selected` para o front não derivar rótulo do slug.
- **Roteiro é cosmético (DR-HTTP-1).** Os passos são narração de UI; o motor não os conhece. A ordem é FIXA e o `result` é o snapshot final do mesmo `Roteiro` que os `stage` mutam ao vivo.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Fluxo normal (stream SSE) | `StreamingResponse`/`gen()` |
| 401 | `x-tenant-id`/`x-user-sub` ausente ou tenant não-uuid | `require_owner` / `_canonical_tenant` (auth.py) |
| 404 | Sessão existe mas é de outro dono (tenant/sub divergem) | `ensure_session_owner` (session_access.py) |
| 404 | `body.team` não está no catálogo vivo (`time desconhecido: <team>`) | `select_squad` via `view.registry.teams.get` (SQCP-08) |
| 422 | `SelectBody` sem `team` / corpo malformado | Validação Pydantic (FastAPI) |
| — | Falha de `set_team` no banco (não vira status HTTP) | `SessionTracker._guard` → `warning`, stream segue |

---

## #6 `POST /squad/sessions/{session_id}/plan` — plan (work.py)

### Propósito
É o endpoint mais complexo da API: além de preparar, **conduz a execução real do squad**. Emite o roteiro cosmético "Preparação" (5 stages fixos que só narram a UI) e, na sequência, dirige a sessão LangGraph de verdade via `sse_drive`, streamando os `RunEvent` do motor (progresso de nós, gates HITL, conclusão). Toca banco (grava metadado de sessão + artefatos de fase em `ai_squad.session_artifacts`) e toca LLM indiretamente, pelo motor iniciado em `start_team_session`. O `session_id` do path é o `thread_id`/pasta da sessão e a chave do checkpoint.

### Contrato de requisição/resposta
**Entrada**
- Path params: `session_id: str` (= `thread_id`/pasta da sessão e chave do checkpoint).
- Headers de identidade: `require_owner` exige `x-tenant-id` (normalizado a UUID canônico) **e** `x-user-sub`; ausentes ou tenant ilegível → 401.
- Body: `PlanBody` — `team: str` (slug do time confirmado), `challenge: str` (o desafio; o servidor é stateless e o front recarrega a decisão pré-squad).

**Saída**
- Status / media type: `200 text/event-stream` (`MEDIA_SSE`). Erros de pré-condição (auth, dono, time desconhecido, checkpointer ausente) acontecem **antes** do primeiro `yield` e saem como HTTP 401/404/503 — nunca como frame.
- Corpo/frames, na ordem real:
  1. `event: meta` — `{"session_id": "..."}`
  2. `event: stage` — passo `1` (`Preparação do squad`) `active`
  3. `event: stage` — `1.a` `active`, depois `1.a` `done` (`Registrando o briefing…`)
  4. `event: stage` — `1.b` `active` → `done` (`Distribuindo o briefing…`)
  5. `event: stage` — `1.c` `active` → `done` (`Organizando a fila de entregáveis…`)
  6. `event: stage` — `1.d` `active` → `done` (`Abrindo o canvas…`)
  7. `event: stage` — passo `1` `done`
  8. **eventos do motor** (`sse_drive`): zero ou mais `event: update` `{"node": "..."}` — só quando `NodeUpdate.delta` é não-vazio (`delta` vazio é ruído e não emite);
  9. exatamente **um** frame terminal, o primeiro `InterruptRequest`/`SessionComplete` que aparecer:
     - `event: interrupt` — payload do gate HITL (options/choices/allow_rework, já JSON-safe); **fecha o stream** (o driver dá `aclose()` no gerador — o checkpoint guarda o estado, o `resume` recompila);
     - ou `event: complete` — `{"status": "complete", "total_cost": ...}`.
  10. `event: error` — `{"message": "..."}` em qualquer falha; falha do motor é convertida em frame por `_drive_loop`/`sse_drive` (o HTTP já respondeu 200), falha ao montar/compilar antes do driver cai no `except` de `frames()`, e falha fora de `frames()` cai no `except` de `_stream_tracked`.

Observação: `plan` **não** emite `event: result` (o `RoteiroEmitter.result()` não é chamado aqui; o snapshot final do roteiro só sai nos endpoints de triagem).

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant H as plan (Router)
    participant RO as require_owner
    participant SA as ensure_session_owner
    participant CV as CatalogView / Registry
    participant CK as CheckpointStore (_checkpoints)
    participant TR as SessionTracker
    participant EM as RoteiroEmitter
    participant DR as sse_drive / _drive_loop
    participant ST as _stream_tracked

    H->>RO: resolve SessionOwner (x-tenant-id + x-user-sub)
    RO-->>H: SessionOwner | 401
    H->>SA: ensure_session_owner(must_exist=False)
    Note over SA: sessão de OUTRO dono → 404 (nunca 403) · ausente é ok
    SA-->>H: ok | 404
    H->>CV: state.catalog_view() → registry
    Note over CV: team, receita e Registry da MESMA visão
    alt time desconhecido
        H-->>H: 404 "time desconhecido"
    end
    H->>CK: _checkpoints(state)
    Note over CK: state.checkpoints None → 503 (boot incompleto)
    CK-->>H: CheckpointStore compartilhado
    H->>ST: StreamingResponse(_stream_tracked(frames()))
    ST->>TR: create(running) / set_team / set_status(running)
    Note right of TR: escrita nunca derruba stream (falha vira log)
    ST->>EM: meta + stages 1 → 1.a..1.d (cosmético)
    EM-->>ST: frames meta/stage
    ST->>DR: start_team_session(...) → sse_drive(events)
    Note over DR: motor LangGraph<br/>Note: LLM na rede + artefatos no banco (fora da API)
    loop cada RunEvent
        DR-->>ST: event: update (NodeUpdate com delta)
    end
    alt gate HITL
        DR-->>ST: event: interrupt (aclose no gerador)
    else fim
        DR-->>ST: event: complete
    else falha do motor
        DR-->>ST: event: error
    end
    ST->>TR: set_status(status_from_event do frame terminal)
    Note over ST: default pessimista = error<br/>interrupt→awaiting_input, complete→done
```

### Invariantes e decisões de projeto
- **Autorização antes do stream** (`ensure_session_owner`, SQSP-09): recusa é 404 (nunca 403) com corpo único para "não existe" e "não é seu", pois após o 1º `yield` a resposta já é 200 e o grafo já teria sido compilado. `must_exist=False` porque `plan` pode ser a **primeira** escrita (o front pode pular a triagem). Sem repositório (boot sem banco) a checagem é dispensada — sem banco não há linha de quem vazar.
- **`require_owner` só autentica**; quem decide propriedade é `ensure_session_owner`. Sem os headers → 401; tenant não-UUID → 401 (é derivado do JWT pelo gateway, não é entrada do cliente).
- **Checkpointer COMPARTILHADO** (`_checkpoints`): usa o `AppState.checkpoints` montado no `lifespan`; ausente vira **503** ("boot incompleto"), nunca criação silenciosa — construí-lo por request seria um pool Postgres por request, exatamente o que SQSP-05 elimina.
- **Uma única `CatalogView`** (T22/SQCP-08): time (`manifest`), receita (`recipe`) e `Registry` saem da MESMA visão viva, para o manifesto e o registry passados ao motor não divergirem no meio da execução; um time criado pela tela roda sem restart. As receitas/primitivas/knowledge continuam vindo do CORPUS em disco.
- **Time desconhecido → 404** (`registry.teams.get(body.team) is None`), antes de compilar o grafo.
- **`create` idempotente por id** no tracker: normalmente a linha já veio do `analyze`, mas `plan` carrega `challenge`+`team` e cria sozinho; sem isso uma execução real poderia não ter linha. Status vai a `running` no começo.
- **Escrita de metadado nunca derruba o stream** (`session_tracking`): `set_status`/`set_team`/`create` que falham viram log, não `event: error` — observabilidade não pode ser mais frágil que o que observa.
- **Roteiro "Preparação" é cosmético** (DR-HTTP-1): os 5 stages (`1`, `1.a`..`1.d`) são narração de UI com labels verbatim; o motor não os conhece — o adapter os emite envolvendo o trabalho real. O progresso REAL vem em paralelo como `event: update` (nome do nó do grafo).
- **HITL fecha o stream**: no 1º `InterruptRequest`, `_drive_loop` emite `event: interrupt` e dá `aclose()` no gerador — o checkpoint tem o estado (AD-6), o front responde em `/resume` que recompila do checkpoint.
- **Falha do motor vira evento, não 500**: `sse_drive`/`_drive_loop` engolem a exceção e emitem `event: error` (o HTTP já respondeu 200). O `except` de `frames()` cobre falha ANTES/FORA do driver (montar sessão, compilar grafo).
- **Status terminal por leitura do frame** (`_stream_tracked` + `status_from_event`): parte do default **pessimista `error`** e só muda ao passar um frame terminal — `interrupt→awaiting_input`, `complete→done`, `error→error`. Um fio que acaba sem evento terminal é falha silenciosa ("fim de stream ≠ sucesso"); o pior desfecho seria a sessão presa em `running` para sempre. `update`/`stage` (cosméticos) não movem o ciclo.
- **Sem `finally` deliberado**: em desconexão do cliente o generator fecha com `GeneratorExit`; um `await` em `finally` viraria `RuntimeError` no shutdown — trocaria status desatualizado por erro de runtime.
- **`artifacts` opcional**: `getattr(state, "artifacts", None)`; `None` (boot sem banco / `AppState` fake) faz os `.md` de fase caírem no repositório de disco em vez de `ai_squad.session_artifacts` (SQSP-04).

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| `200 text/event-stream` | Stream aceito; frames meta/stage/update/interrupt/complete/error | `plan` → `StreamingResponse(_stream_tracked(...))` |
| `401` | Sem `x-tenant-id`/`x-user-sub`, ou tenant não-UUID | `require_owner` / `_canonical_tenant` |
| `404` | Sessão existe e é de OUTRO dono (`must_exist=False`) | `ensure_session_owner` |
| `404` | `time desconhecido: {team}` (não está no `Registry`) | `plan` (`registry.teams.get`) |
| `503` | `checkpointer indisponível (boot incompleto)` (`state.checkpoints is None`) | `_checkpoints` |
| `event: error` (dentro de 200) | Falha ao montar/compilar a sessão OU falha do motor durante o drive | `except` de `frames()` / `_drive_loop` / `except` de `_stream_tracked` |
| `422` | Body inválido (`team`/`challenge` ausentes) | Validação Pydantic (`PlanBody`) |

---


## #7 `POST /squad/sessions/{session_id}/resume` — Retoma sessão pausada num HITL (work.py)

### Propósito
Retoma uma sessão de squad que parou num gate humano-no-loop (HITL): recompila o grafo LangGraph a partir do checkpoint persistido (`start_resume_session`) e injeta a resposta humana no ponto onde o motor havia chamado `interrupt()`, streamando a continuação como SSE. Toca o motor LangGraph (que fala com o LLM na rede) e o banco (checkpoint compartilhado + escrita de status da sessão). Não cunha id: reusa o `session_id` do path como `thread_id`/pasta. Só faz sentido depois de um `plan` anterior.

### Contrato de requisição/resposta
**Entrada**
- Path params: `session_id: str` (é o `thread_id`/pasta da sessão; escopa o checkpoint).
- Headers de identidade (`require_owner`, obrigatórios): `x-tenant-id` (normalizado para UUID canônico) e `x-user-sub` (o `sub` do Keycloak). Ausentes ou tenant ilegível → 401.
- Body: `ResumeBody` — `answer: str` (a resposta humana injetada via `.asend` no gerador do motor).

**Saída**
- Status / media type: `200 text/event-stream` (SSE). Erros de pré-condição (401 auth, 404 propriedade, 503 checkpointer) acontecem **antes** do primeiro frame, então saem como resposta HTTP normal, não como frame.
- Corpo/frames, na ordem real:
  1. `event: meta` — `{"session_id": <str>}` (sempre o primeiro frame).
  2. `sse_resume` avança o gerador uma vez com `asend(None)`: o runtime **reapresenta** o `InterruptRequest` pendente já visto — esse frame é **descartado, não reemitido**.
  3. `event: update` — `{"node": <str>}`, zero ou mais (passos do grafo com `delta` não-vazio; `delta` vazio não emite).
  4. Um frame terminal: `event: interrupt` (`{options/choices/allow_rework...}`, novo gate HITL) **ou** `event: complete` (`{"status":"complete","total_cost":<num|null>}`).
  5. `event: error` — `{"message": <str>}` em qualquer falha (do motor via `sse_resume`, ou de montagem/compilação via `except` de `frames()` / `_stream_tracked`).

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as resume (work.py)
    participant Auth as require_owner
    participant Own as ensure_session_owner
    participant St as AppState
    participant CV as CatalogView
    participant Trk as SessionTracker
    participant ST as _stream_tracked
    participant SR as sse_resume/_drive_loop
    participant Eng as start_resume_session (LangGraph)
    participant CP as CheckpointStore

    R->>Auth: resolve dono (x-tenant-id + x-user-sub)
    Auth-->>R: SessionOwner (ou 401)
    R->>Own: ensure_session_owner(must_exist=True)
    Own->>St: sessions.get(session_id)
    Note right of Own: linha lida do Postgres (ai_squad.sessions)
    Own-->>R: ok (ou 404 se ausente/dono != request)
    R->>St: _checkpoints(state)
    St-->>R: CheckpointStore (ou 503 se None)
    R->>CV: state.catalog_view() → registry (catálogo VIVO)
    R->>ST: StreamingResponse(_stream_tracked(frames()))
    ST->>Trk: set_status(session_id,"running")
    ST-->>R: event: meta {session_id}
    ST->>Eng: start_resume_session(registry, checkpoints, session_name)
    Eng->>CP: peek + recompila grafo do manifest do checkpoint
    Note right of CP: mesmo saver Postgres, escopo = thread_id
    SR->>Eng: asend(None) → reapresenta interrupt pendente (DESCARTADO)
    SR->>Eng: asend(answer) injeta resposta humana
    Note right of Eng: motor chama LLM na rede (fase seguinte)
    loop até parar
        Eng-->>SR: NodeUpdate
        SR-->>ST: event: update {node}
    end
    alt novo HITL
        Eng-->>SR: InterruptRequest → event: interrupt · aclose()
    else fim
        Eng-->>SR: SessionComplete → event: complete
    else falha
        Eng-->>SR: Exception → event: error
    end
    ST->>Trk: set_status(session_id, status final)
    Note right of Trk: interrupt→awaiting_input · complete→done · senão error
```

### Invariantes e decisões de projeto
- **Propriedade antes de compilar (SQSP-09), `must_exist=True`**: `ensure_session_owner` roda antes do primeiro `yield`. Retomar pressupõe um `plan` anterior, então sessão ausente é 404; sessão de outro dono também é 404. É o caso mais grave dos três porque o checkpoint é escopado só pelo `thread_id` — sem a checagem, um `resume` sobre id alheio recompilaria o grafo de outro tenant e o streamaria de volta a quem chamou.
- **404, nunca 403, com corpo único** (`sessão não encontrada: {id}`): mesma mensagem para "não existe" e "não é seu", para não vazar existência pelo corpo.
- **Sem banco a checagem de dono é dispensada** (no-op): sem `DATABASE_URL` não há linha de sessão, logo não há dono de quem vazar — degradação deliberada, diferente de `deliverable` (que responde 503).
- **Checkpointer compartilhado ou 503**: `_checkpoints` exige o `CheckpointStore` montado no `lifespan` (`AppState.checkpoints`); `None` (boot incompleto) vira 503, nunca criação silenciosa de um pool Postgres por request (SQSP-05).
- **Catálogo vivo, não retrato de boot (T22)**: o `registry` que resolve agentes/receita vem de `state.catalog_view()` de AGORA. O grafo recompila do manifesto do checkpoint, mas uma sessão iniciada com um time novo não conseguiria ser retomada por uma task que subiu antes daquele time existir se usasse o retrato de boot.
- **Interrupt pendente é reapresentado e descartado**: `SessionRuntime.stream(initial_input=None)` reemite o interrupt já visto; `sse_resume` avança uma vez (`asend(None)`), descarta esse frame e injeta `answer` na sequência. Caso raro sem pausa: trata o 1º evento e segue sem injetar.
- **Sempre update, nunca create**: `resume` só faz `tracker.set_status("running")` — a linha já existe e não há `challenge` no corpo para inventar uma sessão nova.
- **Status final pessimista (`_stream_tracked`)**: começa em `error` e só muda ao passar um frame terminal (`interrupt`→`awaiting_input`, `complete`→`done`, `error`→`error`). Fio que acaba sem evento terminal fica como `error` — "fim de stream ≠ sucesso". `set_status` é escrito no fim; sem `finally` de propósito (desconexão fecha o generator com `GeneratorExit`; `await` num `finally` viraria `RuntimeError`).
- **Falha nunca vira 500 no meio do SSE**: como o HTTP já respondeu 200 no primeiro frame, exceções (motor via `sse_resume`, ou montagem/compilação via `except` de `frames()`) são convertidas em `event: error`. `set_status` que falha vira log, não frame.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 `text/event-stream` | Retomada iniciada (mesmo que o motor termine em `event: error`) | `StreamingResponse` (`resume`) |
| 401 | Falta `x-tenant-id`/`x-user-sub`, ou tenant não-UUID | `require_owner` / `_canonical_tenant` (auth.py) |
| 404 | Sessão inexistente (`must_exist=True`) ou de outro dono | `ensure_session_owner` (session_access.py) |
| 422 | Body inválido (`answer` ausente/tipo errado) | Validação Pydantic (`ResumeBody`) |
| 503 | `AppState.checkpoints is None` (boot sem checkpointer) | `_checkpoints` (work.py) |
| `event: error` (dentro do 200) | Falha ao montar/recompilar a sessão, ou falha do motor durante o stream | `except` de `frames()` / `_drive_loop` / `_stream_tracked` |

---


## #8 `GET /squad/sessions/{session_id}/deliverable` — deliverable (deliverable.py)

### Propósito
Devolve o entregável final do trabalho do squad como um `Roteiro` — a lista de etapas concluídas, cada uma já com o markdown íntegro do artefato de fase. Monta o roteiro a partir de `ai_squad.session_artifacts` (via `ArtifactRepository`), ordenado pela `position` de fase, depois de validar o dono da sessão pelo metadado em `ai_squad.sessions`. Leitura pura: não toca LLM e não escreve; lê dois repositórios de banco. Sem persistência montada no `AppState`, recusa com 503 em vez de cair no antigo `glob` de disco.

### Contrato de requisição/resposta
**Entrada**
- Path params: `session_id: str` (o mesmo `thread_id`/pasta da sessão).
- Headers de identidade: `require_owner` exige `x-tenant-id` (normalizado para UUID canônico) e `x-user-sub` (o `sub` do Keycloak). Ausência ou tenant ilegível → 401.
- Body: nenhum.

**Saída**
- Status / media type: `200 application/json` (schema `Roteiro`).
- Corpo: `Roteiro { session_id: str, steps: Etapa[] }`, onde cada `Etapa` tem `id: str` (o `filename_stem`), `description: str` (também o stem, por compat com `CanvasView.tsx`), `title: str | None` (rótulo legível do artefato), `content: str | None` (o markdown íntegro) e `status: "done"` fixo — um artefato consolidado é sempre uma fase que terminou. Sessão sem artefato nenhum devolve `steps: []` (resposta válida, não erro).

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router.deliverable
    participant Auth as require_owner
    participant St as AppState (get_app_state)
    participant SR as SessionRepository
    participant AR as ArtifactRepository

    R->>Auth: resolve identidade (headers)
    alt headers ausentes / tenant ilegível
        Auth-->>R: HTTPException 401
    end
    Auth-->>R: SessionOwner(tenant_id, user_sub)
    R->>St: getattr(state,"sessions"/"artifacts")
    alt sessions is None ou artifacts is None
        R-->>R: HTTPException 503
    end
    R->>SR: get(session_id)
    Note right of SR: SELECT em ai_squad.sessions (fora da API)
    SR-->>R: SessionRecord | None
    alt record None ou tenant/sub divergem do dono
        R-->>R: HTTPException 404 (nunca 403)
    end
    R->>AR: list_artifacts(session_id)
    Note right of AR: SELECT ... ORDER BY position (fora da API)
    AR-->>R: list[ArtifactRecord]
    R-->>R: Roteiro(session_id, steps=[Etapa(status="done") ...])
```

### Invariantes e decisões de projeto
- **SQSP-09 — 404, nunca 403.** Quando `record is None` OU `record.tenant_id != owner.tenant_id` OU `record.user_sub != owner.user_sub`, a rota responde 404. As três condições colapsam no mesmo status e na mesma mensagem (`_NOT_FOUND`, um único template): "não existe" e "não é seu" têm de ser indistinguíveis de fora. Um 403 confirmaria a existência de um `session_id` que é adivinhável (`dispatch-{slug}-{timestamp}`) — o vazamento que esta propriedade fecha. Duas mensagens diferentes reintroduziriam pelo corpo o que o status esconde.
- **Escopo por tenant + sub juntos.** A checagem de dono usa os dois campos combinados; nunca só um. É o mesmo par que indexa `ai_squad.sessions` e que `list_for_owner` usa. O próprio `SessionRepository.get` NÃO escopa por dono de propósito — devolve a linha crua para que a rota possa distinguir os dois casos de 404.
- **503 sem persistência.** `sessions`/`artifacts` são lidos por `getattr(..., None)` (os testes injetam um `AppState` duck-typed). Se qualquer um for `None`, 503 (`persistência de sessões indisponível`) — mesmo critério do 503 de `work.py` sem checkpointer. O fallback antigo (ler `.md` do disco por `glob`) foi removido porque o disco não guarda dono: servi-lo devolveria o entregável de qualquer sessão a qualquer usuário autenticado, reabrindo o vazamento de SQSP-09 justo no cenário em que passa despercebido (deploy sem `DATABASE_URL`, o estado real de dev). Degradar em silêncio numa rota com regra de propriedade é pior que recusar alto.
- **Corte seco de sessões só-em-disco.** Sessões antigas que existem apenas como pasta em disco, sem linha em `ai_squad.sessions`, dão 404 — nada as migra por baixo dos panos (R3: o histórico começa do zero).
- **`status="done"` fixo.** O entregável só descreve fases consolidadas; não existe artefato de fase pendente ou em curso, então toda `Etapa` sai como `done`.
- **`id`/`description` = `filename_stem` por compat.** Ambos seguem sendo o stem porque o web atual (`CanvasView.tsx:1298-1310`) lê `description` e quebraria se mudasse; `title`/`content` são campos ADITIVOS (SQSP-08) que carregam o rótulo legível e o markdown íntegro, para quando o front migrar.
- **DR-HTTP-4 — forma única.** O corpo do entregável compartilha o schema `Roteiro`/`Etapa` com o `result` dos endpoints SSE: é o snapshot final do mesmo dado que os eventos `stage` carregam ao vivo.
- **Ordenação delegada ao adapter.** A rota só projeta; a ordem por `position` de fase é responsabilidade de `list_artifacts` (no banco, `ORDER BY position`).

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Sessão do dono encontrada (com ou sem artefatos) | Handler `deliverable` |
| 401 | `x-tenant-id`/`x-user-sub` ausentes, vazios ou tenant não-UUID | `require_owner` / `_canonical_tenant` |
| 404 | `record is None`, ou `tenant_id`/`user_sub` divergem do dono (mensagem única) | Handler `deliverable` (SQSP-09) |
| 503 | `AppState.sessions` ou `AppState.artifacts` é `None` (sem persistência) | Handler `deliverable` |

---


## #9 `GET /squad/sessions` — list_sessions (sessions.py)

### Propósito
Leitura pura de `ai_squad.sessions`: devolve a biblioteca de sessões do usuário autenticado, da mais recente para a mais antiga (SQSP-07). Não toca LLM e não narra nada — por isso é JSON e não SSE. Escopa a consulta por `tenant_id` **e** `user_sub` (SQSP-09), lendo só as colunas do sumário (sem o `challenge` íntegro).

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum
- Headers de identidade: `x-tenant-id` e `x-user-sub` (via `require_owner`); ambos obrigatórios. O tenant é canonizado para a forma UUID
- Body: nenhum

**Saída**
- Status / media type: `200 application/json`
- Corpo: `SessionListResponse` → `{ "sessions": [ SessionSummaryResponse ] }`, onde cada item (camelCase, para o `apps/web`) tem:
  - `id: str`
  - `title: str`
  - `team: str | null` (o `team_slug`; `null` enquanto a triagem não escolheu o time — informação real, não erro)
  - `status: str`
  - `createdAt: datetime`

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router (list_sessions)
    participant A as require_owner
    participant S as AppState (get_app_state)
    participant Repo as SessionRepository (state.sessions)

    R->>A: resolve dono (x-tenant-id + x-user-sub)
    alt headers ausentes ou tenant ilegível
        A-->>R: HTTPException 401
    else identidade válida
        A-->>R: SessionOwner(tenant_id canônico, user_sub)
    end
    R->>S: get_app_state()
    R->>R: getattr(state, "sessions", None)
    alt repositório ausente (boot parcial / sem banco)
        R-->>R: HTTPException 503
    else repositório presente
        R->>Repo: list_for_owner(tenant_id, user_sub)
        Note over Repo: SELECT id,title,status,team_slug,created_at<br/>WHERE tenant_id=? AND user_sub=?<br/>ORDER BY created_at DESC (índice ix_sessions_tenant_user_created)
        Repo-->>R: list[SessionSummary]
        R-->>R: mapeia para SessionSummaryResponse (camelCase)
    end
```

### Invariantes e decisões de projeto
- **Escopo por `tenant_id` E `user_sub` juntos (SQSP-09).** Filtrar só por `user_sub` deixaria o mesmo `sub` ver sessões de outro tenant; filtrar só por `tenant_id` deixaria um colega de tenant ver as minhas. Só a conjunção dos dois é a garantia — qualquer um sozinho é vazamento.
- **Canonização do UUID do tenant no `require_owner`.** `_canonical_tenant` normaliza o header para `str(UUID(raw))`. Duas grafias do mesmo tenant (com/sem hífen, maiúsculas) escopariam listagens diferentes e a sessão sumiria da lista do próprio dono. Header ilegível → **401** (não 422): o header é derivado do JWT pelo gateway, então lixo indica request que não passou por gateway confiável — falha de identidade, não corpo malformado.
- **Ordenação `created_at DESC` casada com o índice.** O WHERE (igualdade nas duas primeiras colunas) e o ORDER BY (terceira coluna) seguem a ordem exata de `(tenant_id, user_sub, created_at DESC)` — o índice serve a consulta sem sort adicional. Sem paginação nesta spec.
- **503 quando não há repositório, nunca `{"sessions": []}`.** `getattr(state, "sessions", None)` ausente → **503**. Devolver lista vazia mentiria: o usuário leria "você não tem sessões" quando a verdade é "não dá para saber" e concluiria que perdeu o trabalho. Mesmo tratamento que `work.py` dá ao checkpointer ausente.
- **`getattr` em vez de `state.sessions`.** Tolerância deliberada ao `AppState` duck-typed que os testes de rota injetam (pode não ter o campo), igual ao `session_tracker`.
- **Sumário enxuto.** `SessionSummary` é tipo à parte de `SessionRecord`: a listagem precisa de `created_at` (ordena e exibe) e dispensa o `challenge` íntegro — carregar o desafio inteiro de N sessões só para o título seria tráfego morto.
- **Schema no próprio módulo, não em `schemas.py`.** Segue `teams.py`: `schemas.py` é o contrato do `Roteiro`/`Etapa` do entregável, não das listagens.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Listagem retornada (inclusive vazia, quando o dono realmente não tem sessões) | `list_sessions` |
| 401 | `x-tenant-id` ou `x-user-sub` ausente/vazio | `require_owner` |
| 401 | `x-tenant-id` presente mas não parseável como UUID | `require_owner` → `_canonical_tenant` |
| 503 | Repositório de sessões indisponível (boot parcial / sem banco) | `list_sessions` |

---


## #10 `GET /squad/teams` — list_teams (teams.py)

### Propósito
Devolve o catálogo de times como um resumo (o "menu" da home, SQTR-01): uma linha por time do `Registry`, cada uma com id, nome de exibição, missão, título do lead e quantidade de membros. Leitura pura: não toca LLM, não abre sessão e não faz I/O de conteúdo (nem banco de catálogo, nem corpus) enquanto ninguém escrever — o único custo garantido por request é um `SELECT` do contador de versão. Não cunha nada; apenas projeta o catálogo vivo em camelCase de fio.

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum.
- Headers de identidade: não exige identidade. O catálogo é igual para todos os usuários (não há escopo por tenant/sub); a autenticação acontece na borda, no `api-gateway`, que proxia o prefixo `/squad`. O handler não depende de `require_owner`.
- Body: nenhum.

**Saída**
- Status / media type: `200 application/json` (JSON, e não SSE — DR-1: não há etapa a narrar, e o único endpoint que streama é a escrita/execução do motor).
- Corpo: `TeamListResponse` = `{ "teams": [TeamSummary, ...] }`, onde cada `TeamSummary` tem:
  - `id: str` — o slug do time (chave de `view.registry.teams`).
  - `name: str` — nome de exibição.
  - `mission: str | null` — propósito do time; `null` explícito quando o time está fora do catálogo (DR-4, o backend não fabrica dado).
  - `leadTitle: str` — título do orquestrador do manifesto (camelCase de fio, `# noqa: N815`).
  - `memberCount: int` — número de membros declarados no manifesto (camelCase de fio, `# noqa: N815`).

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router (list_teams)
    participant S as AppState
    participant H as RegistryHolder
    participant V as CatalogView

    R->>S: catalog_view()
    alt tem holder
        S->>H: get()
        H->>H: read_version() (SELECT catalog_version)
        Note right of H: query trivial por request (SQCP-07)
        alt versão mudou (ou 1ª vez)
            H->>H: load_view(version) sob asyncio.Lock (dupla checagem)
            Note right of H: rebuild: load_snapshot + build_registry (I/O só aqui)
        else versão igual ao cache
            H-->>S: CatalogView em cache (sem I/O de conteúdo)
        end
        H-->>S: CatalogView
    else sem holder (AppState fake / boot parcial)
        S-->>R: CatalogView(version=-1) dos campos estáticos do boot
    end
    S-->>V: CatalogView
    R->>V: team_names() (title || slug)
    loop cada (slug, manifest) em registry.teams
        R->>V: team_catalog.get(slug) → mission (para_que) ou None
        R->>R: leadTitle = manifest.orchestrator.title
        R->>R: memberCount = len(manifest.members)
    end
    R-->>R: TeamListResponse(teams=[...])
```

### Invariantes e decisões de projeto
- **Leitura pelo holder versionado, NÃO pelo retrato de boot (SQCP-07).** `state.catalog_view()` consulta o `RegistryHolder`, que faz `SELECT version FROM ai_squad.catalog_version` por request; se a versão bateu com o cache, devolve a `CatalogView` em memória sem nenhum I/O de conteúdo; se mudou (toda escrita bumpa o contador na mesma transação), rebuilda sob `asyncio.Lock` com dupla checagem. Isso é o que faz um time criado por outra task do Fargate aparecer aqui na request seguinte — um retrato de boot serviria dado velho até o próximo deploy. O custo do `SELECT` é aceito conscientemente: "otimizá-lo" de volta reintroduz o bug, não remove uma query.
- **Fallback sem holder.** Se `state.catalog` é `None` (AppState fake dos testes, sem Postgres), `catalog_view()` devolve uma `CatalogView(version=-1)` montada com os campos estáticos `registry`/`team_catalog`/`team_leads` do boot — o comportamento anterior à persistência do catálogo.
- **`name` = `title` do manifesto, caindo no slug.** Reusa `view.team_names()` → `team_display_names(teams)` = `{slug: manifest.title or manifest.name}`, e `manifest.name` é o próprio slug. Função pura compartilhada com a projeção da triagem (`AppState.team_names`) para que as duas listas não divirjam. No handler ainda há um segundo `names.get(slug, slug)` como rede — se o mapa não tiver o slug, cai no slug.
- **`mission` explicitamente `None` (DR-4).** Vem do `para_que` do `TeamCatalogEntry` resolvido por `view.team_catalog.get(slug)` (hoje coluna `mission` do banco, DD-6, não mais `teams/INDEX.md`); time ausente do catálogo sai com `None` explícito — nunca omitido, nunca string vazia. O front decide o fallback.
- **`memberCount` conta o manifesto, mas o detalhe resolve agente a agente (SQTR-05).** Aqui é só `len(manifest.members)` — barato. O contraste é com a rota de detalhe (`GET /squad/teams/{slug}` → `project_team`), onde cada membro é resolvido no `registry.agents` e membro com binding inválido é omitido de `members` E `experts`; por isso a contagem do resumo pode divergir da lista do detalhe.
- **Coerência da `CatalogView`.** As três peças (`registry`, `team_catalog`, `team_leads`) viajam juntas, carimbadas com a mesma versão, para não misturar registry novo com missão antiga.
- **`project_team` NÃO é usado nesta rota.** Apesar do import de `projection.py` no módulo, `list_teams` monta o `TeamSummary` inline; `project_team` serve só o detalhe (`get_team`). O resumo nem toca `team_leads` — `leadId`/`leadTitle` completos são assunto da projeção do detalhe.
- **Módulo próprio (DR-2), mesmo prefixo `/squad`.** Registrado em `main.py` sob `/squad`; o gateway já proxia esse prefixo, sem alteração no `api-gateway`.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| `200 application/json` | Sempre que a leitura conclui (inclusive catálogo vazio → `{"teams": []}`) | `list_teams` |
| `500` | Falha inesperada ao resolver a visão (ex.: `SELECT catalog_version` ou rebuild do holder estoura, banco indisponível) | Exceção não tratada → FastAPI |

---

## #11 `GET /squad/teams/{slug}` — Detalhe do time (teams.py)

### Propósito
Devolve a projeção completa de **um** time do catálogo (`{squad, experts, phases}`), resolvido pelo catálogo vivo via `state.catalog_view()`. O handler `get_team` só resolve dependências e serializa: toda a conversão é delegada à função pura `project_team` (`projection.py`), sem I/O próprio. Não toca LLM nem sessão; a única saída da API é o `SELECT` do contador `catalog_version` embutido em `catalog_view()` (reusa a visão em memória enquanto a versão não muda). Slug ausente do `Registry` vira **404 JSON**.

### Contrato de requisição/resposta
**Entrada**
- Path params: `slug: str` (o id/slug do time).
- Headers de identidade: **não exige identidade** — o handler depende só de `get_app_state`, sem `require_owner` (mesmo padrão das demais leituras de catálogo). O gateway proxia o prefixo `/squad` por identidade, mas a rota em si não valida owner.
- Body: nenhum.

**Saída**
- Status / media type: `200 application/json` (retorno é `dict[str, Any]`, não modelo Pydantic — a forma canônica é a da projeção, para não criar duas fontes da verdade).
- Corpo: `{squad, experts, phases}` conforme `project_team`:
  - `squad`: objeto com
    - `id: str` — o `slug`.
    - `name: str` — `manifest.title` caindo em `manifest.name`.
    - `mission: str | None` — `entry.para_que` do `teams/INDEX.md`; time fora do índice → `None`.
    - `leadId: str | None` — `lead_slug` recebido (`view.team_leads.get(slug)`, coluna `TeamRecord.lead_expert_slug`); sem lead ou mapa vazio → `None`.
    - `leadTitle: str` — `manifest.orchestrator.title`.
    - `members: list` — por membro do manifesto: `{expertId: str (member.agent), role: str (member.role), skillIds: list[str] (slugs dos métodos do agente)}`. Membro cujo agente não está em `registry.agents` é **omitido** (com warning).
    - `keywords: list` — sempre `[]` (o corpus não tem esse dado; não é fabricado).
  - `experts`: list de `ExpertPayload` (um por agente único, deduplicado por `seen`): `{id: str (agent.name), name: str (agent.name), description: str, traits: list[str] (agent.tensions), archetype, skills: list}`. Cada `skill` = `{id: str (slug do método), name: str (mesmo slug), description: str}` — descrição do `KnowledgeCard` do método, caindo no `note` da linha do agente quando não há card. Campos visuais (`avatarUrl`/`tone`/`sexo`/`idade`/`icon`) **não aparecem** — o front os enriquece localmente.
  - `phases`: list de `{id: str, name: str, artifact: str | None, hitl}` de `Recipe.phases` da receita do time; `artifact` normalizado por `artifact_filename` (`"none"`/ausente viram `None` = fase sem entregável). Receita ausente do registry → `[]`.

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router get_team
    participant S as AppState
    participant CV as CatalogView
    participant P as project_team (projeção pura)
    R->>S: catalog_view()
    Note over S: SELECT catalog_version<br/>reusa visão em memória se inalterada
    S-->>R: CatalogView (registry, team_catalog, team_leads)
    R->>CV: registry.teams.get(slug)
    alt slug ausente do Registry
        CV-->>R: None
        R-->>R: raise HTTPException(404, "time desconhecido: {slug}")
    else time existe
        CV-->>R: TeamManifest
        R->>P: project_team(slug, manifest, registry, team_catalog, team_leads.get(slug))
        Note over P: converte membros/lead/experts/skills/phases<br/>omite membro sem agente no registry (warning)
        P-->>R: {squad, experts, phases}
        R-->>R: 200 application/json
    end
```

### Invariantes e decisões de projeto
- **Catálogo vivo, não retrato de boot (T08/DD-2):** cada request reconsulta `catalog_version` e só recomputa a visão se ela mudou — evita servir catálogo velho até o próximo deploy quando outra task do Fargate fez a escrita (SQCP-07). O custo do `SELECT` é aceito conscientemente.
- **404 e não 403 (DR-1):** slug fora do `Registry` → `HTTPException(404, "time desconhecido: {slug}")`; mesmo padrão do `select-squad`. Como não há stream, o 404 pode ser um 404 de verdade (o `analyze`, por ser SSE, devolveria 200 + `event: error`).
- **Sem identidade obrigatória:** leitura pública de catálogo — nenhum `require_owner`, só `get_app_state`.
- **JSON e não SSE (DR-1):** não há nada a narrar (sem LLM, sem etapas), então resposta síncrona.
- **Projeção pura (DR-3):** o handler não filtra nem transforma nada; `project_team` (sem FastAPI, sem I/O, testável isolada) é a única fonte da forma do payload. Retorno é `dict`, não schema Pydantic, para evitar duplicar a verdade.
- **`None`/`[]` explícito (DR-4):** campo sem dado sai explicitamente (`mission`, `leadId`, `artifact`, `keywords`) — "o backend não sabe" é informação para o front decidir o fallback; nada é fabricado.
- **`leadId` vem por parâmetro (SQCP-14):** resolvido no mapa paralelo `team_leads` do `AppState`, não do manifesto — o `orchestrator` do manifesto é `{title, persona}` e não aponta para agente; `lead_expert_slug` não pertence ao `Registry` que o motor consome.
- **Membro sem agente é omitido (SQTR-05):** membro cujo `agent` não está em `registry.agents` é excluído de `members` **e** de `experts`, com warning — decisão da função pura, não da rota. Experts deduplicados por agente (`seen`).
- **`artifact` normalizado (SQTR-22/DR-11):** projeção reusa `artifact_filename` (mesma função do motor em `consolidate/assembly.py`) em vez de reimplementar as convenções `"none"`/ausente → `readout`.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| `200 application/json` | Time existe no `Registry`; retorna `{squad, experts, phases}` | `get_team` / `project_team` |
| `404 application/json` `{"detail": "time desconhecido: {slug}"}` | Slug ausente de `view.registry.teams` | `HTTPException` no handler |
| `422` | Erro de validação de path (raro; `slug` é `str` livre) | FastAPI |

---


## #12 `GET /squad/experts` — list_experts (catalog.py)

### Propósito
Devolve a biblioteca completa de experts vivos do catálogo — **inclusive os que não são membro de time nenhum** —, o que a derivação atual do web (que lê experts do detalhe de cada time) não enxerga. Leitura pura: não toca LLM nem escreve no banco; só consulta o snapshot vivo do catálogo (com `SELECT` de frescor no holder de leitura). Cada linha carrega `personaMd` para o formulário de edição não precisar de um segundo `GET`.

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum
- Headers de identidade: não exige identidade (leitura pública de catálogo, como as demais leituras de `teams.py`); o catálogo é igual para todos e o gateway já autentica na borda
- Body: nenhum

**Saída**
- Status / media type: `200 application/json`
- Corpo/frames: `ExpertListResponse` = `{ experts: ExpertSummary[] }`, ordenado por slug. Cada `ExpertSummary`:
  - `id: str` — o slug do expert (chave do `expert_records`)
  - `name: str` — `record.title` do catálogo, caindo no próprio slug quando não há título
  - `description: str` — `record.spec.description`
  - `archetype: Archetype` — `record.spec.archetype` (ex.: `"expert"`)
  - `traits: list[str]` — `record.spec.tensions` (as "tensões" do agente reexpostas como traits)
  - `skills: list[dict]` — uma entrada por método (`record.spec.methods`), cada uma via `project_skill(slug, note, registry)` = `{ id: slug, name: slug, description }`, onde `description` é a do `KnowledgeCard` do método no registry ou, sem card, o `note` da linha do agente
  - `personaMd: str` — `record.persona_md`, o corpo markdown (o prompt do agente)

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router (list_experts)
    participant S as AppState (get_app_state)
    participant L as SnapshotLoader (catalog_snapshot)
    participant V as CatalogView (catalog_view)
    participant P as project_skill

    R->>L: await loader()
    Note over L: retrato do catálogo VIVO<br/>(linhas inteiras: title/persona_md/tensions)<br/>borda de leitura no Postgres
    L-->>R: CatalogSnapshot (expert_records)
    R->>S: await state.catalog_view()
    Note over S,V: com holder → SELECT catalog_version<br/>e rebuild só se mudou (DD-2)
    V-->>R: CatalogView (registry)
    loop para cada (slug, record) em sorted(expert_records)
        loop para cada método do spec
            R->>P: project_skill(m.slug, m.note, view.registry)
            P-->>R: {id, name, description}
        end
        R->>R: monta ExpertSummary
    end
    R-->>R: ExpertListResponse(experts=[...])
```

### Invariantes e decisões de projeto
- **Todos os experts vivos, sem filtro de vínculo**: itera `snapshot.expert_records` inteiro, então expert recém-criado sem time ainda aparece — é o motivo de a rota existir, já que o web deriva experts do detalhe do time e não veria esse caso.
- **Fonte é o snapshot, não o `Registry`**: `get_snapshot_loader` usa o retrato vivo (com colunas fora do domínio como `persona_md`/`title`), porque o registry omite entradas com binding inválido e não carrega o markdown da persona.
- **Duas fontes combinadas**: o snapshot fornece as linhas (records); o `catalog_view().registry` é usado só para resolver a descrição das skills via `project_skill` (KnowledgeCards).
- **Sem identidade obrigatória**: diferente das seis rotas de escrita deste módulo (que exigem `require_owner`), a leitura não injeta `require_owner` — catálogo é o mesmo para todos.
- **Ordenação determinística**: `sorted(snapshot.expert_records.items())` por slug.
- **`name` com fallback**: `record.title or slug` — título é opcional no catálogo; sem ele, exibe o slug (mesma regra de `_expert_response`/`team_display_names`).
- **`503` em vez de `500` sem persistência**: `get_snapshot_loader` levanta `503` quando `state.catalog_snapshot` é `None` (processo sem banco), tratando indisponibilidade como condição do processo, não do pedido.
- **`skills` reusa `project_skill`**: mesma projeção do detalhe de time, garantindo shape idêntico ao que o front já consome; descrição vem do KnowledgeCard, caindo no `note`.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Sucesso — lista de experts (possivelmente vazia) | handler `list_experts` |
| 503 | `catalog_snapshot` ausente no `AppState` (processo sem banco) | `get_snapshot_loader` |
| 422 | Query/params malformados (genérico do framework; a rota não tem params) | FastAPI |

---


## #13 `GET /squad/recipes` — list_recipes (catalog.py)

### Propósito
Devolve as receitas do corpus, cada uma com a lista de PAPÉIS que ela define (A1). É leitura pura do catálogo VIVO (`state.catalog_view().registry.recipes`), não CRUD: a receita mora fora do banco e segue read-only (DR-2) — esta rota não abre escrita nenhuma sobre elas. Não toca LLM nem persistência; no máximo dispara o `SELECT` do contador `catalog_version` que `catalog_view()` faz para decidir se rebuilda o registry. Serve o formulário de time: é a receita que diz quais papéis um membro pode ocupar, e sem esta lista o select de papel não teria o que oferecer (o usuário só descobriria o papel errado no 422).

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum
- Headers de identidade: não exige identidade — leitura de catálogo, como as demais de `teams.py`; o gateway já autentica na borda e o catálogo é o mesmo para todos (não depende de `require_owner`).
- Body: nenhum

**Saída**
- Status / media type: `200 application/json`
- Corpo: `RecipeListResponse` → `{ recipes: RecipeSummary[] }`, ordenado por slug. Cada `RecipeSummary`:
  - `slug: str`
  - `roles: RecipeRoleResponse[]`, onde cada papel é `{ id: str, archetype: Archetype, hint: str }` — `hint` é o texto explicativo do papel, para o select mostrar algo além do id. Note que campos do domínio (`min`/`max` de `RecipeRole`, e `phases`/`backbone`/`readout_template` da `Recipe`) são deliberadamente omitidos: o formulário só precisa de `id`/`archetype`/`hint`.

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router (list_recipes)
    participant S as AppState (get_app_state)
    participant CV as CatalogView / Registry
    R->>S: await state.catalog_view()
    Note over S,CV: com holder → SELECT catalog_version<br/>rebuild só se mudou (DD-2). Sem holder → retrato estático.
    S-->>R: CatalogView (registry.recipes)
    R->>CV: sorted(registry.recipes.items())
    loop cada receita
        R->>R: mapeia recipe.roles → RecipeRoleResponse (id, archetype, hint)
    end
    R-->>S: 200 RecipeListResponse
```

### Invariantes e decisões de projeto
- Read-only do CORPUS: receitas vivem fora do banco e não têm rota de escrita (DR-2). O handler só lê `view.registry.recipes`.
- Fonte é o `Registry` (via `catalog_view()`), não o snapshot de administração — receita não é linha editável do catálogo, então não passa pelo `catalog_snapshot`.
- Sem identidade obrigatória: coerente com as outras leituras de catálogo; não injeta `require_owner`.
- Projeção estável e enxuta: só expõe `id`/`archetype`/`hint` de cada papel (o que o formulário consome), preservando o shape mesmo que `RecipeRole` ganhe campos internos (`min`/`max`).
- Ordenação determinística por slug (`sorted(...)`), para a lista do formulário não oscilar entre requests.
- É a fonte da verdade dos papéis válidos que o `POST/PUT /teams` valida: os mesmos `role.id` que, quando um membro usa papel fora da receita, disparam `TeamBindingInvalid` → 422 com "papéis válidos na receita ...".
- Consistência de leitura via holder versionado: uma escrita de catálogo feita por outra task aparece aqui assim que o `catalog_version` muda (SQCP-07/DD-2).

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Receitas retornadas (lista possivelmente vazia) | handler `list_recipes` |
| 500 | Falha inesperada ao montar/rebuildar o `CatalogView` (ex.: erro no acesso ao holder) | `state.catalog_view()` / FastAPI |

---


## #14 `POST /squad/teams` — create_team (catalog.py)

### Propósito
Cria um time do catálogo administrável a partir de um formulário e devolve **201** com o slug derivado do nome no servidor (SQCP-02/SQCP-09). Valida binding time↔receita, existência dos membros e coerência do lead **antes** de qualquer escrita, e delega a persistência (com versionamento do catálogo) ao `CatalogRepository`. Toca banco (via port de escrita); não toca LLM.

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum.
- Headers de identidade (`require_owner`): `x-tenant-id` (uuid canônico; valor ilegível → 401) e `x-user-sub` (`sub` do Keycloak). Ambos obrigatórios; ausentes → 401. O `x-user-sub` vira o `actor_sub` de auditoria (`created_by_sub`).
- Body: `TeamWriteRequest` — `name: str`, `recipe: str`, `members: list[TeamMemberPayload]` (cada item `{expertId: str, role: str}`, default `[]`), `mission: str | None = None`, `leadTitle: str | None = None` (rótulo do orquestrador; ausente cai no default `"Orquestrador"`), `leadExpertId: str | None = None` (expert líder; `None` = time sem lead). **Não há campo de slug** (SQCP-02): um `id`/`slug` enviado por hábito é ignorado pelo Pydantic. Corpo malformado → 422 do FastAPI na borda.

**Saída**
- Status / media type: `201 application/json`.
- Corpo: `TeamWriteResponse` — `id: str` (o slug DERIVADO), `name: str`, `recipe: str`, `mission: str | None`, `leadTitle: str`, `leadExpertId: str | None`, `members: list[TeamMemberPayload]`. Não é o payload `{squad, experts, phases}` do `GET /teams/{slug}` de propósito: aquele resolve agente a agente contra o registry, que só reflete a escrita na request seguinte (holder versionado, DD-2); o front refaz o `GET`.

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router (create_team)
    participant Auth as require_owner
    participant Dep as get_write_service (AppState)
    participant Svc as CatalogWriteService
    participant Snap as load_snapshot (ContentSource)
    participant Rec as load_recipes (CORPUS)
    participant Repo as CatalogRepository
    R->>Auth: resolve dono
    Auth-->>R: SessionOwner(tenant_id, user_sub) ou 401
    R->>Dep: get_write_service()
    Dep-->>R: CatalogWriteService ou 503 (sem banco)
    R->>R: _team_record(payload, slug="", base=None)
    Note over R: monta TeamRecord com defaults<br/>de manifesto (quality_gate/dual_track off)
    R->>Svc: create_team(record, actor_sub=user_sub)
    Svc->>Svc: catalog_slug(name) → slug ou InvalidCatalogName
    Svc->>Snap: load_snapshot()
    Note right of Snap: leitura do catálogo vivo (banco)
    Svc->>Rec: load_recipes()
    Svc->>Svc: validate_team_record (binding, membros, lead)
    Svc->>Repo: create_team(prepared, actor_sub)
    Note right of Repo: INSERT + bump de versão do catálogo (banco)
    Repo-->>Svc: ok ou CatalogSlugConflict
    Svc-->>R: slug derivado
    R->>R: _team_response(slug, record)
    R-->>R: 201 TeamWriteResponse
```

### Invariantes e decisões de projeto
- **Slug cunhado no servidor, a partir do nome** (SQCP-02): `catalog_slug(team_display_name(record))` reusa o `slugify` puro (`domain.artifacts.naming`, ASCII, minúsculas, hífens, `SLUG_MAX_WORDS=12`), determinístico. O cliente nunca escolhe o slug; `_with_team_slug` sobrescreve o `name` do manifesto para tornar irrelevante o que o cliente mandou.
- **Validação roda antes da primeira escrita**: se falhasse depois deixaria um create parcialmente aplicado com a versão já bumpada. Ordem deliberada em `validate_team_record`: binding (papel↔receita) → membros existem e não excluídos → lead ∈ membros.
- **Binding time↔receita** (SQCP-11/DD-3) via a função pura `validate_team_binding`; a mesma regra roda no build do registry (lá isola o time; aqui rejeita a escrita). Receita inexistente → `TeamBindingInvalid` com `valid_roles` vazio.
- **Membros apontam para expert vivo**: regra NOVA da escrita — `validate_team_binding` nunca olha agentes; `members[].agent` deve existir no snapshot de agentes vivos, senão `UnknownTeamMembers`. A fonte é o snapshot (não `Registry.teams`), porque o registry omite time com binding inválido.
- **Lead ∈ membros** (SQCP-14): `leadExpertId` não-nulo fora de `members` → `LeadNotMember`.
- **Defaults de manifesto conservadores** (`_team_record` com `base=None`): `quality_gate.enabled=False` e `deliverables.dual_track=False` — ambos ligariam FASES extras na sessão; ligá-los por default faria todo time criado pela tela rodar roteiro que ninguém pediu. `leadTitle` ausente → `"Orquestrador"`.
- **Slug conflitante é decisão do índice único**, não desta camada: `CatalogSlugConflict` do port sobe (ex.: dois nomes distintos que achatam no mesmo slug, ou nome cujo slug já está vivo).
- **`actor_sub` nunca `None` em HTTP**: a auditoria `created_by_sub` recebe o `sub` do gateway; `None` é reservado ao seed (SQCP-15).
- **Sem serviço de escrita → 503** (`get_write_service`): indisponibilidade do processo (sem banco), não erro do pedido — distinto de 500.
- **Response é pré-rebuild de propósito** (DD-2): devolve o que foi gravado, não o detalhe resolvido contra o registry, que só reflete na request seguinte.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 201 | Time criado; corpo `TeamWriteResponse` com `id`=slug derivado | handler `create_team` |
| 401 | `x-tenant-id`/`x-user-sub` ausentes, ou tenant não-uuid | `require_owner` (auth.py) |
| 422 | Body malformado (tipo/campo obrigatório) | FastAPI/Pydantic na borda |
| 422 | Nome não gera slug (`InvalidCatalogName`) | `catalog_slug` → `catalog_errors` (`CatalogValidationError`) |
| 422 | Papel de membro fora da receita ou receita inexistente (`TeamBindingInvalid`, com `valid_roles` na mensagem) | `validate_team_record` → `catalog_errors` |
| 422 | Membro aponta para expert inexistente/excluído (`UnknownTeamMembers`) | `validate_team_record` → `catalog_errors` |
| 422 | Lead fora dos membros (`LeadNotMember`) | `validate_team_record` → `catalog_errors` |
| 409 | Slug derivado colide com time vivo (`CatalogSlugConflict`) | `CatalogRepository` → `catalog_errors` |
| 503 | `catalog_writes` ausente no `AppState` (sem persistência) | `get_write_service` |

Observação sobre `catalog_errors()`: mapeia `CatalogValidationError` (base de `InvalidCatalogName`, `TeamBindingInvalid`, `UnknownTeamMembers`, `LeadNotMember`, `PersonaRequired`) → 422; `ExpertInUse` → 409; `CatalogSlugConflict` → 409; `CatalogEntryNotFound` → 404. Neste POST de criação só 422 e 409 (slug) são alcançáveis pelo caminho de negócio — `ExpertInUse` e `CatalogEntryNotFound` (404) pertencem às rotas de expert e de update/delete, mas o mesmo context manager cobre todas as seis escritas.

---


## #15 `PUT /squad/teams/{slug}` — update_team (catalog.py)

### Propósito
Atualiza um time vivo do catálogo, gravando o formulário **sobre** a linha atual. Antes de gravar, lê o registro vivo do snapshot (`_live_team`) para preservar os campos que a tela não edita (`engine`, `library`, `language`, `visual_artifacts`, `project`, `quality_gate`, `deliverables`, `posture`, `overrides`, `dossiers`) — montar o record só com o corpo apagaria todos eles em silêncio. Valida binding/membros/lead no caso de uso e persiste via `CatalogRepository` (escrita em banco + bump de `catalog_version` na mesma transação). Não toca LLM.

### Contrato de requisição/resposta
**Entrada**
- Path params: `slug: str` — a identidade do time; é ele que grava, **não** rederivado do nome novo.
- Headers de identidade: `require_owner` exige `x-tenant-id` (uuid canônico) e `x-user-sub`; ausentes ou tenant ilegível → 401. O `user_sub` vira `actor_sub` da auditoria (`updated_by_sub`).
- Body: `TeamWriteRequest` — `name: str`, `recipe: str`, `members: list[TeamMemberPayload]` (`expertId: str`, `role: str`) default `[]`, `mission: str | None`, `leadTitle: str | None`, `leadExpertId: str | None`. **Sem campo de slug** (SQCP-02); campos extras (ex.: `id`/`slug` que o front mande por hábito) são ignorados pelo Pydantic.

**Saída**
- Status / media type: `200 application/json`.
- Corpo: `TeamWriteResponse` — `id: str` (o slug da URL, preservado), `name: str`, `recipe: str`, `mission: str | None`, `leadTitle: str`, `leadExpertId: str | None`, `members: list[TeamMemberPayload]`. É o record como ficou montado, não o `{squad, experts, phases}` do `GET /teams/{slug}` (aquele resolve contra o registry, que só reflete a escrita na request seguinte — DD-2); o front refaz o `GET`.

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router.update_team
    participant Auth as require_owner
    participant WS as get_write_service
    participant SL as get_snapshot_loader
    participant Svc as CatalogWriteService
    participant Repo as CatalogRepository (port)

    R->>Auth: valida x-tenant-id + x-user-sub
    alt sem identidade / tenant ilegível
        Auth-->>R: HTTPException 401
    end
    Auth-->>R: SessionOwner(user_sub)
    R->>WS: resolve serviço de escrita
    alt state.catalog_writes ausente
        WS-->>R: HTTPException 503
    end
    R->>SL: resolve loader do snapshot vivo
    alt state.catalog_snapshot ausente
        SL-->>R: HTTPException 503
    end
    R->>SL: _live_team(loader, slug) → await loader()
    Note right of SL: lê o snapshot vivo do catálogo (borda do banco)
    alt slug ausente do snapshot.team_records
        SL-->>R: HTTPException 404 (CatalogEntryNotFound)
    end
    SL-->>R: TeamRecord base (linha viva)
    R->>R: _team_record(payload, slug, base) — overlay sobre o manifesto base
    rect rgb(240,240,240)
    Note over R,Repo: with catalog_errors()
    R->>Svc: update_team(slug, record, actor_sub)
    Svc->>Svc: _with_team_slug(record, slug) força manifest.name = slug
    Svc->>Svc: _validate_team → load_snapshot + load_recipes
    alt binding / membro desconhecido / lead fora
        Svc-->>R: CatalogValidationError → 422
    end
    Svc->>Repo: update_team(slug, record, actor_sub)
    Note right of Repo: UPDATE da linha viva + bump catalog_version (mesma tx)
    alt linha não está mais viva (delete concorrente)
        Repo-->>Svc: CatalogEntryNotFound → 404
    end
    Repo-->>Svc: ok
    Svc-->>R: slug
    end
    R-->>R: _team_response(slug, record)
    R-->>R: 200 TeamWriteResponse
```

### Invariantes e decisões de projeto
- **SQCP-02 — slug da URL, imutável no update.** O `slug` que grava é o do path; `update_team` **não** chama `catalog_slug(name)`. Renomear troca só o `title` (e o `name` do manifesto continua sendo o slug via `_with_team_slug`). A identidade é a mesma string que as sessões históricas guardam por texto (SQCP-17); deixá-la ser rederivada do nome novo quebraria a resolução dessas sessões. Corolário: `InvalidCatalogName` (nome que não gera slug) **não** é alcançável aqui — ela só ocorre na derivação do create.
- **Cliente não escolhe slug.** `TeamWriteRequest` não tem campo de slug; um `id`/`slug` extra no corpo é ignorado (default `extra` do Pydantic), sem 422.
- **PUT lê a linha viva antes de gravar.** `_live_team` carrega o `TeamRecord` do snapshot e `_team_record` faz `dataclasses.replace` sobre `base.manifest`, preservando os campos não editados pela tela. Sem isso a edição seria perda silenciosa de dado, visível só na primeira sessão rodada depois.
- **Snapshot vivo, não o Registry.** `get_snapshot_loader` usa `state.catalog_snapshot` (linhas inteiras com `title`/`mission`/`persona_md`), não o `Registry` — este omite time com binding inválido (tolerância do DD-3), e um time omitido é justamente o que o usuário precisa abrir para consertar.
- **404-não-403.** Slug ausente do snapshot → 404 no próprio handler, com o mesmo corpo (`str(CatalogEntryNotFound("time", slug))`) que o repositório produziria.
- **Validação antes da escrita.** `_validate_team` (binding time↔receita reusando a função pura `validate_team_binding`, existência de `members[].agent` entre os experts vivos, `lead_expert_slug ∈ members`) roda antes do repositório; nenhuma escrita parcial nem bump de versão ocorre num 422.
- **Atomicidade da versão (DD-2).** A escrita e o incremento de `catalog_version` acontecem na mesma transação do port — é o que faz outra task do Fargate perceber a mudança e rebuildar o registry.
- **Identidade obrigatória (SQCP-15).** `actor_sub` sai de `require_owner`; num caminho HTTP a auditoria `updated_by_sub` nunca recebe `None` (`None` é só do seed).
- **Persistência indisponível → 503, não 500.** Ausência de `catalog_writes` ou `catalog_snapshot` no `AppState` é condição do processo (sem banco), não do pedido.
- **TOCTOU tolerado.** Entre o `_live_team` (viu a linha) e o `repository.update_team` cabe um delete concorrente; nesse caso o port devolve `CatalogEntryNotFound` e o resultado converge para 404.
- **`CatalogSlugConflict` (409) mapeado mas inalcançável no update.** O slug é imutável e não é rederivado, então não há novo slug para colidir; o `except` existe porque `catalog_errors()` é compartilhado com o create.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Time atualizado; devolve o record montado com o slug preservado | `update_team` / `_team_response` |
| 401 | `x-tenant-id`/`x-user-sub` ausentes, vazios ou tenant não parseável como uuid | `require_owner` (`auth.py`) |
| 422 | Corpo malformado (falta `name`/`recipe`, tipos errados) | Validação Pydantic do FastAPI (antes do handler) |
| 404 | `slug` não está no snapshot vivo (`team_records`) | `_live_team` → `HTTPException(404)` direto |
| 422 | Papel de membro fora da receita ou receita inexistente (`TeamBindingInvalid`; mensagem carrega os papéis válidos), membro apontando expert inexistente/excluído (`UnknownTeamMembers`), lead fora dos membros (`LeadNotMember`) | `_validate_team` → `CatalogValidationError` via `catalog_errors()` |
| 404 | Linha deixou de estar viva entre a leitura e a escrita (delete concorrente) | `repository.update_team` → `CatalogEntryNotFound` via `catalog_errors()` |
| 409 | `CatalogSlugConflict` — mapeado por `catalog_errors()`, porém não alcançável neste endpoint (slug imutável) | port `CatalogRepository` (só no create) |
| 503 | `state.catalog_writes` ou `state.catalog_snapshot` ausentes (sem banco) | `get_write_service` / `get_snapshot_loader` |

---


## #16 `DELETE /squad/teams/{slug}` — delete_team (catalog.py)

### Propósito
Exclui um time do catálogo de forma **lógica** (DD-5/SQCP-16): grava `deleted_at` na linha viva, nunca faz `DELETE` físico. Autentica pelo `require_owner` (o `x-user-sub` vira `updated_by_sub` da auditoria) e delega a `CatalogWriteService.delete_team`, que apenas repassa ao repositório — não há validação de conteúdo nem "time em uso". Toca o banco (um `UPDATE` mais o bump da `catalog_version` na mesma transação); não toca LLM. Responde **204 sem corpo**.

### Contrato de requisição/resposta
**Entrada**
- Path params: `slug: str` (o identificador do time na URL — não é rederivado de nome nenhum)
- Headers de identidade: `require_owner` exige `x-tenant-id` **e** `x-user-sub` (ambos não vazios; tenant precisa ser um UUID canônico). Ausentes/ilegíveis → 401. Só o `user_sub` é usado aqui, como `actor_sub`.
- Body: nenhum

**Saída**
- Status / media type: `204 No Content`, sem corpo
- Corpo/frames: nenhum (não há "time excluído" a devolver)

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router.delete_team
    participant Auth as require_owner
    participant Dep as get_write_service (AppState)
    participant CE as catalog_errors()
    participant Svc as CatalogWriteService
    participant Repo as CatalogRepository (persistence)

    R->>Auth: resolve SessionOwner
    alt headers ausentes/ilegíveis
        Auth-->>R: HTTPException 401
    end
    R->>Dep: obtém catalog_writes
    alt serviço não montado (sem banco)
        Dep-->>R: HTTPException 503
    end
    R->>CE: with catalog_errors()
    CE->>Svc: delete_team(slug, actor_sub=owner.user_sub)
    Svc->>Repo: delete_team(slug, actor_sub)
    Note over Repo: begin() → _bump_version (catalog_version += 1)<br/>UPDATE ... SET deleted_at=now() WHERE slug=? AND deleted_at IS NULL<br/>(persistência no Postgres, externa à API)
    alt rowcount == 0 (linha viva inexistente)
        Repo-->>CE: CatalogEntryNotFound (bump desfeito no rollback)
        CE-->>R: HTTPException 404
    else sucesso
        Repo-->>Svc: None
        Svc-->>R: None
        R-->>R: Response(status_code=204)
    end
```

### Invariantes e decisões de projeto
- **Exclusão lógica, não física (DD-5/SQCP-16).** O repositório faz `UPDATE ... SET deleted_at = func.now()` filtrando `deleted_at IS NULL`; jamais um `DELETE`. Motivo: sessões históricas resolvem o time por **texto/slug** (SQCP-17); apagar a linha quebraria o histórico. Por isso `delete_team` no caso de uso **não** tem regra de "time em uso" — excluir nunca invalida uma sessão passada.
- **Atomicidade escrita+versão (DD-2).** O soft-delete corre dentro de `session.begin()` e chama `_bump_version` (um `INSERT ... ON CONFLICT DO UPDATE version = version + 1`) na **mesma transação**. O contador é o que faz outras tasks do Fargate perceberem a mudança e rebuildarem o `Registry` (SQCP-07); se o bump não commitasse junto, a exclusão sumiria do banco sem ninguém perceber até o próximo deploy.
- **404 se não há linha viva (não 403).** `rowcount == 0` — slug inexistente ou já excluído logicamente — levanta `CatalogEntryNotFound` **dentro** do `begin()`, o que faz rollback e desfaz o bump: nada mudou, a versão não sobe. Reexcluir uma linha já morta é 404, porque "para o catálogo ela não existe mais".
- **Slug volta a ficar livre.** O índice único é **parcial** (`slug WHERE deleted_at IS NULL`), então após o soft-delete um novo `create_team` pode reusar o mesmo slug, enquanto a linha antiga permanece resolvível para as sessões que a referenciam.
- **Auditoria exige identidade (SQCP-15).** `actor_sub = owner.user_sub` alimenta `updated_by_sub`; por isso o caminho HTTP recusa `None` (401 sem headers). `None` é reservado ao seed, que não tem usuário.
- **Sem persistência → 503, não 500.** `get_write_service` faz `getattr(state, "catalog_writes", None)`; serviço ausente (processo sem banco) é condição do processo, não do pedido, e vira 503.
- **204 sem corpo é o contrato certo.** Não existe recurso "time excluído" a retornar; a rota devolve um `Response(status_code=204)` puro.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 204 | Time vivo marcado com `deleted_at`; `catalog_version` incrementada | `delete_team` (Response direta) |
| 401 | `x-tenant-id`/`x-user-sub` ausentes, vazios ou tenant não-UUID | `require_owner` (auth.py) |
| 404 | Nenhuma linha viva com esse `slug` (inexistente ou já excluído) → `CatalogEntryNotFound` | Repositório (`rowcount == 0`) → `catalog_errors()` |
| 409 | `CatalogSlugConflict` — mapeado por `catalog_errors()`, mas o soft-delete não o levanta (só `create` colide slug); não alcançável neste handler | `catalog_errors()` |
| 503 | `catalog_writes` não montado no `AppState` (sem banco de escrita) | `get_write_service` |
| 422 | Corpo/params malformados — não aplicável: rota sem body e `slug` é `str` livre | FastAPI (teórico) |

---


## #17 `POST /squad/experts` — create_expert (catalog.py)

### Propósito
Cria um expert (agente) no catálogo persistido e devolve **201** com o slug derivado do nome. Valida o corpo como Pydantic na borda (422 do FastAPI), monta um `ExpertRecord` sobre os defaults (criação, `base=None`), deriva o slug do nome no servidor (SQCP-02) e aplica a regra de persona obrigatória (SQCP-10/F2) antes da primeira escrita. Toca o banco (repositório de catálogo, que bumpa a versão do holder); **não** toca LLM.

### Contrato de requisição/resposta
**Entrada**
- Path params: nenhum
- Headers de identidade: `require_owner` exige `x-tenant-id` **e** `x-user-sub` (injetados pelo gateway); ausentes/ilegíveis → 401. Só o `user_sub` é usado adiante, como `actor_sub` da auditoria `created_by_sub`.
- Body: `ExpertWriteRequest` (camelCase, `protected_namespaces=()` para permitir `model`)
  - `name: str` (nome de exibição; origem do slug)
  - `description: str`
  - `personaMd: str` — corpo markdown, o PROMPT do agente (obrigatório no schema; persona só-espaço é recusada na regra de negócio, não aqui)
  - `archetype: Archetype = "expert"`
  - `traits: list[str] = []` (mapeado para `AgentSpec.tensions`)
  - `methods: list[ExpertMethodPayload] = []`, cada item `{ slug: str, note: str = "" }`
  - `datasets: bool = False`
  - `model: str | None = None`
  - Campos extras (ex.: `id`/`slug` que o front mande por hábito) são ignorados pelo Pydantic — o cliente não escolhe slug.

**Saída**
- Status / media type: `201 application/json`
- Corpo: `ExpertWriteResponse`
  - `id: str` — o slug DERIVADO no servidor
  - `name: str` (o `title` gravado, caindo no slug)
  - `description: str`
  - `personaMd: str`
  - `archetype: Archetype`
  - `traits: list[str]`
  - `methods: list[ExpertMethodPayload]`
  - `datasets: bool`
  - `model: str | None`
  - Observação: a resposta é remontada a partir do `record` em memória (`_expert_response(slug, record)`), não de um re-`GET` do catálogo.

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router create_expert
    participant Auth as require_owner
    participant Dep as get_write_service (AppState)
    participant Err as catalog_errors (ctx)
    participant Svc as CatalogWriteService
    participant Repo as CatalogRepository (port)

    R->>Auth: resolve identidade (x-tenant-id, x-user-sub)
    alt headers ausentes/ilegíveis
        Auth-->>R: HTTPException 401
    end
    Auth-->>R: SessionOwner(tenant_id, user_sub)
    R->>Dep: get_write_service(state)
    alt state.catalog_writes ausente
        Dep-->>R: HTTPException 503
    end
    Dep-->>R: CatalogWriteService
    Note over R: _expert_record(payload, slug="", base=None)<br/>monta AgentSpec + ExpertRecord (dossiers=[])
    R->>Err: with catalog_errors()
    Err->>Svc: create_expert(record, actor_sub=user_sub)
    Note over Svc: catalog_slug(expert_display_name) — slugify puro<br/>slug vazio → InvalidCatalogName
    Note over Svc: _with_expert_slug: name da spec := slug
    Note over Svc: validate_expert_record — persona_md.strip()<br/>vazio → PersonaRequired
    Svc->>Repo: create_expert(prepared, actor_sub)
    Note right of Repo: escrita + bump de versão no Postgres<br/>slug vivo já tomado → CatalogSlugConflict
    Repo-->>Svc: ok
    Svc-->>Err: slug derivado
    Note over Err: traduz exceção→HTTP (422/409/404)
    Err-->>R: slug
    R-->>R: _expert_response(slug, record) → 201
```

### Invariantes e decisões de projeto
- **Slug nasce do nome, no servidor** (SQCP-02): não há campo de slug no request; `catalog_slug` reusa o `slugify` puro do domínio (ASCII, minúsculas, hífens, `SLUG_MAX_WORDS=12`). `_with_expert_slug` sobrescreve `spec.name` com o slug, tornando irrelevante qualquer valor que o cliente tenha mandado nesse campo.
- **Nome que não gera slug** (`"@#$%"`, só espaço/pontuação/emoji) → `InvalidCatalogName` (422), evitando um registro com slug vazio que o índice único parcial aceitaria uma única vez.
- **Persona obrigatória** (SQCP-10/F2): validada no caso de uso (`validate_expert_record`), com `.strip()` — persona só de espaços conta como ausente. Fica no caso de uso, e não no schema, de propósito, para a mensagem ser idêntica no create e no update.
- **Criação usa `base=None`**: `_expert_record` monta um `AgentSpec` novo com `dossiers=[]` (na criação não há linha viva de onde preservá-los); no update é que `dossiers` vêm da spec existente.
- **Validação antes da primeira escrita**: slug + persona são checados antes de chamar o repositório, para não deixar um create parcialmente aplicado nem a versão do catálogo bumpada à toa.
- **Auditoria não aceita `None` no caminho HTTP** (SQCP-15): `actor_sub` vem do `require_owner`; `None` é reservado ao seed.
- **Escrita indisponível é 503, não 500**: `get_write_service` usa `getattr(state, "catalog_writes", None)`; sem serviço (sem banco), 503 — condição do processo, não do pedido.
- **Resposta não é re-lida do catálogo**: montada do `record` em memória; o holder versionado só refletiria a escrita numa request seguinte, então devolver o detalhe resolvido aqui seria arriscar dado velho com cara de fresco (o front refaz o `GET`).
- **`ExpertInUse`/binding não se aplicam à criação de expert**: aquelas regras são de exclusão de expert e de escrita de time; aqui só rodam derivação de slug e persona.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 201 | Expert criado; corpo `ExpertWriteResponse` com `id`=slug derivado | `create_expert` (handler) |
| 401 | `x-tenant-id`/`x-user-sub` ausente, vazio ou tenant ilegível | `require_owner` / `_canonical_tenant` |
| 422 | Corpo malformado (campos faltando/tipo errado) | Validação Pydantic do FastAPI (borda) |
| 422 | Nome não gera slug (`InvalidCatalogName`) | `catalog_slug` → `CatalogValidationError` → `catalog_errors` |
| 422 | Persona vazia/só espaços (`PersonaRequired`) | `validate_expert_record` → `CatalogValidationError` → `catalog_errors` |
| 409 | Slug derivado colide com expert vivo (`CatalogSlugConflict`) | `CatalogRepository.create_expert` (índice único) → `catalog_errors` |
| 503 | `catalog_writes` ausente no `AppState` (sem persistência) | `get_write_service` |

Observação: os ramos 409-`ExpertInUse` e 404-`CatalogEntryNotFound` existem no `catalog_errors()` compartilhado, mas não são alcançáveis por esta rota de criação de expert (pertencem à exclusão de expert e às rotas com slug de URL, respectivamente).

---


## #18 `PUT /squad/experts/{slug}` — update_expert (catalog.py)

### Propósito
Atualiza um expert vivo do catálogo, identificado pelo `slug` da URL — que é **preservado como identidade**, jamais rederivado do novo nome (SQCP-02). Antes de gravar, lê a linha viva do snapshot (`_live_expert`) e **sobrepõe** nela só os campos do formulário, para não apagar em silêncio o que a tela não edita (`dossiers`). Não toca LLM; escreve no Postgres via `CatalogWriteService`/`CatalogRepository`, que bumpam a versão do catálogo (DD-2).

### Contrato de requisição/resposta
**Entrada**
- Path params: `slug: str` (identifica a linha viva; imutável).
- Headers de identidade: `x-tenant-id` + `x-user-sub` (via `require_owner`). Ambos obrigatórios — sem eles, 401 antes de qualquer escrita; `x-user-sub` alimenta `updated_by_sub` na auditoria (SQCP-15).
- Body: `ExpertWriteRequest` (camelCase, corpo Pydantic — malformado morre com 422 do FastAPI na borda):
  - `name: str`
  - `description: str`
  - `personaMd: str` (o prompt markdown do agente; obrigatório no schema, e persona só de espaços é recusada depois pela regra de negócio)
  - `archetype: Archetype = "expert"`
  - `traits: list[str] = []`
  - `methods: list[ExpertMethodPayload] = []` (cada um `{slug: str, note: str = ""}`)
  - `datasets: bool = False`
  - `model: str | None = None`
  - Sem campo de slug — um `id`/`slug` que o front mande é ignorado (Pydantic `extra` no default).

**Saída**
- Status / media type: `200 application/json`.
- Corpo: `ExpertWriteResponse` — `id: str` (o slug da URL, preservado), `name`, `description`, `personaMd`, `archetype`, `traits: list[str]`, `methods: list[{slug, note}]`, `datasets: bool`, `model: str | None`. O corpo é montado do record recém-gravado (`_expert_response`), não de um re-`GET`.

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant R as Router.update_expert
    participant Auth as require_owner
    participant Svc as get_write_service
    participant Ld as get_snapshot_loader
    participant Snap as SnapshotLoader
    participant CW as CatalogWriteService
    participant Repo as CatalogRepository
    R->>Auth: resolve identidade (x-tenant-id/x-user-sub)
    alt headers ausentes/inválidos
        Auth-->>R: HTTPException 401
    end
    Auth-->>R: SessionOwner(user_sub)
    R->>Svc: catalog_writes do AppState
    alt sem serviço (sem banco)
        Svc-->>R: HTTPException 503
    end
    R->>Ld: catalog_snapshot do AppState
    alt sem loader
        Ld-->>R: HTTPException 503
    end
    R->>Snap: _live_expert(slug) -> await loader()
    Note right of Snap: lê snapshot vivo do Postgres (adapter)
    alt slug ausente do snapshot
        Snap-->>R: HTTPException 404
    end
    Snap-->>R: ExpertRecord base
    R->>R: _expert_record(payload, slug=slug, base) — sobrepõe form, preserva dossiers
    R->>CW: update_expert(slug, record, actor_sub) [catalog_errors]
    R->>R: _with_expert_slug (name := slug)
    R->>R: validate_expert_record (persona não-vazia)
    alt persona só espaços
        CW-->>R: PersonaRequired -> 422
    end
    CW->>Repo: update_expert(slug, record, actor_sub)
    Note right of Repo: UPDATE linha viva + bump da versão no Postgres
    alt linha viva não existe (corrida)
        Repo-->>R: CatalogEntryNotFound -> 404
    end
    Repo-->>CW: ok
    CW-->>R: slug
    R-->>R: _expert_response -> 200 application/json
```

### Invariantes e decisões de projeto
- **Slug = identidade estável.** O `slug` vem da URL e é imutável no update (SQCP-02); dentro do serviço `_with_expert_slug` reescreve `spec.name := slug`, tornando irrelevante qualquer nome que o cliente mande nesse campo. Renomear troca o `title`, nunca a identidade que as sessões históricas guardam por texto (SQCP-17).
- **Lê a linha viva antes de gravar.** `_live_expert(loader, slug)` usa `get_snapshot_loader` (o snapshot vivo, não o `Registry` — o registry omitiria times/experts com binding inválido, e é justamente o quebrado que o usuário precisa abrir para consertar). Slug ausente do snapshot → 404 aqui mesmo, com o mesmo corpo que o repositório produziria (`CatalogEntryNotFound("expert", slug)`).
- **Overlay preserva o não-editado.** `_expert_record` monta o `AgentSpec` com os campos do formulário mas herda `dossiers` do `base.spec` — montar só com o corpo apagaria o repertório que o corpus deu ao agente, uma perda de dado silenciosa que só apareceria na execução.
- **Validação em duas bordas.** Corpo malformado → 422 do FastAPI antes da regra de negócio. Persona só de espaço em branco → 422 via `PersonaRequired`, e de propósito **não** é validada no schema: a mensagem é a mesma no create e no update (`validate_expert_record` roda dentro do serviço).
- **503, não 500, sem persistência.** `get_write_service`/`get_snapshot_loader` usam `getattr` no `AppState`; sem `catalog_writes`/`catalog_snapshot` (sem banco) → 503 — indisponibilidade do processo, não erro do pedido.
- **Identidade obrigatória (SQCP-15).** `require_owner` → 401 se faltar `x-tenant-id`/`x-user-sub`, ou se o tenant não for um UUID canônico; a auditoria `updated_by_sub` não pode receber `None` num caminho HTTP.
- **`ExpertInUse` (409) não se aplica aqui.** É regra da exclusão (SQCP-18), não do update — atualizar um expert membro de time é permitido.

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| 200 | Update aplicado; devolve o expert gravado com `id`=slug | `update_expert` / `_expert_response` |
| 401 | `x-tenant-id`/`x-user-sub` ausente ou tenant não-UUID | `require_owner` (auth.py) |
| 422 | Body inválido (ex.: `personaMd` faltando, `archetype` fora do enum, tipos errados) | Validação Pydantic do FastAPI |
| 422 | Persona vazia/só espaços (`PersonaRequired`, subclasse de `CatalogValidationError`) | `validate_expert_record` → `catalog_errors` |
| 404 | Slug sem linha viva no snapshot (checagem do handler, antes da escrita) | `_live_expert` |
| 404 | Linha viva sumiu entre o snapshot e o UPDATE — ex.: excluída em paralelo (`CatalogEntryNotFound`) | `CatalogRepository.update_expert` → `catalog_errors` |
| 409 | `CatalogSlugConflict` — mapeado defensivamente por `catalog_errors`, mas o update não rederiva slug, então não ocorre neste caminho na prática | `catalog_errors` |
| 503 | Sem `catalog_writes` (escrita) ou `catalog_snapshot` (leitura) no `AppState` — sem banco | `get_write_service` / `get_snapshot_loader` |

---


## #19 `DELETE /squad/experts/{slug}` — delete_expert (catalog.py)

### Propósito
Exclui **logicamente** um expert do catálogo (grava `deleted_at`, nunca `DELETE` físico). Antes de tocar o banco, aplica a invariante de integridade referencial SQCP-18: se o expert é membro de algum time **vivo**, a exclusão é recusada com **409** nomeando os times que o bloqueiam. Não toca LLM; escreve no Postgres via o port `CatalogRepository` e bumpa o contador `catalog_version` na mesma transação. Responde **204 sem corpo**.

### Contrato de requisição/resposta
**Entrada**
- Path params: `slug: str` (o identificador do expert no catálogo).
- Headers de identidade: `require_owner` exige `x-tenant-id` e `x-user-sub` (ambos não vazios; `x-tenant-id` precisa ser um UUID canônico). Só o `user_sub` é usado adiante, como `actor_sub` da auditoria (`updated_by_sub`).
- Body: nenhum.

**Saída**
- Status / media type: `204 No Content`, sem corpo (`Response(status_code=204)`).
- Corpo/frames: nenhum. Erros usam `{"detail": <mensagem>}`, e a mensagem carrega o dado que o erro transporta (a lista de times no 409).

### Diagrama de sequência (interno à API)
```mermaid
sequenceDiagram
    autonumber
    participant H as delete_expert (catalog.py)
    participant Auth as require_owner
    participant Dep as get_write_service (AppState)
    participant Err as catalog_errors()
    participant Svc as CatalogWriteService
    participant Snap as load_snapshot (SnapshotLoader)
    participant Repo as CatalogRepository

    H->>Auth: resolve SessionOwner (x-tenant-id / x-user-sub)
    Auth-->>H: SessionOwner(tenant_id, user_sub) | 401
    H->>Dep: get_write_service(state)
    Dep-->>H: CatalogWriteService | 503 (sem catalog_writes)
    H->>Err: with catalog_errors()
    Err->>Svc: delete_expert(slug, actor_sub=owner.user_sub)
    Svc->>Snap: await load_snapshot()
    Note over Snap: snapshot vivo do catálogo (inclui times com binding inválido)
    Snap-->>Svc: snapshot (snapshot.teams)
    Svc->>Svc: teams_using_expert(slug, snapshot.teams)
    alt expert é membro de time vivo
        Svc-->>Err: raise ExpertInUse(slug, teams)
        Err-->>H: HTTPException 409 (detail nomeia os times)
    else livre
        Svc->>Repo: delete_expert(slug, actor_sub)
        Note over Repo: _soft_delete: bump catalog_version + UPDATE deleted_at=now() WHERE deleted_at IS NULL, na MESMA transação
        alt nenhuma linha viva (rowcount 0)
            Repo-->>Err: raise CatalogEntryNotFound("expert", slug)
            Err-->>H: HTTPException 404
        else excluído
            Repo-->>Svc: ok
            Svc-->>H: None
            H-->>H: Response 204 (sem corpo)
        end
    end
```

### Invariantes e decisões de projeto
- **SQCP-18 — expert em uso não é excluído (integridade referencial):** `service.delete_expert` carrega o snapshot vivo e chama `teams_using_expert(slug, snapshot.teams)`, que devolve os **nomes de exibição** (`manifest.title` caindo no slug do time) de todo time cujo `members[].agent == slug`, ordenados. Se a tupla não é vazia, levanta `ExpertInUse(slug, teams)` **antes** de qualquer escrita — o expert não chega a receber `deleted_at` nem a bumpar a versão.
- **A mensagem do 409 nomeia os times:** `ExpertInUse` monta `"o expert '{slug}' não pode ser excluído: é membro de {times} — remova-o desse(s) time(s) antes"`. São nomes de exibição, não slugs, porque é o que o usuário vê na tela; sem essa lista o usuário teria de caçar manualmente em qual time o expert está.
- **A fonte da lista é o snapshot, não o `Registry`:** deliberado — o registry **omite** times com binding inválido (tolerância do DD-3), mas um time omitido continua vivo e continua referenciando o expert. Deletar o expert porque o único time que o usa está temporariamente inválido é justamente o dado que se perderia em silêncio.
- **Não há FK entre as tabelas:** o bloqueio é regra do caso de uso, não do banco. `catalog_experts` e `catalog_teams` não têm FK entre si (o slug nem é único na tabela inteira), então o port `delete_expert` não tem noção alguma de "em uso" — quem decide é `application/catalog_write`.
- **Exclusão lógica (DD-5/SQCP-16):** o adapter faz `_soft_delete` — `UPDATE ... SET deleted_at=now(), updated_by_sub=actor_sub, updated_at=now() WHERE slug=slug AND deleted_at IS NULL`. Nunca `DELETE`. A linha excluída continua resolvível para sessões históricas que referenciam o expert por texto.
- **Versionamento atômico (DD-2):** `_soft_delete` roda `_bump_version` (INSERT ... ON CONFLICT DO UPDATE em `catalog_version`, `version = version + 1`) e o UPDATE na **mesma** transação. Se o soft-delete não achar linha viva (`rowcount == 0`), a transação levanta `CatalogEntryNotFound` e a versão **não** sobe. O bump é o que faz outras tasks do Fargate perceberem a mudança e rebuildarem o registry (SQCP-07).
- **404 ≠ 409:** um slug inexistente/já excluído dá 404 ("recarregue a lista"); um expert em uso dá 409 ("remova dos times"). O front trata os dois de formas distintas, e por isso os `except` são separados no `catalog_errors()`.
- **Identidade obrigatória (SQCP-15):** `actor_sub` sai do `require_owner` — a auditoria `updated_by_sub` não pode receber `None` num caminho HTTP (`None` é do seed, que não tem usuário). Sem identidade utilizável, 401 antes de qualquer leitura de snapshot.
- **503 quando não há escrita:** `get_write_service` devolve 503 (não 500) se o `AppState` não tem `catalog_writes` montado — indisponibilidade do processo (sem banco), não erro do pedido.
- **Ordem dos `except` em `catalog_errors()`:** `ExpertInUse` (409) e `CatalogSlugConflict` (409) são ramos irmãos e ambos precedem `CatalogEntryNotFound` (404); `CatalogValidationError` (422) não ocorre neste handler (não há corpo a validar).

### Matriz de erros/status
| Código | Condição | Origem |
|---|---|---|
| `204` | Expert vivo, não é membro de nenhum time vivo — soft-delete aplicado e versão bumpada | `delete_expert` retorna `Response(204)` |
| `401` | `x-tenant-id`/`x-user-sub` ausentes/vazios, ou tenant não é UUID canônico | `require_owner` / `_canonical_tenant` |
| `404` | Não há linha **viva** com esse slug (inexistente ou já excluído logicamente) | `CatalogEntryNotFound` (`_soft_delete`, rowcount 0) → `catalog_errors()` |
| `409` | Expert é membro de ao menos um time vivo (SQCP-18); detail nomeia os times | `ExpertInUse` (`CatalogWriteService.delete_expert`) → `catalog_errors()` |
| `503` | Serviço de escrita do catálogo não montado no `AppState` (sem banco) | `get_write_service` |

---

