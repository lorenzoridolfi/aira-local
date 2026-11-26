# Inventário de trabalho — 93 arquivos, gap somado 7.517 unidades

Gerado da API do `sonarlab` (análise vigente) + classificação por varredura de imports no working tree.
Ordenado por gap decrescente dentro de cada área. `gap` = linhas não cobertas + condições não cobertas.

## `features/settings` — 16 arquivos, gap 1487

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 321 | 0.0% | 321 | `features/settings/components/PlansServicesPanel.tsx` | vivo, MOCKADO nos testes |
| 196 | 50.3% | 394 | `features/settings/components/MembersList.tsx` | parcial (tem teste próprio) |
| 173 | 0.0% | 173 | `features/settings/components/email-sends/EmailSectionList.tsx` | vivo, MOCKADO nos testes |
| 99 | 0.0% | 99 | `features/settings/components/uso-global/UsageTable.tsx` | vivo, sem teste |
| 88 | 63.3% | 240 | `features/settings/hooks/use-settings-navigation.ts` | parcial (tem teste próprio) |
| 78 | 0.0% | 78 | `features/settings/components/uso-global/FullListDrawer.tsx` | vivo, sem teste |
| 77 | 0.0% | 77 | `features/settings/components/uso-global/UsoGlobalView.tsx` | vivo, MOCKADO nos testes |
| 70 | 0.0% | 70 | `features/settings/components/member-accordion/MemberAuditPanel.tsx` | vivo, MOCKADO nos testes |
| 61 | 0.0% | 61 | `features/settings/hooks/use-email-templates.ts` | vivo, MOCKADO nos testes |
| 58 | 0.0% | 58 | `features/settings/components/ClienteMembersDrillIn.tsx` | vivo, MOCKADO nos testes |
| 55 | 0.0% | 55 | `features/settings/components/ProfileForm.tsx` | vivo, MOCKADO nos testes |
| 53 | 0.0% | 53 | `features/settings/components/email-sends/CreateScenarioDialog.tsx` | vivo, sem teste |
| 47 | 0.0% | 47 | `features/settings/components/ChangePasswordModal.tsx` | vivo, sem teste |
| 39 | 0.0% | 39 | `features/settings/components/overview/TenantOverviewDrawer.tsx` | ⚠ MORTO (0 imports) |
| 36 | 0.0% | 36 | `features/settings/components/email-sends/EmailVariablesPanel.tsx` | vivo, sem teste |
| 36 | 0.0% | 36 | `features/settings/components/TenantDrillInContent.tsx` | vivo, MOCKADO nos testes |

## `features/workspaces` — 24 arquivos, gap 1394

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 132 | 0.0% | 132 | `features/workspaces/components/PromptBar.tsx` | vivo, MOCKADO nos testes |
| 116 | 0.0% | 116 | `features/workspaces/components/KnowledgePanel.tsx` | vivo, MOCKADO nos testes |
| 83 | 0.0% | 83 | `features/workspaces/components/WorkspaceChat.tsx` | vivo, sem teste |
| 78 | 2.5% | 80 | `features/workspaces/services/workspace-service.ts` | vivo, MOCKADO nos testes |
| 70 | 39.1% | 115 | `features/workspaces/components/SlashEditor.tsx` | parcial (tem teste próprio) |
| 69 | 42.5% | 120 | `features/workspaces/services/artifact-service.ts` | parcial (tem teste próprio) |
| 68 | 0.0% | 68 | `features/workspaces/hooks/use-workspace-websocket.ts` | vivo, MOCKADO nos testes |
| 65 | 0.0% | 65 | `features/workspaces/hooks/use-document-sse.ts` | vivo, MOCKADO nos testes |
| 59 | 0.0% | 59 | `features/workspaces/components/WorkspacesView.tsx` | vivo, sem teste |
| 57 | 0.0% | 57 | `features/workspaces/hooks/use-chat-sessions.ts` | vivo, MOCKADO nos testes |
| 56 | 3.4% | 58 | `features/workspaces/hooks/use-workspaces.ts` | vivo, MOCKADO nos testes |
| 54 | 0.0% | 54 | `features/workspaces/hooks/use-chat-websocket.ts` | vivo, MOCKADO nos testes |
| 52 | 43.5% | 92 | `features/workspaces/hooks/use-workspace.ts` | parcial (tem teste próprio) |
| 46 | 0.0% | 46 | `features/workspaces/components/ChatSessionList.tsx` | vivo, sem teste |
| 46 | 68.1% | 144 | `features/workspaces/hooks/use-knowledge-uploads.ts` | parcial (tem teste próprio) |
| 44 | 0.0% | 44 | `features/workspaces/hooks/use-indexing-polling.ts` | vivo, MOCKADO nos testes |
| 43 | 86.9% | 327 | `features/workspaces/components/CreateWorkspaceModal.tsx` | parcial (tem teste próprio) |
| 42 | 0.0% | 42 | `features/workspaces/components/ArtifactViewerModal.tsx` | vivo, sem teste |
| 38 | 0.0% | 38 | `features/workspaces/components/knowledge-panel-helpers.ts` | vivo, sem teste |
| 37 | 9.8% | 41 | `features/workspaces/services/upload.service.ts` | vivo, MOCKADO nos testes |
| 36 | 2.7% | 37 | `features/workspaces/components/SpaceCardMjv.tsx` | vivo, sem teste |
| 35 | 0.0% | 35 | `features/workspaces/components/ChatSessionsPanel.tsx` | vivo, MOCKADO nos testes |
| 35 | 0.0% | 35 | `features/workspaces/components/RenameSessionDialog.tsx` | vivo, MOCKADO nos testes |
| 33 | 0.0% | 33 | `features/workspaces/services/api-client.ts` | ⚠ MORTO (0 imports) |

