# Admin MJV — flow & regras de negócio

> Doc viva que descreve o flow do **mjv-admin** (super-admin que gerencia clientes/tenants) na aplicação `new-ux-ui`. Serve dois públicos:
> - **Dev** — encontra rotas, componentes, hooks, tipos e referências `arquivo:linha`.
> - **Negócio/PM** — encontra regras, validações, estados e mensagens pra escrever histórias.
>
> Branch de referência: `master`. Última atualização: 2026-05-11.
>
> **Naming canônico (2026-05-11):** 4 roles kebab-case com prefixo de escopo — `customer-admin`, `customer-member`, `mjv-admin`, `mjv-member`. Ver `D:\Git\.tasks\roles-padronizacao-aira.md` (modelo) e `D:\Git\.tasks\roles-fe-rendering-and-access-design.md` (design FE).
>
> **Para handoff de backend** (contratos REST por painel, mocks → API), ver [`../backend/admin-mjv-handoff.md`](../backend/admin-mjv-handoff.md).
>
> **Mudanças vs versão anterior:**
> - URLs canônicas em EN: `?tab=profile|members|usage`, `?tenantId=`, `/personas/selection` (legacy redirects mantidos por 2 sprints — ver [`../../memory` `feedback_urls_en_only`]).
> - Role `user-mjv` saiu do MVP — ver [`./user-mjv-role.md`](./user-mjv-role.md). ⚠️ Em revisão: a [análise da US-002](../us/backlog/us-002-login-sso.md) indicou intenção do PO de cobrir SSO também para MJV-admin/MJV-user, o que reativa esse role.
> - "Envios de e-mail" agora cobre todo o catálogo transacional (auth, security, billing, permissions, etc.), não só convites — ver [`../planning/email-templates-automaticos.md`](../planning/email-templates-automaticos.md) v1.2 e §3 deste doc.
> - `MjvActingBadge` foi substituído pelo `TenantSwitcher` (dropdown no header com lista de clientes + "Sair do Admin MJV"). Ver §1 e §10.
> - [US-003 Recuperar senha](../us/us-003-recuperar-senha.md) implementada — Admin MJV edita as copies de `auth.password.reset` e `auth.password.changed` em "Envios de e-mail".
> - Refactor `@aira/ui` (commit `8c522ae`) — primitives `Button`, `Input`, `Dialog`, etc. agora são importadas de `@aira/ui/components/*` e os duplicados em `src/components/ui/*` foram removidos.

---

## Sumário

