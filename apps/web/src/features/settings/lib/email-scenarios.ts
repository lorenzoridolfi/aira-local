// Catálogo de cenários de e-mail automático.
// Fonte canônica: docs/planning/email-templates-automaticos.md.
// Este módulo descreve a estrutura (id, label, trigger, perfis aplicáveis)
// usada pelas abas, listas e accordions de "Envios de e-mail".
// O copy de cada cenário vive em ./email-template-defaults.ts.
//
// IDs seguem a convenção `domain.entity.action[.qualifier]`. Quando role
// está embarcado no ID, usa snake_case (`customer_admin`/`customer_member`/
// `mjv_member`) — decisão C7 do design doc (mantém partes do ID
// dot-separated sem hífen). Valores enum em código usam kebab.
// mjv-admin não aparece em e-mails: é singleton, provisionado internamente.
// Section IDs em inglês; labels de UI em PT-BR.

import type { LucideIcon } from 'lucide-react';
import { Bell, CreditCard, Mail, Shield } from 'lucide-react';
import type { EmailProfile } from '../types/email-template';

export type EmailSectionId =
  | 'template'
  | 'notifications'
  | 'security'
  | 'billing';

export interface EmailSectionDef {
  id: EmailSectionId;
  label: string;
  description: string;
  icon: LucideIcon;
}

export const EMAIL_SECTIONS: readonly EmailSectionDef[] = [
  {
    id: 'template',
    label: 'Template de convite',
    description: 'Convites iniciais enviados a admin e membro do cliente, e ao time MJV.',
    icon: Mail,
  },
  {
    id: 'notifications',
    label: 'Notificações',
    description: 'Lembretes e atualizações sobre o ciclo de vida do convite.',
    icon: Bell,
  },
  {
    id: 'security',
    label: 'Segurança',
    description: 'Senha, verificação de e-mail, login suspeito e 2FA.',
    icon: Shield,
  },
  {
    id: 'billing',
    label: 'Cobrança',
    description: 'Faturas, atrasos, trial, renovação e mudanças de plano.',
    icon: CreditCard,
  },
] as const;

export interface EmailScenarioRef {
  id: string;
  label: string;
  trigger: string;
  /** Perfis para os quais este cenário tem template editável. */
  applicableProfiles: readonly EmailProfile[];
}

const ALL_CLIENT_PROFILES: readonly EmailProfile[] = ['customer-admin', 'customer-member'];
const CUSTOMER_ADMIN_ONLY: readonly EmailProfile[] = ['customer-admin'];
const CUSTOMER_MEMBER_ONLY: readonly EmailProfile[] = ['customer-member'];
const MJV_MEMBER_ONLY: readonly EmailProfile[] = ['mjv-member'];

