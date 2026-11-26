# Tasks: Tabela GrupoPersona

## Legenda

- `[ ]` Pendente | `[x]` Concluído | `[~]` Em progresso | `[!]` Bloqueado
- `[P]` = Paralelizável (sem dependência entre si)
- **Gate** = comando de verificação pós-implementação

---

## Fase 1 — Backend: Model + Migration

### T1: Model `GrupoPersona` + coluna `grupo_id` em Persona
- **What**: Criar model `GrupoPersona` em `models.py`. Adicionar `grupo_id` (String 36, nullable, indexed) ao model `Persona`.
- **Where**: `apps/api-personas-sinteticas-quali/models.py`
- **Depends on**: —
- **Done when**: Models importáveis sem erro; `GrupoPersona` tem todos os campos da spec (id, label, description, tipo, tags ARRAY(Text), attributes, participantes, briefing, user_id, criado_em, atualizado_em). `Persona` tem `grupo_id`.
- **Gate**: `cd apps/api-personas-sinteticas-quali && python -c "from models import GrupoPersona, Persona; print('OK')"`
- **Status**: `[x]`

### T2: Migration Alembic
- **What**: Criar migration que: (1) cria tabela `personas.grupos_persona` com CHECK constraint em `tipo`; (2) adiciona coluna `grupo_id` + index em `personas.personas`; (3) data migration — converte valores distintos de `Persona.grupo` em registros de `GrupoPersona` e preenche `grupo_id`. Downgrade deve reverter.
- **Where**: `apps/api-personas-sinteticas-quali/alembic/versions/`
- **Depends on**: T1
- **Done when**: `alembic upgrade head` executa sem erro. `alembic downgrade -1` reverte sem perder dados.
- **Gate**: `cd apps/api-personas-sinteticas-quali && alembic upgrade head && alembic downgrade -1 && alembic upgrade head`
- **Status**: `[x]`

---

## Fase 2 — Backend: CRUD + Schemas [P]

### T3: Pydantic schemas para GrupoPersona
- **What**: Criar `GrupoPersonaPayload` (create) e `GrupoPersonaUpdatePayload` (patch) em `schemas.py`. Validação de `tipo` via `Literal['b2b', 'b2c']`.
- **Where**: `apps/api-personas-sinteticas-quali/schemas.py`
- **Depends on**: T1
- **Done when**: Schemas importáveis. `GrupoPersonaPayload(label="x", tipo="b2b")` valida. `tipo="invalido"` rejeita.
- **Gate**: `cd apps/api-personas-sinteticas-quali && python -c "from schemas import GrupoPersonaPayload; GrupoPersonaPayload(label='x', tipo='b2b'); print('OK')"`
- **Status**: `[x]`

### T4: Funções CRUD em `db.py`
- **What**: Implementar `criar_grupo`, `listar_grupos` (reescrita com JOIN), `atualizar_grupo`, `deletar_grupo`. Alterar `criar_persona` e `inserir_persona` para aceitar `grupo_id` e fazer dual-write (`grupo` texto + `grupo_id`).
- **Where**: `apps/api-personas-sinteticas-quali/db.py`
- **Depends on**: T1
- **Done when**: Funções CRUD funcionais. `listar_grupos` retorna shape compatível com frontend (`id`, `label`, `description`, `persona_ids`, `sample_count`, `generated_at` + novos campos). `criar_persona(grupo_id=...)` popula ambos `grupo_id` e `grupo`.
- **Gate**: `cd apps/api-personas-sinteticas-quali && python -c "import db; print('OK')"`
- **Status**: `[x]`

### T5: Endpoints REST (routes)
- **What**: Adicionar `POST /grupos`, `PATCH /grupos/{id}`, `DELETE /grupos/{id}` em `routes/personas.py`. Ajustar `GET /grupos` para chamar a nova `listar_grupos`.
- **Where**: `apps/api-personas-sinteticas-quali/routes/personas.py`
- **Depends on**: T3, T4
- **Done when**: Endpoints registrados e respondendo. POST retorna 201 com `{ id, label, tipo, ... }`. DELETE retorna 204. PATCH retorna grupo atualizado.
- **Gate**: `cd apps/api-personas-sinteticas-quali && python -c "from routes.personas import router; print(len(router.routes), 'routes OK')"`
- **Status**: `[x]`

---

## Fase 3 — Backend: Fluxo de geração

