# Tools do cliente e feature flags

Regras de produto das tools que o admin liga e desliga por cliente, e o que cada
estado faz na interface. Vale para `apps/web` e `apps/api-app`. Decidido em
18/09/2026; a base (Espaços e AI Squads como tools revogáveis) é do `9e99f5a0`.

**Modelo em vigor desde 30/09/2026** (spec `.specs/features/ferramentas-so-no-tenant/`):
o **plano não tem ferramentas**; o `tools_enabled` do **cliente** decide o menu e
a área; a flag do **usuário** decide as ações; e nenhum nível escreve no outro.
Ver a regra 5.

## As tools

| Tool | Chave | O que cobre |
|---|---|---|
| Espaços | `workspaces` | a área de Espaços e o criar espaço |
| Personas | `personas_sinteticas` | Minhas Personas **e** Pesquisas Quali |
| AI Squads | `ai_squad` | Minhas Squads, Sessões e a barra da home |

A chave da tool é também o nome da feature flag individual do membro. A mesma
chave é lida em dois lugares no front: no `tenantTools` da sessão
(`useTenantTool`, menu e área) e no `featureFlags` da sessão
(`useCanUseFeature`, ações).

`pesquisa_quali` continua existindo no contrato (backend, `tools_enabled` do
cliente, `feature_flags` do membro), mas não é mais uma tool com controle
próprio: ver a regra 2.

## Regra 1: tool desativada, comportamento na UI

Desde 30/09/2026 o efeito depende de **onde** a tool está desligada (regra 5):
no cliente em contexto ou só na flag do usuário.

**Desligada no cliente** (`tools_enabled`, lido por `useTenantTool`):

- **Sidebar:** as entradas da tool **somem**, o grupo inteiro. Não ficam
  desabilitadas nem ganham tooltip: um grupo da sidebar é uma tool, e sem a
  tool o grupo não existe. "Personas Sintéticas" (Minhas Personas, Pesquisas
  Quali) é a tool Personas; "AI Squads" (Minhas Squads, Squad Studio, Sessões)
  é a tool AI Squads. O card Espaços segue a tool **Espaços** (`workspaces`;
  emenda da D-6 de `ferramentas-so-no-tenant`, 30/09/2026) e o "Novo chat"
  segue a tool **AI Squads**.
- **Rota direta fecha.** A área inteira está atrás de `RequireTenantTool`
  (`App.tsx`), com o mesmo critério do menu: a URL redireciona para `/` com o
  toast de revogado (`COPY.revoked`). O guard é de navegação; quem barra
  leitura de dados fora de contexto segue sendo o backend (`@Roles`) e o
  `useTenantScope`.

**Desligada só na flag do usuário** (`featureFlags`, lido por `useCanUseFeature`):

- **Sidebar e área não mudam.** O menu aparece e a rota da área abre.
- **Personas e Quali entram em modo leitura** (spec
  `personas-somente-leitura-tool-do-usuario`): as listas e os resultados
  prontos abrem, as telas escondem criar, apagar, baixar e iniciar pesquisa, e
  os fluxos de criação (`/personas/briefing`, `/personas/selection`,
  `/quali/setup`, `/quali/research`) redirecionam para a lista com
  `COPY.revoked.personasReadOnly` (`RequireFeature` aninhado no `App.tsx`).
- **A home da plataforma** ainda lê a flag do usuário e muda inteira sem AI
  Squads (regra 7).

O que cada tool desliga **no cliente**:

| Tool desligada no cliente | Some da sidebar | Rotas fechadas por URL |
|---|---|---|
| Espaços | o card **Espaços** (e o "Criar novo espaço" dentro dele) | `/workspaces/*` |
| Personas | o grupo Personas Sintéticas (Minhas Personas **e** Pesquisas Quali) | `/personas/*` e `/quali/*` |
| AI Squads | o grupo AI Squads (Minhas Squads, Squad Studio, Sessões) e o item **"Novo chat"** | `/canvas/*` |

Até a emenda de 30/09/2026 o card e a rota de Espaços seguiam `ai_squad`, e um
cliente com Espaços ligada e AI Squads desligada ficava sem o menu.