export const EMAIL_SCENARIOS_BY_SECTION: Record<EmailSectionId, readonly EmailScenarioRef[]> = {
  template: [
    { id: 'onboarding.invite.customer_admin', label: 'Convite admin (cliente)', trigger: 'Tenant criado, admin é nomeado.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'onboarding.invite.customer_member', label: 'Convite membro (cliente)', trigger: 'Admin do tenant adiciona um membro.', applicableProfiles: CUSTOMER_MEMBER_ONLY },
    { id: 'onboarding.invite.accept', label: 'Convite por link de aceite (cliente)', trigger: 'Admin do cliente convida alguém por e-mail; o link vale 7 dias.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'onboarding.invite.mjv_member', label: 'Convite membro MJV', trigger: 'Admin MJV atribui um membro MJV a um ou mais tenants.', applicableProfiles: MJV_MEMBER_ONLY },
  ],
  notifications: [
    { id: 'onboarding.reminder.password', label: 'Lembrete de convite — senha temporária', trigger: 'Convite criado há 3 dias, sem primeiro login. Acesso por senha.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'onboarding.invite.revoked', label: 'Convite revogado — cliente', trigger: 'Admin do cliente cancela o convite antes do primeiro login.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'onboarding.invite.accepted', label: 'Convidado completou onboarding', trigger: 'Convidado fez primeiro login — notifica quem o convidou.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'permissions.customer_admin.promoted', label: 'Promoção a admin do cliente', trigger: 'Admin existente promove um membro a admin.', applicableProfiles: CUSTOMER_MEMBER_ONLY },
    { id: 'permissions.workspace_added.customer_member', label: 'Adicionado a um workspace', trigger: 'Admin adiciona o membro a um workspace existente.', applicableProfiles: CUSTOMER_MEMBER_ONLY },
    { id: 'permissions.feature_revoked.customer_member', label: 'Acesso a feature revogado', trigger: 'Admin revoga acesso a uma feature (Quali, Personas, etc.) do membro.', applicableProfiles: CUSTOMER_MEMBER_ONLY },
    { id: 'permissions.account.reactivated', label: 'Conta de usuário reativada (cliente)', trigger: 'Admin reativa um usuário previamente desativado no tenant. Desativar não dispara e-mail.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'permissions.tenant_assigned.mjv_member', label: 'Atribuição de cliente — membro MJV', trigger: 'Admin MJV atribui um novo cliente ao escopo do membro MJV.', applicableProfiles: MJV_MEMBER_ONLY },
    { id: 'permissions.account.reactivated.mjv_member', label: 'Conta de usuário reativada (MJV)', trigger: 'Admin MJV reativa um membro MJV previamente desativado. Desativar não dispara e-mail.', applicableProfiles: MJV_MEMBER_ONLY },
  ],
  security: [
    { id: 'auth.password.reset', label: 'Esqueci minha senha', trigger: 'Usuário solicitou redefinição de senha.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'auth.password.changed', label: 'Senha alterada', trigger: 'Mudança de senha concluída.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'auth.password.temp-expiring', label: 'Senha temporária expirando', trigger: 'Convite criado há 6 dias sem primeiro login (senha expira em 7).', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'auth.email.verify', label: 'Verificação de e-mail', trigger: 'Usuário alterou o e-mail da conta.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'auth.session.suspicious-login', label: 'Login de novo dispositivo', trigger: 'Novo device + IP de país diferente da última sessão.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'auth.account.locked', label: 'Conta bloqueada', trigger: '5 tentativas falhas consecutivas em 10 minutos.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'auth.2fa.enabled', label: '2FA ativado', trigger: 'Verificação em duas etapas foi ativada.', applicableProfiles: ALL_CLIENT_PROFILES },
    { id: 'auth.2fa.disabled', label: '2FA desativado', trigger: 'Verificação em duas etapas foi desativada.', applicableProfiles: ALL_CLIENT_PROFILES },
  ],
  billing: [
    { id: 'billing.invoice.overdue.d1', label: 'Conta em atraso — 1ª notificação', trigger: 'Fatura vencida há 1 dia.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.invoice.overdue.d7', label: 'Conta em atraso — 2ª notificação', trigger: 'Fatura vencida há 7 dias.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.invoice.overdue.d14', label: 'Conta em atraso — última notificação', trigger: 'Fatura vencida há 14 dias; suspensão em 24-72h.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.account.suspended', label: 'Conta suspensa', trigger: 'Acesso suspenso após 14 dias de inadimplência.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.payment.confirmed', label: 'Pagamento confirmado', trigger: 'Pagamento liquidado com sucesso.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.payment.failed', label: 'Pagamento falhou', trigger: 'Tentativa de cobrança recusada pelo emissor.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.card.expiring', label: 'Cartão expirando', trigger: 'Cartão principal expira em ~30 dias.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.trial.d-7', label: 'Trial — D-7', trigger: 'Trial termina em 7 dias.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.trial.d-3', label: 'Trial — D-3', trigger: 'Trial termina em 3 dias.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.trial.d-1', label: 'Trial — D-1', trigger: 'Último dia do trial.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.trial.expired', label: 'Trial expirou', trigger: 'Trial encerrado, acesso entra em modo limitado.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.plan.upgraded', label: 'Plano: upgrade', trigger: 'Upgrade de plano efetivado.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.plan.downgraded', label: 'Plano: downgrade', trigger: 'Downgrade de plano efetivado.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.subscription.renewal-scheduled', label: 'Renovação agendada', trigger: '7 dias antes da renovação automática.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
    { id: 'billing.account.reactivated', label: 'Conta reativada', trigger: 'Pagamento confirmado em conta previamente suspensa.', applicableProfiles: CUSTOMER_ADMIN_ONLY },
  ],
} as const;

export function isEmailSectionId(value: string | null): value is EmailSectionId {
  if (value === null) return false;
  return EMAIL_SECTIONS.some((s) => s.id === value);
}

export function getScenario(scenarioId: string): EmailScenarioRef | undefined {
  for (const list of Object.values(EMAIL_SCENARIOS_BY_SECTION)) {
    const found = list.find((s) => s.id === scenarioId);
    if (found) return found;
  }
  return undefined;
}

/**
 * Qual `EmailSectionId` contém o cenário. Usado pela navegação por path
 * (`/settings/email-templates/<section>/<scenario>`) para derivar a seção a
 * partir do cenário selecionado — o clique pode abrir um cenário de uma
 * categoria diferente da que estava no path. Cobre só o catálogo estático;
 * cenários custom (overlay do `useEmailScenarios`) reusam o id do estático.
 */
export function getSectionOfScenario(scenarioId: string): EmailSectionId | undefined {
  for (const section of EMAIL_SECTIONS) {
    if (EMAIL_SCENARIOS_BY_SECTION[section.id].some((s) => s.id === scenarioId)) {
      return section.id;
    }
  }
  return undefined;
}
