# api-ai-squad — Catálogo de Endpoints

> Levantamento derivado **exclusivamente do código-fonte** de `apps/api-ai-squad`
> (`src/adapters/http/routes/*` + montagem em `src/main.py`). Nenhum documento externo
> foi usado como fonte.

## Como as rotas são montadas

`src/main.py:create_app()`:

- `health.router` é montado **na raiz** (para ALB/gateway).
- `health.info_router` e todos os demais módulos são montados com **prefixo `/squad`**:
  `analyze, squad, work, deliverable, teams, catalog, sessions`.
- **Sem CORS** no serviço: o `api-gateway` cuida de CORS na borda e proxia `/squad` por
  identidade (Bearer → headers `x-tenant-id` + `x-user-sub`).
- **GZip** nas respostas normais, **nunca** no SSE (`SSEAwareGZipMiddleware`).

## Convenções transversais

| Aspecto | Detalhe |
|---|---|
| **Identidade** | `require_owner` extrai `SessionOwner` de `x-tenant-id` + `x-user-sub` (tenant canonizado p/ UUID). Rotas de catálogo de **leitura** não exigem identidade; as de **escrita** e as de **sessão** exigem. |
| **Streaming (SSE)** | Toda rota que envolve LLM/execução responde `text/event-stream` e devolve **200 + `event: error`** em falha (o erro viaja no corpo do stream). |
| **JSON** | Rotas de leitura de catálogo/sessão respondem JSON e podem devolver 401/404/503 "de verdade". |
| **Propriedade (SQSP-09)** | Sessão de outro dono responde **404 (nunca 403)** — "não é seu" e "não existe" são indistinguíveis de fora, pois o `session_id` é adivinhável. |
| **Persistência ausente** | Boot parcial / sem banco → **503** (nunca degradar em silêncio para disco). |
| **Catálogo vivo (T22)** | Escritas e execuções leem uma `CatalogView` versionada (`SELECT catalog_version` por request), não o retrato de boot. |

---

## Endpoints na raiz (ALB/gateway)

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 1 | `GET` | `/health` | `health.py` | — | JSON | **Liveness**: `{"status":"ok"}`. Não força boot (sem `AppState`). |
| 2 | `GET` | `/health/ready` | `health.py` | — | JSON | **Readiness**: 200 se `app.state.deps` existe (boot ok), senão **503**. Não toca LLM. |

## Endpoints sob `/squad`

### Diagnóstico

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 3 | `GET` | `/squad/health` | `health.py` (`info_router`) | `AppState` | JSON | **Health informativo** (FR-HTTP-2): prova que o boot funcionou; devolve `provider` ativo, `config_path` e a lista de `teams` do **catálogo vivo**. |

### Ciclo de vida da sessão (motor LangGraph, SSE)

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 4 | `POST` | `/squad/sessions/analyze` | `analyze.py` | `require_owner` | **SSE** | **EP-1 Triagem** (FR-HTTP-3): recebe o `challenge`, **cunha o `session_id`** (= chave de checkpoint e pasta), roda `run_triage` (prompt + 1 chamada de LLM + guardrail `resolve_choice`) e emite o roteiro "Análise". `result` = `Roteiro` + `analysis` (`selected` ou `options`). |
| 5 | `POST` | `/squad/sessions/{session_id}/select-squad` | `squad.py` | `require_owner` | **SSE** | **EP-2 Seleção** (FR-HTTP-4): confirma o `team` escolhido pelo humano (quando EP-1 devolveu ambiguidade). Valida contra o **catálogo vivo** (404 se time desconhecido), grava `team_slug` na sessão e narra o roteiro de seleção. |
| 6 | `POST` | `/squad/sessions/{session_id}/plan` | `work.py` | `require_owner` | **SSE** | **EP-3 Execução** (FR-HTTP-5): prepara **e conduz** a sessão real (`start_team_session` via `sse_drive`) — fases, consolidação, designer, gates. Ao bater um HITL (`interrupt()`), emite `event: interrupt` e fecha. Status final gravado pelo `_stream_tracked` (default pessimista `error`). |
| 7 | `POST` | `/squad/sessions/{session_id}/resume` | `work.py` | `require_owner` | **SSE** | **EP-4 Retomada** (FR-HTTP-6): recompila do checkpoint (`start_resume_session`) e injeta a resposta humana via `sse_resume`. `session_id` (path) = `thread_id`/pasta. |
| 8 | `GET` | `/squad/sessions/{session_id}/deliverable` | `deliverable.py` | `require_owner` | JSON | **EP-5 Entregável** (FR-HTTP-7): o trabalho do squad como `Roteiro` (etapas concluídas **com** markdown), montado de `ai_squad.session_artifacts` ordenado por fase. **404** se não for do dono; **503** sem persistência. |

