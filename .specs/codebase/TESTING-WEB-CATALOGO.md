# Catálogo dos testes do `apps/web`

> Complemento de [`TESTING-WEB.md`](TESTING-WEB.md), que traz a estrutura, a execução, as
> dependências e os padrões. Este arquivo lista **cada arquivo de teste**.
> Foi levantado em **2026-09-29** (`develop` @ `002dc347`) **por leitura**: cabeçalho, imports,
> `vi.mock` e `describe`/`it` de cada arquivo. A suíte não foi executada.
>
> - **Caminhos** são relativos a `apps/web/src/`.
> - **Casos** é a contagem de linhas `it(`/`test(`. Cada `it.each` conta como 1, então o número
>   real pode ser maior.
> - **Tipo** usa estas siglas: `pura` (função pura ou reducer), `hook` (via `renderHook`), `sonda`
>   (hook exercitado por componente-sonda com `render()`), `comp` (componente), `view` (tela
>   integrada), `http` (cliente HTTP), `sse`/`ws` (streaming), `rota` (roteamento) e `provider`.
> - **Dublês**: `Auth` = `@/providers/AuthProvider`, `Tenant` = `@/providers/TenantProvider`,
>   `api` = `@/lib/api`. "—" significa nenhum dublê além de callbacks `vi.fn()`.
>
> Ao criar, remover ou dividir um arquivo de teste, **atualize a linha dele aqui**.

## Raiz, harness e infraestrutura

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| App.routes.test.tsx | `App` real: guards `RequireFeature`/`RequirePlanTool`/`RequirePhase`, redirects legados | rota | 18 (≈31) | ~30 `vi.mock`: `react-router` (`BrowserRouter`→`MemoryRouter`), todos os providers como passagem, `AuthGuard`/`AppLayout`→`<Outlet/>`, views como stub de texto; `ctrl` hoisted (entrada, flags, plano, fase) |
| test/providers.smoke.test.tsx | `renderWithProviders` | harness | 6 | sondas de `useLocation`/`useReview`/`useRunMode` |
| test/transport.smoke.test.ts | `FakeWebSocket`, `fakeSocketIo`, `sseDouble` | harness | 11 | os próprios duplos |

## providers/

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| providers/AuthProvider.test.ts | contrato de exports + `appRoleFromToken` | pura | 6 | `fakeJwt` local |
| providers/AuthProvider.refresh.test.tsx | refresh de boot, `refreshForTenant`, ponte com `requestSingleFlightRefresh`, desregistro no unmount | provider | 13 | `globalThis.fetch` atribuído; cookie e `location` via `defineProperty` |
| providers/AuthProvider.401-retry.test.tsx | `AuthProvider` + `apiFetch` + `auth-session` **reais**: replay, 3×401 → 1 refresh, anti-loop | provider (integração) | 4 | só `globalThis.fetch` |
| providers/AuthProvider.boot-cliente.test.tsx | boot com cliente persistido (ordem de efeito filho→pai) | provider | 4 | `fetch` como backend fake que responde conforme o `x-customer-id` |
| providers/AuthProvider.feature-flags.test.tsx | default-on de `useCanUseFeature`; `usePlanTool` segue o plano | hook | 4 (≈7) | `fetch`, cookie, `location` |
| providers/useCanUseFeature.test.tsx | mapa `featureFlags`, mjv/customer, com/sem cliente, nomes legados | hook (Auth+Tenant reais) | 20 (≈22) | `fetch` (boot 401 → login → refresh) |
| providers/demo-profile.test.tsx | `useIsDemoFebraban` | hook (Auth+Tenant reais) | 5 | `fetch`, `sessionStorage` |
| providers/AuthGuard.test.tsx | `AuthGuard` com role inválida | rota | 2 | `spyOn(Auth, "useAuth")` |
| providers/FeatureGuard.test.tsx | `RequireFeature`, `RequirePlanTool` | rota | 13 | `sonner`; `spyOn` nos hooks de Auth/Tenant; 1 caso com providers reais + `fetch` 401 |
| providers/LanguageProvider.test.tsx | `LanguageProvider` + `document.documentElement.lang` | provider | 2 | `localStorage` real |
| providers/PersonaGruposProvider.test.tsx | SSE + reconexão com backoff | provider | 10 | `persona-grupos-ticket`, Auth/Tenant parciais; `stubGlobal("EventSource", MockEventSource)`; timers falsos |
| providers/PlansProvider.test.tsx | URL `/app/admin/plans`, carga sob demanda | provider | 1 | Auth; `fetch` |
| providers/ReviewContext.test.tsx | `setEntrevistaId`, `resetReview` | provider | 5 | `quali-research/services/setup-session` |
| providers/RunModeProvider.test.tsx | `RunModeProvider` | provider | 2 | — |
| providers/TenantProvider.test.tsx | `useTenantScope`/`useTenant`; `sessionStorage` durante o loading | provider | 13 | Auth parcial (`useAuth`/`useIsMjvAdmin` controláveis) |
| providers/TenantsProvider.test.tsx | ordenação, carga, create/update/refresh, gate MJV | provider | 30 | `api` (hoisted), Auth, `sonner` |
| providers/ThemeProvider.test.tsx | `ThemeProvider` + `classList` | provider | 2 | — |
| providers/app-role.test.ts | `isKnownAppRole`, `canCurateLibrary`… | pura | 10 | — |

## hooks/

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| hooks/use-fetch.test.ts | `useFetch` | hook | 4 | `api`, Auth |
| hooks/use-filtered-fetch.test.ts | mapeamento, `enabled`, token, paginação, headers | hook | 10 | `api`, Auth |
| hooks/use-filtered-fetch.strict-mode.test.tsx | nº exato de requests sob `<StrictMode>` | sonda | 6 | `api`, Auth (token mutável); `assentar()` |
| hooks/use-mutation.test.tsx | `useMutation` | hook | 5 | `sonner` |
| hooks/use-persona-editing.test.ts | `usePersonaEditing`, `sectionLabels` | hook | 25 | `sonner`; builder `persona()` |
| hooks/use-token-counter.test.ts | `useTokenCounter` | hook | 6 | — |
| hooks/use-confirm.test.tsx | `ConfirmProvider`/`useConfirm` | provider | 4 | — |

