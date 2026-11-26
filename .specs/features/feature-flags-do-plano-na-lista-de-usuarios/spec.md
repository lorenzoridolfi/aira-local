# Feature flags do plano na lista de usuários

> ⚠️ **Superada por `ferramentas-so-no-tenant` (30/09/2026):** o plano não tem mais ferramentas; menu e área seguem o `tools_enabled` do tenant; sem cascata.

**Status:** implementado em 21/09/2026 (T1–T16), não commitado
**Escopo:** `apps/web` + `apps/api-app`
**Origem:** pedido de 21/09/2026 — "na lista de usuários, o customer-admin ou
mjv-admin devem visualizar a configuração de feature-flags que estão disponíveis
pelo plano do tenant".

## Problema

O plano do cliente já carrega uma allowlist de tools (`Plan.featureFlags`), o
backend já a resolve em três booleanos (`GetCustomerOverviewUseCase` →
`plan.featureFlags: {personasSinteticas, workspaces, aiSquad}`) e o front já
**busca** esse dado no drill-in MJV. Ninguém usa.

Com isso, as duas telas que listam usuários mentem:

- **Visão geral do customer-admin** (`/settings?tab=overview`): a matriz de
  flags de cada membro renderiza as 3 tools **sempre ligadas e travadas** — o
  DTO self-scoped (`GET /app/admin/organization/overview`) não devolve nem as
  flags do membro nem as do plano, e a tela não passa `onFeatureFlagChange`.
- **Drill-in do cliente** (mjv-admin, `/settings/tenant/:id`): a matriz mostra
  as flags reais e é editável, mas oferece as 3 tools mesmo quando o plano
  contratado só inclui uma.