### Biblioteca de sessões

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 9 | `GET` | `/squad/sessions` | `sessions.py` | `require_owner` | JSON | **EP-8** (SQSP-07): sessões **do usuário autenticado**, escopadas por `tenant_id` **+** `user_sub`, ordenadas por `created_at DESC`. Sem repositório → **503**. |

### Catálogo — leitura de times

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 10 | `GET` | `/squad/teams` | `teams.py` | — | JSON | **EP-6** (SQTR-01): times do catálogo como resumo (`id`, `name`, `mission`, `leadTitle`, `memberCount`) para o menu da home. Lê o holder versionado. |
| 11 | `GET` | `/squad/teams/{slug}` | `teams.py` | — | JSON | **EP-7** (SQTR-02): detalhe de um time. **404** se ausente do catálogo. |

### Catálogo — leitura de experts e receitas

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 12 | `GET` | `/squad/experts` | `catalog.py` | — | JSON | Todos os experts vivos — **inclusive os fora de time**. Sem identidade obrigatória (catálogo é igual p/ todos). |
| 13 | `GET` | `/squad/recipes` | `catalog.py` | `AppState` | JSON | Receitas do corpus com os **papéis** de cada uma (A1). Read-only (receita vive fora do banco); alimenta o formulário de time. |

### Catálogo — escrita de times (CRUD)

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 14 | `POST` | `/squad/teams` | `catalog.py` | `require_owner` | JSON | **SQCP-09**: cria time; **201** com slug derivado do nome. |
| 15 | `PUT` | `/squad/teams/{slug}` | `catalog.py` | `require_owner` | JSON | **SQCP-02**: atualiza; o slug é o da URL e **não** é rederivado (renomear troca rótulo, não identidade). |
| 16 | `DELETE` | `/squad/teams/{slug}` | `catalog.py` | `require_owner` | — | **DD-5/SQCP-16**: exclusão **lógica**; **204** sem corpo. |

### Catálogo — escrita de experts (CRUD)

| # | Método | Rota | Módulo | Auth | Resp. | Descrição |
|---|--------|------|--------|------|-------|-----------|
| 17 | `POST` | `/squad/experts` | `catalog.py` | `require_owner` | JSON | Cria expert; **201** com slug derivado. |
| 18 | `PUT` | `/squad/experts/{slug}` | `catalog.py` | `require_owner` | JSON | Atualiza expert (slug preservado, como em times). |
| 19 | `DELETE` | `/squad/experts/{slug}` | `catalog.py` | `require_owner` | — | **SQCP-18**: expert membro de time vivo → **409** nomeando os times; senão **204**. |

---

## Resumo por categoria

- **Health/diagnóstico:** 3 (`#1, #2, #3`)
- **Ciclo de vida da sessão (SSE):** 4 (`#4, #5, #6, #7`)
- **Leitura de sessão/entregável (JSON):** 2 (`#8, #9`)
- **Catálogo — leitura (JSON):** 4 (`#10, #11, #12, #13`)
- **Catálogo — escrita/CRUD (JSON):** 6 (`#14`–`#19`)

**Total: 19 endpoints.**
