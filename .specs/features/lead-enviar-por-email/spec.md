# Enviar por email — captura de lead

**Status:** Especificada
**Criada em:** 2026-08-21
**Escopo:** Large (front + backend + migration de banco)

## Problema

Na tela de resultados da pesquisa (`/quali/:entrevistaId/research`) a única ação primária
é um dropdown "Enviar a um Espaço", que navega para um workspace interno. Não existe
caminho para capturar o contato de quem quer receber a pesquisa por email — o dado do
interessado (nome + email + qual pesquisa) se perde.

## Objetivo

Trocar a ação primária por "Enviar por email", que abre um modal de nome + email, e
persistir esse contato como **lead** numa tabela nova no RDS, amarrado ao ID da sessão
que gerou a pesquisa.

## Decisões (confirmadas com o usuário em 21/08)

| # | Decisão | Alternativa descartada |
|---|---------|------------------------|
| D1 | Tabela e endpoint na **api-app** (NestJS + Prisma, RDS Postgres, schema `public`) | api-personas / api-ai-squad |
| D2 | Esta entrega **só grava o lead** — não dispara email | Gravar + enviar pelo mailer |
| D3 | O dropdown "Enviar a um Espaço" é **substituído por completo** | Manter os dois botões |
| D4 | Endpoint **autenticado** pelo gateway (`/app/*`, JWT + `x-tenant-id`) | Rota pública |

### Decisões técnicas derivadas

- **D5 — `source_type` é `VARCHAR(50)`, não enum PG.** O padrão do repo usa enum
  (`ChatMessageRole`), mas novas origens de lead (quant, forms, workshop) devem entrar
  sem migration. A restrição fica na borda, via Zod.
- **D6 — `created_by_sub` é `VARCHAR(255)` SEM FK.** O header `x-user-sub` carrega o
  `sub` do Keycloak, que **não** é o UUID de `public.users`. Criar FK ali produziria
  violação de integridade em toda requisição (mesma armadilha do JOIN por `keycloak_id`
  que casava 0 de 11 usuários na api-personas).
- **D7 — Nada muda no api-gateway.** O proxy `/app` → `API_APP_URL` com
  `rewritePrefix: ''` (`apps/api-gateway/src/app.ts:169-182`) já cobre qualquer rota
  nova da api-app. `POST /app/leads` chega no controller como `POST /leads`.

## Requisitos

### Frontend

- **RF-01** — O botão primário da tela de research exibe o texto **"Enviar por email"**
  (sentence case; grafia "email" sem hífen, dominante nos labels do repo).
- **RF-02** — Clicar no botão abre um modal, não um dropdown. O dropdown de Espaços e a
  navegação para `/workspaces/*` saem da tela (D3).
- **RF-03** — O modal contém os campos **Nome** e **Email**, um botão **Enviar** e um
  botão **Cancelar**.
- **RF-04** — O botão **Enviar** fica desabilitado enquanto nome estiver vazio ou o email
  não casar formato válido. Durante o envio exibe estado de carregamento e bloqueia
  fechamento do modal.
- **RF-05** — Envio bem-sucedido fecha o modal, limpa os campos e mostra toast de sucesso.
- **RF-06** — Falha de rede/servidor mantém o modal aberto e mostra toast de erro, sem
  vazar detalhe técnico do backend.
- **RF-07** — O modal vale nas duas variantes de layout já existentes: ação do
  `PageHeader` (md+) e CTA da barra inferior mobile (`<md`).
- **RF-08** — Sem `entrevistaId` resolvido (nem na URL, nem no `ReviewContext`), o botão
  fica desabilitado — não há sessão para amarrar o lead.

### Backend (api-app)

- **RB-01** — Novo endpoint **`POST /leads`** (público como `POST /app/leads` via
  gateway), respondendo **201** com `{ id }`.
- **RB-02** — Corpo aceito: `{ name: string, email: string, sessionId: string,
  sourceType?: 'quali-research' | 'ai-squad-session' }`. `sourceType` default
  `'quali-research'`.
- **RB-03** — `tenantId` vem do header `x-tenant-id` e `createdBySub` do header
  `x-user-sub`, ambos injetados pelo gateway — nunca do corpo da requisição.
- **RB-04** — Validação de domínio: nome não vazio (trim), email em formato válido,
  `sessionId` não vazio. Violação → `DomainError` com HTTP **422** e `code` estável.