- [0. Visão geral & personas](#0-visão-geral--personas)
- [1. Navegação MJV (sidebar + topbar)](#1-navegação-mjv-sidebar--topbar)
- [2. Criação de cliente](#2-criação-de-cliente)
- [3. Envios de e-mail — template de convite + transacionais](#3-envios-de-e-mail--template-de-convite--transacionais)
- [4. Gestão de status do tenant](#4-gestão-de-status-do-tenant)
- [5. Gestão de membros & welcome email](#5-gestão-de-membros--welcome-email)
- [6. Drill-in do cliente: KPIs, urgência e operações](#6-drill-in-do-cliente-kpis-urgência-e-operações)
- [7. Base de conhecimento — permissões em Spaces MJV/AiraInsight](#7-base-de-conhecimento--permissões-em-spaces-mjvairainsight)
- [8. Tipos & contratos de dados](#8-tipos--contratos-de-dados)
- [9. Mocks de referência](#9-mocks-de-referência)
- [10. Convenções de UI usadas](#10-convenções-de-ui-usadas)
- [11. Pontos em aberto & decisões pendentes](#11-pontos-em-aberto--decisões-pendentes)

---

## 0. Visão geral & personas

O Admin MJV é o operador interno da MJV que **gerencia clientes** (tenants) na plataforma Aira. Ele cria clientes, ajusta planos, pausa/reativa contas, inspeciona consumo/cobrança e edita o template de convite enviado a novos usuários.

### Personas e escopos (RBAC)

| Persona       | `scope`    | `app_role`        | Acesso típico                                                                  |
|---------------|------------|-------------------|--------------------------------------------------------------------------------|
| Admin MJV     | `mjv`      | `mjv-admin`       | Lista de clientes, drill-in, monitoramento global, template de convite         |
| Membro MJV    | `mjv`      | `mjv-member`      | Workspaces de tenants atribuídos (subset definido pelo mjv-admin); `mjv_scope_tenants` controla. Sem cross-tenant total. |
| Admin tenant  | `customer` | `customer-admin`  | Workspaces do cliente, usuários do tenant, perfil, uso do tenant               |
| Member tenant | `customer` | `customer-member` | Acesso a personas/quali dentro do tenant; **sem acesso ao Settings**           |

**Helpers:**
- `useIsMJV()` — `src/providers/AuthProvider.tsx:91`
- `useTenant()` — `src/providers/TenantProvider.tsx:60`
- `useAuth()` — login mock por email; `admin@mjv.com.br` ativa scope MJV (`AuthProvider.tsx:28-54`)

### Modos de operação do Admin MJV

1. **Modo MJV (sem cliente ativo)** — vê dashboard global, monitoramento, template de convite.
2. **Modo "atuando como cliente"** — escolhe um tenant via sidebar; topbar mostra o `TenantSwitcher` (dropdown com lista de clientes + "Sair do Admin MJV"). Estado persistido em `sessionStorage` (chave `currentTenantId`).

A redireção inicial é controlada por `MjvHomeRedirect` em `src/App.tsx:100-108`:
- MJV sem tenant ativo → `/settings?tab=dashboard`
- MJV com tenant ativo → `HomeView` no contexto desse tenant
- Tenant admin → `HomeView` normal

---

## 1. Navegação MJV (sidebar + topbar)

### Objetivo
Permitir que o Admin MJV transite entre **modo MJV** e **modo atuando como cliente** sem perder contexto.

### Componentes
- `AppLayout` — `src/layouts/AppLayout.tsx:100-154`
- `AppSidebarMVP` — `src/components/shared/AppSidebarMVP.tsx`
- `ClientesCard` — `src/features/tenants/components/ClientesCard.tsx:32-122`
- `TenantSwitcher` — `src/components/shared/TenantSwitcher.tsx` (dropdown no header — substitui o antigo `MjvActingBadge`)

### Comportamentos
- **Sidebar ramificada por scope:**
  - `scope=mjv` → card "Clientes" com avatares, busca e botão **+** (abre `CreateTenantModal`).
  - `scope=tenant` → card "Espaços" (workspaces do tenant atual).
- **Mudar de cliente:** clique em um item do card "Clientes" seta `currentTenantId` no `TenantProvider` e persiste em `sessionStorage`. O `TenantSwitcher` no header também permite trocar pra outro cliente sem voltar à sidebar (lista os tenants disponíveis no dropdown).
- **Sair do modo cliente:** item "Sair do Admin MJV" no dropdown do `TenantSwitcher` (`TenantSwitcher.tsx:40-43`) — `setCurrentTenant(null)` + `navigate('/settings?tab=dashboard')`.
- **Visibilidade do switcher:** renderizado em `AppLayout.tsx:151-154` apenas quando `isMJV && currentTenantId !== null && !isSettings && !isWorkspaceDetail` (em `/settings` o sidebar de Gerenciamento já dá o contexto; em `/workspaces/:id` o `WorkspaceHeader` renderiza o próprio).
- **Auto-collapse mobile:** ao entrar em `/settings?tab=invite-template` a sidebar colapsa (espaço pro editor + preview).

### Regras
- Tenant admin **não** vê o card "Clientes" — só "Espaços".
- A persistência de tenant ativo é por **sessão de browser** (não por dispositivo).

---

## 2. Criação de cliente

### Objetivo
Cadastrar um novo cliente (tenant) e enviar convite ao primeiro admin desse cliente.

### Rota / Entry point
- Botão **+** no card "Clientes" da sidebar → abre `CreateTenantModal`.

### Componentes
- `CreateTenantModal` — `src/features/tenants/components/CreateTenantModal.tsx`
- `WelcomeEmailToggle` — `src/features/tenants/components/WelcomeEmailToggle.tsx`
- Máscaras — `src/features/tenants/lib/masks.ts` (CNPJ, telefone, CEP, lista de UFs)

### Estrutura do form

**Top-level (obrigatório):**

| Campo            | Tipo    | Validação                                   |
|------------------|---------|---------------------------------------------|
| Nome             | text    | obrigatório, não-vazio (após `trim`)        |
| Assentos         | number  | obrigatório, ≥ **10** (`SEATS_MIN`)         |
| URL (slug)       | text    | obrigatório; auto-derivado do nome até edição manual |
| Nome do admin    | text    | obrigatório                                 |
| Email do admin   | email   | obrigatório, regex `/.+@.+\..+/`            |

**Toggle (default ON):** `Enviar email de boas-vindas com instruções de acesso` — usa `WelcomeEmailToggle` em modo `silent` (sem toast antes do submit). O texto, ícone e descrição vêm dos defaults do componente — render idêntico ao toggle do drill-in do cliente.

**Accordions opcionais (colapsados por default):**

| Accordion  | Campos                                                   |
|------------|----------------------------------------------------------|
| Identidade | Razão social, Nome fantasia, CNPJ                         |
| Contato    | Email institucional, Telefone, Website                   |
| Endereço   | CEP, Logradouro, Número, Complemento, Bairro, Cidade, UF |

### Regras de validação

- **Slug:** auto-derivado via `slugify()` (`CreateTenantModal.tsx:42-49`) — normaliza diacríticos, troca espaços por hífen, descarta caracteres não alfanuméricos. Para de auto-derivar quando o usuário edita o slug manualmente.
- **CNPJ:** opcional. Se preenchido, deve ter exatamente 14 dígitos (após remover não-dígitos). Erro inline: "CNPJ deve ter 14 dígitos".
- **Assentos:** mínimo 10. Helper text com tooltip: "Mínimo 10. Cada assento adicional gera custo extra".
- **Submit habilitado** apenas quando todos os obrigatórios estão preenchidos e CNPJ é válido (`canSubmit` em `CreateTenantModal.tsx:107-114`).
- **Reset:** todos os campos resetam quando o modal fecha (`useEffect` em `CreateTenantModal.tsx:80-101`).

### Submit & feedback

`useTenants().create(input)` — `src/features/tenants/hooks/use-tenants.ts:39-80`.

Toast condicional após sucesso:
- `send_welcome_email = true` → "Cliente criado · Convite enviado para {email}"
- `send_welcome_email = false` → "Cliente criado · Convite não foi enviado (toggle desligado)"

### Histórias sugeridas para PM

- Como Admin MJV, quero criar um cliente preenchendo só os obrigatórios para agilizar o onboarding.
- Como Admin MJV, quero ver erro inline antes do submit para corrigir CNPJ/email sem submeter.
- Como Admin MJV, quero desligar o envio de convite na criação para preparar o cliente sem notificá-lo agora.
- Como Admin MJV, quero que o slug se ajuste automaticamente ao nome até eu mexer manualmente.

---

## 3. Envios de e-mail — template de convite + transacionais

### Objetivo
MJV edita **toda a comunicação por e-mail** que sai da plataforma: o template de convite (admin/user) e o catálogo de cenários transacionais (auth, segurança, cobrança, permissões, etc.). PT-BR / EN / ES editáveis por cenário.

### Rota
- `/settings?tab=invite-template` (visível só para `scope=mjv`)
- Tab é rotulada **"Envios de e-mail"** ([`use-settings-navigation.ts:46`](../../src/features/settings/hooks/use-settings-navigation.ts)). O `id` permanece `invite-template` por compat com URLs existentes.
- Subnav interna divide o conteúdo em: **Template** (convites) + **Sistema** (notifications | security | billing) — gerenciada pelo [`EmailSendsSubnav`](../../src/features/settings/components/EmailSendsSubnav.tsx).

### 3.1 Template de convite (admin/user)

#### Componentes

- `InviteTemplateEditor` — [`src/features/settings/components/invite-template/InviteTemplateEditor.tsx`](../../src/features/settings/components/invite-template/InviteTemplateEditor.tsx) (renomeado do antigo `InviteTemplateTab`)
- `TemplateEditor` — [`.../invite-template/TemplateEditor.tsx`](../../src/features/settings/components/invite-template/TemplateEditor.tsx)
- `TemplatePreview` — [`.../invite-template/TemplatePreview.tsx`](../../src/features/settings/components/invite-template/TemplatePreview.tsx)
- `HighlightedField` — [`.../invite-template/HighlightedField.tsx`](../../src/features/settings/components/invite-template/HighlightedField.tsx)
- Hook — [`src/features/admin/hooks/use-invite-template.ts`](../../src/features/admin/hooks/use-invite-template.ts)
- Defaults & sample — [`src/features/admin/lib/template-defaults.ts`](../../src/features/admin/lib/template-defaults.ts)

#### Modelo de dados

```ts
interface InviteTemplate {
  greeting_admin: string;
  greeting_user: string;
  title_admin: string;
  title_user: string;
  body_admin: string;
  body_user: string;
  cta_label_admin: string;
  cta_label_user: string;
}

type InviteProfile = 'admin' | 'user';
```

> ⚠️ **Reativação do role `mjv`:** removida do MVP em 2026-05-07 ([`docs/backlog/user-mjv-role.md`](./user-mjv-role.md)) sob a justificativa "MVP não tem SSO real". A [análise da US-002](../us/backlog/us-002-login-sso.md) sinaliza intenção do PO de cobrir SSO MJV-admin/MJV-user no MVP — quando confirmado, restaurar a 3ª variante seguindo os 7 passos da §"Pré-requisito de reativação" do backlog.

#### Variáveis disponíveis (chips clicáveis)

| Token                    | Sample                                |
|--------------------------|---------------------------------------|
| `{{nome_admin}}`         | "Bruno Lima"                          |
| `{{nome_destinatario}}`  | "Carolina Sonda"                      |
| `{{nome_cliente}}`       | "Itaú"                                |

Tokens fixos (renderizados em slot dedicado, não editáveis no corpo):
- `{{link_acesso}}` — URL gerada pelo backend
- `{{senha_temp}}` — senha temporária (expira em 7 dias)

#### Layout

- **Desktop (lg+):** 2 colunas — editor à esquerda, preview à direita.
- **Mobile:** stacked — preview abaixo do editor.

#### Comportamentos

- **Tabs Admin/User** alternam **todos os campos** simultaneamente.
- **Chips de variáveis:** clique copia o token (`{{nome_admin}}`) para o clipboard e dispara toast de confirmação.
- **Auto-save:** cada edição persiste imediatamente em `localStorage`.
- **Restaurar padrão:** botão na toolbar reseta para `DEFAULT_TEMPLATE` e limpa o `localStorage`.
- **Preview** renderiza com `SAMPLE_DATA`, mostra hero com gradient + logo Aira sobreposto, "ticket" tracejado com senha copiável e CTA com seta animada no hover.

#### Persistência

- `localStorage` key: `aira:invite-template:v5`
- Fallback no mount: se vazio, carrega `DEFAULT_TEMPLATE`.

### 3.2 Catálogo de cenários transacionais (Sistema)

Cada cenário representa **um e-mail que a plataforma dispara automaticamente** (ex.: "esqueci minha senha", "convite revogado", "fatura em atraso"). O Admin MJV edita subject + greeting + title + body + cta_label por idioma.

#### Componentes

- `EmailSectionList` — [`.../email-sends/EmailSectionList.tsx`](../../src/features/settings/components/email-sends/EmailSectionList.tsx) — lista cenários da seção ativa, suporta toggle pause + delete (soft).
- `EmailScenarioEditor` — [`.../email-sends/EmailScenarioEditor.tsx`](../../src/features/settings/components/email-sends/EmailScenarioEditor.tsx) — editor de copy com tabs PT-BR / EN / ES.
- `EmailVariablesPanel` — [`.../email-sends/EmailVariablesPanel.tsx`](../../src/features/settings/components/email-sends/EmailVariablesPanel.tsx) — painel de variáveis disponíveis (system/global/template/scenario-specific).
- `CreateScenarioDialog` — [`.../email-sends/CreateScenarioDialog.tsx`](../../src/features/settings/components/email-sends/CreateScenarioDialog.tsx) — cria cenário custom dentro de uma seção.
- `DeleteScenarioDialog` — [`.../email-sends/DeleteScenarioDialog.tsx`](../../src/features/settings/components/email-sends/DeleteScenarioDialog.tsx) — confirma soft-delete (some da UI; volta se backend reidratar).
- `EmailSendsSubnav` — [`.../EmailSendsSubnav.tsx`](../../src/features/settings/components/EmailSendsSubnav.tsx) — abas de seção + role + locale.
- Hooks — [`use-email-templates.ts`](../../src/features/settings/hooks/use-email-templates.ts) (storage de copy), [`use-email-scenarios.ts`](../../src/features/settings/hooks/use-email-scenarios.ts) (catálogo + overlay paused/deleted/custom).
- Catálogo & defaults — [`email-scenarios.ts`](../../src/features/settings/lib/email-scenarios.ts), [`email-template-defaults.ts`](../../src/features/settings/lib/email-template-defaults.ts).

#### Modelo de dados

```ts
interface EmailTemplate {
  subject: string;
  greeting: string;
  title: string;
  body: string;
  cta_label: string;
}

interface EmailScenarioRef {
  id: string;          // 'auth.password.reset', 'billing.invoice.overdue.d7' etc.
  label: string;       // "Esqueci minha senha"
  trigger: string;     // "Usuário solicitou redefinição de senha."
  applicableProfiles: readonly EmailProfile[];
}

type EmailLocale = 'pt-BR' | 'en' | 'es';
type EmailProfile = 'admin' | 'user';
type EmailSectionId = 'template' | 'notifications' | 'security' | 'billing';
```

#### Seções e cenários (catálogo)

Definidos em [`email-scenarios.ts:70-108`](../../src/features/settings/lib/email-scenarios.ts) (`EMAIL_SCENARIOS_BY_SECTION`):

| Seção           | Cenários (id)                                                                                                                |
|-----------------|------------------------------------------------------------------------------------------------------------------------------|
| `template`      | `onboarding.invite.admin`, `onboarding.invite.user`                                                                           |
| `notifications` | `onboarding.reminder.password`, `onboarding.invite.revoked`, `onboarding.invite.accepted`, `permissions.admin.promoted`        |
| `security`      | `auth.password.reset`, `auth.password.changed`, `auth.password.temp-expiring`, `auth.email.verify`, `auth.session.suspicious-login`, `auth.account.locked`, `auth.2fa.enabled`, `auth.2fa.disabled` |
| `billing`       | 14 cenários de cobrança (overdue.d1/d7/d14, suspended, payment.confirmed/failed, card.expiring, trial.d-7/d-3/d-1/expired, plan.upgraded/downgraded, subscription.renewal-scheduled, account.reactivated) |

> 🔗 **Conexão com US-003 (recuperar senha):** `auth.password.reset` (template `tpl_2_1`) e `auth.password.changed` (template `tpl_2_2`) são editados aqui — ver [`docs/us/us-003-recuperar-senha.md`](../us/us-003-recuperar-senha.md). Após implementação da US-003, a copy default em `auth.password.reset` foi alinhada para "30 minutos" em PT/EN/ES (era 60 min). O CTA "Redefinir senha" do template aterrissa em `/forgot-password?token=...` (state machine cobrindo `reset | reset_expired | reset_used | reset_invalid | reset_done`).

#### Comportamentos

- **Toggle "pausar cenário":** `togglePause(scenarioId)` em `useEmailScenarios` — cenário continua editável, mas backend não dispara. Persistido em `localStorage` (`aira:email-scenarios-overlay:v2`).
- **Soft delete:** `remove(scenarioId)` — some da UI mas backend pode reidratar. Custom scenarios são removidos definitivamente.
- **Criar custom scenario:** `create(section, ref)` — adiciona cenário à seção (não em `template`). Útil para casos client-specific.
- **Tabs PT/EN/ES** preservam edits independentes por idioma. Locale ativo persistido em `localStorage` (`aira:email-locale`).
- **Restaurar default:** botão por cenário restaura a copy do `EMAIL_TEMPLATE_DEFAULTS`.

### 3.3 Histórias sugeridas para PM

- Como Admin MJV, quero editar separadamente o convite de admin e o de member.
- Como Admin MJV, quero ver em tempo real como o email vai chegar antes de salvar.
- Como Admin MJV, quero restaurar o template padrão se eu errar a edição.
- Como Admin MJV, quero clicar em uma variável e colar no campo onde o cursor estiver.
- Como Admin MJV, quero pausar um cenário transacional sem perder a copy editada (ex.: pausar `billing.invoice.overdue.d1` durante uma negociação).
- Como Admin MJV, quero editar a copy de "Esqueci minha senha" em PT-BR, EN e ES sem precisar trocar de tela.
- Como Admin MJV, quero criar um cenário custom (ex.: aviso de migração) dentro de "Notificações" sem precisar pedir deploy.

---

## 4. Gestão de status do tenant

### Objetivo
Pausar ou reativar o acesso de um cliente, com motivos distintos (admin vs. inadimplência).

### Componente
- `TenantStatusActions` — `src/features/tenants/components/TenantStatusActions.tsx:31-69`
- Renderizado dentro do drill-in do cliente em `SettingsView.tsx:337-340`.

### Estados suportados

| `status`   | `paused_reason`     | Mensagem na UI                                                                |
|------------|---------------------|-------------------------------------------------------------------------------|
| `ativo`    | —                   | "Usuários do cliente têm acesso normal"                                       |
| `trial`    | —                   | "Em período de trial. Usuários têm acesso"                                    |
| `pausado`  | `inadimplencia`     | "Pausado por inadimplência. Usuários sem acesso e há fatura em aberto"        |
| `pausado`  | `admin`             | "Pausado pelo admin. Usuários sem acesso até a reativação"                    |

### Comportamentos

- **Toggle (CardItemToggle):** ON = `ativo`, OFF = `pausado` com `paused_reason: 'admin'`.
- **Confirmação de pausa:** abre modal de confirmação (tom destrutivo) — "Usuários do cliente perderão acesso até a reativação".
- **Reativação com inadimplência aberta:** ao reativar um cliente que estava pausado por inadimplência, mostra aviso "Fatura em atraso ainda aberta".
- **Mudança de status** propaga para o backend via `useTenants().update(id, patch)`.

### Regras

- Pausar é **MJV-only**.
- Quando o tenant está `pausado`, **convidar usuários é desabilitado** (ver §5).
- O motivo `inadimplencia` só é setado pelo backend (não há UI manual pra isso).

---

## 5. Gestão de membros & welcome email

### Objetivo
Convidar, listar e remover usuários de um cliente, com toggle global de envio automático de convite.

### Componentes
- `MembersList` — `src/features/settings/components/MembersList.tsx` (renomeado do antigo `MembersTab`)
- `BulkInviteMembersModal` — `src/features/tenants/components/BulkInviteMembersModal.tsx`
- `WelcomeEmailToggle` — `src/features/tenants/components/WelcomeEmailToggle.tsx`
- `ClienteMembersDrillIn` (wrapper) — `src/features/settings/components/ClienteMembersDrillIn.tsx`

### Onde aparece

| Contexto                | Rota / entry                            | Quem vê         |
|-------------------------|-----------------------------------------|-----------------|
| Tenant admin            | `/settings?tab=members`                | admin tenant    |
| Drill-in MJV            | `/settings?tab=...&tenantId={id}`      | admin MJV       |

### Welcome email — regra unificada

`WelcomeEmailToggle` é **o mesmo componente** em três contextos, com flag `silent` controlando o feedback:

| Contexto              | `silent` | Toast                                              |
|-----------------------|----------|----------------------------------------------------|
| `CreateTenantModal`   | `true`   | nenhum (estado de form, feedback vem no submit)    |
| `BulkInviteMembersModal` | `false` | "Envio automático ativado/desativado" (xs)         |
| `MembersList` (drill-in) | `false` | idem                                               |

Defaults do componente (visíveis em todos os modos não-silent): ícone `Mail`, título "Envio automático de convite", descrição "Email de boas-vindas com instruções de acesso", `size="xs"`.

### Regras de convite

- **Tenant pausado** → botão "Convidar" desabilitado com mensagem "Reative o cliente para enviar convites".
- **Limite de assentos** — `MembersList` recebe `seatsLimit` por prop. O `BulkInviteMembersModal` mostra erro "Excede o limite de assentos. Aumente assentos em 'Editar dados' ou reduza a lista" se o número de convites em massa estourar a capacidade.
- **`welcome_email_auto`** — quando ON, novos convites disparam email automaticamente. Quando OFF, o usuário é criado mas o email não sai (Admin precisa enviar manualmente depois).

### Histórias sugeridas para PM

- Como Admin MJV, quero convidar vários usuários de um cliente de uma vez via colar lista de emails.
- Como Admin MJV, quero ver claramente quando estou prestes a estourar o limite de assentos.
- Como Admin MJV, quero ligar/desligar o envio automático para casos onde quero preparar tudo antes de notificar.

---

## 6. Drill-in do cliente: KPIs, urgência e operações

### Objetivo
Em uma única view, dar ao Admin MJV o pulso financeiro e operacional do cliente.

### Rota / entry
- `/settings?tenantId={id}` (drill-in inline na SettingsView; **não é rota nova**)
- Entry: clique em um cliente da lista de Clientes (sidebar ou dashboard).

### Componente raiz
- `ClienteMembersDrillIn` — `src/features/settings/components/ClienteMembersDrillIn.tsx:72-92`

### Composição

```
ClienteMembersDrillIn
├─ KpiStrip          ← 4 KPIs: MRR, Custo IA, Margem, Health
├─ UrgencyBanner     ← faturas em atraso, pause manual, etc.
├─ TenantStatusActions + WelcomeEmailToggle (lado a lado em sm+)
├─ MembersList       ← lista, convites, remoção
└─ OperationsPanel
   ├─ Consumo  (últimos 6 meses: tokens, custo, personas, entrevistas)
   ├─ Cobrança (faturas com status: paga / pendente / atrasada)
   └─ Auditoria (eventos: quem, o quê, quando)
```

### Componentes shared (DS)
- `KpiStrip` — `src/components/shared/KpiStrip.tsx`
- `UrgencyBanner` — `src/components/shared/UrgencyBanner.tsx`

### Comportamentos

- KPIs derivam de `tenant` + mocks (`MOCK_TENANTS_USAGE`); recalculados em memória, não persistidos.
- Banner de urgência aparece quando o tenant tem flags relevantes (faturas atrasadas, pausa manual).
- Cada accordion de `OperationsPanel` carrega lazy via mock; futuro: paginação no backend.

### Histórias sugeridas para PM

- Como Admin MJV, quero ver MRR, custo de IA e margem do cliente em um só lugar.
- Como Admin MJV, quero perceber rapidamente sinais críticos (fatura atrasada, pausa) antes de tomar uma ação.
- Como Admin MJV, quero auditar quem fez cada ação importante naquele cliente.

---

## 7. Base de conhecimento — permissões em Spaces MJV/AiraInsight

### Objetivo

Em Spaces marcados como projeto MJV ou AiraInsight, o `SourceProjectGroup` (accordion no topo do `KnowledgePanel`) é a **base RAG canônica do projeto**. O Admin MJV define essa base; tenants consomem em modo somente leitura.

### Spaces afetados

Mapeados em `src/features/workspaces/mock-workspace-sources.ts:90-94` (`LOCKED_PROJECT_TITLE`):

| Workspace ID            | Título                |
|-------------------------|-----------------------|
| `mjv-jornada-cx`        | Projeto Jornada CX    |
| `mjv-colab`             | Projeto Colab         |
| `radar-aira-insights`   | Radar Aira Insights   |

### Comportamento por role

| Role            | `SourceProjectGroup`                                                           | Lista flat de extras                  |
|-----------------|--------------------------------------------------------------------------------|---------------------------------------|
| **mjv-admin** (`scope=mjv`) | Editável: pill "Editável · tenants veem como leitura", ícone `ShieldCheck` com tooltip, itens com hover delete. Botão do rodapé "Adicionar fonte do projeto" envia uploads pra dentro do grupo. | **Não renderiza** — mjv-admin usa só o grupo do projeto. Isolamento entre clientes vem do tenant switching no header. |
| **admin-tenant** / **member** (`scope=tenant`) | Read-only: ícone `Lock`, subtitle "X anexos · somente consulta", itens sem delete. | Renderiza abaixo do grupo, editável (estado atual). Botão "Adicionar Fonte" no rodapé alimenta extras. |

### Componentes

- `SourceProjectGroup` — `src/features/workspaces/components/SourceProjectGroup.tsx`
  - Prop `editable?: boolean` (default `false`).
  - Prop `onRemoveItem?: (id: string) => void` (necessária quando `editable`).
- `KnowledgePanel` — `src/features/workspaces/components/KnowledgePanel.tsx`
  - `lockedGroup` ganha `editable`, `onAddItem`, `onRemoveItem` opcionais.
  - Quando `editable`, esconde lista flat e muda label do botão.
- `WorkspaceView` — `src/features/workspaces/components/WorkspaceView.tsx`
  - Calcula `editable: useIsMJV()`.
  - Mantém state local (`projectGroupItems`) seedado de `WORKSPACE_MOCK_SOURCES` quando mjv-admin.
- `useKnowledgeUploads` — `src/features/workspaces/hooks/use-knowledge-uploads.ts`
  - Nova opção `onUploadComplete`: quando fornecida, uploads despacham pro callback em vez de empilhar em `uploadedSources`.

### Copy

| Local                              | PT-BR                                                              |
|------------------------------------|--------------------------------------------------------------------|
| Pill subtitle (mjv-admin)          | `Editável · tenants veem como leitura`                              |
| Tooltip do `ShieldCheck`           | `Você está editando a base do projeto. Outros perfis veem como somente leitura.` |
| Botão rodapé (mjv-admin)           | `Adicionar fonte do projeto`                                       |
| Subtitle tenant (sem mudança)      | `X anexos · somente consulta`                                      |
| Botão rodapé tenant (sem mudança)  | `Adicionar Fonte`                                                  |
| Empty state grupo (mjv-admin)      | `Nenhuma fonte do projeto. Adicione a primeira pelo botão abaixo.` |

### Persistência

Hoje 100% mock — uploads/deletes do mjv-admin vivem em state local do `WorkspaceView` e **não persistem** entre sessões. `WORKSPACE_MOCK_SOURCES` é re-semeado a cada troca de space.

### Histórias sugeridas para PM

- Como Admin MJV, quero adicionar documentos à base RAG de um projeto MJV pra que o assistente tenha contexto canônico do cliente.
- Como Admin MJV, quero remover um documento defasado da base do projeto sem precisar de outro perfil.
- Como Admin tenant, quero consultar os documentos do projeto que a MJV definiu sem poder alterá-los, evitando conflito com a base canônica.
- Como Admin MJV, quero ver claramente que o que eu adiciono ali aparece como leitura pros tenants, pra evitar adicionar conteúdo sensível por engano.

---

## 8. Tipos & contratos de dados

### `Tenant` — `src/features/tenants/types.ts:17-41`

```ts
interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: 'ativo' | 'trial' | 'pausado';
  paused_reason?: 'inadimplencia' | 'admin';
  member_count: number;
  workspace_count: number;
  seats_limit: number;
  avatar_url?: string;
  legal_name?: string;
  trade_name?: string;
  cnpj?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: TenantAddress;
  welcome_email_auto?: boolean; // default: true
  created_at: string;            // ISO
}
```

### `TenantAddress`

```ts
interface TenantAddress {
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string; // UF (2 letras)
}
```

### `CreateTenantInput` — `types.ts:43-59`

```ts
interface CreateTenantInput {
  // obrigatórios
  name: string;
  slug: string;
  seats_limit: number;
  first_admin_name: string;
  first_admin_email: string;
  send_welcome_email: boolean;
  // opcionais (accordions)
  legal_name?: string;
  trade_name?: string;
  cnpj?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: TenantAddress;
}
```

### `User` — `AuthProvider.tsx:3-11`

```ts
interface User {
  full_name: string;
  email: string;
  scope: 'mjv' | 'tenant';
  role: 'admin' | 'member';
  tenant_id?: string;
  avatar_url?: string;
  avatarInitials?: string;
}
```

### Hooks principais

| Hook                  | Retorno                                                                                  | Arquivo                                              |
|-----------------------|------------------------------------------------------------------------------------------|------------------------------------------------------|
| `useAuth()`           | `{ user, login, logout }`                                                                | `src/providers/AuthProvider.tsx`                     |
| `useIsMJV()`          | `boolean`                                                                                | `src/providers/AuthProvider.tsx:91`                  |
| `useTenant()`         | `{ currentTenantId, setCurrentTenant, isCrossTenant }`                                   | `src/providers/TenantProvider.tsx:60`                |
| `useTenants()`        | `{ tenants, loading, error, refresh, create, update }`                                   | `src/features/tenants/hooks/use-tenants.ts`          |
| `useInviteTemplate()` | `{ template, save, reset }`                                                              | `src/features/admin/hooks/use-invite-template.ts`    |

---

## 9. Mocks de referência

Hoje o flow opera 100% em mocks; o backend ainda não está plugado.

### `MOCK_TENANTS` — `src/mocks/tenants-mock-data.ts`

| Nome         | Status              | Members | Workspaces | Seats |
|--------------|---------------------|---------|------------|-------|
| Itaú         | `ativo`             | 2       | 4          | 10    |
| Bradesco     | `ativo`             | 8       | 2          | 15    |
| Vibra        | `trial`             | 5       | 3          | 10    |
| Mundo Livre  | `pausado` + `inadimplencia` | 2 | 1       | 10    |

### `SAMPLE_DATA` (template de convite) — `template-defaults.ts:22-28`

```
nome_admin:        "Bruno Lima"
nome_destinatario: "Carolina Sonda"
nome_cliente:      "Itaú"
link_acesso:       "https://aira.mjv.com.br/setup/abc123"
senha_temp:        "Aira-9fn7kv-2026"
```

### `MOCK_INVOICES`, `MOCK_TENANTS_USAGE`

Em `src/mocks/tenant-detail-mock-data.ts` e `src/mocks/tenants-usage-mock-data.ts`. Alimentam KPIs e `OperationsPanel`.

---

## 10. Convenções de UI usadas

Nesta feature usamos os mesmos padrões do resto do AIRA — listados aqui pra calibrar histórias e criar componentes consistentes.

| Pattern / componente            | Onde aparece neste flow                                          |
|---------------------------------|------------------------------------------------------------------|
| `ResponsiveDialog`              | `CreateTenantModal`, `BulkInviteMembersModal`                    |
| `CardItemToggle`                | `WelcomeEmailToggle`, `TenantStatusActions`                      |
| `Tabs`                          | `SettingsView`, `TemplateEditor` (Admin/User)                    |
| `Accordion`                     | Accordions opcionais do `CreateTenantModal`, `OperationsPanel`   |
| `KpiStrip`, `UrgencyBanner`     | `ClienteMembersDrillIn`                                          |
| `TenantSwitcher`                | Topbar quando MJV está atuando como cliente (substitui o antigo `MjvActingBadge`) |
| Drawer mobile + dialog desktop  | `ResponsiveDialog` (mesmo componente, render adapta por viewport)|
| Drill-in via queryParam         | `?tenantId={id}` em `SettingsView` — não cria rota nova         |
| Sidebar ramificada por scope    | `AppSidebarMVP` (card "Clientes" vs "Espaços")                   |

Convenções globais do produto que se aplicam aqui:
- **Sentence case** em labels/títulos (sem uppercase).
- **PT-BR** sempre.
- **Texto de apoio** abaixo do título em toggles (descrição), não em tooltip.
- **Confirmação destrutiva** (`tone=destructive`) ao pausar cliente.

---

## 11. Pontos em aberto & decisões pendentes

Itens que devs e PM devem considerar ao criar histórias novas:

- **Backend ainda não conectado** — todos os flows acima rodam em mocks. Substituir requer mapear cada `useTenants()` / `useInviteTemplate()` para endpoints reais.
- **Auditoria** — hoje é mock; falta definir granularidade dos eventos (ações cobertas, retenção).
- **Persistência do template de convite** — atualmente em `localStorage` por máquina. Em produção, deve ser por organização (no backend).
- **Filtros do MembersList** — drill-in MJV ainda não tem filtros por papel/status; pode ser cenário pra histórias futuras.
- **Limites por plano** — `seats_limit` é o único limite hoje. Faturamento granular (por persona, entrevista, etc.) precisa ser desenhado.
- **Sair do modo cliente** — hoje volta pro `/settings?tab=dashboard`. Revisar se o destino faz sentido em todos os contextos (ex.: admin estava no `/quali` do cliente).
- **Trial vs ativo** — não há UI pra promover `trial → ativo` manualmente; essa transição é assumida via backend.

---

## Apêndice — referências file:line consolidadas

**Routing & layout**
- `src/App.tsx:100-108` — `MjvHomeRedirect`
- `src/layouts/AppLayout.tsx:100-154` — `showMjvBadge` + topbar (renderiza `TenantSwitcher`)
- `src/components/shared/TenantSwitcher.tsx` — dropdown do header (lista clientes + "Sair do Admin MJV")
- `src/components/shared/AppSidebarMVP.tsx` — sidebar ramificada

**Providers**
- `src/providers/AuthProvider.tsx:3-11,28-54,91` — `User`, mock users, `useIsMJV`
- `src/providers/TenantProvider.tsx:6-10,38-46,60` — context value, sessionStorage, hook

**Tenants**
- `src/features/tenants/types.ts:17-41,43-59,61-78` — `Tenant`, `CreateTenantInput`, `TenantUpdate`
- `src/features/tenants/hooks/use-tenants.ts:39-80,82-93` — `create`, `update`
- `src/features/tenants/components/CreateTenantModal.tsx:42-49,80-101,103-114,116-149` — `slugify`, reset, validações, submit
- `src/features/tenants/components/WelcomeEmailToggle.tsx` — props com `silent`, defaults
- `src/features/tenants/components/TenantStatusActions.tsx:31-69` — pause/resume
- `src/features/tenants/components/BulkInviteMembersModal.tsx` — convite em massa
- `src/features/tenants/components/ClientesCard.tsx:32-122` — sidebar card
- `src/features/tenants/lib/masks.ts:1-31` — UFs e máscaras

**Settings & drill-in**
- `src/features/settings/SettingsView.tsx` — abas, drill-in via queryParam, render do `EmailSectionList` na tab `invite-template`
- `src/features/settings/hooks/use-settings-navigation.ts` — URL state (`?tab`, `?section`, `?role`, `?scenario`, `?tenantId`, `?locale`)
- `src/features/settings/components/ClienteMembersDrillIn.tsx:72-92` — composição do drill-in
- `src/features/settings/components/MembersList.tsx` — tabela de membros + props escopáveis (renomeado do antigo `MembersTab`)
- `src/features/settings/components/EmailSendsSubnav.tsx` — subnav (parent tabs Template/Sistema + role + locale)

**Template de convite (§3.1)**
- `src/features/admin/lib/template-defaults.ts:3-20,22-28,33-41` — `DEFAULT_TEMPLATE`, `SAMPLE_DATA`, `renderWithSample`
- `src/features/admin/hooks/use-invite-template.ts:8-18,23-35` — load/save/reset
- `src/types/invite-template.ts` — `InviteTemplate`, `InviteProfile`
- `src/features/settings/components/invite-template/InviteTemplateEditor.tsx` — auto-save, tabs por perfil

**Cenários transacionais (§3.2)**
- `src/features/settings/lib/email-scenarios.ts` — catálogo `EMAIL_SCENARIOS_BY_SECTION` (template/notifications/security/billing)
- `src/features/settings/lib/email-template-defaults.ts` — `EMAIL_TEMPLATE_DEFAULTS` (PT/EN/ES por scenarioId)
- `src/features/settings/hooks/use-email-scenarios.ts` — overlay paused/deleted/custom em `localStorage`
- `src/features/settings/hooks/use-email-templates.ts` — storage de copy editada
- `src/features/settings/types/email-template.ts` — `EmailTemplate`, `EmailLocale`, `EmailProfile`
- `src/features/settings/components/email-sends/EmailSectionList.tsx` — lista de cenários
- `src/features/settings/components/email-sends/EmailScenarioEditor.tsx` — editor PT/EN/ES
- `src/features/settings/components/email-sends/EmailVariablesPanel.tsx` — painel de variáveis
- `src/features/settings/components/email-sends/CreateScenarioDialog.tsx` — criar cenário custom
- `src/features/settings/components/email-sends/DeleteScenarioDialog.tsx` — soft delete

**Mocks**
- `src/mocks/tenants-mock-data.ts:4-46`
- `src/mocks/tenant-detail-mock-data.ts`
- `src/mocks/tenants-usage-mock-data.ts`
