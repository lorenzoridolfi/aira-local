# Associar entidades de personas ao usuário de `public` (por email) — Specification

## Problem Statement

A `api-personas-sinteticas-quali` mantém uma tabela-espelho `personas.users` com `id` UUID próprio, e associa suas entidades (`GrupoPersona`, `Persona`, `Entrevista`, `PreviewPersona`) a esse `id` local. Isso duplica a identidade do usuário e desacopla os dados de personas do usuário canônico em `public.users` (Prisma/api-app), impedindo joins consistentes entre as duas apps que compartilham o banco `airadb`. Queremos que essas associações passem a referenciar o usuário de `public.users`, usando o **email** como chave de correspondência, sem alterar a estrutura de `public.users`.

## Goals

- [ ] `user_id` das entidades de personas passa a conter o `public.users.id` (não mais `personas.users.id`)
- [ ] A correspondência é feita por **email + tenant `00000000-0000-0000-0000-000000000000`**
- [ ] Usuário cujo email não existe em `public.users` é **criado** lá (inserção de linha; estrutura inalterada)
- [ ] Dados existentes são remapeados (migration) sem perda de associação
- [ ] A tabela/model `personas.users` e o store de usuário local são removidos
- [ ] Zero alteração de **estrutura** em `public.users`; api-app segue "up to date" no Prisma

## Out of Scope

| Item | Motivo |
|------|--------|
| Alterar a **estrutura** de `public.users` (colunas, índices, model Prisma) | Restrição explícita do pedido |
| Implementar autenticação/validação de token nesta API | Usuário: "auth será tratada em outro momento"; identidade vem dos headers do gateway |
| Adicionar ForeignKey formal em `personas.* → public.users(id)` | Codebase não usa FKs; associação segue por convenção (String), agora apontando p/ public. Ver `PUB-08` |
| Ambientes homolog/prod | Foco no fluxo de dev (RDS dev `airadb`); apply de dados é sobre dev |
| Migração de `mjv_customer_assignments`/tenant resolver | Já lê `public.*` por sub; fora do escopo desta troca |

---

## User Stories

### P1: Resolver `user_id` a partir de `public.users` por email ⭐ MVP

**User Story**: Como plataforma, quero que a `api-personas` resolva o `user_id` do usuário autenticado a partir de `public.users` (por email + tenant dev), criando a linha se o email não existir, para que toda entidade nova de personas fique associada ao usuário canônico de `public`.

**Why P1**: É o coração da mudança — sem repontar a resolução, nada se associa a `public`.

**Acceptance Criteria**:
1. WHEN um request autenticado chega com email `E` THEN o sistema SHALL resolver `user_id = (SELECT id FROM public.users WHERE email = E AND tenant_id = '00000000-0000-0000-0000-000000000000')`
2. WHEN não existe linha em `public.users` para `(E, tenant dev)` THEN o sistema SHALL inserir uma nova linha em `public.users` com `tenant_id` = tenant dev, `email` = E, `name` = nome do header (fallback = E), `app_role` = `customer-member`, `status` = `active`, `keycloak_id` = sub (se presente), e usar o `id` gerado como `user_id`
3. WHEN a criação/consulta em `public.users` é feita THEN o sistema SHALL NÃO alterar a estrutura da tabela (apenas SELECT/INSERT de dados)
4. WHEN uma entidade (`GrupoPersona`/`Persona`/`Entrevista`/`PreviewPersona`) é criada THEN seu `user_id` SHALL ser o `public.users.id` resolvido
5. WHEN o email não está presente no request THEN o sistema SHALL retornar erro claro (401/400) sem criar linha vazia

**Independent Test**: com um email novo, chamar um endpoint que cria grupo; verificar que a linha aparece em `public.users` (tenant dev) e que `personas.grupos_persona.user_id` = esse `public.users.id`.

---

### P1: Remapear dados existentes e remover `personas.users` ⭐ MVP

**User Story**: Como mantenedor, quero uma migration Alembic que remapeie os `user_id` já gravados (de `personas.users.id` para `public.users.id`, por email) e depois remova a tabela `personas.users`, para que os dados existentes não fiquem órfãos e o modelo local seja eliminado.

**Why P1**: Sem o remapeamento, os grupos/personas/entrevistas já existentes apontariam para um id que deixará de existir.

**Acceptance Criteria**:
1. WHEN a migration roda THEN para cada `personas.users` referenciado, ela SHALL localizar o `public.users.id` correspondente por `email` + tenant dev
2. WHEN o email não existe em `public.users` THEN a migration SHALL criar a linha (mesmas regras da story P1 acima) antes de remapear
3. WHEN os alvos estão resolvidos THEN a migration SHALL atualizar `user_id` das 4 tabelas (`grupos_persona`, `personas`, `entrevistas`, `preview_personas`) para o `public.users.id`
4. WHEN o remapeamento termina THEN a migration SHALL dropar a tabela `personas.users`
5. WHEN a migration termina THEN `alembic upgrade head` SHALL ser reproduzível e `compare_metadata` de `personas` SHALL não acusar a tabela `users`
6. WHEN houver linha em `personas` cujo email não resolve nem cria (dado inconsistente) THEN a migration SHALL falhar/abortar de forma transacional, sem estado parcial

**Independent Test**: com dados semeados (grupos apontando p/ um `personas.users`), rodar a migration e conferir que `user_id` passou a ser o `public.users.id` e que a tabela `personas.users` não existe mais.