Squad Studio é autoria da MJV (`useCanManageSquad`), mas mora no grupo AI
Squads: some com ele.

## Regra 2: Pesquisa Quali acompanha Personas

Pesquisa Quali não é tool. Ela entrevista as personas, então não existe sem
elas. O plano não tem ferramentas (regra 5), e portanto não tem Quali.

> ⚠️ Conferido no código em 30/09/2026: a Quali hoje **tem** interruptor, como
> *recurso* de Personas (`RECURSO_META` em `tools-meta.tsx`), no drill-in do
> cliente (`TenantToolsPanel`) e na matriz do membro (`FeatureToggleMatrix`).
> Desligada, desabilita/esconde as ações de pesquisa em vez de sumir. O
> `setToolEnabled` citado abaixo não existe mais. Os itens abaixo são o
> histórico da regra e não foram revalidados por esta revisão.

- Desligar Personas desliga a Quali; ligar Personas liga a Quali.
- O front grava sempre as duas chaves juntas (`setToolEnabled` em
  `tools-meta.tsx`).
- Os gates da Quali leem a chave das Personas (`personas_sinteticas`), tanto o
  da sidebar quanto o da home de Quali. `pesquisa_quali` gravada sozinha não
  decide nada.
- Dado antigo com as duas chaves divergentes (Quali desligada, Personas
  ligada) é resolvido na leitura: vale Personas, e o próximo toggle regrava as
  duas alinhadas.

## Regra 3: ordem dos controles

Nos dois lugares que mostram toggles de tool (drill-in do cliente e matriz do
membro) a ordem é **Personas · Espaços · AI Squads**. O plano não tem mais
toggles de tool (30/09/2026). A fonte única é `TOOL_META` em
`apps/web/src/features/tenants/tools-meta.tsx`; tool que entra ou sai muda só
ali e, no `api-app`, em `TOOL_KEYS` (`domain/shared/tenant-tools.ts`),
`TenantToolsEnabled` (`domain/shared/tenant-tools.types.ts`) e no zod de
`presentation/admin/customers/dto/update-tenant-tools.dto.ts`.

## Regra 4: a sidebar nomeia a tool

Cada grupo da sidebar leva o nome da tool, e a entrada de dentro fala do que é
do usuário:

| Grupo | Entradas |
|---|---|
| (sem rótulo) | Novo chat (tool AI Squads) · Espaços |
| AI Squads | Minhas Squads · Squad Studio (só quem autora) · Sessões |
| Personas Sintéticas | Minhas Personas · Pesquisas Quali |
| Gestão (só customer-admin) | Visão geral |

"Minhas Squads" substitui o antigo "AI Squads" no botão. Revogada a tool, o
grupo inteiro some.

Para o cliente (customer-admin e customer-member), Espaços é um item de menu
comum, logo abaixo de Novo chat. O card que mostrava o espaço selecionado e o
menu de troca ficou só para os perfis MJV, que operam em nome de um cliente e
precisam ver em qual cliente e espaço estão (18/09).

## Regra 5: estados da flag por role

### Onde cada estado é decidido

30/09/2026 (spec `ferramentas-so-no-tenant`). Há **dois** níveis, e eles são
**independentes**: nenhum é teto do outro, e nenhum escreve no outro.

| Nível | Onde mora | Chega na sessão como | Decide | Hook / guard no web |
|---|---|---|---|---|
| **Cliente** | `tenants.tools_enabled` | `tenantTools` | o **menu** do sidebar e a **área** (rota) | `useTenantTool`, `RequireTenantTool` |
| **Usuário** | `users.feature_flags` (membro) ou `mjv_customer_assignments.feature_flags` (atribuição MJV) | `featureFlags`, **cru** | as **ações** (modo leitura de Personas/Quali) e a home | `useCanUseFeature`, `RequireFeature` |