- **RB-05** — Acesso restrito às roles `mjv-admin`, `mjv-member`, `customer-admin`,
  `customer-member` (mesmo conjunto de `WorkspacesController`).
- **RB-06** — Email é normalizado (trim + lowercase) antes de persistir; nome é trimado.

### Banco (RDS Postgres, schema public)

- **RD-01** — Nova tabela **`leads`**:

  | coluna | tipo | nulo | nota |
  |---|---|---|---|
  | `id` | `UUID` | não | PK, default `uuid_generate_v4()` |
  | `tenant_id` | `UUID` | não | FK → `tenants(id)` |
  | `name` | `VARCHAR(255)` | não | |
  | `email` | `VARCHAR(320)` | não | normalizado lowercase |
  | `source_type` | `VARCHAR(50)` | não | default `'quali-research'` (D5) |
  | `session_id` | `VARCHAR(255)` | não | id da entrevista / sessão de AI Squad |
  | `created_by_sub` | `VARCHAR(255)` | sim | `sub` do Keycloak, sem FK (D6) |
  | `created_at` | `TIMESTAMPTZ` | não | default `CURRENT_TIMESTAMP` |

- **RD-02** — Índices: `(tenant_id, created_at)` e `(session_id)`.
- **RD-03** — Migration Prisma versionada em `apps/api-app/prisma/migrations/`, aplicada
  por `prisma migrate deploy` no deploy (mesmo caminho das migrations existentes).

> **Atualização de 21/08 —** os arquivos do front mudaram de lugar na feature
> [unificar-modal-envio-email](../unificar-modal-envio-email/spec.md):
> `SendByEmailModal` foi para `src/components/shared/` e `leads-api` para `src/lib/`,
> porque o canvas passou a usar os dois. A validação de RF-04 também mudou: erro inline
> no submit, em vez de botão desabilitado (D6 daquela spec).

## Fora de escopo

- Disparo real do email (D2), templates, anexo do PDF da pesquisa, fila de envio.
- Tela administrativa de listagem/exportação de leads.
- Deduplicação de lead por email — a tabela aceita repetição (histórico de interesse).
- Captura de lead por usuário não autenticado (D4).
- O caso `ai-squad-session` do `sourceType`: o contrato já aceita, mas nenhuma tela de
  AI Squad chama o endpoint nesta entrega.

## Critérios de aceite

- **CA-01** — Em `/quali/<id>/research`, o botão primário lê "Enviar por email" e
  nenhuma ocorrência de "Enviar a um Espaço" resta em `apps/web/src`.
  Prova: `ResearchHeaderActions.test.tsx` → `renderiza o botão "Enviar por email"` e
  `não renderiza mais o dropdown de Espaços`.
- **CA-02** — Clicar no botão abre modal com os campos Nome e Email.
  Prova: `SendByEmailModal.test.tsx` → `abre com os campos nome e email`.
- **CA-03** — Submeter dispara `POST /app/leads` com `{ name, email, sessionId }` e o
  `sessionId` é o `entrevistaId` da URL.
  Prova: `SendByEmailModal.test.tsx` → `envia sessionId vindo da rota`.
- **CA-04** — `POST /leads` grava a linha e responde 201 com `{ id }`.
  Prova: `create-lead.usecase.spec.ts` → `persiste o lead e devolve o id`.
- **CA-05** — Nome vazio, email inválido ou `sessionId` vazio devolvem 422 com `code`.
  Prova: `lead.entity.spec.ts` → `rejeita nome vazio`, `rejeita email inválido`,
  `rejeita sessionId vazio`.
- **CA-06** — `tenant_id` e `created_by_sub` gravados vêm dos headers, não do corpo.
  Prova: `leads.controller.spec.ts` → `ignora tenantId enviado no corpo`.
- **CA-07** — A migration cria `leads` com as 8 colunas e os 2 índices de RD-02.
  Prova: `prisma migrate diff` sem drift entre `schema.prisma` e a migration.

## Rastreabilidade

| Requisito | Task |
|---|---|
| RD-01, RD-02, RD-03 | T1 |
| RB-04, RB-06 | T2 |
| RB-01, RB-02, RB-03, RB-05 | T3, T4 |
| RF-01, RF-02, RF-07 | T6 |
| RF-03, RF-04, RF-05, RF-06, RF-08 | T5, T6 |
