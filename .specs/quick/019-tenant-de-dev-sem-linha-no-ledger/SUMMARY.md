# Summary — Quick Task 019

## O que mudou

`apps/api-app/prisma/seed.ts`, um arquivo:

1. **`DEV_TENANT_ID` + upsert do tenant de dev.** `00000000-0000-0000-0000-000000000000`,
   nome `Tenant de desenvolvimento (fallback)`, slug `dev-fallback`, status `active`.
   Vem antes dos usuários pelo mesmo motivo do tenant MJV: qualquer linha escrita no
   balde de dev tem FK aqui.

2. **Bloco de atribuição MJV → cliente.** Consulta os usuários com `appRole` em
   (`mjv-admin`, `mjv-member`) e cria `mjv_customer_assignments` ligando cada um ao
   próprio `tenantId`, com `skipDuplicates`. Usuários cujo tenant É o balde de dev são
   filtrados: atribuir a ele devolveria o fallback com outro nome e ainda faria
   `mjv_atribuido` aprovar um `x-customer-id` que nunca deveria ser selecionável.

`status: 'active'` e não `'ativo'` (como na linha do tenant MJV logo acima): o domínio
aceita `'trial' | 'active' | 'disabled'` (`customer-account.entity.ts:5`). A linha antiga
ficou como está — é `upsert` com `update: {}`, então mudá-la não mudaria nenhuma linha já
gravada.

## Verificação

**Typecheck** — `prisma/seed.ts` não entra no `tsconfig.json` do serviço
(`include: ["src/**/*"]`), então foi checado à parte, em strict:

```
npx tsc --noEmit --skipLibCheck --strict … prisma/seed.ts   → EXIT=0
```

(Os 146 erros de `tsc -p tsconfig.json` são pré-existentes e todos em `*.spec.ts`.)

**Seed aplicado**, e idempotente na segunda passada:

```
1ª: Seeded 6 MJV assignments (6 MJV users found, 0 already assigned or in the dev bucket).
2ª: Seeded 0 MJV assignments (6 MJV users found, 6 already assigned or in the dev bucket).
```

**Correção 1** — a consulta EXATA do `customer_default_mjv`
(`api-ai-squad/user_directory.py:110`) para o `sub` do usuário que loga:

```
antes:  (0 rows)                                   → null → tenant de dev
depois: 65695ed1-b2c3-402a-b64a-1b3a04c068d3       → tenant real (mjv.com.br)
```

**Correção 2** — a FK que recusava o balde de dev agora aceita, provado em transação
revertida para não sujar o ledger:

```
BEGIN; INSERT INTO llm_usage_events (… tenant_id '00000000-…-000000000000' …);
INSERT 0 1
ROLLBACK;
contagem final: 247 (inalterada)
```

⚠ **Não verificado ao vivo**: o `POST /internal/llm-usage` devolvendo 201 com o tenant de
dev. O `api-app` da plataforma foi derrubado no meio da verificação (porta 3001 livre,
processos de outro projeto no lugar). O que garante o caminho é a leitura de
`prisma-customer.repository.ts:53` — `findById` é `tenant.findUnique` sem filtro de
status, então a única condição do 404 era a ausência da linha. Vale repetir o probe com o
serviço de pé.

## Efeito colateral aceito

O balde de dev aparece na lista de clientes do MJV — `ListCustomersUseCase` chama
`findAll()` sem filtro de status. Já acontece com o tenant MJV interno; o nome
("fallback") existe para que ninguém o confunda com cliente real.

## Pendências que este fix NÃO cobre

- **[squad][produção] O fallback para o tenant de dev é divergência do `api-personas`.**
  `tenant.py:127` devolve `DEFAULT_DEV_TENANT_ID` quando o usuário MJV não tem cliente
  selecionado nem atribuição; o personas, no mesmo ponto (`auth.py:129`), usa o próprio
  tenant do usuário. Em produção, um `mjv-admin` sem atribuição navegando sem selecionar
  cliente gera sessão em tenant de dev, e o custo dela evapora do mesmo jeito — este seed
  não alcança isso.
- **[squad][sink] 4xx de tenant desconhecido envenena o breaker.** 5 eventos de um tenant
  inválido calam a coleta de TODOS os tenants por 30 s (`llm/usage.py:_registrar_falha`).
  Um 404 de tenant não é indisponibilidade do `api-app`: merece o tratamento do tenant
  vazio em `_despachar` (descarte com log próprio, sem tocar no breaker).
- **[web/squad] Duas fontes de verdade para "cliente do membro MJV".** O `TenantSwitcher`
  filtra por `mjv_scope_tenants` (atributo do JWT, `TenantSwitcher.tsx:65`); o squad valida
  por `mjv_customer_assignments` (banco). Um membro pode selecionar na interface um cliente
  para o qual não tem atribuição e tomar 403.
- **[api-app][seed] `MJV_USERS` tem ids duplicados.** Três entradas usam
  `11111111-0000-0000-0000-000000000001` (linhas 1105-1107); com `skipDuplicates`, apenas
  Diogo entra e Lucas Henriques e Fernanda Costa são silenciosamente descartados.
