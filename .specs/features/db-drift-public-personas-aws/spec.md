# Validar e alinhar schemas `public` e `personas` (RDS dev `airadb`)

## Problem Statement

O banco `airadb` na RDS dev da AWS (`aira-postgres-dev...`) é compartilhado por duas apps com fontes de schema independentes: `public` (Prisma / `api-app`) e `personas` (Alembic+SQLAlchemy / `api-personas-sinteticas-quali`). Precisamos garantir que as tabelas no banco reflitam exatamente o que o **código** define (fonte da verdade) e aplicar as correções necessárias diretamente no banco dev.

## Goals

- [x] Validar drift **Código → Banco** dos schemas `public` e `personas` na RDS dev
- [ ] Aplicar no banco AWS as correções para eliminar o drift detectado em `personas`
- [ ] `public` sem alterações (já alinhado)
- [ ] Após o apply, drift-check retorna **zero** divergências em ambos os schemas

## Out of Scope

| Item | Motivo |
|------|--------|
| Alterar o código (`schema.prisma` / `models.py`) | Decisão do usuário: código é a fonte da verdade; banco se ajusta ao código |
| Schemas/bancos fora de `public` e `personas` em `airadb` | Escopo explícito do pedido |
| Ambientes local/homolog/prod | Pedido é específico do banco na AWS (dev) |
| Migração/seed de dados | Drift é estrutural; tabela afetada está vazia |

---

## Resultado da Validação (executado — read-only)

**Conectividade:** VPN de pé, RDS alcançável (TCP 5432 OK), SSO AIRA-DEV (`546494700342`) ativo, `DATABASE_URL` obtida de `dev/aira/app` no Secrets Manager. Banco alvo: `airadb`, host `aira-postgres-dev.cgnsa0gmggdj.us-east-1.rds.amazonaws.com`.

### `public` (Prisma — `api-app`) — ✅ ZERO DRIFT
- 14 tabelas base; 21/21 migrations aplicadas (`_prisma_migrations`, nenhuma pendente/rolled-back)
- `prisma migrate status` → "Database schema is up to date!"
- `prisma migrate diff --from-config-datasource --to-schema` → migration vazia
- **Nenhuma ação necessária.**

### `personas` (Alembic/SQLAlchemy — `api-personas-sinteticas-quali`) — ⚠️ 20 DIFERENÇAS
- 9 tabelas + `alembic_version` (em `personas`), revisão atual = `d4e5f6a7b8c9` (head). Histórico de migrations no head.
- `compare_metadata(models.Base ↔ banco)` filtrado para schema `personas` retorna **20 diffs**, em 2 grupos:

**Grupo A — 8 renomeações de índice** (mesmas colunas, nome divergente):

| Índice no banco (atual) | Índice esperado pelo modelo |
|---|---|
| `ix_entrevistas_tenant_id` | `ix_personas_entrevistas_tenant_id` |
| `ix_entrevistas_user_id` | `ix_personas_entrevistas_user_id` |
| `ix_personas_user_id` | `ix_personas_personas_user_id` |
| `ix_preview_personas_user_id` | `ix_personas_preview_personas_user_id` |
| `ix_respostas_entrevista_entrevista_id` | `ix_personas_respostas_entrevista_entrevista_id` |
| `ix_respostas_entrevista_persona_id` | `ix_personas_respostas_entrevista_persona_id` |
| `ix_sinteses_entrevista_entrevista_id` | `ix_personas_sinteses_entrevista_entrevista_id` |
| `ix_sinteses_perguntas_entrevista_id` | `ix_personas_sinteses_perguntas_entrevista_id` |

Causa: ao mover as tabelas para o schema `personas`, a convenção de nomes do SQLAlchemy passou a prefixar com o schema (`ix_<schema>_<tabela>_<col>`), mas os índices no banco mantiveram os nomes antigos. Correção = `ALTER INDEX ... RENAME TO ...` (não-destrutivo).

**Grupo B — 2 colunas com `nullable`/`default` divergente** em `personas.entrevistas`:

| Coluna | Banco (atual) | Modelo (`Mapped[int]`, `default=0`) | Ação |
|---|---|---|---|
| `total_personas` | `nullable=YES`, `server_default '0'` | `NOT NULL`, sem server-default | `SET NOT NULL` + `DROP DEFAULT` |
| `processadas` | `nullable=YES`, `server_default '0'` | `NOT NULL`, sem server-default | `SET NOT NULL` + `DROP DEFAULT` |

`personas.entrevistas` tem **0 linhas** → `SET NOT NULL` é seguro (sem backfill).