## lib/

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| lib/api.test.ts | `apiFetch`/`ApiError`: retry após 401, CSRF, camada de mock | http | 13 | `./auth-session`; `./env` com getter `USE_MOCKS`; `stubGlobal("fetch")`; cookie |
| lib/api-mocks.test.ts | `resolveMock` | pura | 6 | — |
| lib/auth-session.test.ts | single-flight do refresh | pura | 4 | — |
| lib/audience.test.ts | `describeAudience`, `isVisibleTo`… | pura | 6 | — |
| lib/avatar.test.ts | `generateAvatar` (golden master das opções do DiceBear) | pura | 6 | `@dicebear/core` parcial |
| lib/export-persona.test.ts | `exportPDF`, `exportGroupPDF` | pura (HTML + janela) | 27 | `@/lib/avatar`, `sonner`; `window.open`; timers falsos + `setSystemTime` |
| lib/export-research-pdf.export.test.ts | `exportResearchFullPDF`/`SintesePDF` | pura (HTML + janela) | 26 | idem; `print` após 500 ms |
| lib/export-research-pdf.test.ts | `buildPersonaCoreDataHtml` | pura | 3 | — |
| lib/leads-api.test.ts | `criarLead` | http | 2 | `api` |
| lib/mock-config.test.ts | `mockDelayMs`, `mockErrorRate` | pura | 3 | `localStorage` |
| lib/password-strength.test.ts | `validatePassword` | pura | 8 | — |
| lib/random.test.ts | `randomUnitFloat`, `randomToken` | pura | 7 | `spyOn(crypto, "getRandomValues")` |
| lib/redos-guards.test.ts | 6 correções de ReDoS (S5852): tempo + equivalência | pura | 13 | `performance.now`, N=8000, limite 100 ms |
| lib/slugify.test.ts | `slugify`, `trimHyphens` (inclui linearidade) | pura | 8 | — |
| lib/tags-store.test.ts | `getKnownTags`, `addKnownTag` | pura | 6 | stub próprio de `localStorage` |
| lib/ui/copy.test.ts | `COPY.success` | pura | 7 | — |
| lib/ui/glossary.test.ts | `GLOSSARY` | pura | 2 | — |

## layouts/ e components/

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| layouts/AppLayout.test.tsx | abas por fase, navegação, badge MJV, mobile, sidebar por perfil | comp | 35 | `react-router`, ReviewContext parcial, Auth, Tenant, `sidebar`, `demo-profile`, as duas sidebars, `TenantSwitcher` |
| layouts/PageSidebarLayout.test.tsx | contextos de colapso/mobile | comp | 5 | `use-mobile` |
| components/feedback/ErrorBoundary.test.tsx | `ErrorBoundary` (@aira/ui) | comp | 2 | `spyOn(console, "error")` |
| components/feedback/ErrorState.test.tsx | `ErrorState` (@aira/ui) | comp | 2 | — |
| components/feedback/FullPageLoader.test.tsx | `FullPageLoader` (@aira/ui) | comp | 2 | — |
| components/feedback/empty-adoption.test.tsx | uso do `Empty` do DS em 3 blocos | comp | 3 | — |
| components/shared/AppSidebarDemoFebraban.test.tsx | sidebar do perfil demo | comp | 18 | `react-router`, Auth, `UserMenu`, `sidebar` parcial; Theme/Sidebar/Tooltip providers reais |
| components/shared/AppSidebarMVP.test.tsx | Espaços, gates, grupos, rail, plano | comp | 75 | ~13 `vi.mock` (router, Auth, Tenant, app-role, use-workspaces, use-tenants, modais, menus) |
| components/shared/ClientesCard.test.tsx | `ClientesCard` | comp | 4 | `react-router`, `use-tenants`, Tenant, menus |
| components/shared/PersonaCoreDataAccordions.test.tsx | acordeões de dados da persona | comp | 3 | — |
| components/shared/PersonaSectionEditModal.test.tsx | modal de edição de seção | comp | 31 | builder `persona()` |
| components/shared/PillToggleGroup.test.tsx | `PillToggleGroup` | comp | 4 | — |
| components/shared/SelectCustomerState.test.tsx | `SelectCustomerState` | comp | 4 | — |
| components/shared/SendByEmailModal.test.tsx | `SendByEmailModal` | comp | 10 | `leads-api`, `sonner`, Auth |
| components/shared/TenantSwitcher.test.tsx | `TenantSwitcher`, `tenantScopedFallback` | comp | 6 | `react-router`, `use-tenants`, Tenant, Auth |
| components/shared/ThemeToggle.test.tsx | `ThemeToggle` | comp | 2 | `ThemeProvider` |
| components/ui/button.a11y.test.tsx | `aria-disabled` + tooltip: Tab, `aria-describedby`, sem clique/Enter/Espaço | comp (a11y) | 9 | — |
| components/ui/minimal-tiptap/utils.test.ts | `isUrl`, `sanitizeUrl` | pura | 10 | — |

## features/admin

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/admin/hooks/use-admin-dashboard.test.ts | `mapKpis`, `useAdminDashboard` | pura + hook | 3 | `api`, Auth |
| features/admin/hooks/use-customer-audit.test.ts | auditoria paginada | hook | 3 | `api`, Auth |
| features/admin/hooks/use-global-audit.test.ts | `mapAuditEvent` | pura | 2 | — |
| features/admin/hooks/use-internal-members.test.ts | `useInternalMembers` | hook | 6 | `sonner`, `api`, Auth |
| features/admin/hooks/use-internal-usage.test.ts | `mapInternalUsage`, hook | pura + hook | 2 | `api`, Auth |
| features/admin/hooks/use-invite-template.test.ts | `useInviteTemplate` | hook | 4 | `localStorage` substituído |
| features/admin/hooks/use-overdue-invoices.test.ts | `mapOverdueInvoice`, hook | pura + hook | 2 | `api`, Auth |
| features/admin/hooks/use-update-internal-member-role.test.ts | troca de papel | hook | 3 | `api`, Auth |
| features/admin/types/customer-overview.test.ts | `overviewMemberToMember` | pura | 2 | — |

