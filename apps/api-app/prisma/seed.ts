import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// SSL só para RDS: o Postgres local (docker/postgres) sobe com `ssl = off` e o `pg`
// aborta com "The server does not support SSL connections" se pedirmos TLS.
// Mesma heurística de host usada em scripts/dev/seed-test-user.mjs.
const databaseUrl = process.env.DATABASE_URL;
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: /amazonaws\.com|rds\./.test(databaseUrl ?? '') ? { rejectUnauthorized: false } : undefined,
});
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

// Tipos locais para o seed (evitar import de src/)
type EmailSection = 'notifications' | 'security' | 'billing' | 'template';
type EmailProfile = 'customer-admin' | 'customer-member' | 'mjv-admin' | 'mjv-member';

interface ScenarioCatalogEntry {
  id: string;
  label: string;
  section: EmailSection;
  applicableProfiles: EmailProfile[];
  paused: boolean;
  isCustom: boolean;
  deletedAt: null;
}

interface MessageDefault {
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
}

const SCENARIO_CATALOG: ScenarioCatalogEntry[] = [
  // --- Onboarding e convites ---
  {
    id: 'onboarding.invite.customer_admin',
    label: 'Convite admin (cliente)',
    section: 'template',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.invite.customer_member',
    label: 'Convite user (cliente)',
    section: 'template',
    applicableProfiles: ['customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.invite.accept',
    label: 'Convite por link de aceite (cliente)',
    section: 'template',
    applicableProfiles: ['customer-member', 'customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.invite.mjv-member',
    label: 'Convite mjv-member (SSO)',
    section: 'template',
    applicableProfiles: ['mjv-admin', 'mjv-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.reminder.password',
    label: 'Lembrete de convite (cliente)',
    section: 'notifications',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.reminder.sso',
    label: 'Lembrete de convite (SSO)',
    section: 'notifications',
    applicableProfiles: ['mjv-admin', 'mjv-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.invite.revoked',
    label: 'Convite revogado (cliente)',
    section: 'notifications',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.invite.revoked-sso',
    label: 'Convite revogado (SSO)',
    section: 'notifications',
    applicableProfiles: ['mjv-admin', 'mjv-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'onboarding.invite.accepted',
    label: 'Onboarding completo',
    section: 'notifications',
    applicableProfiles: ['customer-admin', 'mjv-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  // --- Permissões ---
  {
    id: 'permissions.admin.promoted',
    label: 'Promoção a admin',
    section: 'notifications',
    applicableProfiles: ['customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  // --- Autenticação e segurança ---
  {
    id: 'auth.password.reset',
    label: 'Redefinir senha',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'auth.password.changed',
    label: 'Senha alterada',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'auth.password.temp-expiring',
    label: 'Senha temp expirando',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'auth.email.verify',
    label: 'Verificação de e-mail',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member', 'mjv-admin', 'mjv-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'auth.session.suspicious-login',
    label: 'Login suspeito',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member', 'mjv-admin', 'mjv-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'auth.account.locked',
    label: 'Conta bloqueada',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'auth.2fa.enabled',
    label: '2FA ativado',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'auth.2fa.disabled',
    label: '2FA desativado',
    section: 'security',
    applicableProfiles: ['customer-admin', 'customer-member'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  // --- Billing e assinatura ---
  {
    id: 'billing.invoice.overdue.d1',
    label: 'Atraso D+1',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.invoice.overdue.d7',
    label: 'Atraso D+7',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.invoice.overdue.d14',
    label: 'Atraso D+14',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.account.suspended',
    label: 'Conta suspensa',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.payment.confirmed',
    label: 'Pagamento confirmado',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.payment.failed',
    label: 'Pagamento falhou',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.card.expiring',
    label: 'Cartão expirando',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.trial.d-7',
    label: 'Trial D-7',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.trial.d-3',
    label: 'Trial D-3',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.trial.d-1',
    label: 'Trial D-1',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.trial.expired',
    label: 'Trial expirou',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.plan.upgraded',
    label: 'Plano upgrade',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.plan.downgraded',
    label: 'Plano downgrade',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.subscription.renewal-scheduled',
    label: 'Renovação D-7',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
  {
    id: 'billing.account.reactivated',
    label: 'Conta reativada',
    section: 'billing',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
  },
];

const SCENARIO_DEFAULTS: Record<string, Record<string, MessageDefault>> = {
  // ---------------------------------------------------------------------------
  // 1.1 Convite admin (cliente)
  // ---------------------------------------------------------------------------
  'onboarding.invite.customer_admin': {
    'pt-BR': {
      subject: 'Seu acesso à Flint está pronto — {{nome_cliente}}',
      bodyHtml:
        '<p>Você foi habilitado(a) como admin da {{nome_cliente}} na Flint — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. A partir de agora você pode configurar pilares, convidar o time e ativar o radar de tendências em poucos minutos.</p><p>Use a senha temporária abaixo no primeiro acesso. Você poderá alterá-la em seguida.</p>',
      ctaLabel: 'Acessar painel',
    },
    en: {
      subject: 'Your Flint access is ready — {{nome_cliente}}',
      bodyHtml:
        "<p>You're now an admin for {{nome_cliente}} on Flint — MJV's platform for synthetic personas and qualitative research. From here you can set up pillars, invite your team, and turn on the trends radar in minutes.</p><p>Use the temporary password below on first sign-in. You can change it right after.</p>",
      ctaLabel: 'Open dashboard',
    },
    es: {
      subject: 'Tu acceso a Flint está listo — {{nome_cliente}}',
      bodyHtml:
        '<p>Te activamos como admin de {{nome_cliente}} en Flint — la plataforma de personas sintéticas e investigación cualitativa de MJV. Desde ahora puedes configurar pilares, invitar al equipo y activar el radar de tendencias en minutos.</p><p>Usa la contraseña temporal de abajo en el primer acceso. Podrás cambiarla enseguida.</p>',
      ctaLabel: 'Abrir panel',
    },
  },

  // ---------------------------------------------------------------------------
  // 1.2 Convite user (cliente)
  // ---------------------------------------------------------------------------
  'onboarding.invite.customer_member': {
    'pt-BR': {
      subject: 'Você foi convidado(a) para a Flint — {{nome_cliente}}',
      bodyHtml:
        '<p>Você foi convidado(a) a acessar o espaço da {{nome_cliente}} na Flint — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. Aqui o time conduz pesquisas, gera insights e dialoga com personas em fluxo contínuo.</p><p>Use a senha temporária abaixo no primeiro acesso. Para dúvidas sobre permissões ou pilares, fale com {{nome_admin}}.</p>',
      ctaLabel: 'Entrar no espaço',
    },
    en: {
      subject: "You're invited to Flint — {{nome_cliente}}",
      bodyHtml:
        "<p>You've been invited to {{nome_cliente}}'s workspace on Flint — MJV's platform for synthetic personas and qualitative research. This is where your team runs studies, generates insights, and chats with personas continuously.</p><p>Use the temporary password below on first sign-in. For questions about permissions or pillars, talk to {{nome_admin}}.</p>",
      ctaLabel: 'Enter workspace',
    },
    es: {
      subject: 'Te invitaron a Flint — {{nome_cliente}}',
      bodyHtml:
        '<p>Te invitamos a entrar al espacio de {{nome_cliente}} en Flint — la plataforma de personas sintéticas e investigación cualitativa de MJV. Aquí el equipo realiza estudios, genera insights y dialoga con personas de forma continua.</p><p>Usa la contraseña temporal de abajo en el primer acceso. Si tienes dudas sobre permisos o pilares, habla con {{nome_admin}}.</p>',
      ctaLabel: 'Entrar al espacio',
    },
  },

  // ---------------------------------------------------------------------------
  // 1.3 Convite mjv-member (SSO)
  // ---------------------------------------------------------------------------
  'onboarding.invite.mjv-member': {
    'pt-BR': {
      subject: 'Seu acesso MJV à Flint está pronto',
      bodyHtml:
        '<p>Você foi habilitado(a) na Flint — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. Por ser do time, seu acesso usa a conta corporativa @mjv.com.br.</p><p>Entre pelo botão abaixo. O login é feito via Google (SSO), sem senha extra.</p>',
      ctaLabel: 'Entrar com Google',
    },
    en: {
      subject: 'Your MJV access to Flint is ready',
      bodyHtml:
        "<p>You've been added to Flint — MJV's platform for synthetic personas and qualitative research. Since you're on the team, you sign in with your @mjv.com.br corporate account.</p><p>Use the button below. Sign-in goes through Google (SSO) — no extra password.</p>",
      ctaLabel: 'Sign in with Google',
    },
    es: {
      subject: 'Tu acceso MJV a Flint está listo',
      bodyHtml:
        '<p>Te activamos en Flint — la plataforma de personas sintéticas e investigación cualitativa de MJV. Como eres del equipo, tu acceso usa la cuenta corporativa @mjv.com.br.</p><p>Entra desde el botón de abajo. El login es vía Google (SSO), sin contraseña adicional.</p>',
      ctaLabel: 'Entrar con Google',
    },
  },

  // ---------------------------------------------------------------------------
  // 1.4 Lembrete de convite (cliente)
  // ---------------------------------------------------------------------------
  'onboarding.reminder.password': {
    'pt-BR': {
      subject: 'Lembrete: seu convite para a Flint ainda está aberto',
      bodyHtml:
        '<p>O convite para acessar a {{nome_cliente}} na Flint continua válido. Para entrar, use a senha temporária abaixo. O convite expira em {{data_expiracao}}.</p>',
      ctaLabel: 'Entrar agora',
    },
    en: {
      subject: 'Reminder: your Flint invite is still open',
      bodyHtml:
        '<p>Your invite to {{nome_cliente}} on Flint is still active. Sign in with the temporary password below. The invite expires on {{data_expiracao}}.</p>',
      ctaLabel: 'Sign in now',
    },
    es: {
      subject: 'Recordatorio: tu invitación a Flint sigue abierta',
      bodyHtml:
        '<p>La invitación para entrar a {{nome_cliente}} en Flint sigue activa. Usa la contraseña temporal de abajo. La invitación vence el {{data_expiracao}}.</p>',
      ctaLabel: 'Entrar ahora',
    },
  },

  // ---------------------------------------------------------------------------
  // 1.4 Lembrete de convite (SSO)
  // ---------------------------------------------------------------------------
  'onboarding.reminder.sso': {
    'pt-BR': {
      subject: 'Lembrete: seu convite para a Flint ainda está aberto',
      bodyHtml:
        '<p>Seu convite para a Flint ainda está aberto. Entre com sua conta @mjv.com.br via Google. O convite expira em {{data_expiracao}}.</p>',
      ctaLabel: 'Entrar com Google',
    },
    en: {
      subject: 'Reminder: your Flint invite is still open',
      bodyHtml:
        "<p>Your Flint invite is still open. Sign in with your @mjv.com.br Google account. The invite expires on {{data_expiracao}}.</p>",
      ctaLabel: 'Sign in with Google',
    },
    es: {
      subject: 'Recordatorio: tu invitación a Flint sigue abierta',
      bodyHtml:
        '<p>Tu invitación a Flint sigue abierta. Entra con tu cuenta @mjv.com.br vía Google. La invitación vence el {{data_expiracao}}.</p>',
      ctaLabel: 'Entrar con Google',
    },
  },

  // ---------------------------------------------------------------------------
  // 1.5 Convite revogado (cliente)
  // ---------------------------------------------------------------------------
  'onboarding.invite.revoked': {
    'pt-BR': {
      subject: 'Seu convite para a Flint foi cancelado',
      bodyHtml:
        '<p>O convite para acessar a {{nome_cliente}} na Flint foi cancelado e a senha temporária não funciona mais. Se isso parece errado, fale com a pessoa que te convidou.</p>',
      ctaLabel: '',
    },
    en: {
      subject: 'Your Flint invite was canceled',
      bodyHtml:
        "<p>The invite to {{nome_cliente}} on Flint was canceled and the temporary password no longer works. If this looks wrong, reach out to whoever invited you.</p>",
      ctaLabel: '',
    },
    es: {
      subject: 'Tu invitación a Flint fue cancelada',
      bodyHtml:
        '<p>La invitación a {{nome_cliente}} en Flint fue cancelada y la contraseña temporal ya no funciona. Si esto parece un error, contacta a quien te invitó.</p>',
      ctaLabel: '',
    },
  },

  // ---------------------------------------------------------------------------
  // 1.5 Convite revogado (SSO)
  // ---------------------------------------------------------------------------
  'onboarding.invite.revoked-sso': {
    'pt-BR': {
      subject: 'Seu convite para a Flint foi cancelado',
      bodyHtml:
        '<p>Seu convite para a Flint foi cancelado pelo time MJV. Se isso parece errado, fale com seu gestor direto.</p>',
      ctaLabel: '',
    },
    en: {
      subject: 'Your Flint invite was canceled',
      bodyHtml:
        "<p>Your Flint invite was canceled by the MJV team. If this looks wrong, talk to your manager.</p>",
      ctaLabel: '',
    },
    es: {
      subject: 'Tu invitación a Flint fue cancelada',
      bodyHtml:
        '<p>Tu invitación a Flint fue cancelada por el equipo MJV. Si esto parece un error, habla con tu líder.</p>',
      ctaLabel: '',
    },
  },

  // ---------------------------------------------------------------------------
  // 1.6 Onboarding completo (notifica admin)
  // ---------------------------------------------------------------------------
  'onboarding.invite.accepted': {
    'pt-BR': {
      subject: '{{nome_destinatario}} entrou na Flint',
      bodyHtml:
        '<p>{{nome_destinatario}} aceitou seu convite e fez o primeiro acesso à {{nome_cliente}} na Flint. Você pode revisar permissões e pilares quando precisar.</p>',
      ctaLabel: 'Ver membros',
    },
    en: {
      subject: '{{nome_destinatario}} joined Flint',
      bodyHtml:
        "<p>{{nome_destinatario}} accepted your invite and signed in to {{nome_cliente}} on Flint for the first time. You can review permissions and pillars whenever you want.</p>",
      ctaLabel: 'View members',
    },
    es: {
      subject: '{{nome_destinatario}} entró a Flint',
      bodyHtml:
        '<p>{{nome_destinatario}} aceptó tu invitación y entró por primera vez a {{nome_cliente}} en Flint. Puedes revisar permisos y pilares cuando quieras.</p>',
      ctaLabel: 'Ver miembros',
    },
  },

  // ---------------------------------------------------------------------------
  // 4.1 Promoção a admin
  // ---------------------------------------------------------------------------
  'permissions.admin.promoted': {
    'pt-BR': {
      subject: 'Você agora é admin da {{nome_cliente}}',
      bodyHtml:
        '<p>{{nome_admin}} promoveu você a admin da {{nome_cliente}} na Flint. A partir de agora você pode convidar membros, configurar pilares e gerenciar a conta. Use com responsabilidade.</p>',
      ctaLabel: 'Ver painel de admin',
    },
    en: {
      subject: "You're now an admin on {{nome_cliente}}",
      bodyHtml:
        '<p>{{nome_admin}} promoted you to admin on {{nome_cliente}} in Flint. You can now invite members, set up pillars, and manage the account. Use it wisely.</p>',
      ctaLabel: 'Open admin panel',
    },
    es: {
      subject: 'Ahora eres admin de {{nome_cliente}}',
      bodyHtml:
        '<p>{{nome_admin}} te promovió a admin de {{nome_cliente}} en Flint. A partir de ahora puedes invitar miembros, configurar pilares y gestionar la cuenta. Úsalo con responsabilidad.</p>',
      ctaLabel: 'Abrir panel de admin',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.1 Redefinir senha
  // ---------------------------------------------------------------------------
  'auth.password.reset': {
    'pt-BR': {
      subject: 'Redefinir senha da Flint',
      bodyHtml:
        '<p>Recebemos um pedido pra redefinir sua senha na Flint. Use o botão abaixo nos próximos 60 minutos. Se não foi você, pode ignorar este e-mail — sua senha atual continua valendo.</p>',
      ctaLabel: 'Redefinir senha',
    },
    en: {
      subject: 'Reset your Flint password',
      bodyHtml:
        "<p>We got a request to reset your Flint password. Use the button below within the next 60 minutes. If this wasn't you, ignore this email — your current password still works.</p>",
      ctaLabel: 'Reset password',
    },
    es: {
      subject: 'Restablece tu contraseña de Flint',
      bodyHtml:
        '<p>Recibimos una solicitud para restablecer tu contraseña en Flint. Usa el botón de abajo en los próximos 60 minutos. Si no fuiste tú, ignora este correo — tu contraseña actual sigue valiendo.</p>',
      ctaLabel: 'Restablecer contraseña',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.2 Senha alterada
  // ---------------------------------------------------------------------------
  'auth.password.changed': {
    'pt-BR': {
      subject: 'Sua senha da Flint foi alterada',
      bodyHtml:
        '<p>Sua senha foi alterada em {{horario_acesso}}. Se foi você, está tudo certo. Se não reconhece esta mudança, recupere o acesso imediatamente.</p>',
      ctaLabel: 'Não fui eu',
    },
    en: {
      subject: 'Your Flint password was changed',
      bodyHtml:
        "<p>Your password was changed on {{horario_acesso}}. If this was you, you're all set. If you don't recognize this change, recover access right away.</p>",
      ctaLabel: "This wasn't me",
    },
    es: {
      subject: 'Tu contraseña de Flint cambió',
      bodyHtml:
        '<p>Tu contraseña cambió el {{horario_acesso}}. Si fuiste tú, todo está en orden. Si no reconoces este cambio, recupera el acceso ahora mismo.</p>',
      ctaLabel: 'No fui yo',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.3 Senha temporária expirando
  // ---------------------------------------------------------------------------
  'auth.password.temp-expiring': {
    'pt-BR': {
      subject: 'Sua senha temporária expira amanhã',
      bodyHtml:
        '<p>Sua senha temporária da Flint expira em {{data_expiracao}}. Faça o primeiro acesso agora pra evitar pedir um novo convite.</p>',
      ctaLabel: 'Entrar agora',
    },
    en: {
      subject: 'Your temporary password expires tomorrow',
      bodyHtml:
        '<p>Your Flint temporary password expires on {{data_expiracao}}. Sign in now to avoid having to request a new invite.</p>',
      ctaLabel: 'Sign in now',
    },
    es: {
      subject: 'Tu contraseña temporal vence mañana',
      bodyHtml:
        '<p>Tu contraseña temporal de Flint vence el {{data_expiracao}}. Entra ahora para no tener que pedir una nueva invitación.</p>',
      ctaLabel: 'Entrar ahora',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.4 Verificação de e-mail
  // ---------------------------------------------------------------------------
  'auth.email.verify': {
    'pt-BR': {
      subject: 'Confirme seu novo e-mail na Flint',
      bodyHtml:
        '<p>Use o botão abaixo pra confirmar que este endereço é seu. Sem essa confirmação, sua conta continua usando o e-mail anterior. O link vale por 24h.</p>',
      ctaLabel: 'Confirmar e-mail',
    },
    en: {
      subject: 'Confirm your new Flint email',
      bodyHtml:
        "<p>Use the button below to confirm this address is yours. Without it, your account stays on the previous email. The link is good for 24h.</p>",
      ctaLabel: 'Confirm email',
    },
    es: {
      subject: 'Confirma tu nuevo correo en Flint',
      bodyHtml:
        '<p>Usa el botón de abajo para confirmar que esta dirección es tuya. Sin la confirmación, tu cuenta sigue con el correo anterior. El enlace vale por 24h.</p>',
      ctaLabel: 'Confirmar correo',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.5 Login suspeito
  // ---------------------------------------------------------------------------
  'auth.session.suspicious-login': {
    'pt-BR': {
      subject: 'Novo acesso à sua conta Flint',
      bodyHtml:
        '<p>Detectamos um login na sua conta agora há pouco.</p><p>Dispositivo: {{nome_dispositivo}}<br>Localização: {{localizacao}} ({{ip}})<br>Quando: {{horario_acesso}}</p><p>Se foi você, está tudo certo. Se não reconhece, encerre as sessões e troque a senha agora.</p>',
      ctaLabel: 'Não fui eu',
    },
    en: {
      subject: 'New sign-in on your Flint account',
      bodyHtml:
        "<p>We just detected a sign-in on your account.</p><p>Device: {{nome_dispositivo}}<br>Location: {{localizacao}} ({{ip}})<br>When: {{horario_acesso}}</p><p>If this was you, you're good. If not, end all sessions and change your password now.</p>",
      ctaLabel: "This wasn't me",
    },
    es: {
      subject: 'Nuevo acceso a tu cuenta de Flint',
      bodyHtml:
        '<p>Detectamos un inicio de sesión en tu cuenta hace un momento.</p><p>Dispositivo: {{nome_dispositivo}}<br>Ubicación: {{localizacao}} ({{ip}})<br>Cuándo: {{horario_acesso}}</p><p>Si fuiste tú, todo bien. Si no, cierra las sesiones y cambia tu contraseña ahora.</p>',
      ctaLabel: 'No fui yo',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.6 Conta bloqueada
  // ---------------------------------------------------------------------------
  'auth.account.locked': {
    'pt-BR': {
      subject: 'Sua conta da Flint foi bloqueada por segurança',
      bodyHtml:
        '<p>Detectamos várias tentativas de login sem sucesso e bloqueamos a conta por precaução. Pra desbloquear, redefina sua senha pelo botão abaixo.</p>',
      ctaLabel: 'Redefinir senha',
    },
    en: {
      subject: 'Your Flint account was locked for security',
      bodyHtml:
        '<p>We saw several failed sign-in attempts and locked the account as a precaution. To unlock, reset your password using the button below.</p>',
      ctaLabel: 'Reset password',
    },
    es: {
      subject: 'Tu cuenta de Flint se bloqueó por seguridad',
      bodyHtml:
        '<p>Detectamos varios intentos de inicio de sesión fallidos y bloqueamos la cuenta por precaución. Para desbloquear, restablece tu contraseña con el botón de abajo.</p>',
      ctaLabel: 'Restablecer contraseña',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.7 2FA ativado
  // ---------------------------------------------------------------------------
  'auth.2fa.enabled': {
    'pt-BR': {
      subject: 'Verificação em duas etapas ativada',
      bodyHtml:
        '<p>Você ativou a verificação em duas etapas em {{horario_acesso}}. A partir de agora, vamos pedir um código adicional a cada login. Guarde seus códigos de recuperação em um lugar seguro.</p>',
      ctaLabel: 'Ver códigos de recuperação',
    },
    en: {
      subject: 'Two-factor authentication enabled',
      bodyHtml:
        "<p>You enabled two-factor authentication on {{horario_acesso}}. From now on, we'll ask for an extra code at every sign-in. Keep your recovery codes somewhere safe.</p>",
      ctaLabel: 'View recovery codes',
    },
    es: {
      subject: 'Verificación en dos pasos activada',
      bodyHtml:
        '<p>Activaste la verificación en dos pasos el {{horario_acesso}}. A partir de ahora vamos a pedir un código extra en cada inicio de sesión. Guarda tus códigos de recuperación en un lugar seguro.</p>',
      ctaLabel: 'Ver códigos de recuperación',
    },
  },

  // ---------------------------------------------------------------------------
  // 2.7 2FA desativado
  // ---------------------------------------------------------------------------
  'auth.2fa.disabled': {
    'pt-BR': {
      subject: 'Verificação em duas etapas desativada',
      bodyHtml:
        '<p>A verificação em duas etapas foi desativada em {{horario_acesso}}. Sua conta agora depende só da senha. Se não foi você, reative agora.</p>',
      ctaLabel: 'Reativar 2FA',
    },
    en: {
      subject: 'Two-factor authentication disabled',
      bodyHtml:
        "<p>Two-factor authentication was turned off on {{horario_acesso}}. Your account now relies on the password alone. If this wasn't you, turn it back on now.</p>",
      ctaLabel: 'Re-enable 2FA',
    },
    es: {
      subject: 'Verificación en dos pasos desactivada',
      bodyHtml:
        '<p>La verificación en dos pasos se desactivó el {{horario_acesso}}. Tu cuenta ahora depende solo de la contraseña. Si no fuiste tú, reactívala ahora.</p>',
      ctaLabel: 'Reactivar 2FA',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.1 Atraso D+1
  // ---------------------------------------------------------------------------
  'billing.invoice.overdue.d1': {
    'pt-BR': {
      subject: 'Sua fatura da Flint venceu ontem',
      bodyHtml:
        '<p>Notamos que a fatura da {{nome_cliente}} no valor de {{moeda}} {{valor}}, com vencimento em {{vencimento}}, ainda não foi paga. Para evitar interrupção, regularize agora pelo painel de cobrança.</p>',
      ctaLabel: 'Pagar fatura',
    },
    en: {
      subject: 'Your Flint invoice is past due',
      bodyHtml:
        "<p>We noticed the invoice for {{nome_cliente}} of {{moeda}} {{valor}}, due on {{vencimento}}, hasn't been paid yet. Settle it now from the billing panel to avoid any interruption.</p>",
      ctaLabel: 'Pay invoice',
    },
    es: {
      subject: 'Tu factura de Flint está vencida',
      bodyHtml:
        '<p>Detectamos que la factura de {{nome_cliente}} por {{moeda}} {{valor}}, con vencimiento el {{vencimento}}, aún no se pagó. Para evitar interrupciones, regulariza ahora desde el panel de cobranza.</p>',
      ctaLabel: 'Pagar factura',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.2 Atraso D+7
  // ---------------------------------------------------------------------------
  'billing.invoice.overdue.d7': {
    'pt-BR': {
      subject: 'Fatura da Flint em atraso há 7 dias',
      bodyHtml:
        '<p>A fatura da {{nome_cliente}} de {{moeda}} {{valor}} venceu em {{vencimento}} e está em aberto há 7 dias. Se o pagamento não for confirmado até {{data_expiracao}}, o acesso ao espaço será suspenso.</p>',
      ctaLabel: 'Pagar fatura',
    },
    en: {
      subject: 'Flint invoice 7 days past due',
      bodyHtml:
        "<p>The invoice for {{nome_cliente}} of {{moeda}} {{valor}} was due on {{vencimento}} and has been open for 7 days. If payment isn't confirmed by {{data_expiracao}}, workspace access will be suspended.</p>",
      ctaLabel: 'Pay invoice',
    },
    es: {
      subject: 'Factura de Flint vencida hace 7 días',
      bodyHtml:
        '<p>La factura de {{nome_cliente}} por {{moeda}} {{valor}} venció el {{vencimento}} y lleva 7 días abierta. Si el pago no se confirma hasta {{data_expiracao}}, el acceso al espacio se suspenderá.</p>',
      ctaLabel: 'Pagar factura',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.3 Atraso D+14
  // ---------------------------------------------------------------------------
  'billing.invoice.overdue.d14': {
    'pt-BR': {
      subject: 'Último aviso: acesso será suspenso em 48h',
      bodyHtml:
        '<p>A fatura da {{nome_cliente}} de {{moeda}} {{valor}} segue em aberto desde {{vencimento}}. Se o pagamento não for confirmado até {{data_expiracao}}, o acesso ao espaço será suspenso e os dados ficarão temporariamente indisponíveis até a regularização.</p>',
      ctaLabel: 'Regularizar agora',
    },
    en: {
      subject: 'Final notice: access will be suspended in 48h',
      bodyHtml:
        "<p>The invoice for {{nome_cliente}} of {{moeda}} {{valor}} has been open since {{vencimento}}. If payment isn't confirmed by {{data_expiracao}}, workspace access will be suspended and data will be temporarily unavailable until you settle it.</p>",
      ctaLabel: 'Settle now',
    },
    es: {
      subject: 'Último aviso: el acceso se suspenderá en 48h',
      bodyHtml:
        '<p>La factura de {{nome_cliente}} por {{moeda}} {{valor}} sigue abierta desde {{vencimento}}. Si el pago no se confirma hasta {{data_expiracao}}, el acceso al espacio se suspenderá y los datos quedarán temporalmente no disponibles hasta regularizar.</p>',
      ctaLabel: 'Regularizar ahora',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.4 Conta suspensa
  // ---------------------------------------------------------------------------
  'billing.account.suspended': {
    'pt-BR': {
      subject: 'Acesso da {{nome_cliente}} suspenso',
      bodyHtml:
        '<p>O acesso da {{nome_cliente}} à Flint foi suspenso por falta de pagamento. Os dados continuam preservados — assim que a fatura de {{moeda}} {{valor}} for paga, o acesso é reativado em até 1 hora.</p>',
      ctaLabel: 'Pagar fatura',
    },
    en: {
      subject: '{{nome_cliente}} access suspended',
      bodyHtml:
        "<p>{{nome_cliente}}'s access to Flint was suspended due to missed payment. Your data is preserved — once the invoice of {{moeda}} {{valor}} is paid, access is restored within 1 hour.</p>",
      ctaLabel: 'Pay invoice',
    },
    es: {
      subject: 'Acceso de {{nome_cliente}} suspendido',
      bodyHtml:
        '<p>El acceso de {{nome_cliente}} a Flint se suspendió por falta de pago. Los datos siguen preservados — apenas se pague la factura de {{moeda}} {{valor}}, el acceso se restablece en hasta 1 hora.</p>',
      ctaLabel: 'Pagar factura',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.5 Pagamento confirmado
  // ---------------------------------------------------------------------------
  'billing.payment.confirmed': {
    'pt-BR': {
      subject: 'Pagamento confirmado — {{moeda}} {{valor}}',
      bodyHtml:
        '<p>Confirmamos o pagamento de {{moeda}} {{valor}} referente ao plano {{plano}} da {{nome_cliente}}. Sua nota fiscal já está disponível pra download.</p>',
      ctaLabel: 'Baixar nota fiscal',
    },
    en: {
      subject: 'Payment confirmed — {{moeda}} {{valor}}',
      bodyHtml:
        "<p>Your payment of {{moeda}} {{valor}} for the {{plano}} plan on {{nome_cliente}} is confirmed. Your receipt is ready to download.</p>",
      ctaLabel: 'Download receipt',
    },
    es: {
      subject: 'Pago confirmado — {{moeda}} {{valor}}',
      bodyHtml:
        '<p>Confirmamos el pago de {{moeda}} {{valor}} del plan {{plano}} de {{nome_cliente}}. Tu factura ya está disponible para descargar.</p>',
      ctaLabel: 'Descargar factura',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.6 Pagamento falhou
  // ---------------------------------------------------------------------------
  'billing.payment.failed': {
    'pt-BR': {
      subject: 'Não conseguimos processar seu pagamento',
      bodyHtml:
        '<p>A cobrança de {{moeda}} {{valor}} no cartão final {{ultimos_4_cartao}} foi recusada. Vamos tentar de novo em 48h. Pra evitar interrupção, atualize a forma de pagamento agora.</p>',
      ctaLabel: 'Atualizar pagamento',
    },
    en: {
      subject: "We couldn't process your payment",
      bodyHtml:
        "<p>The {{moeda}} {{valor}} charge on card ending in {{ultimos_4_cartao}} was declined. We'll retry in 48h. To avoid interruption, update your payment method now.</p>",
      ctaLabel: 'Update payment',
    },
    es: {
      subject: 'No pudimos procesar tu pago',
      bodyHtml:
        '<p>El cobro de {{moeda}} {{valor}} en la tarjeta terminada en {{ultimos_4_cartao}} fue rechazado. Vamos a reintentar en 48h. Para evitar interrupciones, actualiza el método de pago ahora.</p>',
      ctaLabel: 'Actualizar pago',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.7 Cartão expirando
  // ---------------------------------------------------------------------------
  'billing.card.expiring': {
    'pt-BR': {
      subject: 'Seu cartão expira em breve',
      bodyHtml:
        '<p>O cartão final {{ultimos_4_cartao}} expira em {{data_expiracao}}. Atualize agora pra manter o pagamento automático e evitar suspensão.</p>',
      ctaLabel: 'Atualizar cartão',
    },
    en: {
      subject: 'Your card expires soon',
      bodyHtml:
        '<p>The card ending in {{ultimos_4_cartao}} expires on {{data_expiracao}}. Update it now to keep auto-pay running and avoid suspension.</p>',
      ctaLabel: 'Update card',
    },
    es: {
      subject: 'Tu tarjeta vence pronto',
      bodyHtml:
        '<p>La tarjeta terminada en {{ultimos_4_cartao}} vence el {{data_expiracao}}. Actualízala ahora para mantener el pago automático y evitar la suspensión.</p>',
      ctaLabel: 'Actualizar tarjeta',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.8 Trial D-7
  // ---------------------------------------------------------------------------
  'billing.trial.d-7': {
    'pt-BR': {
      subject: 'Seu trial da Flint termina em 7 dias',
      bodyHtml:
        '<p>Seu período de teste da {{nome_cliente}} termina em {{data_expiracao}}. Pra continuar usando sem interrupção, escolha um plano agora — leva menos de um minuto.</p>',
      ctaLabel: 'Ver planos',
    },
    en: {
      subject: 'Your Flint trial ends in 7 days',
      bodyHtml:
        "<p>Your trial for {{nome_cliente}} ends on {{data_expiracao}}. To keep going without interruption, pick a plan now — takes less than a minute.</p>",
      ctaLabel: 'See plans',
    },
    es: {
      subject: 'Tu trial de Flint termina en 7 días',
      bodyHtml:
        '<p>Tu período de prueba de {{nome_cliente}} termina el {{data_expiracao}}. Para seguir usando sin interrupciones, elige un plan ahora — toma menos de un minuto.</p>',
      ctaLabel: 'Ver planes',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.9 Trial D-3
  // ---------------------------------------------------------------------------
  'billing.trial.d-3': {
    'pt-BR': {
      subject: 'Faltam 3 dias do seu trial',
      bodyHtml:
        '<p>Seu trial da {{nome_cliente}} termina em {{data_expiracao}}. Depois disso, o acesso fica limitado até a contratação de um plano. Escolha agora pra não perder o ritmo.</p>',
      ctaLabel: 'Ver planos',
    },
    en: {
      subject: '3 days left in your trial',
      bodyHtml:
        "<p>Your trial for {{nome_cliente}} ends on {{data_expiracao}}. After that, access is limited until you pick a plan. Choose one now so you don't lose momentum.</p>",
      ctaLabel: 'See plans',
    },
    es: {
      subject: 'Quedan 3 días de tu trial',
      bodyHtml:
        '<p>Tu trial de {{nome_cliente}} termina el {{data_expiracao}}. Después de eso, el acceso queda limitado hasta contratar un plan. Elige ahora para no perder el ritmo.</p>',
      ctaLabel: 'Ver planes',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.10 Trial D-1
  // ---------------------------------------------------------------------------
  'billing.trial.d-1': {
    'pt-BR': {
      subject: 'Último dia do seu trial',
      bodyHtml:
        '<p>Seu trial da {{nome_cliente}} termina amanhã. Se quiser manter pesquisas, personas e radar ativos, contrate um plano hoje.</p>',
      ctaLabel: 'Contratar agora',
    },
    en: {
      subject: 'Last day of your trial',
      bodyHtml:
        '<p>Your trial for {{nome_cliente}} ends tomorrow. To keep studies, personas, and the radar active, pick a plan today.</p>',
      ctaLabel: 'Subscribe now',
    },
    es: {
      subject: 'Último día de tu trial',
      bodyHtml:
        '<p>Tu trial de {{nome_cliente}} termina mañana. Para mantener estudios, personas y radar activos, contrata un plan hoy.</p>',
      ctaLabel: 'Contratar ahora',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.11 Trial expirou
  // ---------------------------------------------------------------------------
  'billing.trial.expired': {
    'pt-BR': {
      subject: 'Seu trial terminou',
      bodyHtml:
        '<p>O trial da {{nome_cliente}} terminou. O espaço continua acessível em modo de leitura — para retomar pesquisas e geração de personas, contrate um plano. Seus dados estão preservados.</p>',
      ctaLabel: 'Contratar plano',
    },
    en: {
      subject: 'Your trial has ended',
      bodyHtml:
        "<p>The trial for {{nome_cliente}} has ended. The workspace is still accessible in read-only mode — to resume studies and persona generation, pick a plan. Your data is preserved.</p>",
      ctaLabel: 'Choose plan',
    },
    es: {
      subject: 'Tu trial terminó',
      bodyHtml:
        '<p>El trial de {{nome_cliente}} terminó. El espacio sigue accesible en modo lectura — para retomar estudios y generación de personas, contrata un plan. Tus datos están preservados.</p>',
      ctaLabel: 'Contratar plan',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.12 Plano upgrade
  // ---------------------------------------------------------------------------
  'billing.plan.upgraded': {
    'pt-BR': {
      subject: 'Plano da {{nome_cliente}} atualizado para {{plano}}',
      bodyHtml:
        '<p>O plano da {{nome_cliente}} foi atualizado para {{plano}}. Os novos limites e recursos já estão disponíveis no painel.</p>',
      ctaLabel: 'Ver plano',
    },
    en: {
      subject: '{{nome_cliente}} plan upgraded to {{plano}}',
      bodyHtml:
        "<p>{{nome_cliente}}'s plan was upgraded to {{plano}}. The new limits and features are already available in the dashboard.</p>",
      ctaLabel: 'View plan',
    },
    es: {
      subject: 'Plan de {{nome_cliente}} actualizado a {{plano}}',
      bodyHtml:
        '<p>El plan de {{nome_cliente}} se actualizó a {{plano}}. Los nuevos límites y recursos ya están disponibles en el panel.</p>',
      ctaLabel: 'Ver plan',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.12 Plano downgrade
  // ---------------------------------------------------------------------------
  'billing.plan.downgraded': {
    'pt-BR': {
      subject: 'Plano da {{nome_cliente}} alterado para {{plano}}',
      bodyHtml:
        '<p>O plano da {{nome_cliente}} passou para {{plano}}. As mudanças entram em vigor no próximo ciclo de cobrança. Revise os limites pra garantir que o uso atual cabe no novo plano.</p>',
      ctaLabel: 'Ver detalhes',
    },
    en: {
      subject: '{{nome_cliente}} plan changed to {{plano}}',
      bodyHtml:
        "<p>{{nome_cliente}}'s plan switched to {{plano}}. Changes take effect on the next billing cycle. Review the limits to make sure your current usage fits the new plan.</p>",
      ctaLabel: 'View details',
    },
    es: {
      subject: 'Plan de {{nome_cliente}} cambiado a {{plano}}',
      bodyHtml:
        '<p>El plan de {{nome_cliente}} pasó a {{plano}}. Los cambios entran en vigor en el próximo ciclo de cobranza. Revisa los límites para asegurarte de que el uso actual cabe en el nuevo plan.</p>',
      ctaLabel: 'Ver detalles',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.13 Renovação D-7
  // ---------------------------------------------------------------------------
  'billing.subscription.renewal-scheduled': {
    'pt-BR': {
      subject: 'Renovação automática em 7 dias',
      bodyHtml:
        '<p>Em {{data_expiracao}} vamos cobrar {{moeda}} {{valor}} no cartão final {{ultimos_4_cartao}} para renovar o plano {{plano}} da {{nome_cliente}}. Se quiser ajustar plano ou método de pagamento, faça antes dessa data.</p>',
      ctaLabel: 'Gerenciar assinatura',
    },
    en: {
      subject: 'Auto-renewal in 7 days',
      bodyHtml:
        "<p>On {{data_expiracao}} we'll charge {{moeda}} {{valor}} to the card ending in {{ultimos_4_cartao}} to renew the {{plano}} plan for {{nome_cliente}}. If you want to change plan or payment method, do it before that date.</p>",
      ctaLabel: 'Manage subscription',
    },
    es: {
      subject: 'Renovación automática en 7 días',
      bodyHtml:
        '<p>El {{data_expiracao}} cobraremos {{moeda}} {{valor}} en la tarjeta terminada en {{ultimos_4_cartao}} para renovar el plan {{plano}} de {{nome_cliente}}. Si quieres ajustar el plan o el método de pago, hazlo antes de esa fecha.</p>',
      ctaLabel: 'Gestionar suscripción',
    },
  },

  // ---------------------------------------------------------------------------
  // 3.14 Conta reativada
  // ---------------------------------------------------------------------------
  'billing.account.reactivated': {
    'pt-BR': {
      subject: 'Acesso da {{nome_cliente}} reativado',
      bodyHtml:
        '<p>Recebemos seu pagamento e o acesso da {{nome_cliente}} à Flint foi reativado. Pesquisas, personas e o radar voltam a ficar disponíveis em poucos minutos.</p>',
      ctaLabel: 'Voltar ao painel',
    },
    en: {
      subject: '{{nome_cliente}} access restored',
      bodyHtml:
        "<p>We got your payment and {{nome_cliente}}'s access to Flint is restored. Studies, personas, and the radar will be back online in a few minutes.</p>",
      ctaLabel: 'Back to dashboard',
    },
    es: {
      subject: 'Acceso de {{nome_cliente}} reactivado',
      bodyHtml:
        '<p>Recibimos tu pago y el acceso de {{nome_cliente}} a Flint se reactivó. Estudios, personas y el radar vuelven a estar disponibles en unos minutos.</p>',
      ctaLabel: 'Volver al panel',
    },
  },
};

// UUID fixo para o tenant interno MJV — garante idempotência do seed.
const MJV_TENANT_ID = '00000000-0000-0000-0000-000000000001';

// Tenant de FALLBACK DE DEV. Não é um cliente: é o balde em que os serviços caem
// quando não conseguem resolver o tenant do chamador. A constante é a MESMA em quatro
// lugares — `api-gateway/auth.helpers.ts:6`, `api-personas/models.py:26`,
// `api-ai-squad/tenant.py:60` e `api-ai-squad/models.py:66` — mas nenhum seed criava a
// LINHA, e é isso que este bloco corrige.
//
// ⚠ O sintoma não era erro de FK visível: era dado que desaparecia. `llm_usage_events`
// tem FK para `tenants`, e o `POST /internal/llm-usage` checa o tenant ANTES de gravar
// (`record-llm-usage.usecase.ts:25`) — logo, todo evento vindo do balde de dev tomava
// 404 "Tenant não encontrado". No `api-ai-squad` o sink classifica 4xx como contrato
// quebrado: descarta sem retry e, na 5ª recusa, abre o circuit breaker por 30 s. Uma
// sessão inteira do AI Squad rodava e gravava ZERO no ledger de custo, com a geração
// funcionando normalmente.
//
// `status: 'active'` e não `'ativo'` (como na linha do tenant MJV acima): o domínio
// aceita `'trial' | 'active' | 'disabled'` (`customer-account.entity.ts:5`). A linha
// antiga fica como está — é um `upsert` com `update: {}`, então mudá-la aqui não
// mudaria a linha já gravada em nenhum ambiente.
//
// Efeito colateral aceito: o balde aparece na lista de clientes do MJV
// (`ListCustomersUseCase` não filtra por status), como já acontece com o tenant MJV
// interno. O nome existe para que ninguém o confunda com cliente real.
const DEV_TENANT_ID = '00000000-0000-0000-0000-000000000000';

// Plano padrão de DESENVOLVIMENTO. Não é um plano de produto: dá ao cliente de dev um
// contrato com limites (assentos, tokens, armazenamento) para as telas que os mostram.
//
// Desde a spec `ferramentas-so-no-tenant` (30/09/2026) o plano não carrega ferramenta
// (a coluna `plans.feature_flags` saiu). Quem decide o menu e as áreas é o
// `tools_enabled` do tenant — NULL vale tudo ligado —, e a flag do usuário decide as
// ações. Até ali, cliente sem plano não via tool nenhuma, e esta linha existia para
// que o ambiente recém-semeado não nascesse sem menus.
const DEV_PLAN_ID = '00000000-0000-0000-0000-0000000000a1';

const MJV_USERS = [
  { id: '11111111-0000-0000-0000-000000000001', name: 'Diogo A Miranda',  email: 'diogo.miranda@mjv.com.br',   appRole: 'mjv-admin'  },
  { id: '11111111-0000-0000-0000-000000000001', name: 'Lucas Henriques',    email: 'lucas.henriques@mjv.com.br', appRole: 'mjv-member' },
  { id: '11111111-0000-0000-0000-000000000001', name: 'Fernanda Costa',   email: 'fernanda.costa@mjv.com.br',   appRole: 'mjv-admin'  },
  { id: '11111111-0000-0000-0000-000000000002', name: 'Lucas Almeida',    email: 'lucas.almeida@mjv.com.br',    appRole: 'mjv-member' },
  { id: '11111111-0000-0000-0000-000000000003', name: 'Camila Rocha',     email: 'camila.rocha@mjv.com.br',     appRole: 'mjv-admin'  },
  { id: '11111111-0000-0000-0000-000000000004', name: 'Rafael Oliveira',  email: 'rafael.oliveira@mjv.com.br',  appRole: 'mjv-member' },
  { id: '11111111-0000-0000-0000-000000000005', name: 'Juliana Santos',   email: 'juliana.santos@mjv.com.br',   appRole: 'mjv-member' },
];

async function main() {
  // Plano padrão de dev (ver o bloco de DEV_PLAN_ID acima). Antes dos tenants: o
  // `plan_id` deles é FK para esta linha.
  //
  // `update` vazio: limite de assentos, tokens e armazenamento ficam no `create`. São
  // números de laboratório, e quem os ajustou no ambiente não os perde a cada seed.
  await prisma.plan.upsert({
    where: { id: DEV_PLAN_ID },
    create: {
      id: DEV_PLAN_ID,
      name: 'Padrão (dev)',
      seats: 50,
      storageGb: 100,
      tokens: 10_000_000,
    },
    update: {},
  });

  // Tenant interno MJV (necessário como FK para os usuários mjv-*).
  await prisma.tenant.upsert({
    where: { id: MJV_TENANT_ID },
    create: { id: MJV_TENANT_ID, name: 'MJV Technology & Innovation', slug: 'mjv-internal', status: 'ativo' },
    update: {},
  });

  // Tenant de fallback de dev (ver o bloco de DEV_TENANT_ID acima). Antes dos usuários
  // pelo mesmo motivo do tenant MJV: qualquer linha escrita no balde de dev tem FK aqui.
  await prisma.tenant.upsert({
    where: { id: DEV_TENANT_ID },
    create: {
      id: DEV_TENANT_ID,
      name: 'Tenant de desenvolvimento (fallback)',
      slug: 'dev-fallback',
      status: 'active',
    },
    update: {},
  });

  // Todo tenant SEM plano recebe o de dev — e não só os dois criados acima.
  //
  // O tenant que o desenvolvedor de fato usa não nasce aqui: ele nasce no primeiro
  // login SSO, do domínio do e-mail (`tenantFromEmail` → `tenant.upsert({ create: {
  // name, slug } })`, user.repository.ts), e aquele `create` não tem `planId`. Semear
  // plano só nos dois tenants do seed deixaria de fora justamente o `mjv.com.br`, que é
  // onde o time entra — e o ambiente seguiria morto com o sintoma que a D-1 criou.
  //
  // `where: { planId: null }` é o que torna isto idempotente E não destrutivo: quem já
  // tem plano não é tocado, então rodar o seed de novo nunca sobrescreve a escolha feita
  // no drill-in. Não é bulk-apply de contrato: é preencher o vazio.
  const { count: tenantsComPlano } = await prisma.tenant.updateMany({
    where: { planId: null },
    data: { planId: DEV_PLAN_ID },
  });
  console.log(`Linked ${tenantsComPlano} planless tenants to the dev plan.`);

  // Usuários MJV com roles mistas (skipDuplicates = idempotente).
  const { count: usersCreated } = await prisma.user.createMany({
    data: MJV_USERS.map((u) => ({ ...u, tenantId: MJV_TENANT_ID, status: 'active' })),
    skipDuplicates: true,
  });
  console.log(`Seeded ${usersCreated} MJV users (${MJV_USERS.length - usersCreated} already existed).`);

  // ── Atribuição MJV → cliente ────────────────────────────────────────────────
  // Sem linha em `mjv_customer_assignments`, um usuário MJV não tem cliente EFETIVO, e
  // as duas saídas estão fechadas nos serviços que resolvem tenant por conta própria:
  //
  //   · sem cliente selecionado → `customer_default_mjv` devolve null → o api-ai-squad
  //     cai no tenant de dev (`tenant.py:127`) e o custo da sessão é recusado no ledger;
  //   · com cliente selecionado (`x-customer-id`) → `mjv_atribuido` devolve false → 403
  //     para todo `mjv-member`, porque a validação de atribuição lê ESTA tabela.
  //
  // ⚠ A lista do TenantSwitcher NÃO vem daqui: para `mjv-member` ela é filtrada por
  // `mjv_scope_tenants`, um atributo do JWT (`TenantSwitcher.tsx:65`). São duas fontes
  // de verdade diferentes, então um membro pode selecionar na interface um cliente para
  // o qual não tem atribuição — e tomar 403. Este seed não unifica as duas; só garante
  // que o ambiente local tenha a atribuição que o produto criaria via
  // `add-mjv-member-to-customer`.
  //
  // Cada usuário MJV é atribuído ao PRÓPRIO tenant. É a semântica que o api-personas já
  // aplica em código ("sem cliente selecionado e sem atribuição, o MJV opera no próprio
  // tenant", `auth.py:129`), e é a única escolha determinística: os tenants de cliente
  // não são semeados. Atribuir a um OUTRO cliente continua sendo ato do mjv-admin.
  //
  // A consulta vai ao banco em vez de iterar `MJV_USERS` porque o usuário que de fato
  // loga no lab não nasce do seed — ele é criado no primeiro login, com `keycloak_id`
  // preenchido, e é exatamente ele que `customer_default_mjv` resolve pelo `sub`.
  const mjvUsers = await prisma.user.findMany({
    where: { appRole: { in: ['mjv-admin', 'mjv-member'] } },
    select: { id: true, tenantId: true, email: true },
  });
  const { count: assignmentsCreated } = await prisma.mjvCustomerAssignment.createMany({
    // O balde de dev não é cliente de ninguém: atribuir a ele só devolveria o fallback
    // com outro nome, e ainda faria o `mjv_atribuido` aprovar um `x-customer-id` que
    // nunca deveria ser selecionável.
    data: mjvUsers
      .filter((u) => u.tenantId !== DEV_TENANT_ID)
      .map((u) => ({ mjvUserId: u.id, customerId: u.tenantId })),
    skipDuplicates: true,
  });
  console.log(
    `Seeded ${assignmentsCreated} MJV assignments (${mjvUsers.length} MJV users found, ` +
      `${mjvUsers.length - assignmentsCreated} already assigned or in the dev bucket).`,
  );

  console.log('Seeding email scenarios...');
  for (const scenario of SCENARIO_CATALOG) {
    await prisma.emailScenario.upsert({
      where: { id: scenario.id },
      create: scenario,
      update: {
        label: scenario.label,
        section: scenario.section,
        applicableProfiles: scenario.applicableProfiles,
      },
    });
  }
  console.log(`Seeded ${SCENARIO_CATALOG.length} email scenarios.`);

  console.log('Seeding default email messages...');
  const messages: { scenarioId: string; locale: string; subject: string; bodyHtml: string; ctaLabel: string }[] = [];
  for (const [scenarioId, locales] of Object.entries(SCENARIO_DEFAULTS)) {
    for (const [locale, content] of Object.entries(locales)) {
      messages.push({ scenarioId, locale, subject: content.subject, bodyHtml: content.bodyHtml, ctaLabel: content.ctaLabel });
    }
  }
  // skipDuplicates: não sobrescreve mensagens já customizadas por admins.
  const { count } = await prisma.emailMessage.createMany({ data: messages, skipDuplicates: true });
  console.log(`Seeded ${count} default email messages (${messages.length - count} already existed).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
