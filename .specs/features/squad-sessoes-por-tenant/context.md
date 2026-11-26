# Contexto — decisões do usuário

Registradas em 2026-08-17, durante a análise que originou esta spec. Cada uma fecha uma
área cinzenta que mudaria materialmente o desenho.

---

## C-1 — Escopo de visibilidade: **por tenant**

Uma sessão pertence ao TENANT, não ao usuário. Qualquer membro do mesmo cliente lista, lê,
renomeia, exclui e conversa com qualquer sessão do tenant.

**Por quê, e não as alternativas:** é exatamente o desenho de `grupos` e `entrevistas` no
`api-personas-sinteticas-quali` (`repositories.py:318` — *"Escopo por tenant (não por
user_id): grupo é compartilhado no tenant"*). Escopo por usuário quebraria o uso
colaborativo: outro membro do cliente não conseguiria retomar nem revisar a sessão de um
colega. Tenant + usuário adicionaria colunas e regra de leitura sem demanda que a
justifique hoje.

**Consequência:** a tabela `sessions` ganha `tenant_id` e **não** ganha `user_id`.

---

## C-2 — Backfill: **tenant de dev** (`00000000-0000-0000-0000-000000000000`)

As sessões já gravadas recebem a constante de bypass multi-tenant que gateway
(`auth.helpers.ts:163`) e personas (`auth.py:40`, `models.py:26`) já usam.

**Por quê:** a coluna nasce `NOT NULL` com `server_default`, então o backfill é o próprio
default — um passo, sem `UPDATE` separado e sem estado nulo permanente que todo filtro
precise tratar depois. Apagar as sessões existentes não foi escolhido; deixar `NULL`
invisível criaria um terceiro estado para sempre.

**Consequência:** sessões antigas continuam existindo e ficam visíveis a quem estiver no
tenant de dev. Isso é aceitável porque é o mesmo balde onde o gateway já joga qualquer JWT
sem claim `tenant_id`.

---

## C-3 — Entrada pelo ALB: **fail-closed**

Sem identidade nos headers, as rotas de sessão respondem **401**. Fecha o vazamento pelas
duas entradas (gateway e ALB prioridade 10) sem depender de mudança de infra.

**Por quê, e não "só o gateway por enquanto":** a regra prioridade 10 do ALB publica
`/squad/*` sem passar pelo gateway (registrado em `STATE.md:292` e em 6 specs). Um filtro
que confiasse no header sem exigi-lo deixaria a porta do ALB escancarada — quem soubesse a
URL continuaria lendo tudo.

**Fechar a regra do ALB ficou FORA de escopo** (papel SSO é read-only; vira pedido ao time
de infra). Esta feature torna a porta inútil, não a fecha.

---

## C-4 — Resolução do tenant: **portar a do personas**, não confiar no `x-tenant-id`

O serviço passa a ter o equivalente de `adapters/http/auth.py` + `UserDirectory`: resolve o
tenant efetivo a partir de `x-user-sub` + `x-app-roles` + `x-customer-id`, consultando
`public.users` e `public.mjv_customer_assignments` na mesma engine.

**Por quê, e não o header puro:** o gateway deriva `x-tenant-id` do claim `tenant_id` do
JWT e **ignora** o `x-customer-id` (`tenant-context.ts:34` não o lê nem o apaga). Um
`mjv-admin` que troca de cliente na interface veria, com o header puro, as sessões do
próprio tenant MJV — nunca as do cliente selecionado. O front já manda `x-customer-id` a
partir do `TenantProvider` nas rotas de personas
(`features/research/services/entrevistas-api.ts:69`); o AI Squad passa a ter a mesma
semântica.

**Custo aceito:** traz acesso cross-schema (`public.*`) para um serviço que hoje só fala com
o schema `crew`. Sem infra nova — a `DATABASE_URL` do secret compartilhado já aponta para o
`airadb`, o mesmo banco (`README.md:100-101`).

---

## C-5 — `sub` não resolvido: **paridade** com o personas (2026-08-17)

`_resolve_tenant_id` do personas termina em `return tenant_id or DEFAULT_DEV_TENANT_ID`
(`auth.py:149`): um `x-user-sub` que **não** resolve em `public.users` cai no tenant de dev
em vez de tomar 401. O AI Squad herda esse comportamento.

**Por quê:** a diferença de comportamento entre dois produtos da mesma tela custa mais em
suporte do que o balde de dev custa em risco — e esse balde já é onde o gateway joga todo
JWT sem claim `tenant_id` (`auth.helpers.ts:163`), hoje, para os dois produtos.

**O que isto NÃO afrouxa:** o fail-closed de C-3 continua valendo para a **ausência** de
identidade — sem `x-user-sub` é 401, e é isso que fecha a entrada direta pelo ALB. A
paridade se aplica só ao `sub` presente que não resolve em `public.users`.

**Registrar como pendência conhecida:** dois tenants "não resolvidos" compartilham o balde
de dev e se veem mutuamente. Fecha quando o provisionamento garantir `public.users` para
todo `sub` emitido — mesma condição que já vale para o personas.