## features/auth, forms, home, users

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/auth/AcceptInviteView.test.tsx | aceite de convite | view | 15 | `react-router`, `sonner`; `fetch` atribuído + `fetchRoteado`; `jsonResponse` de `@/test/fetch` |
| features/auth/ForgotPasswordView.test.tsx | recuperação de senha (estado pela URL) | view | 19 | `react-router` parcial, `sonner`; `stubGlobal("fetch")` |
| features/auth/components/LoginForm.test.tsx | Google ID token + login local | comp | 9 | `@react-oauth/google`, `react-google-recaptcha-v3`, Tenant, Auth parcial, `sonner`; `fetch` |
| features/forms/QualiFormsView.test.tsx | formulário quali | view | 16 | `use-iniciar-pesquisa`, Auth parcial (flag por chave), `use-personas`, `use-entrevista-resultados`; ReviewProvider real; `renderWith*` local |
| features/forms/hooks/use-iniciar-pesquisa.test.tsx | `useIniciarPesquisa` | hook | 10 | `react-router`, Auth, `sonner`, `entrevistas-gerar-sse`, `setup-session`, `entrevistas-api` |
| features/forms/lib/blocks-to-roteiro.test.ts | `blocksToRoteiro` | pura | 3 | — |
| features/home/ChallengeSuggestions.test.tsx | `ChallengeSuggestions` | comp | 5 | — |
| features/home/HomeView.test.tsx | home: tools por flag, modo leitura, PromptBar | view | 26 | `react-router`, `sonner`, `demo-profile`, Auth (flag **por chave**), Tenant (`deferred`), `PromptBar` com `useImperativeHandle` |
| features/home/challenge-suggestions.test.ts | `CHALLENGE_THEMES`, `challengePrompt` | pura | 5 | — |
| features/users/UsersView.test.tsx | grupos, drag-and-drop, seleção | view | 9 | ~15 `vi.mock` (router, Review, Auth, Tenant, PersonaGrupos, personas-api, modais) |
| features/users/UsersView.concluir.test.tsx | Concluir, carregamento, seleção | view | 11 | idem |
| features/users/components/GroupQuestionsPanel.test.tsx | `GroupQuestionsPanel` | comp | 3 | — |

## features/synthetic-users

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/synthetic-users/components/CreateNewCard.test.tsx | acessibilidade/teclado | comp | 4 | — |
| features/synthetic-users/components/HomePersonasView.test.tsx | home de personas | view | 31 | `react-router`, Auth (flag por chave), Tenant, PersonaGrupos, `personas-api`, `sonner`, grid/empty; `spyOn(history.replaceState)` |
| features/synthetic-users/components/HomeQualiView.test.tsx | home quali | view | 23 | `react-router`, `sonner`, Auth (por chave), Tenant (`deferred`), Review, `entrevistas-api` parcial |
| features/synthetic-users/components/PersonaExplorerModal.test.tsx | modal de persona | comp | 3 | `export-persona`, `PersonaProfileSections` |
| features/synthetic-users/components/PersonaListItem.test.tsx | item de lista | comp | 4 | — |
| features/synthetic-users/components/SelectionToolbar.test.tsx | toolbar | comp | 3 | — |
| features/synthetic-users/components/persona-card-helpers.test.tsx | `formatShortDate`, `AvatarGroup` | pura + comp | 5 | — |
| features/synthetic-users/hooks/use-personas.test.ts | `usePersonas`, detalhe, preview | hook | 14 | `api`, Auth, Tenant |
| features/synthetic-users/services/persona-grupos-ticket.test.ts | `fetchGrupoStreamTicket` | http | 5 | `api` |
| features/synthetic-users/services/personas-orquestracao.test.ts | `solicitarOrquestracao`, EventSource | http + sse | 9 | `api`; `FakeEventSource` local |
| features/synthetic-users/services/personas-sse.test.ts | `streamSSE`, tickets, EventSource | http + sse | 27 | `api`; `fetch` com `getReader` fake; `FakeEventSource` local |

## features/review

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/review/ReviewAttributesView.flow.test.tsx | briefing → atributos → geração (síncrona × assíncrona) | view | 23 | router, Auth, Tenant, `sonner`, `personas-api`, `@/lib/env` (getter `PERSONAS_ASYNC_ENABLED`), `personas-orquestracao`, `personas-sse`, steps e sidebar em stub; ReviewProvider real |
| features/review/ReviewAttributesView.test.tsx | reset no create-new | view | 3 | router, Auth, Tenant; `ReviewProbe` |
| features/review/ReviewView.test.tsx | estado de navegação | rota | 2 | `ReviewAttributesView` |
| features/review/components/AttributeTable.test.tsx | tabela + popover de atributos | comp | 20 | `sonner` |
| features/review/components/GroupHeader.test.tsx | `GroupHeader` | comp | 15 | — |
| features/review/components/PersonasCreationSidebar.test.tsx | resumo em Collapsible | comp | 5 | — |
| features/review/components/TagPicker.test.tsx | `TagPicker` | comp | 19 | `tags-store` |
| features/review/lib/__tests__/map-atributos-to-chips.test.ts | `mapAtributosToChips` | pura | 6 | — |
| features/review/lib/__tests__/map-chips-to-atributos.test.ts | `mapChipsToAtributos` | pura | 9 | — |
| features/review/steps/AttributesStep.test.tsx | `AttributesStep` | comp | 10 | `sonner` |
| features/review/steps/BriefingStep.test.tsx | `BriefingStep` (CTA duplicado → `getAllByRole(...)[0]`) | comp | 15 | `Harness` com `useState` |

## features/tenants

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/tenants/components/BulkInviteMembersModal.test.tsx | convite em lote | comp | 37 | `sonner` |
| features/tenants/components/ChangeTenantAvatarModal.test.tsx | avatar do cliente | comp | 8 | — |
| features/tenants/components/CreateTenantModal.form.test.tsx | slug, plano, validações, envio | comp | 23 | `use-plans` (holder mutável) |
| features/tenants/components/CreateTenantModal.test.tsx | render básico | comp | 4 | `use-plans` |
| features/tenants/components/EditTenantInfoModal.test.tsx | edição do cliente | comp | 21 | `use-plans` |
| features/tenants/components/OperationsPanel.sections.test.tsx | seções + infinite scroll | comp | 25 | 4 hooks de uso/auditoria, `tenant-detail-mock-data`, `MembersList`; **IntersectionObserver próprio que dispara** |
| features/tenants/components/OperationsPanel.test.tsx | AuditSection | comp | 2 | idem + Auth |
| features/tenants/components/TenantSnapshotHeader.test.tsx | header + `OperationalCostChip` | comp | 17 | mock de uso real |
| features/tenants/components/TenantTokensPanel.test.tsx | tokens | comp | 11 | `makeTenant` |
| features/tenants/components/TenantToolsPanel.test.tsx | switches, recorte por plano | comp | 16 | `makeTenant` |
| features/tenants/feature-flag-alias.test.ts | nomes legados de flag | pura | 10 | — |
| features/tenants/hooks/use-customer-members.test.tsx | papel, remoção, convite, ativar/desativar | hook | 15 | Auth, `sonner`; `fetch` + `fetchRoteado`; `jsonResponse` de `@/test/fetch` |
| features/tenants/hooks/use-tenant-tool-enabled.test.ts | `useTenantToolEnabled` | hook | 6 | Auth (`useIsMJV`), Tenant, `use-tenants` |
| features/tenants/hooks/use-tenants.test.tsx | `plan_tools`, persistência do plano | hook (TenantsProvider real) | 9 | Auth; `fetch` |
| features/tenants/tools-meta.test.tsx | `TOOL_META`, `resolveToolsEnabled` | pura | 12 | — |