## `features/aira-squad` — 12 arquivos, gap 938

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 240 | 65.8% | 702 | `features/aira-squad/CanvasView.tsx` | parcial (tem teste próprio) |
| 102 | 67.0% | 309 | `features/aira-squad/components/OpportunityCommitteeReadout.tsx` | vivo, sem teste |
| 95 | 0.0% | 95 | `features/aira-squad/creation/SquadCreationChat.tsx` | ⚠ MORTO (0 imports) |
| 95 | 16.7% | 114 | `features/aira-squad/library/LibrarySessions.tsx` | vivo, MOCKADO nos testes |
| 78 | 61.8% | 204 | `features/aira-squad/library/SquadSessionsActivity.tsx` | vivo, sem teste |
| 69 | 0.0% | 69 | `features/aira-squad/components/CanvasHeader.tsx` | vivo, MOCKADO nos testes |
| 59 | 18.1% | 72 | `features/aira-squad/components/DeliverableWorkshopPanel.tsx` | vivo, sem teste |
| 48 | 73.6% | 182 | `features/aira-squad/components/readout-viz.tsx` | vivo, sem teste |
| 40 | 67.2% | 122 | `features/aira-squad/lib/squad-engine.ts` | parcial (tem teste próprio) |
| 39 | 81.8% | 214 | `features/aira-squad/components/SquadFilesView.tsx` | parcial (tem teste próprio) |
| 38 | 93.3% | 565 | `features/aira-squad/lib/readout-markdown.ts` | parcial (tem teste próprio) |
| 35 | 59.3% | 86 | `features/aira-squad/library/SquadFormDialog.tsx` | parcial (tem teste próprio) |

## `features/tenants` — 7 arquivos, gap 824

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 333 | 0.0% | 333 | `features/tenants/components/EditTenantInfoModal.tsx` | vivo, MOCKADO nos testes |
| 131 | 29.9% | 187 | `features/tenants/components/OperationsPanel.tsx` | parcial (tem teste próprio) |
| 113 | 62.2% | 299 | `features/tenants/components/CreateTenantModal.tsx` | parcial (tem teste próprio) |
| 109 | 46.3% | 203 | `features/tenants/components/BulkInviteMembersModal.tsx` | parcial (tem teste próprio) |
| 55 | 59.3% | 135 | `features/tenants/hooks/use-customer-members.ts` | parcial (tem teste próprio) |
| 49 | 0.0% | 49 | `features/tenants/components/TenantTokensPanel.tsx` | vivo, sem teste |
| 34 | 0.0% | 34 | `features/tenants/components/ChangeTenantAvatarModal.tsx` | vivo, MOCKADO nos testes |

## `features/knowledge` — 2 arquivos, gap 464

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 417 | 0.0% | 417 | `features/knowledge/KnowledgeExplorer.tsx` | ⚠ MORTO (0 imports) |
| 47 | 61.8% | 123 | `features/knowledge/KnowledgeDocPanel.tsx` | parcial (tem teste próprio) |

