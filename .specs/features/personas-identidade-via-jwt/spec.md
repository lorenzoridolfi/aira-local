# Identidade (user_id + tenant_id) via JWT no api-personas — Especificação

> Status: **TASKS** — decisões fechadas (`context.md`), design em `design.md`, tarefas em `tasks.md`.
> Aguardando aprovação do usuário para iniciar a execução.
> Escopo disparador: “ao solicitar a visualização de grupos de personas, o JWT deve conter
> `user_id` e `tenant_id` para uso na api-personas”.

## Problem Statement

A `api-personas-sinteticas-quali` **não usa a identidade que já vem no JWT**. Para cada
requisição ela reconstrói essa identidade contra o banco: `user_id` por **e-mail** e `tenant_id`
por **`public.users.keycloak_id`**. As duas resoluções são redundantes (o token já carrega o
dado) e a do tenant está **quebrada desde a remoção do Keycloak** — o `sub` do token passou a ser
`public.users.id`, enquanto `keycloak_id` guarda o `sub` do **Google**. O `JOIN` nunca casa.

Hoje isso não aparece porque o fallback `or DEFAULT_DEV_TENANT_ID` joga todo mundo no tenant
`00000000-…-000000000000` — o mesmo valor com que a migration `j0e1f2a3b4c5` preencheu 100% das
linhas de `personas.*`. A listagem “funciona” **por coincidência**. Removido o fallback (é
exatamente o que a working tree faz agora), o tenant vira `None` e a visualização de grupos
devolve lista vazia (REST) ou estoura o stream (SSE).

### Diagnóstico (leitura de código — cada afirmação com referência)

| # | Fato | Evidência |
|---|---|---|
| 1 | O JWT **já contém** `sub` = `public.users.id` e o claim `tenant_id` | `apps/api-auth/src/infrastructure/token/jwt-token.service.ts:14-31`; `login-google.usecase.ts:64-71`; `refresh-token.usecase.ts:73-80` |
| 2 | O gateway já propaga `x-user-sub` (=`sub`), `x-tenant-id` (=`tenant_id`), `x-user-email`, `x-app-roles`, e **apaga** os mesmos headers vindos do cliente | `apps/api-gateway/src/plugins/auth.helpers.ts:158-181`; `plugins/tenant-context.ts:14-46` |
| 3 | O gateway aceita **um único emissor** (chave RS256 estática da api-auth, `iss` obrigatório) — logo `sub` é sempre `public.users.id` | `apps/api-gateway/src/plugins/auth.ts:48-56`; `src/config/env.ts:19-29` |
| 4 | A api-personas **ignora `x-tenant-id`** e resolve o tenant com `WHERE keycloak_id = :sub` | `…/adapters/http/auth.py:110-150`; `…/adapters/persistence/user_directory.py:47-66` |
| 5 | `keycloak_id` recebe o **sub do Google**, não o `users.id` → o `JOIN` do #4 nunca casa | `apps/api-auth/src/infrastructure/app/app-provision.client.ts:96-103`; `apps/api-app/prisma/schema.prisma:54` |
| 6 | A api-personas resolve `user_id` por **e-mail** (round-trip + cache TTL 300s), embora `sub` já **seja** esse id | `…/adapters/http/auth.py:81-107` |
| 7 | Sem tenant, `listar(None)` vira `tenant_id IS NULL` → **lista vazia** (a coluna é NOT NULL) | `…/adapters/persistence/repositories.py:264` |
| 8 | No SSE o mesmo caminho hoje executa `raise "Tenant nao informado"` — `raise` de `str` levanta `TypeError`, não um erro tratado | `…/application/grupos_stream_service.py:111-118` (working tree) |
| 9 | Já houve instrumentação de performance temporária nesse exato ponto | `…/adapters/http/auth.py:151-166` (`get_resolved_tenant_id`) |
| 10 | `/personas/*` é publicado **direto pelo ALB**, sem passar pelo gateway | memória `project_alb_direct_path_routing`; mesma classe do achado `/squad/*` |

### A confirmar no banco (não verificável por código — exige VPN + SSO)

```sql
-- Espera-se ~100% em 00000000-0000-0000-0000-000000000000
SELECT tenant_id, count(*) FROM personas.grupos_persona GROUP BY 1 ORDER BY 2 DESC;
-- Espera-se 0 linhas casando (keycloak_id guarda o sub do Google)
SELECT count(*) FROM public.users WHERE keycloak_id::text = id::text;
```

Se a primeira consulta confirmar a concentração em `0000…`, **passar a filtrar pelo tenant real
esconde todos os grupos existentes** enquanto não houver backfill (ver `IDJWT-06`).

## Goals

- [ ] `GET /personas/grupos` e o snapshot do SSE devolvem os grupos do tenant do usuário usando
      **exclusivamente** a identidade que chega no request (JWT → headers do gateway), sem
      consulta a `public.users` no caminho quente.
- [ ] Zero round-trip ao RDS na dependência de auth do caminho quente (hoje: 1 por `user_id`
      fora do cache + 1 por tenant).