## features/settings

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/settings/SettingsView.test.tsx | sidebar por papel, drill-in, header | view | 53 | ~20 filhos em stub, `use-settings-navigation`, Auth, Tenant, `use-tenants`, `use-plans` |
| features/settings/components/ChangePasswordModal.test.tsx | troca de senha | comp | 12 | `react-router` |
| features/settings/components/ClienteMembersDrillIn.test.tsx | drill-in de membros do cliente | comp | 24 | `MembersList`, `OperationsPanel`, `use-customer-members`, `use-mjv-assignments`, TenantsProvider |
| features/settings/components/InternalMembersDrillIn.test.tsx | paginação, busca com debounce | comp | 9 | hooks de membros internos, Auth, TenantsProvider; timers falsos |
| features/settings/components/MembersList.acoes.test.tsx | busca, remoção, ativação, convite, papel, desfazer, último admin | comp | 53 | router, Auth, `use-tenants`, `use-confirm`, `sonner`, painéis filhos |
| features/settings/components/MembersList.test.tsx | `isLastActiveAdmin`, `permissionsForVariant` + render | pura + comp | 38 | idem, sem `sonner` |
| features/settings/components/PlansServicesPanel.test.tsx | planos: painel, detalhe, criar, excluir | comp | 69 | `use-confirm`, `sonner` |
| features/settings/components/ProfileForm.test.tsx | perfil | comp | 12 | Auth, `ChangePasswordModal`, `sonner`; timers falsos + `fireEvent` |
| features/settings/components/TenantContextBanner.test.tsx | banner | comp | 1 | — |
| features/settings/components/TenantDrillInContent.test.tsx | composição por papel, revalidação do overview | comp | 14 | 6 painéis em stub, `use-customer-overview`, TenantsProvider |
| features/settings/components/email-sends/CreateScenarioDialog.test.tsx | criar cenário | comp | 18 | — |
| features/settings/components/email-sends/EmailScenarioEditor.test.tsx | editor | comp | 2 | `sonner`, `use-email-templates`, `minimal-tiptap`, `HighlightedField` |
| features/settings/components/email-sends/EmailSectionList.test.tsx | lista de cenários | comp | 33 | `use-email-scenarios`, `sonner`, dialogs |
| features/settings/components/email-sends/EmailVariablesPanel.test.tsx | copiar variável | comp | 10 | `navigator.clipboard`; timers falsos |
| features/settings/components/invitations/PendingInvitationsSection.test.tsx | convites pendentes | comp | 11 | — |
| features/settings/components/invite-template/TemplatePreview.test.tsx | preview | comp | 3 | — |
| features/settings/components/member-accordion/FeatureToggleMatrix.test.tsx | override individual, recorte por plano | comp | 22 | — |
| features/settings/components/member-accordion/MemberAuditPanel.test.tsx | auditoria do membro | comp | 21 | `@/mocks` (getter `MOCK_AUDIT_LOG`) |
| features/settings/components/overview/MjvTenantOverviewView.test.tsx | overview MJV | view | 10 | Tenant, `use-tenants`, TenantsProvider, `use-customer-overview`, drill-in |
| features/settings/components/overview/TenantOverviewDrawer.test.tsx | drawer | comp | 12 | `use-tenant-overview` |
| features/settings/components/overview/TenantOverviewView.test.tsx | overview do cliente | view | 21 | router, Auth, `use-tenants`, `use-confirm`, painéis, `use-org-access`; `MOCK_MEMBERS` |
| features/settings/components/overview/TenantSummaryHeader.test.tsx | header | comp | 4 | — |
| features/settings/components/uso-global/FullListDrawer.test.tsx | drawer paginado | comp | 19 | 3 hooks de uso |
| features/settings/components/uso-global/UsageTable.test.tsx | tabela de uso | comp | 18 | — |
| features/settings/components/uso-global/UsoGlobalView.test.tsx | query params, paginação, ordenação | view | 22 | router parcial, 4 hooks de uso; **único usuário de `renderWithProviders`** |
| features/settings/hooks/use-email-scenarios.test.ts | `useEmailScenarios` | hook | 13 | Auth; `stubGlobal("fetch")` |
| features/settings/hooks/use-email-templates.test.tsx | `useEmailTemplates` | hook | 15 | Auth; `fetch` |
| features/settings/hooks/use-org-access.test.tsx | `useOrgAccess` | hook | 22 | Auth, `sonner`; `fetch` + `fetchRoteado`; `jsonResponse` de `@/test/fetch` |
| features/settings/hooks/use-settings-navigation.rotas.test.tsx | aba por papel, redirects legados, locale | hook + rota | 33 | Auth |
| features/settings/hooks/use-settings-navigation.test.tsx | `visibleTabs`, `activeTab` | hook + rota | 7 | Auth |
| features/settings/lib/invitation-expiry.test.ts | `formatarValidadeRestante` | pura | 7 | — |
| features/settings/lib/members-permissions.test.ts | `permissionsForVariant` | pura | 4 | — |
| features/settings/lib/plan-impact-copy.test.ts | `toolsRevogadas`, `textoDeRevogacao` | pura | 11 | — |
| features/settings/lib/plans-services-storage.test.ts | `loadPlansServicesFromStorage` | pura | 25 | `localStorage` |

