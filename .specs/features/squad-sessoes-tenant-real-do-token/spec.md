# Sessões do AI Squad no tenant REAL do token — Especificação

> Status: **TASKS** — decisões fechadas em `context.md`, design inline aqui, tarefas em
> `tasks.md`. Aguardando aprovação do usuário para iniciar a execução.
> Escopo disparador: *"a página `https://aira-plataform.mjvmobile.com.br/canvas/library/sessions`
> deve carregar somente as sessões do tenant do usuário que está autenticado"*.

## Problem Statement

A página **já filtra por tenant** — e é o filtro que está furado.

`GET /squad/sessions` (v1 e v2) declara `Depends(get_resolved_tenant_id)` e
`store.list_sessions(tenant_id)` filtra pela coluna `crew.sessions.tenant_id`
(`routes/sessions.py:415-417`, `store.py:454`). O que não funciona é a **resolução** de qual
tenant é o chamador:

1. `user_directory.tenant_do_usuario` resolve com
   `SELECT tenant_id FROM public.users WHERE keycloak_id = :sub` (`user_directory.py:50`). Depois
   da remoção do Keycloak o `sub` do access token **é** `public.users.id`, enquanto `keycloak_id`
   guarda o sub do **Google**. O JOIN nunca casa. Vale igual para `mjv_atribuido`
   (`user_directory.py:82`) e `customer_default_mjv` (`user_directory.py:112`).
2. `_resolve_tenant_id` termina em `or DEFAULT_DEV_TENANT_ID` nos dois ramos
   (`tenant.py:129` e `tenant.py:136`) → **todo chamador cai no tenant de bypass
   `00000000-0000-0000-0000-000000000000`**.
3. A migration `e5f6a7b8c9d0` carimbou **100% das sessões existentes** com esse mesmo valor (o
   `server_default` da coluna *é* o backfill — decisão C-2 da feature anterior).

Resultado: o `WHERE` roda, mas usuários e sessões estão todos no **mesmo balde**. A tela mostra
tudo para todos.

É o **mesmo defeito de classe** já corrigido na `api-personas-sinteticas-quali`
(`.specs/features/personas-identidade-via-jwt/`, MRs !398/!399 e !427/!428). Existe inclusive um
ponto de recuperação local — `60bef359 wip(api-ai-squad): remove fallback de tenant de dev` —
que apenas remove o fallback: **insuficiente**, porque deixa `None` tipado como `str` e não
conserta nenhuma das três consultas.

### Diagnóstico — leitura de código

| # | Fato | Evidência |
|---|---|---|
| 1 | O access token carrega `sub` = `public.users.id` e o claim `tenant_id` | `apps/api-auth/src/infrastructure/token/jwt-token.service.ts:14-31`; `login-google.usecase.ts:67`, `login-local.usecase.ts:58`, `refresh-token.usecase.ts:77` (os **três** fluxos preenchem `tenant_id: user.tenantId`) |
| 2 | O gateway propaga `x-tenant-id`, `x-user-sub`, `x-app-roles` e **apaga** os mesmos headers vindos do cliente | `apps/api-gateway/src/plugins/tenant-context.ts:14-46`; `auth.helpers.ts:154-163` |
| 3 | `/squad/*` passa pelo gateway com prefixo íntegro | `apps/api-gateway/src/app.ts:214-220` (`prefix:'/squad'`, `rewritePrefix:'/squad'`) |
| 4 | O `x-customer-id` do front **atravessa** o gateway (não está na lista de headers apagados) | `tenant-context.ts:16-25`; `apps/web/src/features/aira-squad/lib/squad-engine.ts:620-624` |
| 5 | O api-ai-squad **ignora** `x-tenant-id` por decisão registrada (C-4) e resolve tudo no banco | `apps/api-ai-squad/src/tenant.py:14-18` |
| 6 | As 3 consultas casam por `keycloak_id`, que nunca é igual ao `sub` | `user_directory.py:50, 82, 112` |
| 7 | Os dois ramos da resolução terminam no tenant de bypass | `tenant.py:129, 136` |
| 8 | A coluna nasceu com `server_default` = tenant de bypass, e ele **fica** na coluna | `models.py:124-126`; `alembic/versions/e5f6a7b8c9d0_sessions_tenant_id.py:52-60` |
| 9 | ⚠ O gateway também tem fallback: sem claim `tenant_id`, manda `x-tenant-id: 0000…` | `auth.helpers.ts:163` (`claims.tenant_id ?? DEFAULT_DEV_TENANT_ID`) |
| 10 | O `currentTenantId` do front é `null` até um usuário MJV escolher cliente no switcher — usuário de cliente **nunca** manda `x-customer-id` | `apps/web/src/providers/TenantProvider.tsx:19-24` |

