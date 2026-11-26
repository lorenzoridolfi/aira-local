# api-ai-squad-v4 — triage-script em `/squad/v1/session/triage`

Escopo: **Medium** (uma rota de leitura, sem banco). Continua `api-ai-squad-v4-library-sessions`
(§6 deixou `triage-script` de fora).

## Contexto

Ao carregar `http://localhost:5173/`, o `SquadCatalogProvider`
(`apps/web/src/features/aira-squad/lib/use-squad-catalog.tsx`) lê `GET /squad/catalog/triage-script`,
servido pelo legado `apps/api-ai-squad` (`routes/catalog.py:116` → `store_catalog.get_triage_script()`,
tabela `crew.triage_script_lines`, populada só pelo seed `alembic/catalog_seed.py:TRIAGE_SCRIPT`;
nenhuma rota escreve nela).

Corpo legado (`TriageScript` do front):

```json
{"analysis": ["..."], "match": ["..."], "finalize": ["..."], "checkpoint": "..."}
```

Templates com placeholders `{prompt}` / `{squad}` (o front interpola).

## Decisão

O `ai_crew` não tem fonte para esses textos e eles nunca foram editáveis: são copy de produto.
No padrão do v4 (hexagonal), a triagem mora no módulo **`orchestration`** (dono das sessões/runs,
como `/squad/v1/sessions`), e os templates viram **constante do domínio**
(`app/modules/orchestration/domain/triage.py`) — sem tabela, sem migration, sem porta outbound
(não há I/O). Mesma forma de LIB-05 (`/suggestion`, que é 204 fixo no v4).

## Requisitos

| ID | Rota | Saída |
|---|---|---|
| TRI-01 | `GET /squad/v1/session/triage` | 200 `{analysis, match, finalize, checkpoint}` com os textos do seed legado |

Critérios de aceite:
1. WHEN o chamador tem `runs:read` THEN SHALL devolver 200 com exatamente as chaves `analysis`,
   `match`, `finalize` (listas de string, na ordem do legado) e `checkpoint` (string).
2. Os textos SHALL ser idênticos aos do seed legado (placeholders `{prompt}`/`{squad}` preservados).
3. Sem token → 401; sem `runs:read` → 403 (como `/squad/v1/sessions`). Fora do documento OpenAPI.
4. `GET /squad/catalog/triage-script` e `GET /squad/v1/catalog/triage-script` SHALL não ser servidos pelo v4 (404).
5. Front: `TRIAGE_SCRIPT_PATH` e `getTriageScript` passam a `/squad/v1/session/triage`.

## Implementação (padrão do v4)

| Camada | Arquivo |
|---|---|
| Domínio | `orchestration/domain/triage.py` — `TriageScript` frozen + `TRIAGE_SCRIPT` |
| Porta inbound | `orchestration/application/ports/inbound/triage.py` — `GetTriageScript` |
| Caso de uso | `orchestration/application/use_cases/triage.py` — `GetTriageScriptUseCase` (exige `RUNS_READ`) |
| Wiring | `bootstrap/container.py` (`OrchestrationUseCases`) + `OrchestrationApi` em `orchestration/interfaces/http/dependencies.py` |
| Router | `orchestration/interfaces/http/compat_triage_router.py` (`PATH`, `TriageScriptOut`), em `compat_routers()` de `main.py` |
| Testes | `tests/unit/orchestration/application/use_cases/test_triage.py` + `tests/e2e/test_session_triage.py` |

## Rastreabilidade

| Requisito | Status |
|---|---|
| TRI-01 (1–4) backend | ✅ |
| TRI-01 (5) front | ✅ na árvore, não commitado |