## features/workspaces e features/chat

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/chat/ChatView.test.tsx | streaming por chunks; abort ao desmontar | view | 7 | `mock-chat-responses` parcial, `PromptBar` (botão), `ChatMessage` |
| features/workspaces/components/ArtifactViewerModal.test.tsx | visualizar/baixar artefato | comp | 12 | `sonner`; `fetch` atribuído (blob); `URL.createObjectURL` |
| features/workspaces/components/ChatMarkdown.test.tsx | markdown do chat | comp | 6 | — |
| features/workspaces/components/ChatSessionList.test.tsx | lista de sessões | comp | 19 | — |
| features/workspaces/components/ChatSessionsPanel.test.tsx | painel de sessões | comp | 20 | `motion/react` |
| features/workspaces/components/CreateWorkspaceModal.test.tsx | modal em passos | comp | 23 | router, `use-mobile`, Auth, Tenant, `sonner`; `spyOn(crypto.getRandomValues)`; `@/mocks` |
| features/workspaces/components/KnowledgePanel.test.tsx | painel de conhecimento | comp | 23 | Auth, Tenant, `sonner`, `motion`, `use-knowledge-uploads`, `workspace-api-service`, ~7 filhos em stub |
| features/workspaces/components/PromptBar.test.tsx | `PromptBar` + handle imperativo | comp | 33 | `SlashEditor` (mock preenche `ref.current`), anexos, `@/mocks` |
| features/workspaces/components/RenameSessionDialog.test.tsx | renomear | comp | 17 | — |
| features/workspaces/components/SlashEditor.handle.test.tsx | API imperativa, teclado, menu "/" (**Tiptap real**) | comp | 31 | — |
| features/workspaces/components/SlashEditor.test.tsx | smoke | comp | 3 | — |
| features/workspaces/components/SourceProjectGroup.test.tsx | grupo de fontes | comp | 2 | — |
| features/workspaces/components/SpaceCardMjv.test.tsx | card + logo | comp | 18 | — |
| features/workspaces/components/WorkspaceChat.test.tsx | chat do espaço | view | 17 | Auth, `api`, `use-chat-sessions`, `use-chat-websocket`, filhos; `scrollIntoView` |
| features/workspaces/components/WorkspaceHeader.test.tsx | header | comp | 2 | `TenantSwitcher` |
| features/workspaces/components/WorkspaceView.test.tsx | tela do espaço | view | 37 | ~18 `vi.mock` (hooks, services, filhos); `@/mocks`, `mock-workspace-sources` |
| features/workspaces/components/WorkspacesView.test.tsx | lista de espaços | view | 22 | router, `use-workspaces`, Tenant, cards/modal |
| features/workspaces/components/attachments/AttachmentChip.test.tsx | chip | comp | 3 | — |
| features/workspaces/components/attachments/AttachmentMenu.test.tsx | menu | comp | 2 | — |
| features/workspaces/components/attachments/use-file-drop-zone.test.ts | `useFileDropZone` | hook | 1 | — |
| features/workspaces/components/knowledge-panel-helpers.test.ts | tipo de fonte, tamanho | pura | 18 | — |
| features/workspaces/components/use-slash-commands.test.ts | `useSlashCommands`, filtro | hook + pura | 10 | — |
| features/workspaces/hooks/use-chat-sessions.test.tsx | `useChatSessions` | hook | 23 | `api`, Auth, Tenant |
| features/workspaces/hooks/use-chat-websocket.test.tsx | socket.io + cleanup | hook (ws) | 22 | `socket.io-client` → `fakeSocketIo` (`@/test/transport`), `@/lib/env` |
| features/workspaces/hooks/use-chat.test.ts | `useChat` | hook | 20 | `chat-service`, `mock-chat-responses`; `localStorage` |
| features/workspaces/hooks/use-document-sse.test.tsx | SSE, reconexão, abort | hook (sse) | 17 | `document-sse.service` → `sseDouble` (`@/test/transport`), Auth, `sonner`; timers falsos |
| features/workspaces/hooks/use-indexing-polling.test.tsx | polling + cleanup | hook | 17 | `workspace-api-service`, Auth, Tenant; timers falsos |
| features/workspaces/hooks/use-knowledge-uploads.test.ts | uploads | hook | 14 | automock `chunked-uploader`, `sonner`, Auth |
| features/workspaces/hooks/use-knowledge-uploads.arrastar.test.ts | arrastar, cancelar, repetir | hook | 12 | idem |
| features/workspaces/hooks/use-workspace-websocket.test.tsx | WebSocket nativo, reconexão, StrictMode | sonda (ws) | 19 | `@/lib/env`; `installFakeWebSocket` (`@/test/transport`); timers falsos |
| features/workspaces/hooks/use-workspace.test.ts | `onReconnect` | hook | 3 | 9 módulos (ws, sse, polling, services, Auth, Tenant) |
| features/workspaces/hooks/use-workspace.acoes.test.tsx | carga, cliente, mutações | hook | 26 | os mesmos 9 |
| features/workspaces/hooks/use-workspaces.test.tsx | `useWorkspaces` | hook | 27 | `use-filtered-fetch`, services, Auth, Tenant, `api`, `sonner` |
| features/workspaces/lib/filter-workspaces.test.ts | filtro por contexto | pura | 7 | — |
| features/workspaces/services/api-client.test.ts | `apiFetch`, `apiStream` | http | 17 | `fetch` atribuído; `spyOn(Storage.prototype.getItem)` |
| features/workspaces/services/artifact-service.api.test.ts | `artifactService` | http (local) | 25 | `@/mocks`; spies em `workspaceService` |
| features/workspaces/services/artifact-service.test.ts | serialização de persona/entrevista | pura | 5 | fixtures locais |
| features/workspaces/services/chat-service.test.ts | config, histórico, `sendMessage` SSE | http + sse | 25 | `fetch` com `getReader` fake, restaurado |
| features/workspaces/services/chunked-uploader.test.ts | `startChunkedUpload` | http | 5 | automock `upload.service` |
| features/workspaces/services/document-sse.service.test.ts | `connectDocumentSse` | sse | 12 | `fetch` com reader fake |
| features/workspaces/services/upload.service.test.ts | upload | http | 17 | `fetch` atribuído; `Storage.prototype.getItem` |
| features/workspaces/services/workspace-api-service.test.ts | `workspaceApiService` | http | 14 | `fetch` atribuído por caso |
| features/workspaces/services/workspace-service.test.ts | persistência em `localStorage` | pura | 22 | `@/lib/id`; spy em `artifactService`; `setSystemTime` |

