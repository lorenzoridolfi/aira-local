# Baseline (T0) — 2026-08-19

**Branch de trabalho**: `feat/personas-identidade-via-jwt`, criada de `origin/develop` (`76113769`).
A branch `homolog` estava 5 commits à frente de `develop`, mas **idêntica** em
`apps/api-personas-sinteticas-quali` e `apps/api-ai-squad` — só 3 arquivos de `apps/web` divergem.

## Destino das alterações não commitadas encontradas na working tree

| Arquivo | Destino |
|---|---|
| `api-ai-squad/src/models.py`, `src/tenant.py`, `tests/test_tenant_resolucao.py` | **Commitados** em `wip/squad-tenant-sem-fallback` (`60bef359`) — fora do escopo desta entrega, preservados como ponto de recuperação |
| `api-personas/.../adapters/http/auth.py` | **Mantido na working tree** — é o ponto de partida de T1/T2 (remoção do `DEFAULT_DEV_TENANT_ID`) |
| `api-personas/.../application/grupos_stream_service.py` | **Mantido na working tree** — os `print` e o `raise "…"` saem em T5 |
| `api-personas/tests/e2e/test_auth.py` | **Mantido na working tree** — 2 testes do fallback de dev já removidos ali |

Backup íntegro do diff original (antes de qualquer ação):
`~/.cache/claude-tmp/.../scratchpad/baseline/wip-homolog-20260819-125311.patch`

## Suíte — ponto de partida (working tree como acima)

```
quick  →  .venv/bin/pytest -q tests/unit tests/e2e   →  318 passed, 0 failed
full   →  .venv/bin/pytest -q                        →  320 passed, 76 skipped, 0 failed
full+DB → PERSONAS_QUALI_TEST_DB=... .venv/bin/pytest -q  →  396 passed, 0 skipped, 0 failed
```

**Zero falhas pré-existentes** — qualquer falha daqui em diante é da entrega.

⚠️ **Sem `PERSONAS_QUALI_TEST_DB` os 76 testes de integração são SKIPPED** — e são exatamente os
que cobrem T3 (SQL de `user_directory`), T4 e T7 (migration). A suíte “full” sem banco **não** é
evidência para essas tasks. O gate real desta entrega é o `full+DB`:

```bash
docker exec aira-postgres psql -U aira -d aira -c "CREATE DATABASE personas_quali_test"  # 1x
cd apps/api-personas-sinteticas-quali && \
  PERSONAS_QUALI_TEST_DB="postgresql://aira:aira@localhost:5432/personas_quali_test" \
  .venv/bin/pytest -q
```

O banco é o container `aira-postgres` do `docker-compose.yml` (aira/aira@localhost:5432), com um
database **descartável** `personas_quali_test`; o `conftest` recusa rodar contra host RDS.
