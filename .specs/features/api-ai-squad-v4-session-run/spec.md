# api-ai-squad-v4 — criar sessão em `POST /squad/v1/session`

Escopo: **Medium** (uma rota compat sobre o `StartRun` que já existe; design inline).

## Contexto

O front cria a sessão do squad com `createSquadSession()` (`apps/web/src/features/aira-squad/lib/
squad-engine.ts`) → `POST /squad/v2/sessions` do legado `apps/api-ai-squad`
(`src/v2/routes/sessions.py:384`), que grava em `crew.sessions` e dispara o motor do demo numa
thread. O v4 ganha a mesma criação, mas executando pelo **módulo de orquestração do v4**
(`StartRunUseCase`: cria o `orch_run` em `QUEUED`, o worker executa) — e no caminho novo
`/squad/v1/session` (padrão dos compat de sessão: `/squad/v1/session/triage`).

Contrato do legado (mantido):

```json
// request — campo desconhecido → 422 (extra="forbid"; ex.: `models`, `hitl`)
{"challenge": "…", "squad": "<slug>", "client_key": "squad::desafio"}   // client_key opcional
// 200 — criada
{"session_id": "…", "status": "running"}
// 200 — sessão VIVA com o mesmo client_key no tenant
{"session_id": "…", "status": "running|awaiting", "reused": true}
```

## Decisões (usuário, 09/10/2026)

- **D-1 Caminho** `POST /squad/v1/session`; o v4 não serve `/squad/v2/sessions`. Fora do OpenAPI.
- **D-2 `client_key` só reusa sessão VIVA** (paridade com o legado): run ativo
  (`QUEUED`/`RUNNING`/`WAITING_HUMAN`) do mesmo tenant com a mesma chave → devolvido com
  `reused: true`; se o anterior terminou, nasce um run novo. Sem migration: o run nasce com
  `Idempotency-Key = session:<sha256(client_key)>:<uuid novo>` (cabe nos 255 do StartRun mesmo com
  desafio longo; o `client_request_id` UNIQUE continua único) e a busca é por prefixo
  `<tenant>:session:<sha256>:` entre os runs ativos.
- **D-3 Só backend.** O front segue em `/squad/v2` (stream/cancel/rerun do legado usam o id de 12
  hex; trocar só a criação quebraria o acompanhamento ao vivo).

## Mapeamento

| Legado | v4 |
|---|---|
| `squad` → `loader.load_squad` (404 se não existe) | `workflow_key = squad` → `WorkflowRepository.get_active` (tenant primeiro) — 404 `not_found` |
| `challenge` | `input = {"challenge": <strip>}` (`CHALLENGE_KEY`, lido de volta por `GET /squad/v1/session`) |
| tenant de `get_resolved_tenant_id` | `principal.tenant_id` (`WritePrincipal`, escopo `runs:write`) |
| `session_id` 12 hex | `orch_run.id` (UUID string) |
| `status` | `legacy_status(run.status)` — `QUEUED` sai `running` |
| teto `CREW_MAX_CONCURRENT_SESSIONS` → 429 | **não há**: o v4 enfileira e os workers drenam (SPEC_DEVIATION) |
| `hitl=False` | o motor do v4 decide pausas humanas pelo workflow; não há campo `hitl` |

## Requisitos

| ID | Requisito |
|---|---|
| SRUN-01 | `POST /squad/v1/session` `{challenge, squad}` → 200 `{session_id, status:"running"}`; o run nasce `QUEUED` com `input={"challenge": …}` no tenant do principal, e o worker é avisado |
| SRUN-02 | Sem token → 401; sem `runs:write` → 403 |
| SRUN-03 | `challenge` vazio/só espaços → 422; campo desconhecido → 422; `squad`/`challenge` ausentes → 422 |
| SRUN-04 | `squad` sem versão publicada visível ao tenant → 404 |
| SRUN-05 | `client_key` com run ATIVO do mesmo tenant → 200 `{session_id, status, reused:true}` sem criar run |
| SRUN-06 | `client_key` cujo run anterior terminou → run novo; mesmo `client_key` em outro tenant não colide |
| SRUN-07 | `POST /squad/v2/sessions` não servido (404); rota fora do OpenAPI |

## Implementação

| Camada | Arquivo |
|---|---|
| Domínio | `domain/session_run.py` — `session_key_prefix(client_key)`, `session_idempotency_key(client_key, nonce)` |
| Porta outbound | `RunRepository.find_active_by_client_request_prefix(prefix)` (SQL + fake) |
| Porta inbound | `ports/inbound/runs.py` — `StartSessionCommand`, `StartSessionResult`, `StartSession` |
| Caso de uso | `use_cases/start_session.py` — `StartSessionUseCase(uow_factory, start_run, ids)` (compõe o `StartRun`) |
| Wiring | `bootstrap/container.py` + `OrchestrationApi.start_session` |
| Router | `interfaces/http/compat_session_run_router.py` (`PATH`), em `main.compat_routers()` |
| Testes | `tests/unit/orchestration/application/use_cases/test_start_session.py`, `tests/e2e/test_session_run.py` |

## Rastreabilidade

| Requisito | Status |
|---|---|
| SRUN-01..07 | ✅ unit `test_start_session.py` (9) + e2e `test_session_run.py` (12); `make lint`/`make typecheck` verdes |

## Desvios registrados (SPEC_DEVIATION)

- **Sem 429.** O legado limitava sessões simultâneas por processo; o v4 enfileira (`QUEUED`) e os workers drenam.
- **404 no idioma do v4** (`workflow <slug> not found`), não `time '<slug>' não encontrado`.


> **Renomeado em 09/10/2026:** `/squad/v1/session/run…` → `/squad/v1/sessions…` → `/squad/v1/session…` (o `POST` cria na mesma coleção que o `GET /squad/v1/session` lista; ações sob `/sessions/{id}/…`). O caminho antigo responde 404.
