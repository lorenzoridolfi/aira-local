# Plano 07 — Unificação de tipos persona_id

> **Prioridade:** P1 — débito técnico que vira bug em prod.
> **Esforço estimado:** 0.5 semana.
> **Dependências:** nenhuma (pode rodar em paralelo).

---

## Objetivo

Eliminar a divergência identificada em `engenharia-reversa-backend.md §3.5`: `PersonaProfile.id: number` vs `EntrevistaResultado.personas[].persona_id: string`. Unificar em **string UUID** em toda API e tipos do frontend, eliminando coerções implícitas e o risco de comparação `===` falsa.

## Vertical slice mínima

**Cenário:** percorrer `src/mocks/*` e `src/features/**/types.ts` → todos os IDs de persona são string UUID → backend Pydantic gera `id: UUID` → frontend recebe e compara como string → todas comparações `===` continuam funcionando.

**Critério:** `tsc --noEmit` passa; eslint não acusa coerções; testes E2E de seleção de persona passam.

## Solução

### Decisão de tipo

**string UUID v4** em todos os contratos. Razão:
- API REST tradicionalmente serializa UUIDs como string.
- Postgres tem tipo nativo `UUID`.
- Frontend evita problemas de int overflow no JSON parsing.
- Citações em entrevista já usavam string — alinhar TODOS para esse lado.

### Migração faseada

```
Fase A: Backend gera UUID para personas novas (compat: aceita number em endpoints LEGACY)
Fase B: Frontend atualiza types — `id: string` em todos os shapes
Fase C: Mocks regenerados com UUIDs
Fase D: Remoção de coerções (Number(id), parseInt) → grep + remove
Fase E: Endpoints legacy número-aware desativados
```

### Schema canônico (decisão)

```typescript
// src/features/users/types.ts — ANTES
interface PersonaProfile { id: number; ... }

// DEPOIS
interface PersonaProfile { id: string; ... }   // UUID v4

// EntrevistaResultado já usa string — sem mudança
interface SinteseCitacao { persona_id: string; ... }
```

```python
# backend/schemas/persona.py
class PersonaProfile(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    ...
```

## Arquivos a modificar

### Backend
- `backend/schemas/persona.py` — `id: UUID`
- `backend/services/persona_generation/persona_pipeline.py` — gerar `uuid4()`
- `backend/db/migrations/0006_persona_uuid.py` — alter type (se já houver dados legacy)

### Frontend (grep e atualiza)
- `src/features/users/types.ts` — `id: string`
- `src/features/synthetic-users/types.ts` — checar `persona_ids?: string[]`
- `src/features/research/types.ts` — checar `persona_id: string` (já está)
- `src/mocks/personas-*-mock-data.ts` — regenerar IDs como UUID
- `src/mocks/respostas-mundo-livre-mock-data.ts` — atualizar refs
- `src/features/users/UsersView.tsx` — `selectedIds: Set<string>` (ao invés de `Set<number>`)
- `src/features/users/utils/avatar-generator.ts` — aceitar string

### Scripts
- `scripts/migrate-mock-ids.ts` — script one-shot que converte mocks legacy

## Ordem de execução

1. Backend: ajustar `PersonaProfile.id` para UUID; manter compat read em endpoints (1d)
2. Frontend: grep `id: number` em types/persona; atualizar (0.5d)
3. Mocks: rodar script de regeneração com UUIDs (0.5d)
4. Remover coerções: grep `Number(id)`, `parseInt(id` em `features/**` (0.5d)
5. Atualizar `Set<number>` → `Set<string>` em `UsersView` (0.5d)
6. `tsc --noEmit` + ESLint + testes E2E (0.5d)
7. Endpoints legacy (se existirem) sunset (0.5d)

## Critérios de aceite

- [ ] `tsc --noEmit` passa sem erros novos.
- [ ] `grep -rn "id: number" src/features/users` retorna vazio.
- [ ] `grep -rn "parseInt\|Number(.*id" src/features` retorna vazio.
- [ ] `Set<number>` substituído por `Set<string>` onde aplicável.
- [ ] Mocks têm IDs UUID v4 (regex check).
- [ ] Backend Pydantic valida UUID no input/output.
- [ ] E2E: selecionar persona, exportar, voltar — IDs estáveis e consistentes.

## Métricas

| Métrica | Threshold |
|---|---|
| TypeScript errors | 0 novos |
| Coerções restantes | 0 em `src/features` |
| Test pass rate | 100% |

## Riscos

| Risco | Mitigação |
|---|---|
| Algum mock referencia ID legacy hardcoded em texto/UI | Grep amplo (não só types) + revisão manual de strings hardcoded |
| Backend legacy `aira-personas-back-main` mantém number | 🔁 Parcial — legacy ainda presente em disco (Decisão 3 do plano-estrategico pendente), mas frontend não consome nenhuma rota dele. `new-ux-ui/backend/` é o único backend com integração viva, sem conflito de tipos para o fluxo real |
| Imports quebram no avatar generator (hash de número) | Adaptar `generateAvatar` para aceitar string (hash de string já é trivial) |
| Bundle de exports CSV/JSON quebra (planilha espera number) | Validar exports manualmente após migração |

## Skills

- `superpowers:dispatching-parallel-agents` para executar grep+replace em paralelo (Backend, Frontend, Mocks)
- `superpowers:verification-before-completion` antes de PR (rodar tsc + tests)