O **plano não tem ferramentas**. A coluna `plans.feature_flags` foi dropada pela
migration `20260930000000_drop_plan_feature_flags` (irreversível; runbook em
`.specs/features/ferramentas-so-no-tenant/RUNBOOK.md`). Com ela saíram os três
papéis que o plano teve entre 21 e 29/09: template das tools, teto de escrita
(`TOOL_NOT_IN_PLAN`) e de leitura, e gatilho de propagação para tenants e
usuários (`POST /admin/plans/:id/impact`, diálogo de revogação).

### Sem cascata

- `PATCH /admin/customers/:id/tools` (`UpdateTenantToolsUseCase`) grava **só**
  `tenants.tools_enabled`. As flags dos membros e das atribuições MJV do
  cliente ficam como estavam. Desligar uma tool no cliente revoga pelo **menu e
  pela área**, não por gravação no usuário.
- `POST /admin/customers/:id/plan` (`AssignPlanUseCase`) só troca o `planId`:
  não mexe em `tools_enabled` nem nas flags dos membros.
- Os PATCHs de flag do membro (`update-customer-member-feature-flags`, e a rota
  self-scoped da Visão geral) e da atribuição MJV
  (`update-mjv-member-feature-flags`) não consultam nem o plano nem o
  `tools_enabled`. Ligar no membro uma tool que o cliente desligou é aceito
  (sem 422); o menu continua oculto, porque quem decide o menu é o cliente.

### Como a sessão é montada

O ponto único é `resolveUserFeatureFlags`
(`apps/api-app/src/application/use-cases/resolve-user-feature-flags.ts`),
chamado no login e no refresh (`verify-credentials` e `find-user-by-email`, que
injetam o `GetTenantToolsUseCase`). O api-auth repassa `tenantTools` sem
reinterpretar (`toAppUser` em `infrastructure/app/app-provision.client.ts`).

- **`tenantTools`** = `resolveTenantTools(tools_enabled)`
  (`apps/api-app/src/domain/shared/tenant-tools.ts`): `tools_enabled` NULL ou
  chave ausente = **ligada** (D-7); Personas soma os nomes legados por OR
  (sem `pesquisa_quali`). Cliente inexistente = as três `false`.
- **`featureFlags`** = a flag do próprio usuário, sem teto de plano nem de
  cliente. A única regra cruzada é a da Quali (`fixarQuali`): `pesquisa_quali`
  vale a flag individual, senão a do cliente, e só sai `true` com Personas
  ligada.

Qual cliente está em contexto:

| Role | `tenantTools` | `featureFlags` |
|---|---|---|
| `customer-*`, `admin` | do próprio tenant | do próprio usuário |
| `mjv-*` com cliente selecionado e atribuição nele | daquele cliente | da atribuição (D-8) |
| `mjv-admin` com cliente selecionado, sem atribuição (o caso normal) | daquele cliente | vazias (vale o default) |
| `mjv-member` com cliente selecionado, sem atribuição | ausente | vazias (`{}`, sem acesso ao cliente) |
| `mjv-*` sem cliente selecionado | **ausente** | do próprio usuário |

No front, `useTenantTool(chave)` é `user.tenantTools?.[chave] === true`:
`tenantTools` ausente vale **desligada** (e é por isso que um backend anterior
a este campo esconde todos os menus — a ordem de deploy é api-app → api-auth →
web). O refresh sem `user` no corpo preserva o `tenantTools` anterior
(`AuthProvider.tsx`). `useCanUseFeature(chave)` segue com as regras de antes:
sem valor, vale **ligada** (`DEFAULT_ON`); `mjv-*` sem cliente selecionado vê
as tools ligadas (`CLIENT_TOOLS`).

O `RequireTenantTool` tem o mesmo escape do `mjv-*` sem cliente selecionado: a
área abre e a tela mostra "Selecione um cliente" (`SelectCustomerState`).

`useTenantToolEnabled` (`features/tenants/hooks/use-tenant-tool-enabled.ts`)
continua no código, mas **não tem consumidor de produção**: as homes de
Personas e de Quali leem a sessão (`useCanUseFeature`).

### Por role

