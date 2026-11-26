# Plano 03 — Persistência de questionários por grupo

> **Prioridade:** P0 — síntese de entrevista (Plano 04) depende.
> **Esforço estimado:** 1 semana.
> **Dependências:** Postgres+Alembic disponível (Fase 0).

---

## Objetivo

Persistir o questionário do grupo no backend como entidade primeira-classe (não derivado de mocks). Backend serve como fonte única, frontend lê e edita via API. Substitui `src/mocks/questionnaire-by-cluster.ts` e elimina os "6 mocks pré-populados de fallback".

> **Escopo MVP (single-group):** a pesquisa quali usa 1 questionário para 1 grupo. O campo `scope` na tabela é reservado como forward-compat para multi-grupo (fora do MVP) — no MVP, todo bloco de uma pesquisa tem `scope = group_id` do único grupo escolhido.

## Vertical slice mínima

**Cenário:** usuário entra em `/quali/forms` → tab "Questionário" → frontend faz `GET /groups/:id/questionnaire` → tab exibe blocks+questions atuais → usuário edita → `PATCH` salva → F5 mantém edições.

**Critério:** F5 não perde edições do questionário; mudanças sobrevivem reload.

## Solução

### Modelo de dados (Postgres)

```sql
CREATE TABLE questionnaires (
  id UUID PRIMARY KEY,
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  objetivo TEXT,
  source VARCHAR(20) DEFAULT 'user',  -- 'template' | 'ai' | 'user'
  template_slug VARCHAR(50),          -- nullable
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE questionnaire_blocks (
  id UUID PRIMARY KEY,
  questionnaire_id UUID NOT NULL REFERENCES questionnaires(id) ON DELETE CASCADE,
  ordem INT NOT NULL,
  slug VARCHAR(80) NOT NULL,
  label VARCHAR(120) NOT NULL,
  scope VARCHAR(64) DEFAULT 'global', -- MVP: 'global' ou group_id do único grupo; forward-compat para multi-grupo futuro
  UNIQUE (questionnaire_id, ordem)
);

CREATE TABLE questions (
  id UUID PRIMARY KEY,
  block_id UUID NOT NULL REFERENCES questionnaire_blocks(id) ON DELETE CASCADE,
  ordem INT NOT NULL,
  texto TEXT NOT NULL,
  UNIQUE (block_id, ordem)
);

CREATE INDEX idx_blocks_questionnaire ON questionnaire_blocks(questionnaire_id);
CREATE INDEX idx_questions_block ON questions(block_id);
```

### Endpoints

```
GET    /api/groups/:id/questionnaire           → Questionnaire (com blocks+questions aninhados)
PATCH  /api/groups/:id/questionnaire           → Questionnaire { objetivo? }
POST   /api/groups/:id/questionnaire/blocks    → Block { label, scope?, ordem? }
PATCH  /api/blocks/:id                         → Block { label?, ordem? }
DELETE /api/blocks/:id
POST   /api/blocks/:id/questions               → Question { texto, ordem? }
PATCH  /api/questions/:id                      → Question { texto?, ordem? }
DELETE /api/questions/:id
POST   /api/groups/:id/questionnaire/seed-from-template  → seed automático com `template.suggested_questions[]`
```

### Seed automático

Ao criar grupo (Plano 02 entrega `template_slug`), backend cria questionário com blocks default do template. Usuário começa com algo, não com vazio.

## Arquivos a criar/modificar

### Backend
- `backend/db/migrations/0002_questionnaires.py` — tabelas
- `backend/schemas/questionnaire.py` — Pydantic models aninhados
- `backend/services/questionnaire_service.py` — CRUD + seed
- `backend/routes/questionnaires.py` — endpoints
- `backend/tests/test_questionnaire_crud.py`

### Frontend
- `src/features/audience/services/questionnaire-service.ts`
- `src/features/audience/hooks/use-questionnaire.ts`
- Modificar: `src/features/audience/hooks/use-ensure-group-questionnaire.ts` — trocar seed local por `GET /groups/:id/questionnaire` + fallback quando 404
- Modificar: `src/features/audience/components/QuestionnaireTabContent.tsx` — consumir hook, trocar `onBlocksChange(next)` por `PATCH` direto
- Modificar: `src/features/forms/QualiFormsView.tsx` — ler via hook (hoje lê de `review.questionnaireBlocks`)
- Remover: array de 6 perguntas mock de fallback (após confirmar seed do backend funciona)
- Nota: `GroupQuestionsModal` foi absorvido pela tab "Questionário" em `/quali/forms`; não precisa mais existir.

## Ordem de execução

1. Migration + schemas Pydantic + service (1d)
2. Endpoints CRUD + testes (1d)
3. Seed automático a partir de `template_slug` (0.5d)
4. Frontend service + hook (1d)
5. Refactor `use-ensure-group-questionnaire` + `QuestionnaireTabContent` para consumir hook (1d)
6. Smoke test E2E: criar grupo → entrar em `/quali/forms` → questionário aparece → editar → F5 → persiste (0.5d)

## Critérios de aceite

- [ ] `GET /groups/:id/questionnaire` retorna estrutura aninhada completa.
- [ ] Edição via PATCH persiste em <500ms p95.
- [ ] F5 mantém edições.
- [ ] Criar grupo com `template_slug` faz seed automático com perguntas do template.
- [ ] `scope` field existe na DDL como forward-compat (MVP usa sempre `group_id` do único grupo; multi-grupo fora do MVP).
- [ ] DELETE de bloco cascateia para questions (FK).
- [ ] Frontend não tem mais array de 6 perguntas hardcoded (fallback só quando backend 404).

## Métricas

| Métrica | Threshold |
|---|---|
| GET questionnaire p95 | ≤300ms |
| PATCH question p95 | ≤200ms |
| Schema validation rate | 100% |
| Zero perda de edição em F5 | confirmado E2E |

## Riscos

| Risco | Mitigação |
|---|---|
| Tentação de entregar multi-grupo junto | **Fora do escopo MVP.** Manter `scope` apenas como campo reservado; a UI do MVP não expõe multi-grupo |
| Race condition em edição concorrente (improvável em sandbox single-user) | Optimistic concurrency com `updated_at` se virar problema |
| Migração de dados mockados existentes | Não migrar — é sandbox; aceitar restart do estado de mocks |

## Skills

- `superpowers:writing-plans` para detalhar refatoração do `GroupQuestionsModal`
- `aira-ux-writing` para mensagens de erro de PATCH (em PT-BR sentence case)