## features/knowledge, research, quali-research

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/knowledge/KnowledgeDocPanel.test.tsx | painel de documento | comp | 5 | — |
| features/knowledge/KnowledgeExplorer.test.tsx | árvore, drag, menus | comp | 21 | `ConfirmProvider` real |
| features/knowledge/KnowledgePickerDialog.test.tsx | picker | comp | 2 | — |
| features/knowledge/knowledge-nav.test.ts | navegação | pura | 3 | — |
| features/knowledge/knowledge-upload.test.ts | `docFromFile` | pura | 3 | — |
| features/research/ResearchView.test.tsx | hidratação por `:entrevistaId`, estados, exportação | view + rota | 17 | Auth/Tenant parciais, `entrevistas-api` parcial, `use-entrevista-resultados`; ReviewProvider real |
| features/research/ResearchView.empty.test.ts | `isResultadoVazio` + `resolveData` | pura | 10 | ⚠️ `resolveData` é **cópia local** |
| features/research/ResearchView.fetched-path.test.ts | chips, usuários, perfil | pura | 10 | — |
| features/research/ResearchView.helpers.test.ts | idem (sobreposto) | pura | 18 | — |
| features/research/components/QualiCard.test.tsx | card e item de lista | comp | 15 | `sonner`, router parcial; ReviewProvider |
| features/research/components/ResearchHeaderActions.test.tsx | enviar por e-mail, exportar | comp | 6 | `SendByEmailModal`, `export-research-pdf` |
| features/research/components/SinteseGeralCard.test.tsx | síntese | comp | 8 | `spyOn(console.warn)` |
| features/research/components/__tests__/DimensionChart.test.tsx | gráfico de dimensão | comp | 8 | — |
| features/research/components/bloco-anchor.test.ts | `blocoAnchorId` | pura | 5 | — |
| features/research/hooks/use-entrevista-resultados.test.tsx | dedupe sob StrictMode | hook | 7 | Auth, Tenant, `entrevistas-api` parcial |
| features/research/hooks/use-entrevistas.test.tsx | dedupe (`fetchedKeyRef`) | hook | 8 | idem |
| features/research/lib/__tests__/chip-parsers.test.ts | parsers de percentual/faixa | pura | 28 | — |
| features/research/lib/__tests__/resolve-chart-kind.test.ts | `resolveChartKind` | pura | 9 | — |
| features/research/services/entrevistas-api.resultados.test.ts | `mapResultados` | pura | 6 | — |
| features/research/services/entrevistas-api.test.ts | hidratação do review | pura | 15 | — |
| features/research/services/entrevistas-gerar-sse.test.ts | `gerarPesquisa` (async generator) | sse | 8 | `stubGlobal("fetch")` com `Response` + `ReadableStream` reais |
| features/research/services/entrevistas-sintetizar-sse.test.ts | `sintetizarEntrevista` | sse | 3 | idem |
| features/research/services/entrevistas-v2-sse.test.ts | `iniciarEntrevistaV2` | sse | 4 | idem |
| features/quali-research/QualiResearchView.test.tsx | tela quali | view | 5 | router parcial, Auth, Tenant, `entrevistas-api` parcial, PersonaGrupos parcial, `sonner`; timers falsos; `renderWithProviders` **local** |
| features/quali-research/components/ObjectiveSuggestions.test.tsx | sugestões | comp | 4 | — |
| features/quali-research/hooks/use-criar-questionario.test.ts | `useCriarQuestionario` | hook | 4 | `sonner`, Auth, `questionario-api`, `setup-session` |
| features/quali-research/objective-suggestions.test.ts | `OBJECTIVE_SUGGESTIONS` | pura | 4 | — |
| features/quali-research/services/setup-session.test.ts | memoização do id da pesquisa | http | 8 | `pesquisas-api` |
| features/quali-research/steps/ObjectivesStep.test.tsx | passo de objetivos | comp | 7 | ReviewContext, `demo-profile` |
| features/quali-research/steps/TemplateStep.test.tsx | passo de template | comp | 4 | ReviewContext, `sonner` |

## features/aira-squad (views, components, library, readout-modules)

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| features/aira-squad/CanvasView.test.tsx | gates, URL da sessão nova, abas, modo, dedupe do stream, download, falhas do motor | view + rota | 45 | env (motor ligado), Auth, `sonner`, `squad-engine` parcial, `readout-print`, filhos em stub, `use-squad-catalog`, Tenant; `URL.createObjectURL`, `window.open` |
| features/aira-squad/CanvasView.session.test.tsx | reidratação por `/canvas/:sessionId?/:tab?`, 1 GET só | view + rota | 17 | idem + `api` (`apiFetch`); **StrictMode** |
| features/aira-squad/CanvasView.mock.test.tsx | motor desligado | view + rota | 14 | env (`CREW_ENGINE_ENABLED:false`); timers falsos + `fireEvent` |
| features/aira-squad/LegacySessionRedirect.test.tsx | redirect de rota antiga | rota | 4 | — |
| features/aira-squad/LibraryView.test.tsx | seção pelo pathname, sync de times, corpus × seed, curadoria | view | 61 | `held` hoisted (~12 chaves); ~15 `vi.mock` com stubs "falantes" (`dump()`); último describe com JSON real |
| features/aira-squad/TriageView.test.tsx | sugestão → seleção → `engineSlug` no POST | view | 14 | env, Auth, `squad-engine`, `triage-suggest` parcial, Tenant, `use-squad-catalog`; `MOCK_SQUADS` |
| features/aira-squad/canvas-routes.test.tsx | ordem das rotas `/canvas` | rota | 1 (+each) | ⚠️ **réplica** do bloco do `App.tsx` |
| …/components/AgentCard.test.tsx | `AgentCard` | comp | 10 | — |
| …/components/AgentsExplorer.test.tsx | explorador de agentes | comp | 44 | `StudioProvider` real + corpus |
| …/components/AgentsExplorerPanel.test.tsx | painéis, `Trilha`, `squadShortName` | comp + pura | 41 | `StudioProvider` + corpus |
| …/components/AudienceBadge.test.tsx | selo de audiência | comp | 7 | Auth, `use-tenants`, `use-squad-audience` |
| …/components/CanvasHeader.test.tsx | header | comp | 15 | `sonner`, filhos |
| …/components/CanvasShell.test.tsx | `CanvasHeaderFrame` | comp | 2 | — |
| …/components/ClientLayerEditor.test.tsx | camada do cliente | comp | 5 | `use-client-layer` |
| …/components/ConceptIdeationReadout.test.tsx | readout | comp | 4 | — |
| …/components/CrisisCommitteeReadout.test.tsx | readout + despacho lazy | comp | 20 | `findBy` 15000 |
| …/components/DeliverableReadout.test.tsx | despachante lazy | comp | 22 | `findBy` 15000 |
| …/components/DeliverableWorkshopPanel.test.tsx | 5 abas do Radix | comp | 9 | — |
| …/components/DeliveryCanvas.test.tsx | `ProcessFilesView` | comp | 4 | `MOCK_EXPERTS`/`MOCK_SQUADS` |
| …/components/ExpandableCard.test.tsx | card/acordeão | comp | 9 | — |
| …/components/ExpertsExplorer.test.tsx | explorador | comp | 20 | `PersonaExplorerModal` |
| …/components/ExpertsExplorerPanel.test.tsx | painéis | comp + pura | 14 | — |
| …/components/GateChatCard.test.tsx | card de gate | comp | 4 | — |
| …/components/HubChatPanel.test.tsx | chat | comp | 3 | `PromptBar` |
| …/components/IdeationReadout.test.tsx | readout | comp | 10 | — |
| …/components/OpportunityCommitteeReadout.test.tsx | readout | comp | 28 | `dev/readout-fixtures` |
| …/components/PickMethodDialog.test.tsx | `slugDeMetodo` | pura | 3 | — |
| …/components/PremissaChip.test.tsx | premissas + chip | pura + comp | 12 | — |
| …/components/ReasoningFeed.test.tsx | checklist de fases | comp | 8 | — |
| …/components/SourceChips.test.tsx | fontes | pura + comp | 13 | `squad-engine` (`getKnowledgeSlice`) |
| …/components/SquadCard.test.tsx | selo | comp | 3 | — |
| …/components/SquadExplorerModal.test.tsx | modal de squad | comp | 22 | `use-tenants`, Auth, `use-squad-audience`, `ClientLayerEditor` |
| …/components/SquadFilesView.test.tsx | arquivos | comp | 8 | — |
| …/components/SquadPlanReview.test.tsx | revisão do plano | comp | 7 | — |
| …/components/SquadSessionCanvas.test.tsx | canvas | comp | 3 | — |
| …/components/SquadsExplorer.test.tsx | explorador | comp | 19 | — |
| …/components/readout-blocks.test.tsx | blocos de readout | comp + pura | 38 | — |
| …/components/readout-print.test.tsx | impressão | comp | 4 | `spyOn(window.print)`; `dev/readout-fixtures`; `findBy` 15000 |
| …/components/readout-viz.test.tsx | visualizações (recharts) | pura + comp | 18 | — |
| …/library/DeliverableCard.test.tsx | card | comp | 6 | — |
| …/library/ExpertFormDialog.test.tsx | form | comp | 3 | — |
| …/library/LibraryAside.test.tsx | aside | comp | 10 | `PageSidebarLayout` |
| …/library/LibraryOverview.test.tsx | overview | comp | 4 | — |
| …/library/SectionSearchButton.test.tsx | busca | comp | 6 | — |
| …/library/SquadFormDialog.test.tsx | form | comp | 2 | — |
| …/library/SquadSessionCard.test.tsx | card de sessão, data relativa | comp | 25 | `dropdown-menu`; timers falsos + `setSystemTime` |
| …/library/SquadSessionsActivity.crud.test.tsx | carga, renomear, interromper, excluir, filtros | view | 29 | Auth, `sonner`, `squad-engine`, Tenant; `spyOn(confirm)`; timers com `shouldAdvanceTime` |
| …/library/SquadSessionsActivity.cancel.test.tsx | interromper sessão em execução | view | 6 | idem |
| …/library/SquadSessionsActivity.open.test.tsx | abrir → `/canvas/<id>/<aba>` | view + rota | 3 | idem |
| …/library/SquadSessionsActivity.rerun.test.tsx | retomar, não recriar | view | 5 | idem + `react-router` (`navigate`) |
| …/library/SquadSessionsActivity.audit.test.tsx | export de log só com `VITE_AUDIT_EXPORT` | view | 4 | `vi.stubEnv` + `resetModules` + `await import()` |
| …/library/library-nav.test.ts | abas × rotas do `App.tsx` | pura | 8 | `import "@/App.tsx?raw"` |
| …/readout-modules/paridade.test.tsx | estrutura do readout por forma (tela e impressão) | comp (snapshot) | 1 ×4 | `toMatchFileSnapshot` → `__fixtures__/estrutura-*.json` |