---

### P2: Remover código morto de usuário/auth local

**User Story**: Como mantenedor, quero remover o model `User` e as funções de store de usuário local, para eliminar código que dependia de `personas.users`.

**Why P2**: Limpeza; depende das stories P1 estarem prontas para não quebrar imports.

**Acceptance Criteria**:
1. WHEN a limpeza é feita THEN o model `User` (`models.py`) SHALL ser removido
2. WHEN a limpeza é feita THEN `upsert_user`, `get_user_by_sub`, `get_user_by_email`, `upsert_credentials_user`, `_user_to_dict` (`db.py`) e `scripts/seed_user.py` SHALL ser removidos (ou substituídos pela nova resolução)
3. WHEN a limpeza é feita THEN os testes que dependiam de `personas.users` SHALL ser atualizados/removidos e a suíte SHALL passar
4. WHEN a limpeza é feita THEN nenhuma referência a `personas.users`/model `User` SHALL restar no código de runtime

**Independent Test**: `grep -rn "personas.users\|class User\|get_user_by_sub"` no runtime retorna vazio; `pytest` verde.

---

## Edge Cases

- WHEN o tenant `00000000-0000-0000-0000-000000000000` não existir em `public.tenants` THEN a inserção de órfão viola a FK → precisa ser resolvido no Design (verificar/garantir a linha do tenant) — ver risco em `context.md`
- WHEN o mesmo email existir em múltiplos tenants THEN o filtro por tenant dev SHALL selecionar exatamente uma linha (unicidade `@@unique([tenant_id, email])` garante ≤1 por tenant)
- WHEN dois requests concorrentes criarem o mesmo email THEN a inserção SHALL tratar corrida (upsert/`ON CONFLICT (tenant_id, email)` ou re-SELECT) sem duplicar nem estourar 500
- WHEN o header de email vier vazio THEN erro claro (não criar linha com email vazio)
- WHEN `personas.users.name` for nulo THEN usar o email como `name` (coluna NOT NULL em public)
- WHEN a VPN/RDS cair durante o apply THEN a migration (transacional) SHALL abortar sem estado parcial

---

## Requirement Traceability

| ID | Descrição | Story | Fase | Status |
|----|-----------|-------|------|--------|
| PUB-01 | Resolver `user_id` por email em `public.users` | P1a | T2,T4 | ✅ Verified (local) |
| PUB-02 | ~~Criar linha em public~~ → **REVISTO**: erro 401 (sem criação); donos reais já existem | P1a | T4 | ✅ Verified (local) |
| PUB-03 | Não alterar estrutura de `public.users` (só DML) | P1a/P1b | T6 | ✅ Verified (compare_metadata) |
| PUB-04 | Entidades novas gravam `public.users.id` em `user_id` + `tenant_id`=0000* | P1a | T1,T2 | ✅ Verified (local) |
| PUB-05 | Tratar email ausente com erro claro (401) | P1a | T4 | ✅ Verified (local) |
| PUB-06 | Migration remapeia `user_id` das 4 tabelas por email | P1b | T6 | ✅ Verified (scratch) |
| PUB-07 | ~~Migration cria órfãos~~ → **N/A** (decisão: deletar lixo, sem criação) | P1b | T6 | ✅ Verified (delete) |
| PUB-08 | Manter associação por convenção (sem FK formal) | P1a/P1b | T1,T6 | ✅ Verified |
| PUB-09 | Dropar tabela `personas.users` na migration | P1b | T6 | ✅ Verified (scratch) |
| PUB-10 | Migration transacional, reproduzível, drift limpo | P1b | T6 | ✅ Verified (up/down + compare_metadata) |
| PUB-11 | Remover model `User` + store local + seed_user | P2 | T5 | ✅ Verified (local) |
| PUB-12 | Atualizar/remover testes que dependem de `personas.users` | P2 | T3,T5 | ✅ Verified (suite verde) |
| PUB-13 | ~~Corrida na criação~~ → **N/A** (sem criação; só leitura em public) | P1a | T4 | ✅ N/A |
| PUB-14 | ~~Risco FK tenant all-zeros~~ → **RESOLVIDO**: sem inserção em public (donos já existem) | P1a/P1b | T6 | ✅ Resolvido |

**Coverage:** 14 total, 14 mapeadas a tasks, 0 unmapped. Verificação = local/scratch; falta **T7 (apply RDS dev)**, que requer aprovação.

> **Revisões de escopo após verificação no RDS dev:** o tenant `0000*` não existe em `public.tenants` e todos os donos reais de dados já existem em `public.users` por email → a criação de usuário/tenant (PUB-02/07/13/14) tornou-se desnecessária. Match passou a ser **por email só** (único global hoje); sem-match → 401. Ver `context.md`/`design.md`.

---

## Success Criteria

- [ ] Endpoint que cria grupo/persona grava `user_id` = `public.users.id` (verificável no banco)
- [ ] Email novo cria exatamente 1 linha em `public.users` (tenant dev), sem duplicar em concorrência
- [ ] Dados existentes remapeados: nenhum `user_id` aponta para id inexistente
- [ ] `personas.users` não existe mais; `pytest` verde; `alembic upgrade head` reproduzível
- [ ] `prisma migrate status` do api-app segue "up to date" (estrutura de `public` intacta)