> ⚠️ **Ponto de decisão (Grupo B):** o `default=0` no modelo é Python-side (ORM), não server-default. Seguir o código à risca remove o `DEFAULT 0` do banco — inserts via ORM continuam OK, mas `INSERT` SQL cru sem a coluna passaria a falhar (antes preenchia 0). Alternativa mais conservadora: aplicar só `SET NOT NULL` e **manter** o `DEFAULT 0` (divergência cosmética de server-default persiste no autogenerate, porém banco mais robusto). Ver `DBDRIFT-04`.

---

## User Stories

### P1: Eliminar drift de `personas` no banco AWS ⭐ MVP

**User Story**: Como mantenedor da plataforma, quero que as tabelas do schema `personas` na RDS dev reflitam `models.py`, para que o autogenerate da Alembic não acuse drift e o schema fique consistente.

**Acceptance Criteria**:
1. WHEN os 8 índices forem renomeados THEN o banco SHALL conter os nomes `ix_personas_*` e nenhum dos nomes antigos
2. WHEN as colunas `total_personas`/`processadas` forem alteradas THEN elas SHALL ficar `NOT NULL` (tratamento do `DEFAULT` conforme decisão `DBDRIFT-04`)
3. WHEN o drift-check rodar de novo THEN `compare_metadata` filtrado para `personas` SHALL retornar 0 diffs (ou só o server-default, se a opção conservadora for escolhida)
4. WHEN a correção for aplicada THEN ela SHALL existir como migration Alembic versionada (não DDL solto), mantendo `alembic upgrade head` reproduzível

**Independent Test**: rodar o script `compare_metadata` (já usado na validação) e ver 0 diffs relevantes; `alembic current` no head novo.

---

## Edge Cases

- WHEN a VPN cair / SSO expirar durante o apply THEN abortar e reportar (sem estado parcial — migration roda em transação)
- WHEN `personas.entrevistas` tiver linhas com NULL no futuro THEN `SET NOT NULL` falharia — hoje 0 linhas, sem risco
- WHEN o rename de índice colidir com nome já existente THEN não ocorre (nomes-alvo não existem hoje)

---

## Requirement Traceability

| ID | Descrição | Fase | Status |
|----|-----------|------|--------|
| DBDRIFT-01 | Validar drift Código→Banco em `public` e `personas` | Validação | ✅ Verified |
| DBDRIFT-02 | `public`: confirmar zero drift (nenhuma ação) | Validação | ✅ Verified |
| DBDRIFT-03 | `personas`: renomear 8 índices p/ convenção `ix_personas_*` | Apply | ✅ Verified |
| DBDRIFT-04 | `personas`: `SET NOT NULL` em `total_personas`/`processadas`, **mantendo `DEFAULT 0`** (conservador) | Apply | ✅ Verified |
| DBDRIFT-05 | Empacotar correção como migration Alembic (`e5f6a7b8c9d0`) + `upgrade head` na RDS | Apply | ✅ Verified |
| DBDRIFT-06 | Re-rodar drift-check pós-apply: só restam os 2 `modify_default` aceitos (DBDRIFT-04) | Validação | ✅ Verified |

**Coverage:** 6 total, 6 verified.

## Resultado do Apply (executado)

- Migration `e5f6a7b8c9d0_align_personas_indexes_and_entrevistas_notnull.py` criada e aplicada na RDS (`alembic upgrade head`, transacional). `alembic current` = `e5f6a7b8c9d0` (head).
- Banco: 0 índices com nome antigo; 9 índices `ix_personas_*`; `total_personas`/`processadas` agora `NOT NULL` com `DEFAULT 0` preservado.
- `public`: inalterado — `prisma migrate status` segue "Database schema is up to date!".
- Drift-check final em `personas`: restam só os 2 `modify_default` (server-default `0` intencionalmente mantido — divergência cosmética aceita em DBDRIFT-04).
- **Pendente:** commit da nova migration no repositório (mantém histórico reproduzível) — aguardando o usuário.

---

## Plano de Apply (aguardando aprovação)

1. Gerar migration Alembic via `alembic revision --autogenerate -m "align personas indexes and entrevistas non-null"` apontando para a RDS (env override: `AWS_SECRET_ARN=""`, `DATABASE_URL=<rds>`).
2. **Revisar** o arquivo gerado: confirmar 8 renames de índice + alters de coluna; ajustar Grupo B conforme `DBDRIFT-04`; garantir `schema="personas"` em todas as ops.
3. `alembic upgrade head` na RDS (transacional).
4. Re-rodar o `compare_metadata` → 0 diffs; `prisma migrate status` segue "up to date".
5. Commitar a nova migration no repo (mantém histórico reproduzível).

## Success Criteria

- [ ] `compare_metadata` (personas) retorna 0 diffs relevantes pós-apply
- [ ] `public` permanece "up to date" (inalterado)
- [ ] Nova migration Alembic versionada e commitada
- [ ] `alembic current` = nova head