### T6: `grupo_id` no payload e nos services de geração
- **What**: Adicionar `grupo_id: Optional[str]` ao `GeradorPayload`. Propagar para `gerar_direto_sse`, `gerar_personas_sse`, `confirmar_preview_sse` — ao chamar `inserir_persona`/`criar_persona`, passar `grupo_id`. Lógica: se `grupo_id` presente, usa direto; senão fallback para `grupo` (texto).
- **Where**: `apps/api-personas-sinteticas-quali/schemas.py`, `apps/api-personas-sinteticas-quali/services/persona.py`, `apps/api-personas-sinteticas-quali/routes/personas.py`
- **Depends on**: T4, T5
- **Done when**: Payload com `grupo_id` é aceito. Personas geradas via SSE recebem `grupo_id` na coluna. Payload sem `grupo_id` (legado) continua funcionando via `grupo` texto.
- **Gate**: `cd apps/api-personas-sinteticas-quali && python -c "from schemas import GeradorPayload; p = GeradorPayload(quantidade=1, instrucoes='x', grupo_id='abc'); print(p.grupo_id)"`
- **Status**: `[x]`

---

## Fase 4 — Frontend: Integração [P]

### T7: Método `criarGrupo` na API client
- **What**: Adicionar `criarGrupo(payload)` em `personas-api.ts`. Retorna `{ id: string }`.
- **Where**: `apps/web/src/features/synthetic-users/services/personas-api.ts`
- **Depends on**: T5 (backend disponível)
- **Done when**: Função exportada, tipada, chamável. TypeScript compila sem erro.
- **Gate**: `cd apps/web && npx tsc --noEmit --skipLibCheck 2>&1 | grep -c "error" || echo "0 errors"`
- **Status**: `[x]`

### T8: `grupo_id` no payload SSE do frontend
- **What**: Adicionar `grupo_id?: string` à interface `GeradorPayload` em `personas-sse.ts`. Passá-lo nas chamadas de `gerarDireto` e `gerarPreview`.
- **Where**: `apps/web/src/features/synthetic-users/services/personas-sse.ts`
- **Depends on**: T7
- **Done when**: TypeScript compila. `grupo_id` é enviado no body quando presente.
- **Gate**: `cd apps/web && npx tsc --noEmit --skipLibCheck 2>&1 | grep -c "error" || echo "0 errors"`
- **Status**: `[x]`

### T9: Orquestração — criar grupo antes de gerar personas
- **What**: No caller que dispara a geração (provavelmente em `ReviewContext` ou no componente que chama `gerarDireto`), inserir passo: `criarGrupo(...)` → usar `grupo_id` retornado no payload SSE.
- **Where**: `apps/web/src/features/review/` (identificar caller exato)
- **Depends on**: T7, T8
- **Done when**: Fluxo completo funciona: BriefingStep → cria grupo → gera personas vinculadas. Grupo aparece na listagem com personas associadas.
- **Gate**: Build do frontend passa (`cd apps/web && npm run build`)
- **Status**: `[x]`

---

## Fase 5 — Frontend: Tipo no contexto

### T10: Tipo `PersonaGroup` atualizado + tipo no BriefingStep
- **What**: Garantir que o tipo `PersonaGroup` em `types.ts` inclui `tipo: 'b2b' | 'b2c'`. Verificar que o `BriefingStep` / `ReviewContext` propaga o valor de `audience` como `tipo` ao criar o grupo.
- **Where**: `apps/web/src/features/synthetic-users/types.ts`, `apps/web/src/providers/ReviewContext.tsx`
- **Depends on**: T9
- **Done when**: `PersonaGroup.tipo` existe no tipo TS. O campo `audience` do ReviewState é mapeado para `tipo` no payload de `criarGrupo`.
- **Gate**: `cd apps/web && npx tsc --noEmit --skipLibCheck 2>&1 | grep -c "error" || echo "0 errors"`
- **Status**: `[x]`

---

## Resumo de dependências

```
T1 ──► T2 (migration depende do model)
T1 ──► T3 [P] (schemas independentes da migration)
T1 ──► T4 [P] (db.py independente da migration em dev)
T3 + T4 ──► T5 (routes dependem de schemas + db)
T4 + T5 ──► T6 (geração depende de CRUD + routes)
T5 ──► T7 [P] (frontend depende do backend pronto)
T7 ──► T8
T7 + T8 ──► T9
T9 ──► T10
```

## Ordem de execução sugerida

1. **T1** — model (base para tudo)
2. **T2** — migration (valida DDL)
3. **T3 + T4** — schemas + CRUD (paralelo)
4. **T5** — endpoints
5. **T6** — propagação no fluxo SSE
6. **T7 + T8** — frontend API client (paralelo)
7. **T9** — orquestração frontend
8. **T10** — tipo no contexto