### Diagnóstico — MEDIDO no RDS dev (02/09/2026, leitura read-only)

É o banco por trás de `aira-plataform.mjvmobile.com.br`
(`aira-postgres-dev…/airadb`, conta AIRA-DEV 546494700342).

| Medida | Valor |
|---|---|
| `SELECT count(*) FROM crew.sessions` | **36** (todas `status='done'`, criadas de 19/08 a 02/09) |
| `SELECT tenant_id, count(*) FROM crew.sessions GROUP BY 1` | **`00000000-…0000`: 36 — 100%** |
| `SELECT count(*) FROM public.users WHERE keycloak_id = id::text` | **0 de 13** — o JOIN nunca casa |
| `SELECT count(*) FROM public.mjv_customer_assignments` | **0** — `customer_default_mjv` também nunca resolve |
| Usuários por tenant | `9fbac780…` "mjv.com.br": 8 (7 `mjv-member` + 1 `mjv-admin`) · `dcd8469b…` "UAT Cliente Teste": 2 `customer-member` · `1f2176cb…` "Febraban2026": 1 `customer-admin` · `b7db4eab…` "Inovação - MJV": 1 · `…0001` "MJV Technology & Innovation": 1 `mjv-admin` |
| Usuários com `tenant_id` nulo | **0 de 13** |
| Usuário algum no tenant de bypass `…0000` | **nenhum** (o `…0001` é outro tenant, real) |
| Colunas de `crew.sessions` | 22 — **nenhuma de dono** (sem `user_id`/`created_by`) |
| Sessões por squad | `opportunity-committee`: 27 · `simulacao-de-impactos`: 9 |

Duas consequências que o número fecha:

- Os 5 tenants de usuário são distintos e reais; **as 36 sessões estão num tenant que não
  pertence a ninguém**. Passar a filtrar de verdade esconde o acervo inteiro — daí o backfill
  (`SQTR-07`), decidido com o dado na mão.