| Role | Tool ON no cliente | Tool OFF no cliente | Tool OFF só no usuário | Quem muda |
|---|---|---|---|---|
| customer-member | menu e área | menu some, rota redireciona | menu e área ficam; Personas/Quali em modo leitura; home sem AI Squads vira órbita | o cliente: o MJV (drill-in); o usuário: o customer-admin (matriz) |
| customer-admin | igual, e edita a matriz dos membros | igual ao member; a matriz continua editável | igual ao member | a própria matriz; não edita as tools do cliente, só as vê |
| mjv-member | com cliente selecionado, segue o `tools_enabled` DELE; sem cliente, nenhum menu de tool | idem | vale a flag da **atribuição** naquele cliente | o cliente: o mjv-admin; não tem toggle individual (matriz MJV é checked e disabled) |
| mjv-admin | igual ao mjv-member; sem cliente escolhido, ver regra 9 | idem | sem atribuição: vale o default | ele mesmo, por cliente |

"Tool ausente" cobre `tools_enabled` nulo, chave gravada antes de a tool
existir e `featureFlags` sem a chave: em todos os casos vale ligada — no
`resolveTenantTools` do backend e no `DEFAULT_ON` do `useCanUseFeature`.

## Regra 6: Personas ou AI Squads, sempre uma

Um cliente ou um membro nunca fica sem Personas **e** sem AI Squads ao mesmo
tempo. Espaços e Quali não entram na conta. (O plano saiu da regra em
30/09/2026: não tem mais ferramentas.)

> ⚠️ Conferido no código em 30/09/2026: `ficaSemPersonasNemSquads` e o toast
> abaixo **não existem mais** em `apps/web/src` — nem em `tools-meta.tsx`, nem
> nos painéis. Hoje nada impede desligar as duas. A regra fica registrada como
> decisão de produto até ser reimplementada ou revogada.

Ao tentar desligar a última das duas, o toggle não vira e aparece o toast:

> **Não foi possível desativar Personas**
> Mantenha Personas ou AI Squads ativa.

(O título nomeia a tool que se tentou desligar.) A regra vive em
`ficaSemPersonasNemSquads` (`tools-meta.tsx`) e era aplicada nos toggles.
Só na UI: o backend não valida.

## Regra 7: home sem AI Squads

Sem a tool AI Squads a home da plataforma deixa de ser o time de especialistas
com a barra de desafio e volta a ser a órbita de avatares das Personas
Sintéticas (`HomeHeroOrbit`, o hero até 13/07), com o brilho no fúcsia do logo
(token `--brand-spark`). Desde 22/09/2026 há um **segundo caminho** para essa
mesma home, com as duas tools ligadas: o `mjv-admin` sem cliente escolhido — ver
regra 9, que recorta também os dois convites abaixo. A home tem:

- título "Conheça seu público e teste conceitos";
- apoio "Seja preditivo e acelere a tomada de decisões com base em evidências.";
- botão "Rodar pesquisa", que abre `/quali/setup`, **só com a tool Personas
  ligada** (`useCanUseFeature('personas_sinteticas')`): a rota está atrás do
  `RequireFeature` das Personas, e sem a tool o botão só levaria ao redirect do
  guard. Sem ela, a órbita e os dois textos continuam; some só o botão;
- a barra no rodapé, "Pergunte algo à Aira", que abre o `/chat` com o prompt.
  Sem o seletor de modo de execução e sem o menu "/" de squads: os dois são do
  squad, e a barra aqui é a conversa com a Aira. **Some quando Personas também
  está revogada** (21/09/2026): sem as duas tools ela seria o único elemento
  interativo da tela, convidando a conversar sobre personas que a pessoa não
  pode gerar nem entrevistar. A home fica só com a órbita e os dois textos; o
  chat continua acessível por "Novo chat" na sidebar, que não é tool.

Pela regra 6, sem AI Squads as Personas estão ligadas, e a Quali junto — no
nível do cliente. O override individual do membro pode derrubar as duas, e é
esse o caso que o gate do botão cobre.