(`…` = `features/aira-squad`)

## features/aira-squad/lib

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| …/lib/engine-squads.test.ts | `displaySquadName` | pura | 3 | — |
| …/lib/expert-avatar.test.ts | `avatarSrcByName` | pura | 8 | — |
| …/lib/filter-squads.test.ts | filtro por contexto | pura | 5 | — |
| …/lib/gate-readout.test.ts | `gatePhaseFor` | pura | 2 | — |
| …/lib/json-library-squads.test.ts | `useJsonLibrarySquads` | hook | 15 | `spyOn(fetch)` (prova que **não** chama); `vi.doMock` de `squad-screen-data.json` |
| …/lib/readout-markdown.test.ts | readout → markdown | pura | 24 | — |
| …/lib/readout.test.ts | parágrafos, matriz, refs | pura | 24 | — |
| …/lib/session-route.test.ts | slugs de aba, `sessionTabPath` | pura (rota) | 9 | — |
| …/lib/squad-catalog.test.ts | listagens do catálogo (URL + headers) | http | 11 | `stubGlobal("fetch")` |
| …/lib/squad-display-name.test.ts | nome por slug | pura | 5 | — |
| …/lib/squad-engine.create.test.ts | dedupe da criação, busy/unavailable | http | 5 | `spyOn(fetch)` |
| …/lib/squad-engine.rotas.test.ts | contrato das rotas `/squad/v2/...` | http + sse | 12 | `spyOn(fetch)`; `FakeEventSource` local |
| …/lib/squad-engine.stream.test.ts | `streamSquadSession` | sse | 5 | `FakeEventSource` + `fetch` (ticket) |
| …/lib/squad-engine.test.ts | sessão, modo, gate | http + pura | 13 | `stubGlobal("fetch")` |
| …/lib/squad-tree.test.ts | árvore | pura | 15 | — |
| …/lib/squad-zip-parser.test.ts | `parseSquadZip` | pura | 4 | zips montados com `fflate` |
| …/lib/squad.test.ts | skills, entregáveis, docs | pura | 13 | — |
| …/lib/triage-agent.test.ts | reducer da triagem | pura | 27 | `@/mocks` (`MOCK_TRIAGE_*`) |
| …/lib/triage-suggest.test.ts | `suggestSquads` | http | 5 | `stubGlobal("fetch")` |
| …/lib/use-library-agents.test.tsx | dedupe sob StrictMode | sonda | 5 | `api`, Auth |
| …/lib/use-library-profiles.test.tsx | idem | sonda | 5 | `api`, Auth |
| …/lib/use-library-squads.test.tsx | idem | sonda | 5 | `api`, Auth |
| …/lib/use-squad-audience.test.tsx | `useSquadAudienceState` | hook | 4 | `use-fetch`, `api`, `sonner`, Auth, Tenant |
| …/lib/use-squad-catalog.test.tsx | `SquadCatalogProvider`, `isStudioPath` | sonda + rota | 11 | `api`, Auth (token mutável), Tenant |
| …/lib/zip.test.ts | `buildZip` | pura | 1 | — |

## features/aira-squad/studio

Salvo indicação, todo teste que monta `StudioProvider` lê o **corpus real**
(`studio-corpus.json`), porque o provider semeia a partir dele.