- [ ] Ausência de identidade → **401 determinístico**, nunca um tenant de dev implícito.
- [ ] Nenhuma linha existente de `personas.*` fica órfã/invisível após a mudança.

## Out of Scope

| Item | Motivo |
|---|---|
| Fechar a regra do ALB que publica `/personas/*` fora do gateway | Mesma decisão C-3 já tomada para `/squad/*`: a feature não piora nem conserta a porta; fechá-la é trabalho de infra, com blast radius próprio |
| Remover a coluna `public.users.keycloak_id` | Vestigial após a remoção do Keycloak, mas há outros leitores; limpeza é follow-up |
| Trocar o modelo de autorização (roles/guards) | Só a **identidade** (quem/qual tenant) muda; regras de permissão ficam como estão |
| Assinar/validar JWT dentro da api-personas | O contrato de confiança gateway→serviço (headers `x-*`) é o padrão do monorepo (api-app, api-ai-squad) |
| `api-ai-squad` | Tem o mesmo desenho de resolução (e alterações pendentes na working tree), mas é outra entrega |

---

## User Stories

### P1: Visualizar grupos de personas com o tenant do próprio token ⭐ MVP

**User Story**: Como usuário de um cliente, quero abrir a tela de grupos de personas e ver os
grupos do meu cliente, para trabalhar sem depender de um fallback de tenant de desenvolvimento.

**Why P1**: é o pedido literal e o caminho hoje quebrado quando o fallback sai.

**Acceptance Criteria**:

1. WHEN um request chega a `GET /personas/grupos` com `x-tenant-id` presente THEN o serviço SHALL
   filtrar os grupos por esse tenant **sem** consultar `public.users`.
2. WHEN um request chega sem `x-user-sub` **ou** sem `x-tenant-id` THEN o serviço SHALL responder
   **401** (nunca lista vazia, nunca tenant de dev).
3. WHEN o cliente forja `x-tenant-id` numa chamada via gateway THEN o gateway SHALL descartá-lo e
   substituí-lo pelo derivado do JWT (comportamento já existente, afirmado por teste de regressão).
4. WHEN a resposta é montada THEN o serviço SHALL **não** emitir nenhuma query a `public.users`
   no caminho da dependência de auth (afirmado por teste com dublê que falha se chamado).

**Independent Test**: request com headers de um tenant A devolve só os grupos de A; o mesmo
request sem `x-tenant-id` devolve 401. Ambos em teste de integração, sem banco `public`.

---

### P2: Identidade do dono (`user_id`) direto do token

**User Story**: Como plataforma, quero que o `user_id` gravado em grupos/personas venha do token,
para não pagar um lookup por e-mail nem depender de um cache de 5 min para a identidade.

**Why P2**: a criação/edição funciona hoje (o lookup por e-mail casa); o ganho é performance e
coerência — mas mexe em **escrita**, então merece degrau próprio.

**Acceptance Criteria**:

1. WHEN um request autenticado chega a qualquer rota que grave `user_id` THEN o serviço SHALL usar
   a identidade do token, e o valor gravado SHALL ser idêntico ao que o lookup por e-mail
   devolveria hoje (`public.users.id`).
2. WHEN a identidade do token está ausente THEN o serviço SHALL responder 401 antes de qualquer
   escrita.
3. WHEN o SSE emite ticket THEN o canal `personas_grupos:{user_id}` SHALL usar o mesmo id do
   `publicar_mudanca`, preservando o pareamento publicador/assinante.

**Independent Test**: criar grupo via API e conferir que `grupos_persona.user_id` é o mesmo
`public.users.id` de antes (comparação contra uma linha criada pelo caminho antigo).

---

### P2: MJV com cliente selecionado continua vendo o cliente certo

**User Story**: Como usuário MJV (`mjv-admin`/`mjv-member`), quero que trocar de cliente continue
trocando o que vejo em grupos de personas.

**Why P2**: hoje o claim `tenant_id` do JWT é sempre o tenant **de origem** do usuário
(`find-user-by-email.use-case.ts:20-25` devolve o tenant do próprio usuário; o parâmetro
`tenantId` só resolve feature flags). Confiar cegamente no claim **regride** a troca de cliente —
é exatamente a decisão C-4 já registrada no STATE.md.

**Acceptance Criteria**:

1. WHEN um `mjv-admin` com cliente C selecionado pede a lista THEN o serviço SHALL devolver os
   grupos de C, não os do tenant MJV.
2. WHEN um `mjv-member` **não atribuído** a C tenta usar C THEN o serviço SHALL responder 403.
3. WHEN um usuário não-MJV envia `x-customer-id` THEN o serviço SHALL ignorá-lo e usar o tenant
   do token.

**Independent Test**: três requests (admin com C, member sem atribuição, não-MJV forjando
`x-customer-id`) contra dublê de diretório.

---

### P3: Observabilidade e limpeza do caminho de auth

**User Story**: Como quem opera o serviço, quero o caminho de auth sem `print` de depuração, sem
instrumentação temporária e sem `raise` de string, para diagnosticar por log estruturado.

**Acceptance Criteria**:

1. WHEN o tenant não pode ser determinado THEN o serviço SHALL levantar `HTTPException(401)` —
   nunca `raise "<str>"` (que vira `TypeError`).