- Como nenhum usuário vive no tenant de bypass, tratar `x-tenant-id: 0000…` como *tenant não
  determinado* (`SQTR-05`) não derruba ninguém — e fecha o fallback do gateway (#9).

## Goals

- [ ] `GET /squad/sessions` devolve **apenas** as sessões do tenant efetivo do chamador, resolvido
      da identidade que chega no request — sem consulta a `public.users` no caminho não-MJV.
- [ ] Nenhum caminho de resolução devolve o tenant de bypass: o que sobra é sempre identidade real
      do token, ou erro.
- [ ] Uma sessão nova não consegue nascer no tenant de bypass nem por omissão (o `server_default`
      sai da coluna).
- [ ] O acervo existente não fica órfão: as 36 sessões vão para o tenant `mjv.com.br`.
- [ ] Contrato de resposta e front **inalterados** — nenhum arquivo de `apps/web` muda.

## Out of Scope

| Item | Motivo |
|---|---|
| Fechar a regra de prioridade 10 do ALB que publica `/squad/*` fora do gateway | Decisão do usuário (02/09). É risco pré-existente já registrado (`tenant.py:37-39`, memória `project_squad_alb_bypassa_gateway_sem_auth`); exige mudança de infra com blast radius próprio |
| Gravar o usuário dono da sessão (`created_by`) | Contraria a decisão C-1 da feature anterior (escopo é o tenant, não o usuário). É o que tornaria o backfill derivável — vale como follow-up, não como parte deste fix |
| Remover a coluna `public.users.keycloak_id` | Vestigial, mas com outros leitores fora deste serviço |
| Remover o fallback do gateway (`auth.helpers.ts:163`) | Toca todos os serviços atrás do gateway; aqui ele é neutralizado na borda deste serviço (`SQTR-05`) |
| `api-ai-squad-legacy` | Motor antigo, fora do caminho desta tela |

---

## Requirements

### SQTR-01 — Não-MJV resolve pelo claim, sem tocar o banco

Chamador **sem** role MJV tem o tenant efetivo lido de `x-tenant-id` (derivado pelo gateway do
claim `tenant_id`). Zero round-trip ao RDS nesse ramo.

*Prova:* teste com dublê de `UserDirectory` que **conta chamadas** e afirma `0` para o ramo
não-MJV (o `FakeDirectory` de `tests/test_tenant_resolucao.py` já conta).

### SQTR-02 — Precedência do usuário MJV

Para `mjv-admin`/`mjv-member`, nesta ordem: `x-customer-id` (admin honra sem validar; member
exige atribuição, senão **403**) → `customer_default_mjv(sub)` → **`x-tenant-id` do próprio
token** → 401. Paridade exata com `api-personas.../adapters/http/auth.py:107-133`.

O terceiro degrau não é conveniência: `public.mjv_customer_assignments` está **vazia** e 8 de 13
usuários são MJV — sem ele, 401 para a maioria de quem hoje usa a tela.

*Prova:* 5 testes de ramo, sem banco.

### SQTR-03 — As consultas MJV casam por `public.users.id`

`mjv_atribuido` e `customer_default_mjv` passam a filtrar por
`mjv_user_id = CAST(:sub AS uuid)` — o `sub` **é** o `public.users.id`, então o JOIN com
`public.users` some junto. `tenant_do_usuario` é **removido** (Protocol incluído): sem consumidor
depois do SQTR-01, e mantê-lo é manter viva a consulta que nunca casa.

*Prova:* testes `-m pg` com `public.mjv_customer_assignments` povoada — atribuição existe → `True`;
não existe → `False`; `sub` malformado → `False` (não exceção); default pega o `assigned_at` mais
recente.

### SQTR-04 — O tenant de bypass sai do código de resolução

`DEFAULT_DEV_TENANT_ID` deixa de existir em `tenant.py`. Nenhum ramo de `_resolve_tenant_id`
devolve valor que não venha do request.

*Prova:* teste que varre os 6 ramos e afirma que **nenhum** devolve `00000000-…0000`; e
`grep -n DEFAULT_DEV_TENANT_ID src/tenant.py` sem saída.

### SQTR-05 — `x-tenant-id` ausente **ou igual ao tenant de bypass** → 401

O último degrau exige tenant real. Header vazio → 401 `"Tenant não determinado"`. Header valendo
`00000000-0000-0000-0000-000000000000` → **mesmo 401**: é o fallback do gateway
(`auth.helpers.ts:163`) chegando aqui, e aceitá-lo reabriria exatamente o balde compartilhado que
esta entrega fecha. Medido: nenhum usuário do banco vive nesse tenant.

*Prova:* 2 testes (header ausente; header = tenant de bypass) — ambos 401.

### SQTR-06 — A coluna perde o `server_default` de bypass

Migration `f6a7b8c9d0e1` remove o `server_default` de `crew.sessions.tenant_id` (a coluna segue
`NOT NULL` e indexada) e o `models.py` acompanha. `create_session` já exige `tenant_id` desde a
feature anterior; o default só existia como backfill do `ADD COLUMN` e hoje é rede que
transformaria um caminho de escrita esquecido em vazamento silencioso — o mesmo defeito que a
`api-personas` levou 13 dias para enxergar (`project_personas_tenant_na_escrita`).

*Prova:* teste de metadata (a coluna existe, é `NOT NULL`, indexada, **sem** `server_default`) +
teste `-m pg` de `upgrade`/`downgrade`.

### SQTR-07 — Backfill das 36 sessões legadas → tenant `mjv.com.br`

`UPDATE crew.sessions SET tenant_id = '9fbac780-67a9-407d-99c8-9796b77a3578'
WHERE tenant_id = '00000000-0000-0000-0000-000000000000';`

**Runbook, não migration.** O destino é um UUID de um tenant específico *deste banco*: cravá-lo
numa migration o aplicaria a qualquer ambiente que rodasse o Alembic, onde esse tenant pode não
existir. A `api-personas` pôde usar migration porque lá o destino era **derivável**
(`JOIN public.users ON u.id = t.user_id`); aqui não há coluna de dono, então o valor é decisão
operacional por ambiente.

⚠ **Ordem no tempo**: código e `UPDATE` abrem a MESMA janela de tela vazia em qualquer ordem
(lição já registrada em `personas-identidade-via-jwt`). O runbook roda **logo após** o deploy da
imagem corrigida, e verifica antes e depois.

### SQTR-08 — Os desfechos de erro existentes ficam de pé

`x-user-sub` ausente → 401 `"identidade ausente (x-user-sub)"`. `mjv-member` não atribuído ao
customer selecionado → 403. `OperationalError` no diretório → 503 com mensagem **opaca** (sem
citar `public`, `users`, `SELECT` ou `crew`).

*Prova:* os testes que já afirmam isso continuam verdes, sem edição.

### SQTR-09 — Contrato e front inalterados

Nenhuma rota muda assinatura, código de status de sucesso ou corpo de resposta. Nenhum arquivo de
`apps/web` é tocado: o front já manda `x-customer-id` quando há cliente selecionado
(`squad-engine.ts:620-624`) e nada mais lhe é exigido.

*Prova:* `git diff --stat` da entrega não lista `apps/web/`; a suíte do web não é gate desta MR.

---

## Design (inline — não há decisão arquitetural nova)

Porte direto de um desenho **já em produção** na `api-personas` desde 01/09. Dois arquivos:

**`src/tenant.py`** — a máquina de decisão vira:

```
sem x-user-sub                            → 401 "identidade ausente (x-user-sub)"
roles ∩ {mjv-admin, mjv-member} ≠ ∅
├── x-customer-id presente
│   ├── mjv-admin                         → x-customer-id
│   └── mjv-member + atribuído            → x-customer-id
│       mjv-member + NÃO atribuído        → 403
└── sem x-customer-id                     → customer_default_mjv(sub) se resolver
                                             ↓ (não resolveu: cai no degrau final)
(todos os demais, MJV ou não)             → x-tenant-id do token
                                             vazio OU == 0000… → 401 "Tenant não determinado"
OperationalError em qualquer consulta     → 503 (mensagem opaca)
```

**`src/user_directory.py`** — `tenant_do_usuario` sai (do adapter e do Protocol); as outras duas
trocam o JOIN por `keycloak_id` pelo predicado direto `mjv_user_id = CAST(:sub AS uuid)`. A
semântica de erro (tolerar → `None`/`False`, quem traduz 503 é o `tenant.py`) fica como está.

**`src/models.py` + migration `f6a7b8c9d0e1`** — sai o `server_default`; a coluna segue
`NOT NULL` + índice. `down_revision = 'e5f6a7b8c9d0'`, mesmo fail-loud de `CREW_DB_SCHEMA` das 5
anteriores.

O que **não** muda: `store.py` (o predicado de tenant já está lá, escopado, com a separação
segura/insegura), as rotas (todas já declaram a dependency), o front, o gateway, a api-auth.

---

## Success Criteria

1. Duas contas em tenants distintos veem listas **disjuntas** em `/canvas/library/sessions`.
2. Um `mjv-admin` que troca de cliente no switcher vê a lista **daquele** cliente.
3. Nenhuma resposta do serviço leva o tenant de bypass, em nenhum ramo.
4. As 36 sessões legadas aparecem para os usuários de `mjv.com.br` (e para mais ninguém).
5. Gate default do `api-ai-squad` sem regressão contra a baseline medida em T0
   (memória: 1343 passed / 2 falhas ambientais em 31/08 — **a medida de T0 é que vale**).
6. Gate `-m pg` com a mesma lista de `FAILED` da baseline (memória: 59 falhas pré-existentes).
