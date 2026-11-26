# Internalizar tipos do @aira/shared-types na api-app — Tasks

**Design**: `.specs/features/internalizar-shared-types-api-app/design.md`
**Status**: Done

> Executado em branch `refactor/api-app-internalize-shared-types` (commit `e6e4fe2`). Gates: build ✅, test ✅ 348 unit (62 arquivos), grep ✅ vazio, gateway/auth typecheck ✅. Optou-se por **1 commit atômico** cobrindo T1–T4. Nota: `pnpm install` normalizou incidentalmente o specifier de `api-auth` no lockfile (`workspace:^`→`workspace:*`), sem alterar o `package.json` do api-auth.

---

## Gate Check Commands

> Não há `TESTING.md`. Gates derivados da memória do projeto (`STATE.md` D-KCR-02), que é autoritativa:
> - `typecheck` da api-app é **vermelho no baseline** (~75 erros `Cannot find namespace 'vi'` nos `__tests__`) → **não é gate**.
> - `lint` da api-app também é vermelho no baseline → não é gate.
> - **Gate efetivo da api-app = `build` + `test` (unit, vitest).**

| Gate | Command | Baseline esperado |
| --- | --- | --- |
| build | `pnpm --filter api-app build` | verde (nest build compila `src`, prova resolução dos imports) |
| test (unit) | `pnpm --filter api-app test` | ~365 unit verdes (inclui `roles.guard.spec.ts`) |
| grep | `! grep -rq "@aira/shared-types" apps/api-app/src` | sem ocorrências |
| sanity gateway | `pnpm --filter api-gateway typecheck` | verde |
| sanity auth | `pnpm --filter api-auth typecheck` | verde |

---

## Execution Plan

### Phase 1: Criar módulos internos (Parallel OK)

```
┌→ T1 [P]
│
└→ T2 [P]
```

### Phase 2: Reescrever consumidores (Sequential)

```
T1, T2 ──→ T3
```

### Phase 3: Remover dependência + verificar (Sequential)

```
T3 ──→ T4 ──→ T5
```

---

## Task Breakdown

### T1: Criar `roles.ts` interno [P]

**What**: Criar módulo com `APP_ROLES` (const) + `AppRole` (type), verbatim do pacote original.
**Where**: `apps/api-app/src/common/roles.ts`
**Depends on**: None
**Reuses**: `packages/shared-types/src/roles.ts` (conteúdo idêntico)
**Requirement**: SHTYPES-01, SHTYPES-02

**Tools**:
- MCP: NONE
- Skill: NONE

**Conteúdo**:
```typescript
export const APP_ROLES = ['mjv-admin', 'customer-admin', 'mjv-member', 'customer-member'] as const;
export type AppRole = (typeof APP_ROLES)[number];
```

**Done when**:
- [ ] Arquivo criado com `APP_ROLES` em valores e ordem idênticos ao original
- [ ] `AppRole` exportado como `(typeof APP_ROLES)[number]`
- [ ] Sem import de `@aira/shared-types`

**Tests**: none (constante trivial; cobertura indireta via `roles.guard.spec.ts` em T3)
**Gate**: build

---

### T2: Criar `health.ts` interno [P]

**What**: Criar módulo com `healthStatusSchema` (zod) + `HealthStatus` (type), verbatim do original.
**Where**: `apps/api-app/src/common/health.ts`
**Depends on**: None
**Reuses**: `packages/shared-types/src/schemas/health.ts`; dep `zod` já em `api-app/package.json`
**Requirement**: SHTYPES-01

**Tools**:
- MCP: NONE
- Skill: NONE

**Conteúdo**:
```typescript
import { z } from 'zod';

export const healthStatusSchema = z.object({
  service: z.string(),
  status: z.enum(['ok', 'degraded', 'down']),
  timestamp: z.string().datetime(),
});

export type HealthStatus = z.infer<typeof healthStatusSchema>;
```

**Done when**:
- [ ] Arquivo criado com schema e tipo idênticos ao original
- [ ] Importa `z` de `zod` (dep existente, sem nova dependência)
- [ ] Sem import de `@aira/shared-types`

**Tests**: none (schema declarativo espelhando o original)
**Gate**: build

---

### T3: Reescrever imports dos 4 consumidores

**What**: Trocar os `import` de `@aira/shared-types` por caminhos relativos aos novos módulos, nos 4 arquivos consumidores.
**Where**:
- `apps/api-app/src/app.controller.ts` → `import type { HealthStatus } from './common/health';`
- `apps/api-app/src/common/guards/roles.guard.ts` → `import { type AppRole } from '../roles';`
- `apps/api-app/src/presentation/admin/guards/claims.helpers.ts` → `import { APP_ROLES } from '../../../common/roles';`
- `apps/api-app/src/common/guards/__tests__/roles.guard.spec.ts` → `import { APP_ROLES, type AppRole } from '../../roles';`
**Depends on**: T1, T2
**Reuses**: módulos de T1/T2; convenção de imports relativos do `src` (sem path alias)
**Requirement**: SHTYPES-01, SHTYPES-02

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] Os 4 imports apontam para os caminhos relativos corretos (apenas a linha de import muda; resto inalterado)
- [ ] `grep -rq "@aira/shared-types" apps/api-app/src` retorna vazio
- [ ] Gate build passa: `pnpm --filter api-app build`
- [ ] Gate test passa: `pnpm --filter api-app test` — ~365 unit verdes (sem deleção silenciosa; `roles.guard.spec.ts` continua validando `mjv-admin` e ordem de `APP_ROLES`)