## `features/review` — 5 arquivos, gap 403

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 158 | 37.8% | 254 | `features/review/ReviewAttributesView.tsx` | parcial (tem teste próprio) |
| 92 | 7.1% | 99 | `features/review/components/AttributeTable.tsx` | vivo, sem teste |
| 64 | 40.7% | 108 | `features/review/steps/BriefingStep.tsx` | vivo, sem teste |
| 45 | 52.6% | 95 | `features/review/components/GroupHeader.tsx` | vivo, sem teste |
| 44 | 25.4% | 59 | `features/review/components/TagPicker.tsx` | vivo, sem teste |

## `components` — 6 arquivos, gap 327

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 107 | 0.0% | 107 | `components/shared/PersonaSectionEditModal.tsx` | vivo, MOCKADO nos testes |
| 67 | 0.0% | 67 | `components/shared/UserMenu.tsx` | vivo, MOCKADO nos testes |
| 45 | 0.0% | 45 | `components/shared/ClientesCard.tsx` | vivo, MOCKADO nos testes |
| 37 | 69.2% | 120 | `components/shared/PersonaProfileSections.tsx` | vivo, sem teste |
| 36 | 0.0% | 36 | `components/shared/PillToggleGroup.tsx` | ⚠ MORTO (0 imports) |
| 35 | 78.5% | 163 | `components/shared/AppSidebarMVP.tsx` | parcial (tem teste próprio) |

## `features/synthetic-users` — 3 arquivos, gap 303

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 130 | 37.2% | 207 | `features/synthetic-users/components/SyntheticUsersGrid.tsx` | vivo, MOCKADO nos testes |
| 98 | 0.0% | 98 | `features/synthetic-users/components/HomePersonasView.tsx` | vivo, sem teste |
| 75 | 34.8% | 115 | `features/synthetic-users/components/PersonaExplorerModal.tsx` | vivo, MOCKADO nos testes |

## `features/research` — 4 arquivos, gap 263

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 79 | 1.3% | 80 | `features/research/components/blocks/DemograficosBlock.tsx` | vivo, sem teste |
| 77 | 71.3% | 268 | `features/research/ResearchView.tsx` | parcial (tem teste próprio) |
| 55 | 65.8% | 161 | `features/research/components/QualiCard.tsx` | parcial (tem teste próprio) |
| 52 | 0.0% | 52 | `features/research/components/RespostasView.tsx` | vivo, sem teste |

## `lib` — 1 arquivos, gap 246

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 246 | 16.9% | 296 | `lib/export-research-pdf.ts` | parcial (tem teste próprio) |

## `features/admin` — 4 arquivos, gap 206

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 62 | 6.1% | 66 | `features/admin/hooks/use-global-audit.ts` | parcial (tem teste próprio) |
| 57 | 0.0% | 57 | `features/admin/hooks/use-internal-audit.ts` | vivo, MOCKADO nos testes |
| 51 | 22.7% | 66 | `features/admin/hooks/use-overdue-invoices.ts` | parcial (tem teste próprio) |
| 36 | 0.0% | 36 | `features/admin/hooks/use-tenants-usage.ts` | vivo, sem teste |

## `features/users` — 2 arquivos, gap 175

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 107 | 58.5% | 258 | `features/users/UsersView.tsx` | parcial (tem teste próprio) |
| 68 | 48.9% | 133 | `features/users/components/GroupQuestionsPanel.tsx` | parcial (tem teste próprio) |

## `features/auth` — 2 arquivos, gap 171

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 132 | 0.0% | 132 | `features/auth/ForgotPasswordView.tsx` | vivo, sem teste |
| 39 | 50.6% | 79 | `features/auth/components/LoginForm.tsx` | parcial (tem teste próprio) |

## `providers` — 3 arquivos, gap 159

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 72 | 51.0% | 147 | `providers/TenantsProvider.tsx` | vivo, MOCKADO nos testes |
| 50 | 63.5% | 137 | `providers/ReviewContext.tsx` | parcial (tem teste próprio) |
| 37 | 79.2% | 178 | `providers/AuthProvider.tsx` | parcial (tem teste próprio) |

## `hooks` — 1 arquivos, gap 104

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 104 | 0.0% | 104 | `hooks/use-persona-editing.ts` | vivo, MOCKADO nos testes |

## `features/quali-research` — 1 arquivos, gap 53

| gap | cob. atual | denom. | arquivo | situação |
| ---: | ---: | ---: | --- | --- |
| 53 | 62.7% | 142 | `features/quali-research/QualiResearchView.tsx` | parcial (tem teste próprio) |

**Total: 7517 unidades de gap em 93 arquivos.**