A home lê a flag do **usuário** (`useCanUseFeature`) nas duas decisões — e
**não** o `tenantTools`, ao contrário da sidebar desde 30/09/2026 (fora do
escopo de `ferramentas-so-no-tenant`). Consequência: cliente com AI Squads
desligada e usuário com a flag pessoal ligada vê a home dos especialistas, sem
o menu de AI Squads, e a barra de desafio leva a `/canvas/triage`, que o
`RequireTenantTool` fecha. O mesmo vale para o "Rodar pesquisa" com Personas
desligada no cliente e ligada no usuário: leva a `/quali/setup`, que redireciona.
Ver Pendências.

## Regra 8: as telas listam todas as tools

30/09/2026 (spec `ferramentas-so-no-tenant`, D-2). Os **dois** painéis de tools
— a matriz de permissões do membro (`FeatureToggleMatrix`) e as tools do
cliente no drill-in (`TenantToolsPanel`) — listam o `TOOL_META` **inteiro**,
com a Quali como recurso logo depois de Personas (`RECURSO_META`). Não há
recorte por plano: o plano não tem ferramentas, e o backend não recusa ligar
nenhuma tool.

- O `TenantToolsPanel` manda no patch as três chaves com o valor escolhido,
  **sem teto**. Gravar o `tools_enabled` não mexe nas flags dos membros.
- A matriz edita só a flag individual do membro (ou da atribuição MJV). O
  `tools_enabled` do cliente não é teto dela nem é cascateado para ela: um
  membro pode ter ligada uma tool que o cliente desligou — o menu e a área
  continuam fechados pelo cliente (regra 5).

Vale nas três telas que montam a matriz: a Visão geral do customer-admin, o
drill-in do cliente e a seção "Equipe MJV nesse cliente". O drill-in do time
**interno** da MJV também lista as três.

O customer-admin **edita** a matriz na Visão geral, por uma rota self-scoped
(`PATCH /admin/organization/members/:memberId/feature-flags`, tenant do token).
Isso supera o D4 de `org-access-management`, que a fechava para ele com o
racional "expor o toggle sem expor o plano produz uma tela onde o usuário
desliga o que não consegue religar": sem teto nenhum, o que ele desliga ele
mesmo religa. O handler com `:customerId` continua fechado ao cliente.

## Onde está no código

| O quê | Arquivo |
|---|---|
| lista das tools, ordem, Quali como recurso (`TOOL_META`, `RECURSO_META`, `resolveToolsEnabled`) | `apps/web/src/features/tenants/tools-meta.tsx` |
| toggles do cliente (drill-in MJV) | `apps/web/src/features/tenants/components/TenantToolsPanel.tsx` |
| matriz do membro | `apps/web/src/features/settings/components/member-accordion/FeatureToggleMatrix.tsx` |
| `PATCH /admin/customers/:id/tools` (grava só o tenant, sem cascata) | `apps/api-app/src/application/customer/update-tenant-tools.usecase.ts` (+ `presentation/admin/customers/dto/update-tenant-tools.dto.ts`) |
| troca de plano (não mexe em ferramenta) | `apps/api-app/src/application/customer/assign-plan.usecase.ts` |
| PATCH de flag do membro e da atribuição MJV | `apps/api-app/src/application/customer-member/update-customer-member-feature-flags.usecase.ts` e `application/mjv-assignment/update-mjv-member-feature-flags.usecase.ts` |
| rota self-scoped de flags do membro | `apps/api-app/src/presentation/admin/organization/organization.controller.ts` |
| lista das tools no backend | `apps/api-app/src/domain/shared/tenant-tools.types.ts` e `TOOL_KEYS` em `domain/shared/tenant-tools.ts` |
| `tools_enabled` → `tenantTools` (NULL/ausente = ligada) | `apps/api-app/src/domain/shared/tenant-tools.ts` (`resolveTenantTools`) |
| leitura crua do `tools_enabled` para a sessão | `apps/api-app/src/application/customer/get-tenant-tools.usecase.ts` |
| sessão: `tenantTools` + `featureFlags` do cliente em contexto | `apps/api-app/src/application/use-cases/resolve-user-feature-flags.ts` (chamado por `verify-credentials.use-case.ts` e `find-user-by-email.use-case.ts`) |
| repasse do `tenantTools` no login/refresh | `apps/api-auth/src/domain/ports/app-provision.port.ts` e `infrastructure/app/app-provision.client.ts` (`toAppUser`) |
| drop da coluna do plano | `apps/api-app/prisma/migrations/20260930000000_drop_plan_feature_flags/` (runbook em `.specs/features/ferramentas-so-no-tenant/RUNBOOK.md`) |
| gates da sidebar (menu pelo tenant) | `apps/web/src/components/shared/AppSidebarMVP.tsx` (`useTenantTool`); `AppSidebarDemoFebraban.tsx`, o totem, ainda lê a flag do usuário |
| sessão no web: `useTenantTool` (tenant) e `useCanUseFeature` (usuário) | `apps/web/src/providers/AuthProvider.tsx` |
| guards: `RequireTenantTool` (área) e `RequireFeature` (ação) | `apps/web/src/providers/FeatureGuard.tsx`, usados em `apps/web/src/App.tsx` |
| home sem AI Squads | `apps/web/src/features/home/HomeView.tsx` e `components/HomeHeroOrbit.tsx` (+ o `.css` ao lado) |
| token `--brand-spark` | `apps/web/packages/aira-design-tokens/tailwind-preset.css` (light, dark e `@theme inline`) |
| strings | `apps/web/src/lib/ui/copy.ts` (`revoked`) e `glossary.ts` (`MINHAS_SQUADS`) |