**Tests**: unit (modifica `roles.guard.spec.ts`)
**Gate**: build + test

**Verify**:
```bash
grep -rn "@aira/shared-types" apps/api-app/src   # esperado: vazio
pnpm --filter api-app build && pnpm --filter api-app test
```

---

### T4: Remover dependência do manifesto + atualizar lockfile

**What**: Remover `"@aira/shared-types": "workspace:*"` de `apps/api-app/package.json` e rodar `pnpm install` para reconciliar o lockfile.
**Where**: `apps/api-app/package.json` (modify) + `pnpm-lock.yaml` (gerado)
**Depends on**: T3
**Reuses**: —
**Requirement**: SHTYPES-03, SHTYPES-04

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `@aira/shared-types` ausente de `dependencies` em `apps/api-app/package.json`
- [ ] `pnpm install --frozen-lockfile=false` (raiz) conclui sem erro e atualiza `pnpm-lock.yaml`
- [ ] `api-gateway` e `api-auth` ainda declaram `@aira/shared-types` (inalterados)
- [ ] Gate build passa: `pnpm --filter api-app build`

**Tests**: none (mudança de manifesto)
**Gate**: build

**Verify**:
```bash
grep -n "@aira/shared-types" apps/api-app/package.json   # esperado: vazio
grep -l "@aira/shared-types" apps/api-gateway/package.json apps/api-auth/package.json  # esperado: ambos
```

---

### T5: Verificação final + sanidade cross-app

**What**: Rodar a bateria de gates da api-app e a sanidade de gateway/auth; confirmar critérios de sucesso da spec.
**Where**: — (sem mudança de código; só verificação)
**Depends on**: T4
**Reuses**: —
**Requirement**: SHTYPES-04, SHTYPES-05

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `pnpm --filter api-app build` verde
- [ ] `pnpm --filter api-app test` verde (~365 unit, sem regressão)
- [ ] `grep -rq "@aira/shared-types" apps/api-app/src` vazio
- [ ] `pnpm --filter api-gateway typecheck` verde
- [ ] `pnpm --filter api-auth typecheck` verde

**Tests**: none (gate agregado)
**Gate**: build + test

**Verify**:
```bash
pnpm --filter api-app build
pnpm --filter api-app test
pnpm --filter api-gateway typecheck
pnpm --filter api-auth typecheck
```

> **Nota Docker (fora de escopo, validação opcional):** o `apps/api-app/Dockerfile` copia `packages` inteiro; nenhuma mudança obrigatória. Validação ponta-a-ponta real (build da imagem + `curl /health`) é manual e fica a critério do usuário — SHTYPES-05 é confirmado de forma proxy pelo gate `build` (resolução de imports) + `test`.

---

## Parallel Execution Map

```
Phase 1 (Parallel):
  ├── T1 [P]  } arquivos independentes em src/common/
  └── T2 [P]

Phase 2 (Sequential):
  T1, T2 done → T3

Phase 3 (Sequential):
  T3 → T4 → T5
```

---

## Validação pré-aprovação

### Check 1 — Task Granularity

| Task | Scope | Status |
| --- | --- | --- |
| T1: criar roles.ts | 1 arquivo | ✅ Granular |
| T2: criar health.ts | 1 arquivo | ✅ Granular |
| T3: reescrever 4 imports | 1 linha em 4 arquivos coesos (mesma mudança mecânica) | ✅ OK (coeso) |
| T4: remover dep + lockfile | 1 manifesto + lockfile gerado | ✅ Granular |
| T5: verificação | só gates | ✅ Granular |

### Check 2 — Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram mostra | Status |
| --- | --- | --- | --- |
| T1 | None | sem entrada | ✅ Match |
| T2 | None | sem entrada | ✅ Match |
| T3 | T1, T2 | T1,T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T4 | T4 → T5 | ✅ Match |

T1 e T2 não dependem um do outro → `[P]` válido.

### Check 3 — Test Co-location

> Sem `TESTING.md`. Único code layer com teste é o guard, coberto por `roles.guard.spec.ts` (unit), que é modificado e re-executado em T3. Módulos T1/T2 espelham o pacote original (que não tinha testes próprios) → `Tests: none` legítimo.

| Task | Code Layer | Requer | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | const/type | none | none | ✅ OK |
| T2 | schema/type | none | none | ✅ OK |
| T3 | guard + test | unit | unit | ✅ OK |
| T4 | manifesto | none | none | ✅ OK |
| T5 | — | none | none | ✅ OK |

---

## Traceability (atualizada)

| Requirement ID | Task(s) | Status |
| --- | --- | --- |
| SHTYPES-01 | T1, T2, T3 | ✅ Verified |
| SHTYPES-02 | T1, T3 | ✅ Verified |
| SHTYPES-03 | T4 | ✅ Verified |
| SHTYPES-04 | T4, T5 | ✅ Verified |
| SHTYPES-05 | T5 | ✅ Verified (proxy: build resolve imports + test verde) |

Cobertura: 5/5 requisitos mapeados a tasks. 0 não-mapeados.

---

## Commit Plan (1 commit por task lógica)

- T1+T2: `refactor(api-app): adiciona tipos internos roles/health (espelho de shared-types)`
- T3: `refactor(api-app): aponta imports para tipos internos, remove @aira/shared-types do src`
- T4: `chore(api-app): remove dependência @aira/shared-types do manifesto`

> Alternativa: um único commit atômico cobrindo T1–T4, já que a mudança só é coerente completa (imports + remoção da dep não fazem sentido isolados). Decidir no Execute.