2. WHEN o serviço processa um request THEN ele SHALL **não** escrever identidade em `stdout` via
   `print`.

---

## Edge Cases

- WHEN um access token **antigo** (emitido antes da mudança) ainda válido chega THEN o
  comportamento SHALL ser o mesmo — os claims usados (`sub`, `tenant_id`) já existem hoje, então
  não há janela de incompatibilidade.
- WHEN `x-tenant-id` chega com valor que não é UUID THEN o serviço SHALL responder 401/422 sem
  vazar detalhe de banco (o filtro cai em `CAST` inválido hoje).
- WHEN o SSE é aberto (o `EventSource` **não envia headers**) THEN o tenant SHALL continuar vindo
  **do ticket** — o ticket já embute `tenant`; a mudança é só na origem do valor embutido.
- WHEN o usuário existe em mais de um tenant com o mesmo e-mail THEN a ambiguidade do lookup atual
  desaparece (o token não é ambíguo) — ganho colateral.
- WHEN alguém chama `/personas/*` **direto pelo ALB** com headers forjados THEN o serviço SHALL
  continuar confiando neles (risco **pré-existente**, ver Out of Scope) — a feature não amplia a
  superfície: hoje forjar `x-user-email` já entrega os dados de qualquer usuário.

---

## Áreas cinzentas — **FECHADAS em 2026-08-19** (detalhe em `context.md`)

| # | Questão | Decisão |
|---|---|---|
| **G1** | Como o `user_id` chega? | ✅ **(A) escolhida** — reusar `sub`, que **já é** `public.users.id` — zero mudança em api-auth e gateway; **(B)** claim explícito `user_id` + header `x-user-id` — mais legível e imune a uma futura mudança de semântica do `sub`, ao custo de tocar 3 serviços |
| **G2** | Tenant para usuários MJV | ✅ **(A) escolhida** — híbrido: JWT para não-MJV, resolução por `x-customer-id` mantida para MJV; **(B)** só JWT, com a troca de cliente reemitindo o token (exige a api-app devolver o tenant selecionado e validar a atribuição); **(C)** manter a resolução em banco só do tenant |
| **G3** | Linhas existentes no tenant `0000…` | ✅ **(A) escolhida** — migration de backfill a partir de `public.users.tenant_id` do dono; **(B)** manter o fallback só em dev; **(C)** aceitar a invisibilidade |
| **G4** | Alcance | ✅ **(A) escolhida** — todo o seam de auth da api-personas (`auth.py` — atinge grupos, personas, entrevistas, questionários de uma vez); **(B)** só as rotas de grupos (cria divergência: criação e listagem passariam a usar identidades diferentes) |

---

## Requirement Traceability

| ID | Story | Fase | Status |
|---|---|---|---|
| IDJWT-01 | P1: tenant do token no `GET /grupos` | Design | Pending |
| IDJWT-02 | P1: 401 determinístico sem identidade | Design | Pending |
| IDJWT-03 | P1: zero query a `public.users` no caminho quente | Design | Pending |
| IDJWT-04 | P2: `user_id` do token nas escritas | Design | Pending |
| IDJWT-05 | P2: MJV + `x-customer-id` preservado | Design | Pending |
| IDJWT-06 | P2: backfill de `tenant_id` em `personas.*` | Design | Pending |
| IDJWT-07 | P3: sem `print`/`raise` de string/instrumentação temporária | - | Pending |

**Cobertura:** 7 requisitos, 7 mapeados em tasks (`tasks.md`): IDJWT-01→T2/T5/T9, IDJWT-02→T2/T9,
IDJWT-03→T1, IDJWT-04→T1, IDJWT-05→T2/T3, IDJWT-06→T7/T8, IDJWT-07→T4/T5/T6.

---

## Success Criteria

- [ ] Abrir a tela de grupos de personas lista os grupos do cliente correto, com o fallback de
      tenant de dev **removido** do código.
- [ ] A dependência de auth não emite nenhuma query a `public.users` no caminho quente (P1) —
      afirmado por teste, não por medição manual.
- [ ] Nenhum grupo/persona/entrevista existente fica inacessível após o deploy (contagem por
      tenant antes × depois).
- [ ] Suíte do `api-personas` sem regressão frente ao baseline medido no início da execução.

---

## Riscos e pré-condições

1. **Working tree contestada.** Há alterações **não commitadas** exatamente nos arquivos-alvo
   (`api-personas/.../auth.py`, `grupos_stream_service.py`, `tests/e2e/test_auth.py`, e ainda
   `api-ai-squad/src/{models,tenant}.py`). Elas removem o `DEFAULT_DEV_TENANT_ID` e adicionam
   depuração. **Nada foi tocado por esta spec.** Antes de executar, decidir: commitar, guardar ou
   incorporar essas mudanças.
2. **Branch atual é `homolog`**, não uma feature branch.
3. O backfill (`IDJWT-06`) precisa de VPN + SSO (`aws_aira_plataform`) e da `DATABASE_URL` do
   secret — mesma logística da migration `j0e1f2a3b4c5`.
