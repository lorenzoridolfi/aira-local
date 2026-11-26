# Context — Decisões do usuário (fase Discuss)

Feature: **personas-user-id-public-por-email**
Data: 2026-07-04

## Estado atual (mapeado)

- `personas.users` (`models.py:131`) é uma tabela-espelho local, com `id` UUID próprio, ligada ao mundo externo só pelo `google_sub` (== sub Keycloak == header `x-user-sub`).
- Entidades `GrupoPersona` (`user_id` em `models.py:23`), `Persona` (`:45`), `Entrevista` (`:59`) e `PreviewPersona` (`:115`) guardam `user_id` = **`personas.users.id`** (String solta, **sem FK**; o app não tem nenhuma `ForeignKey`/`relationship`).
- Ponto único de resolução: `auth_dependency.get_current_user_id` (`:55-74`) — busca `personas.users` por sub, faz *lazy-upsert* se não existe, e devolve o `id`. Todas as rotas leem/gravam por esse id.
- `public.users` (Prisma, `apps/api-app/prisma/schema.prisma`) — **não deve ter estrutura alterada**. Colunas: `id` (uuid PK), `tenant_id` (NOT NULL, FK→tenants), `keycloak_id` (unique, nullable), `email` (NOT NULL), `name` (NOT NULL), `password_hash` (nullable), `app_role` (NOT NULL), `status` (default `active`), `created_at`/`updated_at`, `disabled_at`, `last_access_at`, `feature_flags`. Unicidade de email é **`@@unique([tenant_id, email])`** (email NÃO é único globalmente).
- Já existe leitura cross-schema de `public.*` por SQL cru (`db.py:1391+`), somente leitura.
- Alembic HEAD = `i9d0e1f2a3b4`; migrations sempre com `schema="personas"`; `env.py` usa `include_schemas=True` sem `include_object`.

## Decisões (respostas do usuário)

1. **Chave de correspondência = `email` + `tenant_id` fixo `00000000-0000-0000-0000-000000000000`.**
   Lookup em `public.users WHERE email = :email AND tenant_id = '00000000-0000-0000-0000-000000000000'`.
   (Resolve a ambiguidade de email não-único: fixa o tenant de dev `DEFAULT_DEV_TENANT_ID`.)

2. **Órfão (email inexistente em `public.users`) → CRIAR a linha em `public.users`.**
   "Não alterar a entidade public" = não mudar a **estrutura/model** da tabela; **inserir dados (linhas) é permitido**.
   Colunas obrigatórias a preencher na criação: `id` (novo uuid), `tenant_id` = `00000000-0000-0000-0000-000000000000`, `email`, `name` (fallback p/ email se nulo), `app_role` = **`customer-member`** (menor privilégio; valores válidos em `apps/api-app/src/common/roles.ts`), `status` = `active`, `created_at`/`updated_at` = agora. `keycloak_id` = `google_sub` quando disponível.

3. **Dados existentes → REMAPEAR via migration.**
   `user_id` das 4 entidades: `personas.users.id` → `public.users.id`, casando por email (via `personas.users`), antes de dropar a tabela. Órfãos: criar em `public.users` conforme decisão 2.

4. **Remover a entidade `users` do schema `personas`.**
   Dropar a tabela `personas.users` + remover o model `User` e o store local (`upsert_user`, `get_user_by_sub`, `get_user_by_email`, `upsert_credentials_user`, `_user_to_dict`, `scripts/seed_user.py`).
   "Pode remover qualquer preocupação com auth desta API, pois será tratada em outro momento" — não manter tabela/credenciais de usuário aqui; identidade continua vindo dos headers do gateway.

## Riscos / a resolver no Design (verificar contra o banco dev)

- **FK do tenant all-zeros:** `public.users.tenant_id` tem FK→`public.tenants`. O seed do api-app cria o tenant MJV com id `...0001`, não `...0000`. Se a linha `public.tenants` com id `00000000-0000-0000-0000-000000000000` **não existir**, a criação de órfão falha. Verificar existência no RDS dev; se ausente, decidir (usar outro tenant / garantir a linha).
- **Origem do email:** hoje `x-user-email` é opcional (default `""`). Keyar por email exige email presente/confiável no header. Definir comportamento quando ausente.
- **`env.py` com `include_schemas=True` sem `include_object`:** autogenerate enxerga `public`; a migration de dados/DDL deve ser escrita à mão (não autogenerate ingênuo) e usar SQL totalmente qualificado.
- **`compare_metadata`/drift:** após dropar `personas.users`, garantir que o drift-check continue limpo.