E o plano não é teto de nada: `UpdateCustomerMemberFeatureFlagsUseCase` e
`UpdateTenantToolsUseCase` gravam qualquer chave (regra 5 de
`feature-flags-tools.md`: "plano é template do cliente novo, não afeta cliente
já criado").

## Requisitos

| ID | Requisito |
|---|---|
| **R1** | A matriz de flags do membro lista **apenas** as tools que o plano do cliente inclui. Tool fora do plano não aparece — nem off, nem desabilitada. |
| **R2** | Cliente **sem plano** (`plan: null`) tem **todas** as tools, o mesmo significado que `seats.limit === null` já tem para assentos: ausência de plano é ausência de teto, nunca teto zero. |
| **R3** | Plano cujo `featureFlags` é vocabulário antigo (contém `aira_insights` ou `radar_trends`, gravado antes de Espaços e AI Squads virarem tools) conta como tendo Espaços e AI Squads — a mesma regra que `GetCustomerOverviewUseCase` já aplica hoje. Personas entra por qualquer um dos nomes legados (`legacyNamesFor`). |
| **R4** | Plano que não inclui tool nenhuma faz a matriz sumir inteira, com uma linha no lugar: "Nenhuma tool incluída no plano <Nome>". A seção não fica vazia sem explicação. |
| **R5** | `GET /app/admin/organization/overview` passa a devolver `plan.featureFlags` (os 3 booleanos) e, por membro, `featureFlags` — os mesmos campos que o overview de cliente do MJV já devolve. |
| **R6** | O customer-admin **edita** a matriz na Visão geral. Rota self-scoped nova: `PATCH /app/admin/organization/members/:memberId/feature-flags`, tenant sempre do token, sem identificador de cliente em path ou query (RN-OAM-002). |
| **R7** | O backend **recusa** ligar flag de tool fora do plano do cliente, com erro de negócio próprio (`TOOL_NOT_IN_PLAN`) e mensagem escrita para a pessoa agir. Vale para os três caminhos de escrita: flags do membro, flags da atribuição MJV e a cascata de `tools_enabled` do cliente. |
| **R8** | **Desligar** é sempre permitido, inclusive de tool fora do plano: o teto barra ganhar acesso, não perder. |
| **R9** | No drill-in do cliente (mjv-admin e mjv-member), a mesma matriz filtrada pelo plano — o dado já chega na tela, falta descê-lo até o componente. Vale também para a seção "Equipe MJV nesse cliente" (`OperationsPanel`), que monta a mesma matriz para as atribuições: o backend passou a aplicar o teto lá também, e oferecer o card seria oferecer um toggle que volta. |
| **R10** | Recusa do backend chega ao usuário como toast com a mensagem de negócio, e o toggle volta ao estado anterior (o mesmo rollback otimista que a lista já faz). |

### Segunda leva (21/09/2026) — teto de LEITURA

Pedido no mesmo dia: *"quando o mjv-admin selecionar um cliente pela combo, a
sidebar deve apresentar as opções disponíveis para o tenant"*. Com a escolha do
usuário de aplicar **a todos os perfis**, o que era o ponto aberto 1 entrou:

| ID | Requisito |
|---|---|
| **R11** | `resolveUserFeatureFlags` intersecta as flags efetivas com a allowlist do plano do cliente em contexto: próprio tenant para `customer-*`/`admin`, cliente selecionado para `mjv-*`. |
| **R12** | `mjv-*` **sem** cliente selecionado fica fora do teto: não há cliente, logo não há plano. |
| **R13** | A intersecção grava `false` **explícito** (chave ausente vale ligada nos dois lados) e zera os **nomes legados** da tool (o front agrega Personas por OR — deixar `pesquisa_quali: true` ressuscitaria a tool). |
| **R14** | `CustomerNotFoundError` do lookup de plano vira "sem teto": autenticar não pode passar a depender da linha do cliente existir. Capturado por **tipo** — indisponibilidade de banco continua subindo. |
| **R15** | Levantamento de quem perde acesso entregue como script **somente leitura**, para rodar antes do deploy. |

### Terceira leva (21/09/2026) — a tela para o mjv-admin

Pedido: *"na página `/settings?tab=overview`, quando o customer-admin **ou o
mjv-admin** acessar, deve carregar a lista de usuários; para cada usuário, as
feature flags que estão como `true` no plano do tenant **selecionado pelo
mjv-admin** ou associado ao customer-admin."*

O recorte por plano (R1–R10) já estava pronto e correto. O que faltava era a
porta: para o mjv-admin a tela era **inalcançável**.

| ID | Requisito |
|---|---|
| **R16** | `overview` entra no `TABS_MJV`. Sem isso `activeTab` — que só aceita tab presente em `visibleTabs` — caía no default (`dashboard`) e o effect de normalização redirecionava `?tab=overview` para `/settings/dashboard`. |
| **R17** | Para o mjv-admin a tela lista os usuários do cliente **selecionado no combo** (`useTenant().currentTenantId`), com o plano DAQUELE cliente. Não é o tenant do token (que é a MJV, e é o que a rota self-scoped devolveria) nem o `:id` do drill-in. |
| **R18** | Sem cliente selecionado, um estado vazio que diz **onde** escolher — não uma lista vazia nem um "carregando" que não termina. Cliente escolhido cuja linha ainda não chegou é **carga**, não ausência de escolha. |

### Quarta leva (21/09/2026) — o `tools_enabled` do cliente na sidebar do MJV

Pedido: *"quando o mjv-admin selecionar um tenant na combo do sidebar, o sistema
DEVE considerar o valor das feature flags do tenant. Se o tenant tiver
`ai_squad: false`, a feature flag que mostra o menu do AI Squad deve ser `false`
também."*

Medido antes de mexer, com o banco dev: o mjv-admin selecionando `UAT Cliente
Teste` (`tools_enabled.ai_squad = false`, plano **Padrão** sem AI Squads)
recebia `featureFlags = {}` → sidebar com **AI Squads visível**.

A causa não era o `tools_enabled` faltar no cálculo. Era o
`if (!assignment) return {}` do ramo `mjv-*`, que curto-circuitava **antes** dos
tetos. E como o `mjv-admin` gerencia todos os clientes, ele **não tem
atribuição em nenhum** — aquele era o caminho normal dele. ⚠️ Isso significa que
o R11 da segunda leva nascera **inerte para o mjv-admin**: o teto do plano
também nunca era aplicado. No banco dev inteiro existem 4 atribuições.

| ID | Requisito |
|---|---|
| **R19** | O `tools_enabled` do cliente é teto de leitura para `mjv-*`: tool desligada lá sai `false` nas flags efetivas, por mais que a atribuição diga o contrário. |
| **R20** | Os dois tetos se **intersectam** — basta um negar. `tools_enabled` não sobrepõe o plano nem vice-versa. |
| **R21** | `tools_enabled` **não** é teto para `customer-*`/`admin`: para eles ele já desceu à flag individual pela cascata, e reaplicá-lo revogaria o override individual (Inc. 3 — FF-17/FF-18, que têm teste). |
| **R22** | `mjv-admin` sem atribuição resolve pelos tetos do cliente. `mjv-member` sem atribuição continua em `{}` — para ele a atribuição **é** a concessão, e devolver a configuração seria contar de um cliente que não é dele. |
| **R23** | Cliente com `tools_enabled` nulo (nunca configurado) não tem teto — mesma leitura de "sem plano, sem teto". |

### Fora de escopo

- Trocar o plano de um cliente **não** limpa as flags que ficaram fora do novo
  plano. Com o teto de leitura isso deixou de dar acesso indevido, mas nenhum
  saneamento rodou — ver ponto aberto 2.
- ~~A tab "Visão geral" continua fora do menu do mjv-admin (`TABS_MJV`). Para ele,
  `?tab=overview` resolve em Dashboard, e a lista de usuários de um cliente é o
  drill-in. Decisão do usuário, 21/09.~~ **Revertido no mesmo dia** — ver a
  terceira leva (R16–R18) e o D7.

## Decisões

| # | Decisão | Racional |
|---|---|---|
| D1 | Tool fora do plano **some** da matriz | Escolha do usuário, 21/09. A alternativa (card desabilitado com "não incluída no plano") foi descartada. |
| D2 | O plano vira **teto de verdade**, validado no backend | Escolha do usuário, 21/09. Reverte a regra 5 de `feature-flags-tools.md` na parte "não afeta cliente já criado" — passa a afetar toda **gravação**. |
| D3 | O customer-admin edita a matriz | Escolha do usuário, 21/09. |
| D4' | **Supera o D4** de `org-access-management` | O D4 fechou a matriz ao customer-admin com este racional: *"flags por membro derivam do plano contratado, que o Customer Admin não controla. Expor o toggle sem expor o plano produz uma tela onde o usuário desliga o que não consegue religar."* Esta feature expõe o plano: o que está na matriz é, por construção, religável. A premissa do D4 deixa de valer; a decisão cai com ela. O D4 era "Origem: assumida", não veio do PO. |
| D5 | Sem plano = todas as tools | R2. Precedente do `seats.limit === null`, e achatar ausência em "zero" já produziu o bug que impedia customer-admin sem plano de convidar (ver o comentário do `OrganizationSeatsDto`). |
| D7 | O mjv-admin vê a tela, escopada pelo **combo de cliente** | Escolha do usuário, 21/09, depois de eu apontar as três leituras possíveis de "tenant selecionado". ⚠️ Dentro de `/settings` o `TenantSwitcher` está escondido (`AppLayout`: `!isSettings`) e a lista "Clientes" da aside **navega para o drill-in** (`setActiveTenant` é `navigate`), não troca o combo. O cliente é escolhido FORA de Settings e persiste em `sessionStorage`. Se isso incomodar, o passo seguinte é mostrar o switcher em `/settings` — mudança no `AppLayout`, que é 🟡. |
| D8 | Componente próprio (`MjvTenantOverviewView`), não o `TenantOverviewView` | O `TenantOverviewView` lê `GET /admin/organization/overview`, que é self-scoped pelo token: para o mjv-admin devolveria a organização MJV, não o cliente. O do mjv-admin lê `GET /admin/customers/:id/overview`, a mesma rota do drill-in. |
| D6 | A allowlist do plano vira função compartilhada | Hoje a regra (legado + nomes legados de Personas) está inline no `GetCustomerOverviewUseCase`. Com quatro consumidores novos, duplicá-la é garantir divergência. |

## Pontos abertos

1. ✅ **Resto ligado fora do plano** — fechado na segunda leva pelo caminho (a):
   intersecção em `resolveUserFeatureFlags`, para todos os perfis. Escolha do
   usuário em 21/09 depois de eu apontar que isso **revoga acesso em produção
   no próximo refresh de token**. ⚠️ Rodar
   `scripts/dev/quem-perde-acesso-pelo-plano.sql` em cada ambiente **antes** do
   deploy — não foi rodado em dev, homolog nem produção.
2. **Troca de plano** não sanea as flags gravadas. A tool volta se o cliente
   voltar ao plano que a inclui, e enquanto está fora ela não aparece na matriz
   (R1) — só o script mostra que existe.
3. O `toolsEnabled` do `MembersList` e do `FeatureToggleMatrix` está morto desde
   o Inc. 3 (a flag global do cliente deixou de ser teto do toggle individual),
   mas o JSDoc do prop ainda promete "força off+disabled". Corrigir o texto
   junto, já que a área é a mesma.

## Verificação

- `pnpm --filter api-app test` — casos novos: plano sem a tool recusa ligar;
  recusa vale nos 3 caminhos de escrita; desligar passa; cliente sem plano
  aceita tudo; plano legado conta Espaços e AI Squads; overview self-scoped
  devolve `plan.featureFlags` e `members[].featureFlags`; rota nova é
  self-scoped (não lê identificador de cliente do request).
- `pnpm --filter web test` — casos novos: matriz lista só as tools do plano;
  plano vazio mostra a linha do R4; sem plano lista as 3; toggle na Visão geral
  persiste; recusa do backend faz toast e rollback; drill-in filtra igual.
- `tsc -b` nos dois apps e `nest build` no api-app sem erro novo.
- Baseline conhecida: a suíte do web tem **2 falhas pré-existentes** em
  `SquadSessionCard.test.tsx` (commit `68081f87`), não relacionadas.