| arquivo | alvo | tipo | casos | dublês / fixtures |
|---|---|---|---:|---|
| …/studio/StudioGuard.test.tsx | guarda do Estúdio | rota | 2 | `app-role` |
| …/studio/studio-provider-nesting.test.tsx | aninhamento `AuthoringBoundary`+`StudioGuard` | rota | 3 | `app-role`, Auth parcial; ⚠️ **réplica** do `App.tsx` |
| …/studio/studio-routes.test.ts | helpers de rota | pura | 7 | — |
| …/studio/agent/AgentEditorView.test.tsx | editor de agente | view | 6 | `sonner`, `LensProseEditor` |
| …/studio/agent/LensProseEditor.test.tsx | smoke | comp | 3 | — |
| …/studio/compose/ComposeView.test.tsx | tela de composição (2.008 linhas) | view | 97 | 12 `vi.mock` (hooks v3, `salvar-fases-v3` e `plan-nav` parciais, `use-confirm`, Auth, Tenant…); `useImperativeHandle` |
| …/studio/compose/cast.test.ts | assentos da mesa | pura | 7 | corpus |
| …/studio/compose/page/phase-module.test.ts | `describePhase`, `facesByRole` | pura | 10 | corpus |
| …/studio/compose/phase-block.test.ts | `blocoDaFase` | pura | 5 | corpus |
| …/studio/compose/phase-execution.test.ts | execução da fase | pura | 6 | — |
| …/studio/compose/phase-run-mode.test.ts | interação humana na fase | pura | 11 | corpus |
| …/studio/compose/phase-writer.test.ts | quem escreve | pura | 6 | — |
| …/studio/compose/primitives.test.ts | formas de interação | pura | 9 | — |
| …/studio/compose/sections/CastSection.level.test.tsx | linha da mesa | comp | 6 | corpus, `StudioProvider` |
| …/studio/compose/sections/CastSection.picker.test.tsx | trocar/adicionar agente | comp | 5 | corpus + módulos |
| …/studio/compose/sections/objective-chain.test.ts | alvo da sessão | pura | 5 | — |
| …/studio/compose/sections/phase-seats.test.ts | assentos por fase | pura | 16 | — |
| …/studio/create/NewSquadRoute.test.tsx | criar squad | rota (StrictMode) | 5 | `app-role`, Tenant; `spyOn(toast.success)` |
| …/studio/create/create-squad-ranking.test.ts | `rankSquads` | pura | 8 | — |
| …/studio/deliverable/ComponenteDetail.test.tsx | detalhe de componente | comp | 7 | módulos, `StudioProvider` |
| …/studio/deliverable/DeliverableView.test.tsx | entregável | view | 14 | corpus + módulos |
| …/studio/knowledge/KnowledgeDocPanel.test.tsx | painel de doc | comp | 7 | `useImperativeHandle` |
| …/studio/knowledge/KnowledgeExplorer.test.tsx | explorador | comp | 17 | `sonner`, `use-confirm` |
| …/studio/lib/agent-persona.test.ts | persona do agente | pura | 8 | corpus |
| …/studio/lib/agentes-e-componentes.test.ts | componentes por agente | pura | 8 | — |
| …/studio/lib/capacidade.test.ts | produção estimada | pura | 9 | — |
| …/studio/lib/corpus-files.test.ts | *round-trip* do corpus inteiro | pura | 15 | corpus |
| …/studio/lib/deliverable-tabs.test.ts | abas do entregável | pura | 11 | corpus + módulos |
| …/studio/lib/dossier-to-knowledge.test.ts | dossiê → pastas/docs | pura | 13 | — |
| …/studio/lib/dossiers-api.test.ts | leitura/escrita de dossiê | http | 19 | `stubGlobal("fetch")` |
| …/studio/lib/field-anchor.test.ts | `anchorForFieldPath` | pura | 5 | — |
| …/studio/lib/modulos.test.ts | módulos + validação da fixture | pura | 13 | `modulos-corpus.json` |
| …/studio/lib/salvar-fases-v3.test.ts | gravação v3 (fases, sobre, mesa) | http | 13 | `api` parcial; `squad-ficha-v3.fixture` |
| …/studio/lib/squad-ficha-v3.test.ts | ficha do banco → rascunho | pura | 11 | `squad-ficha-v3.fixture` |
| …/studio/lib/studio-api.test.ts | `salvarSquad`, `sugerirExperts` | http | 9 | `stubGlobal("fetch")` |
| …/studio/lib/studio-fixture.test.ts | valida `studio-corpus.json` | pura | 13 | corpus |
| …/studio/lib/studio-payload.test.ts | contrato do payload (`extra="forbid"`) | pura | 10 | — |
| …/studio/lib/studio-store.test.tsx | reducer, seletores, provider | pura + provider | 28 | corpus |
| …/studio/lib/studio-to-vitrine.test.ts | Estúdio → vitrine | pura | 9 | corpus |
| …/studio/lib/studio-validate.test.ts | `validateComposition` (regras do PRD) | pura | 38 | universo sintético local |
| …/studio/lib/use-squad-do-banco.test.tsx | `useSquadDoBanco` | hook | 6 | `api` parcial, Auth; ficha v3 |
| …/studio/lib/use-studio-agents-v3.test.ts | `agenteDoResumo` | pura | 3 | — |
| …/studio/lib/use-studio-dossiers.test.ts | `useStudioDossiers` | hook + http | 11 | `sonner`, Auth; `stubGlobal("fetch")` |
| …/studio/lib/use-studio-draft.test.tsx | desfazer/refazer | hook | 16 | corpus |
| …/studio/lib/use-studio-squads-v3.test.ts | estante v3 | pura + hook | 8 | `api`, Auth; corpus |
| …/studio/lib/use-studio-squads.test.ts | `filterStudioSquads` | pura | 4 | — |
| …/studio/lib/yaml-phase-doc.test.ts | fase/squad → YAML | pura | 14 | corpus |
| …/studio/plan/PlanContent.test.tsx | plano (1.041 linhas) | view | 48 | `plan-nav` parcial; corpus + módulos; `useImperativeHandle` |
| …/studio/plan/aplicar-proposta.test.ts | aplicar/diff da proposta | pura | 14 | corpus |
| …/studio/plan/orchestrator-rights.test.ts | direitos do orquestrador | pura | 9 | — |
| …/studio/plan/plan-nav.test.ts | bloco × campo | pura | 16 | — |
| …/studio/plan/plan-summary.test.ts | resumo do plano | pura | 18 | corpus |
| …/studio/plan/propor-do-motor.test.ts | gravar antes de sugerir; sem fallback silencioso | pura (async) | 15 | `studio-api`, `./propose`; `await import` após o mock |
| …/studio/plan/propose.test.ts | `proporDoAcervo` | pura | 6 | corpus + módulos |
| …/studio/plan/rank-recipes.test.ts | `rankRecipes` | pura | 4 | — |
| …/studio/shelf/MethodDetailPanel.test.tsx | detalhe do método | comp + pura | 20 | — |
| …/studio/shelf/MethodModeCards.test.tsx | cards de modo | comp | 10 | — |
| …/studio/shelf/MethodShelf.test.tsx | estante | comp | 5 | `StudioProvider` |