## Pendências

- O backend aceita as duas chaves de Personas e Quali separadas e não valida a
  regra 6. E o front também não a valida mais (ver o ⚠ da regra 6).
- **A home ainda lê a flag do usuário** (regra 7), enquanto o menu e a área
  leem o cliente. Com as duas divergindo, a home convida para uma área que o
  guard fecha (barra de desafio → `/canvas/triage`; "Rodar pesquisa" →
  `/quali/setup`). Ficou fora do escopo de `ferramentas-so-no-tenant`.
- **Flags zeradas pela sanitização de 22/09 não voltam.** A migration
  `20260922000000_backfill_sanitize_flags_by_plan` gravou `false` nas flags e no
  `tools_enabled` do que o plano não cobria. Com o cliente decidindo o menu,
  um `tools_enabled` capado por ela esconde o menu. Em homolog ela ainda não
  rodou e roda antes do drop: ver o RUNBOOK de `ferramentas-so-no-tenant`. O
  admin religa no drill-in, se quiser (fora de escopo na spec).
- A tela de Internos (a organização MJV) mostra os toggles de tool, mas a MJV
  não é um cliente da lista: mexer neles responde "Cliente não encontrado".
  Os toggles não deveriam aparecer ali.

## Regra 9: mjv-admin sem cliente não vê as tools no menu

21/09/2026. O `mjv-admin` que ainda **não escolheu um cliente** não vê Espaços,
Personas Sintéticas nem AI Squads na sidebar. O primeiro passo dele é escolher
em "Clientes" — e esse card **não** some.

Desde 30/09/2026 o menu segue o `tenantTools` da sessão (regra 5), que **não
vem** para `mjv-*` sem cliente selecionado. O `useTenantTool` dá `false` e os
menus das tools somem por esse caminho também. O `semClienteEscolhido`
(`isMjvAdmin && currentTenantId === null`) fica no `AppSidebarMVP` como cinto,
para não depender de o backend mandar o campo ausente.

⚠️ **É recorte de MENU, não de acesso.** As rotas seguem abertas para `mjv-*`
sem cliente, de propósito: o `RequireTenantTool` deixa passar `mjv-*` com
`currentTenantId === null`, e o escape do `useCanUseFeature` (`CLIENT_TOOLS`)
continua intacto para os `RequireFeature` das ações. Quem fechar essas portas
leva embora as telas "Escolha um cliente" (`SelectCustomerState`), que moram
**dentro** dessas rotas e são justamente a saída. É o defeito que o `66ea6602`
já pagou uma vez, e que os comentários do `AuthProvider`, do `FeatureGuard` e
do `AppSidebarMVP` descrevem.

