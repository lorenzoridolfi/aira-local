# Spec — Rota de path para Envios de e-mail (invite-template) do settings

**Escopo:** Médio · **Status:** em execução · **Data:** 2026-06-04

## Problema

A tab Envios de e-mail (`invite-template`, mjv-admin) só carrega via
`/settings?tab=invite-template`. Queremos a rota de path
`/settings/email-templates`. Quinta tab a migrar.

## Decisões (convenção das migrações anteriores)

- **D1 — URL antiga:** `/settings?tab=invite-template` **redireciona** (replace)
  para `/settings/email-templates`.
- **D2 — Escopo:** migrar **apenas** `invite-template`.
- **D3 — Slug:** path final `/settings/email-templates` (o slug intermediário
  `templates-email` foi descartado antes de qualquer release; sem redirect dele).

## Particularidade desta tab — sub-estado

Diferente das anteriores, esta tab tem sub-estado: `section`, `scenario`,
`role`. A 1ª iteração da migração os deixou como **query** sobre o path
(`/settings/email-templates?section=notifications&scenario=...&role=...`).

**Revisão (2026-06-04): o sub-estado estrutural vira path.** A URL alvo é
`/settings/email-templates/<section>/<scenario>/<role>` — ex.:
`/settings/email-templates/notifications/onboarding.invite.revoked-sso/mjv-member`.

### Decisões da revisão

- **D4 — `role` no path:** `role` é segmento (4º nível), não query. É um
  seletor real — cenários multi-perfil (`ALL_CLIENT_PROFILES`) precisam dele.
- **D5 — Gramática (base = template; seção sozinha válida):**
  - `/settings/email-templates` → seção **template** (sem segmento; usa
    `inviteProfile` in-memory, fora da URL — mantido como está).
  - `/settings/email-templates/<section>` → seção de sistema sem cenário
    (válida; o auto-pick do `EmailSectionList` preenche o 1º cenário e o
    `setSelectedScenarioId` reescreve, via `replace`, para o nível de cenário).
  - `/settings/email-templates/<section>/<scenario>` → cenário (role default
    `customer-admin`).
  - `/settings/email-templates/<section>/<scenario>/<role>` → cenário + role.
  - `section` é **derivada do `scenario`** quando há cenário selecionado (o
    clique pode abrir um cenário de outra categoria) — `getSectionOfScenario`.
- **D6 — Redirect do formato legacy de query:** `/settings/email-templates`
  com `?section=`/`?scenario=`/`?role=` redireciona (replace) para o path novo,
  preservando `role`. Bookmarks antigos seguem vivos.
- **Inalterado:** `tab=invite-template` → `/settings/email-templates` (D1);
  `locale` continua em `localStorage` (transversal, não-URL); `inviteProfile`
  da seção template continua in-memory.

### Componentes não mudam

Toda a lógica query→path fica em `use-settings-navigation.ts`. `SettingsView`,
`EmailSendsSubnav` e `EmailSectionList` continuam consumindo a mesma interface
(`activeSection`/`emailRole`/`selectedScenarioId` + setters) sem saber se o
estado vive em query ou path.

## Requisitos

- **R1** — `/settings/email-templates` renderiza a tab Envios de e-mail (seção
  template).
- **R2** — `/settings?tab=invite-template` redireciona (replace) para
  `/settings/email-templates`.
- **R3** — Trocar para outra tab sai do path (incluindo de um sub-path).
- **R4** — Sub-navegação (section/scenario/role) vive no path conforme D4/D5; a
  seção é derivada do cenário selecionado.
- **R5** — Formato legacy de query redireciona para o path (D6).
- **R6** — Nenhuma regressão (editor de template, lista de cenários, auto-pick,
  troca de role, delete/create de cenário, locale).

## Arquitetura da mudança

1. `lib/email-scenarios.ts` — `getSectionOfScenario(id)` (qual `EmailSectionId`
   contém o cenário).
2. `hooks/use-settings-navigation.ts`:
   - Ler `section`/`scenario`/`role` via `useParams` (não mais `searchParams`).
   - `pathTab`/normalização passam a casar a tab por **prefixo** do path, para
     não derrubar os sub-paths de email-templates.
   - Setters (`setActiveSection`/`setEmailRole`/`setSelectedScenarioId`)
     `navigate` para o path; `setSelectedScenarioId` usa `replace` no auto-pick.
   - Effect de redirect do formato legacy de query (D6).
3. `App.tsx` — rotas `settings/email-templates/:section`,
   `/:section/:scenario`, `/:section/:scenario/:role` (mesmo `SettingsView`).

## Verificação

- `tsc --noEmit` limpo.
- Testes `features/settings` verdes.
- Manual (mjv-admin): clicar num cenário leva a
  `/settings/email-templates/<section>/<scenario>/<role>`; trocar role troca o
  4º segmento; trocar Template↔Sistema entra/sai do nível de seção; colar a URL
  antiga `?section=&scenario=&role=` redireciona pro path; voltar p/ outra tab
  sai do path.
