# Tools do cliente: Espaços e AI Squads — Decisões do usuário

**Data:** 2026-09-17
**Origem:** port do `aira-squad-mock/apps/web` (branch `ai-squad-admin`, commit `c9c5559`)

---

## D-1 — O port é full stack (web + api-app)

**Pergunta:** o port inclui o backend ou é só o frontend?

**Decisão:** **full stack**. `apps/web` e `apps/api-app` na mesma entrega.

**Por quê:** o mock só tem `apps/api-app/dist/` — código compilado, e **velho**:
`domain/shared/tenant-tools.types.d.ts` do mock ainda declara `aira_insights` /
`radar_trends`, e `application/customer/update-tenant-tools.usecase.js` ainda tem
`TOOL_TO_FEATURE = { personas_sinteticas: 'Personas', pesquisa_quali: 'Pesquisa Quali' }`.
Ou seja: **o mock corrigiu o front e deixou o backend para trás**. Portar só o front
produziria duas quebras imediatas:

1. `UpdateTenantToolsSchema` (zod, `presentation/admin/customers/dto/update-tenant-tools.dto.ts`)
   exige as 4 chaves antigas. O front passaria a mandar `workspaces` / `ai_squad` e a
   faltar `aira_insights` / `radar_trends` → **400 ao salvar as tools do cliente**.
2. O `FeatureToggleMatrix` portado grava a flag individual com a **chave** da tool
   (`personas_sinteticas`), enquanto a cascata do backend continua gravando o **label**
   (`'Personas'`). A divergência que o comentário do mock diz ter corrigido continuaria
   viva — só que invertida de lado.

## D-2 — Dados gravados: leitura compatível + backfill em runbook

**Pergunta:** o que fazer com `feature_flags` e `tools_enabled` já gravados?

**Decisão:** o código **aceita os nomes antigos na leitura**; o backfill do banco vira
**runbook documentado**, não migration automática.

**Por quê:** os dois JSONs em produção carregam o vocabulário velho —
`member.feature_flags` com `{ name: 'Personas' }` e `customer.tools_enabled` com
`aira_insights` / `radar_trends`. Sem alias de leitura, o deploy **devolve acesso a quem
teve Personas revogada**: a revogação está gravada com o nome antigo, o código novo
procura o nome novo, não acha, e cai no default-on. Escrita destrutiva em JSON de
produção (migration Prisma) fica fora: o precedente das sessões por tenant já mostrou que
backfill de JSON sem coluna de dono é operação de runbook.

**Consequência aceita:** o alias é dívida com data de validade — sai depois do backfill
rodar nos três ambientes.

## D-3 — Sidebar: só as linhas de gate, sem renomear arquivo

**Pergunta:** o `AppSidebarMVP` entra no port? (o mock renomeou para `AppSidebar` e
adicionou gates de Espaços/AI Squads)

**Decisão:** só as **linhas de gate**, em `AppSidebarMVP.tsx` e `AppSidebarDemoFebraban.tsx`.
O arquivo **não** é renomeado e o `AppSidebar.tsx` do mock **não** é portado.

**Por quê:** o `AppSidebar.tsx` do mock é o snapshot de 16/09 — difere em muito mais que
os gates (arrasta a moldura da biblioteca junto). O que esta entrega precisa é: trocar
`generate_personas`/`run_quali` pelas chaves novas e acrescentar `canUseWorkspaces` /
`canUseAiSquad`. Revogada, a entrada fica **desabilitada com o motivo, nunca some** — o
`66ea6602` já desfez o "esconder" uma vez, porque deixava o usuário sem caminho até a tela.

## D-4 — O escape do `useCanUseFeature` entra, com auditoria dos consumidores

**Pergunta:** o escape para `mjv-*` sem cliente selecionado entra?

**Decisão:** **sim**, e com auditoria de todos os consumidores do hook.

**Por quê:** `infrastructure/prisma/user.repository.ts` chama `defaultOffFeatureFlags()`
para todo e-mail `@mjv.com.br`, e `domain/shared/feature-flags.ts` define
`DEFAULT_ON = ['workspaces']` — logo **todo @mjv nasce com `workspaces: false` na
baseline**. Sem cliente selecionado, `resolveUserFeatureFlags` devolve justamente essa
baseline. Sem o escape, Espaços apareceria desabilitado para o MJV antes de ele escolher
o cliente.

**A auditoria não é opcional:** o hook passa a chamar `useTenant()`, e o `useTenant` do
repo **lança** fora do provider (`TenantProvider.tsx:88`). Em `App.tsx`, o `AuthProvider`
(linha 58) está **por fora** do `TenantProvider` (linha 61) — qualquer consumidor entre os
dois quebra. Vale também para os testes que montam componentes sem o `TenantProvider` e
para a raiz separada de `features/aira-squad/components/readout-print.tsx` (`createRoot`).