| Quem | Sem cliente escolhido | Com cliente escolhido |
|---|---|---|
| `mjv-admin` | só "Clientes" (e Dashboard/Novo cliente); rotas seguem abertas por URL. "Novo chat" some junto — ver regra 10. A **home** é a órbita das Personas, sem "Rodar pesquisa" e sem a barra do rodapé | as três tools, conforme o `tools_enabled` DELE (regra 5); a home volta a seguir as flags de sessão |
| `mjv-member` | sem `tenantTools` na sessão, os menus das tools também somem (30/09/2026; antes era inalterado). Rotas abertas pelo mesmo escape | o `tools_enabled` do cliente selecionado |
| `customer-*` | não se aplica — o cliente é o próprio tenant | o `tools_enabled` do próprio tenant |

A **home** entrou no recorte em 22/09/2026 (antes não: ela lê
`useCanUseFeature`, que segue com o escape, então o `mjv-admin` sem cliente via a
home dos especialistas). Agora ele vê a home-órbita das Personas — e nela só a
órbita e os dois textos:

| Elemento da home | `mjv-admin` sem cliente |
|---|---|
| título "Conheça seu público e teste conceitos" + apoio | aparece |
| botão "Rodar pesquisa" | **não** aparece |
| barra "Pergunte algo à Aira" no rodapé | **não** aparece — mantê-la devolveria por outra porta o chat que a regra 10 tirou do menu desse mesmo usuário |
| home dos especialistas (barra de desafio, seletor de modo) | **não** aparece |

Escolher o cliente é a saída: a home volta a seguir as flags de sessão, como a
tabela acima promete. Note que são as flags do **usuário** (regra 7), e o
`mjv-admin` não tem atribuição: para ele vale o default, com tudo ligado. O recorte vive na `HomeView`, com o predicado de
`useTenantScope().deferred` (o mesmo `isMjvAdmin && currentTenantId === null` da
sidebar) — **não** no `useCanUseFeature`, pelo motivo do ⚠ acima.

## Regra 10: "Novo chat" acompanha a tool AI Squads

21/09/2026. O item "Novo chat" da sidebar some quando `ai_squad` está revogada.
Desde 30/09/2026 isso é lido no **cliente** em contexto (`useTenantTool('ai_squad')`
no `AppSidebarMVP`), a mesma condição do grupo AI Squads. A
flag `ai_squad` do usuário não mexe no item.

Duas precisões que evitam leitura errada:

- **Entra também no recorte de "mjv-admin sem cliente"** (regra 9): a condição
  é a mesma das três tools, sem exceção. ⚠️ Com isso, o `mjv-admin` sem cliente
  perde o último link para a home na sidebar — sobra o logo do cabeçalho, que só
  navega com o painel **expandido**; colapsado, o item "Aira" apenas reabre o
  painel.
- **O destino é `/`, não `/chat`** (`AppSidebarMVP`, `handleNav("/")`). O rótulo
  diz "Novo chat" porque a home É a entrada do chat; o item sempre foi o atalho
  para ela.

### ⚠️ Pendente: a rota `/chat`

Ficou decidido fechá-la atrás de `ai_squad` também, e isso **não foi feito** —
fazer criaria um beco sem saída. `/chat` tem **uma única entrada em todo o app**:
a barra da home-órbita (`HomeView.tsx`), que por construção só existe quando
`ai_squad` está **false** na flag do **usuário** (regra 7). Fechar a rota pela
mesma flag torna `/chat` inalcançável nos dois estados (a rota hoje não tem
guard nenhum no `App.tsx`):

| `ai_squad` do usuário | rota `/chat` | link para ela |
|---|---|---|
| ligada | aberta | **nenhum** — a barra da home do squad vai para a triagem |
| revogada | fechada | existe, e tomaria o redirect do guard |

Resolver exige escolher um destes, e é decisão de produto:
1. deixar a rota aberta (só o menu recorta) — o que está no ar hoje;
2. apontar "Novo chat" para `/chat` em vez de `/`, aí a rota tem entrada com a
   tool ligada, e tirar a barra da home-órbita;
3. assumir que `/chat` sai do produto e remover rota, view e a barra.
