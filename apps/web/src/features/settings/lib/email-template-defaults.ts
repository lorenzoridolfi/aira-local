// Defaults de copy por (scenarioId, locale).
// Fonte canônica: docs/planning/email-templates-automaticos.md.
// 1.1, 1.2 e 1.3 (convites de onboarding) ficam no fluxo do InviteTemplate
// (`./template-defaults.ts` + `apps/web/src/features/admin/lib/template-defaults.ts`),
// separados em cenários: `onboarding.invite.customer_admin`, `.customer_member`,
// `.mjv_member`. mjv-admin é singleton, provisionado internamente — sem e-mail.
// Scenario IDs com role embarcado usam snake (decisão C7) — `customer_admin` etc.

import type {
  EmailLocale,
  EmailMessage,
  EmailTemplate,
} from '../types/email-template';

export type EmailTemplatesByScenario = Record<
  string,
  Partial<Record<EmailLocale, EmailTemplate>>
>;

const t = (
  subject: string,
  greeting: string,
  title: string,
  body: string,
  cta_label: string,
): EmailTemplate => ({ subject, greeting, title, body, cta_label });

// ─────────────────────────────────────────────────────────────────────
// Categoria 1 — Onboarding (1.4, 1.5, 1.6)
// ─────────────────────────────────────────────────────────────────────

const tpl_1_4_default_pt = t(
  'Lembrete: seu convite para a Flint ainda está aberto',
  'Olá, {{nome_destinatario}}',
  'Seu convite ainda está esperando',
  'O convite para acessar a {{nome_cliente}} na Flint continua válido. Para entrar, use a senha temporária abaixo. O convite expira em {{data_expiracao}}.',
  'Entrar agora',
);
const tpl_1_4_default_en = t(
  "Reminder: your Flint invite is still open",
  'Hi {{nome_destinatario}}',
  'Your invite is still waiting',
  "Your invite to {{nome_cliente}} on Flint is still active. Sign in with the temporary password below. The invite expires on {{data_expiracao}}.",
  'Sign in now',
);
const tpl_1_4_default_es = t(
  'Recordatorio: tu invitación a Flint sigue abierta',
  'Hola, {{nome_destinatario}}',
  'Tu invitación todavía está esperando',
  'La invitación para entrar a {{nome_cliente}} en Flint sigue activa. Usa la contraseña temporal de abajo. La invitación vence el {{data_expiracao}}.',
  'Entrar ahora',
);
// Variantes SSO MJV (`tpl_1_4_mjv_*`) removidas — backlog em
// Variante futura para mjv-member fica pra iteração seguinte.

const tpl_1_5_default_pt = t(
  'Seu convite para a Flint foi cancelado',
  'Olá, {{nome_destinatario}}',
  'Convite cancelado',
  'O convite para acessar a {{nome_cliente}} na Flint foi cancelado e a senha temporária não funciona mais. Se isso parece errado, fale com a pessoa que te convidou.',
  '',
);
const tpl_1_5_default_en = t(
  'Your Flint invite was canceled',
  'Hi {{nome_destinatario}}',
  'Invite canceled',
  'The invite to {{nome_cliente}} on Flint was canceled and the temporary password no longer works. If this looks wrong, reach out to whoever invited you.',
  '',
);
const tpl_1_5_default_es = t(
  'Tu invitación a Flint fue cancelada',
  'Hola, {{nome_destinatario}}',
  'Invitación cancelada',
  'La invitación a {{nome_cliente}} en Flint fue cancelada y la contraseña temporal ya no funciona. Si esto parece un error, contacta a quien te invitó.',
  '',
);
// Variantes SSO MJV (`tpl_1_5_mjv_*`) removidas — ver backlog.

const tpl_1_6_pt = t(
  '{{nome_destinatario}} entrou na Flint',
  'Olá, {{nome_admin}}',
  'Sua convidada entrou no espaço',
  '{{nome_destinatario}} aceitou seu convite e fez o primeiro acesso à {{nome_cliente}} na Flint. Você pode revisar permissões e pilares quando precisar.',
  'Ver membros',
);
const tpl_1_6_en = t(
  '{{nome_destinatario}} joined Flint',
  'Hi {{nome_admin}}',
  'Your invitee just joined',
  "{{nome_destinatario}} accepted your invite and signed in to {{nome_cliente}} on Flint for the first time. You can review permissions and pillars whenever you want.",
  'View members',
);
const tpl_1_6_es = t(
  '{{nome_destinatario}} entró a Flint',
  'Hola, {{nome_admin}}',
  'Tu invitado/a ya entró',
  '{{nome_destinatario}} aceptó tu invitación y entró por primera vez a {{nome_cliente}} en Flint. Puedes revisar permisos y pilares cuando quieras.',
  'Ver miembros',
);

// ─────────────────────────────────────────────────────────────────────
// Categoria 2 — Autenticação e segurança (2.1–2.7)
// ─────────────────────────────────────────────────────────────────────

const tpl_2_1_pt = t(
  'Redefinir senha da Flint',
  'Olá, {{nome_destinatario}}',
  'Vamos redefinir sua senha',
  'Recebemos um pedido pra redefinir sua senha na Flint. Use o botão abaixo nos próximos 30 minutos. Se não foi você, pode ignorar este e-mail — sua senha atual continua valendo.',
  'Redefinir senha',
);
const tpl_2_1_en = t(
  'Reset your Flint password',
  'Hi {{nome_destinatario}}',
  "Let's reset your password",
  "We got a request to reset your Flint password. Use the button below within the next 30 minutes. If this wasn't you, ignore this email — your current password still works.",
  'Reset password',
);
const tpl_2_1_es = t(
  'Restablece tu contraseña de Flint',
  'Hola, {{nome_destinatario}}',
  'Vamos a restablecer tu contraseña',
  'Recibimos una solicitud para restablecer tu contraseña en Flint. Usa el botón de abajo en los próximos 30 minutos. Si no fuiste tú, ignora este correo — tu contraseña actual sigue valiendo.',
  'Restablecer contraseña',
);

const tpl_2_2_pt = t(
  'Sua senha da Flint foi alterada',
  'Olá, {{nome_destinatario}}',
  'Senha atualizada',
  'Sua senha foi alterada em {{horario_acesso}}. Se foi você, está tudo certo. Se não reconhece esta mudança, recupere o acesso imediatamente.',
  'Não fui eu',
);
const tpl_2_2_en = t(
  'Your Flint password was changed',
  'Hi {{nome_destinatario}}',
  'Password updated',
  "Your password was changed on {{horario_acesso}}. If this was you, you're all set. If you don't recognize this change, recover access right away.",
  "This wasn't me",
);
const tpl_2_2_es = t(
  'Tu contraseña de Flint cambió',
  'Hola, {{nome_destinatario}}',
  'Contraseña actualizada',
  'Tu contraseña cambió el {{horario_acesso}}. Si fuiste tú, todo está en orden. Si no reconoces este cambio, recupera el acceso ahora mismo.',
  'No fui yo',
);

const tpl_2_3_pt = t(
  'Sua senha temporária expira amanhã',
  'Olá, {{nome_destinatario}}',
  'Sua senha temporária expira em 24h',
  'Sua senha temporária da Flint expira em {{data_expiracao}}. Faça o primeiro acesso agora pra evitar pedir um novo convite.',
  'Entrar agora',
);
const tpl_2_3_en = t(
  'Your temporary password expires tomorrow',
  'Hi {{nome_destinatario}}',
  'Your temporary password expires in 24h',
  'Your Flint temporary password expires on {{data_expiracao}}. Sign in now to avoid having to request a new invite.',
  'Sign in now',
);
const tpl_2_3_es = t(
  'Tu contraseña temporal vence mañana',
  'Hola, {{nome_destinatario}}',
  'Tu contraseña temporal vence en 24h',
  'Tu contraseña temporal de Flint vence el {{data_expiracao}}. Entra ahora para no tener que pedir una nueva invitación.',
  'Entrar ahora',
);

const tpl_2_4_pt = t(
  'Confirme seu novo e-mail na Flint',
  'Olá, {{nome_destinatario}}',
  'Confirme este e-mail',
  'Use o botão abaixo pra confirmar que este endereço é seu. Sem essa confirmação, sua conta continua usando o e-mail anterior. O link vale por 24h.',
  'Confirmar e-mail',
);
const tpl_2_4_en = t(
  'Confirm your new Flint email',
  'Hi {{nome_destinatario}}',
  'Confirm this email',
  'Use the button below to confirm this address is yours. Without it, your account stays on the previous email. The link is good for 24h.',
  'Confirm email',
);
const tpl_2_4_es = t(
  'Confirma tu nuevo correo en Flint',
  'Hola, {{nome_destinatario}}',
  'Confirma este correo',
  'Usa el botón de abajo para confirmar que esta dirección es tuya. Sin la confirmación, tu cuenta sigue con el correo anterior. El enlace vale por 24h.',
  'Confirmar correo',
);

const tpl_2_5_pt = t(
  'Novo acesso à sua conta Flint',
  'Olá, {{nome_destinatario}}',
  'Novo acesso detectado',
  'Detectamos um login na sua conta agora há pouco.\n\nDispositivo: {{nome_dispositivo}}\nLocalização: {{localizacao}} ({{ip}})\nQuando: {{horario_acesso}}\n\nSe foi você, está tudo certo. Se não reconhece, encerre as sessões e troque a senha agora.',
  'Não fui eu',
);
const tpl_2_5_en = t(
  'New sign-in on your Flint account',
  'Hi {{nome_destinatario}}',
  'New sign-in detected',
  "We just detected a sign-in on your account.\n\nDevice: {{nome_dispositivo}}\nLocation: {{localizacao}} ({{ip}})\nWhen: {{horario_acesso}}\n\nIf this was you, you're good. If not, end all sessions and change your password now.",
  "This wasn't me",
);
const tpl_2_5_es = t(
  'Nuevo acceso a tu cuenta de Flint',
  'Hola, {{nome_destinatario}}',
  'Nuevo acceso detectado',
  'Detectamos un inicio de sesión en tu cuenta hace un momento.\n\nDispositivo: {{nome_dispositivo}}\nUbicación: {{localizacao}} ({{ip}})\nCuándo: {{horario_acesso}}\n\nSi fuiste tú, todo bien. Si no, cierra las sesiones y cambia tu contraseña ahora.',
  'No fui yo',
);

const tpl_2_6_pt = t(
  'Sua conta da Flint foi bloqueada por segurança',
  'Olá, {{nome_destinatario}}',
  'Conta temporariamente bloqueada',
  'Detectamos várias tentativas de login sem sucesso e bloqueamos a conta por precaução. Pra desbloquear, redefina sua senha pelo botão abaixo.',
  'Redefinir senha',
);
const tpl_2_6_en = t(
  'Your Flint account was locked for security',
  'Hi {{nome_destinatario}}',
  'Account temporarily locked',
  'We saw several failed sign-in attempts and locked the account as a precaution. To unlock, reset your password using the button below.',
  'Reset password',
);
const tpl_2_6_es = t(
  'Tu cuenta de Flint se bloqueó por seguridad',
  'Hola, {{nome_destinatario}}',
  'Cuenta bloqueada temporalmente',
  'Detectamos varios intentos de inicio de sesión fallidos y bloqueamos la cuenta por precaución. Para desbloquear, restablece tu contraseña con el botón de abajo.',
  'Restablecer contraseña',
);

const tpl_2_7_on_pt = t(
  'Verificação em duas etapas ativada',
  'Olá, {{nome_destinatario}}',
  '2FA ativado',
  'Você ativou a verificação em duas etapas em {{horario_acesso}}. A partir de agora, vamos pedir um código adicional a cada login. Guarde seus códigos de recuperação em um lugar seguro.',
  'Ver códigos de recuperação',
);
const tpl_2_7_on_en = t(
  'Two-factor authentication enabled',
  'Hi {{nome_destinatario}}',
  '2FA is on',
  "You enabled two-factor authentication on {{horario_acesso}}. From now on, we'll ask for an extra code at every sign-in. Keep your recovery codes somewhere safe.",
  'View recovery codes',
);
const tpl_2_7_on_es = t(
  'Verificación en dos pasos activada',
  'Hola, {{nome_destinatario}}',
  '2FA activado',
  'Activaste la verificación en dos pasos el {{horario_acesso}}. A partir de ahora vamos a pedir un código extra en cada inicio de sesión. Guarda tus códigos de recuperación en un lugar seguro.',
  'Ver códigos de recuperación',
);

const tpl_2_7_off_pt = t(
  'Verificação em duas etapas desativada',
  'Olá, {{nome_destinatario}}',
  '2FA desativado',
  'A verificação em duas etapas foi desativada em {{horario_acesso}}. Sua conta agora depende só da senha. Se não foi você, reative agora.',
  'Reativar 2FA',
);
const tpl_2_7_off_en = t(
  'Two-factor authentication disabled',
  'Hi {{nome_destinatario}}',
  '2FA is off',
  "Two-factor authentication was turned off on {{horario_acesso}}. Your account now relies on the password alone. If this wasn't you, turn it back on now.",
  'Re-enable 2FA',
);
const tpl_2_7_off_es = t(
  'Verificación en dos pasos desactivada',
  'Hola, {{nome_destinatario}}',
  '2FA desactivado',
  'La verificación en dos pasos se desactivó el {{horario_acesso}}. Tu cuenta ahora depende solo de la contraseña. Si no fuiste tú, reactívala ahora.',
  'Reactivar 2FA',
);

// ─────────────────────────────────────────────────────────────────────
// Categoria 3 — Billing (3.1–3.14) — admin only
// ─────────────────────────────────────────────────────────────────────

const tpl_3_1_pt = t(
  'Sua fatura da Flint venceu ontem',
  'Olá, {{nome_admin}}',
  'Sua fatura está em aberto',
  'Notamos que a fatura da {{nome_cliente}} no valor de {{moeda}} {{valor}}, com vencimento em {{vencimento}}, ainda não foi paga. Para evitar interrupção, regularize agora pelo painel de cobrança.',
  'Pagar fatura',
);
const tpl_3_1_en = t(
  'Your Flint invoice is past due',
  'Hi {{nome_admin}}',
  'Your invoice is overdue',
  "We noticed the invoice for {{nome_cliente}} of {{moeda}} {{valor}}, due on {{vencimento}}, hasn't been paid yet. Settle it now from the billing panel to avoid any interruption.",
  'Pay invoice',
);
const tpl_3_1_es = t(
  'Tu factura de Flint está vencida',
  'Hola, {{nome_admin}}',
  'Tu factura está pendiente',
  'Detectamos que la factura de {{nome_cliente}} por {{moeda}} {{valor}}, con vencimiento el {{vencimento}}, aún no se pagó. Para evitar interrupciones, regulariza ahora desde el panel de cobranza.',
  'Pagar factura',
);

const tpl_3_2_pt = t(
  'Fatura da Flint em atraso há 7 dias',
  'Olá, {{nome_admin}}',
  'Sua fatura segue em aberto',
  'A fatura da {{nome_cliente}} de {{moeda}} {{valor}} venceu em {{vencimento}} e está em aberto há 7 dias. Se o pagamento não for confirmado até {{data_expiracao}}, o acesso ao espaço será suspenso.',
  'Pagar fatura',
);
const tpl_3_2_en = t(
  'Flint invoice 7 days past due',
  'Hi {{nome_admin}}',
  'Your invoice is still open',
  "The invoice for {{nome_cliente}} of {{moeda}} {{valor}} was due on {{vencimento}} and has been open for 7 days. If payment isn't confirmed by {{data_expiracao}}, workspace access will be suspended.",
  'Pay invoice',
);
const tpl_3_2_es = t(
  'Factura de Flint vencida hace 7 días',
  'Hola, {{nome_admin}}',
  'Tu factura sigue pendiente',
  'La factura de {{nome_cliente}} por {{moeda}} {{valor}} venció el {{vencimento}} y lleva 7 días abierta. Si el pago no se confirma hasta {{data_expiracao}}, el acceso al espacio se suspenderá.',
  'Pagar factura',
);

const tpl_3_3_pt = t(
  'Último aviso: acesso será suspenso em 48h',
  'Olá, {{nome_admin}}',
  'Acesso será suspenso',
  'A fatura da {{nome_cliente}} de {{moeda}} {{valor}} segue em aberto desde {{vencimento}}. Se o pagamento não for confirmado até {{data_expiracao}}, o acesso ao espaço será suspenso e os dados ficarão temporariamente indisponíveis até a regularização.',
  'Regularizar agora',
);
const tpl_3_3_en = t(
  'Final notice: access will be suspended in 48h',
  'Hi {{nome_admin}}',
  'Access will be suspended',
  "The invoice for {{nome_cliente}} of {{moeda}} {{valor}} has been open since {{vencimento}}. If payment isn't confirmed by {{data_expiracao}}, workspace access will be suspended and data will be temporarily unavailable until you settle it.",
  'Settle now',
);
const tpl_3_3_es = t(
  'Último aviso: el acceso se suspenderá en 48h',
  'Hola, {{nome_admin}}',
  'El acceso se suspenderá',
  'La factura de {{nome_cliente}} por {{moeda}} {{valor}} sigue abierta desde {{vencimento}}. Si el pago no se confirma hasta {{data_expiracao}}, el acceso al espacio se suspenderá y los datos quedarán temporalmente no disponibles hasta regularizar.',
  'Regularizar ahora',
);

const tpl_3_4_pt = t(
  'Acesso da {{nome_cliente}} suspenso',
  'Olá, {{nome_admin}}',
  'Acesso suspenso',
  'O acesso da {{nome_cliente}} à Flint foi suspenso por falta de pagamento. Os dados continuam preservados — assim que a fatura de {{moeda}} {{valor}} for paga, o acesso é reativado em até 1 hora.',
  'Pagar fatura',
);
const tpl_3_4_en = t(
  '{{nome_cliente}} access suspended',
  'Hi {{nome_admin}}',
  'Access suspended',
  "{{nome_cliente}}'s access to Flint was suspended due to missed payment. Your data is preserved — once the invoice of {{moeda}} {{valor}} is paid, access is restored within 1 hour.",
  'Pay invoice',
);
const tpl_3_4_es = t(
  'Acceso de {{nome_cliente}} suspendido',
  'Hola, {{nome_admin}}',
  'Acceso suspendido',
  'El acceso de {{nome_cliente}} a Flint se suspendió por falta de pago. Los datos siguen preservados — apenas se pague la factura de {{moeda}} {{valor}}, el acceso se restablece en hasta 1 hora.',
  'Pagar factura',
);

const tpl_3_5_pt = t(
  'Pagamento confirmado — {{moeda}} {{valor}}',
  'Olá, {{nome_admin}}',
  'Recebemos seu pagamento',
  'Confirmamos o pagamento de {{moeda}} {{valor}} referente ao plano {{plano}} da {{nome_cliente}}. Sua nota fiscal já está disponível pra download.',
  'Baixar nota fiscal',
);
const tpl_3_5_en = t(
  'Payment confirmed — {{moeda}} {{valor}}',
  'Hi {{nome_admin}}',
  'We got your payment',
  'Your payment of {{moeda}} {{valor}} for the {{plano}} plan on {{nome_cliente}} is confirmed. Your receipt is ready to download.',
  'Download receipt',
);
const tpl_3_5_es = t(
  'Pago confirmado — {{moeda}} {{valor}}',
  'Hola, {{nome_admin}}',
  'Recibimos tu pago',
  'Confirmamos el pago de {{moeda}} {{valor}} del plan {{plano}} de {{nome_cliente}}. Tu factura ya está disponible para descargar.',
  'Descargar factura',
);

const tpl_3_6_pt = t(
  'Não conseguimos processar seu pagamento',
  'Olá, {{nome_admin}}',
  'Pagamento recusado',
  'A cobrança de {{moeda}} {{valor}} no cartão final {{ultimos_4_cartao}} foi recusada. Vamos tentar de novo em 48h. Pra evitar interrupção, atualize a forma de pagamento agora.',
  'Atualizar pagamento',
);
const tpl_3_6_en = t(
  "We couldn't process your payment",
  'Hi {{nome_admin}}',
  'Payment declined',
  "The {{moeda}} {{valor}} charge on card ending in {{ultimos_4_cartao}} was declined. We'll retry in 48h. To avoid interruption, update your payment method now.",
  'Update payment',
);
const tpl_3_6_es = t(
  'No pudimos procesar tu pago',
  'Hola, {{nome_admin}}',
  'Pago rechazado',
  'El cobro de {{moeda}} {{valor}} en la tarjeta terminada en {{ultimos_4_cartao}} fue rechazado. Vamos a reintentar en 48h. Para evitar interrupciones, actualiza el método de pago ahora.',
  'Actualizar pago',
);

const tpl_3_7_pt = t(
  'Seu cartão expira em breve',
  'Olá, {{nome_admin}}',
  'Cartão prestes a expirar',
  'O cartão final {{ultimos_4_cartao}} expira em {{data_expiracao}}. Atualize agora pra manter o pagamento automático e evitar suspensão.',
  'Atualizar cartão',
);
const tpl_3_7_en = t(
  'Your card expires soon',
  'Hi {{nome_admin}}',
  'Card about to expire',
  'The card ending in {{ultimos_4_cartao}} expires on {{data_expiracao}}. Update it now to keep auto-pay running and avoid suspension.',
  'Update card',
);
const tpl_3_7_es = t(
  'Tu tarjeta vence pronto',
  'Hola, {{nome_admin}}',
  'Tarjeta por vencer',
  'La tarjeta terminada en {{ultimos_4_cartao}} vence el {{data_expiracao}}. Actualízala ahora para mantener el pago automático y evitar la suspensión.',
  'Actualizar tarjeta',
);

const tpl_3_8_pt = t(
  'Seu trial da Flint termina em 7 dias',
  'Olá, {{nome_admin}}',
  '7 dias até o fim do trial',
  'Seu período de teste da {{nome_cliente}} termina em {{data_expiracao}}. Pra continuar usando sem interrupção, escolha um plano agora — leva menos de um minuto.',
  'Ver planos',
);
const tpl_3_8_en = t(
  'Your Flint trial ends in 7 days',
  'Hi {{nome_admin}}',
  '7 days left in your trial',
  'Your trial for {{nome_cliente}} ends on {{data_expiracao}}. To keep going without interruption, pick a plan now — takes less than a minute.',
  'See plans',
);
const tpl_3_8_es = t(
  'Tu trial de Flint termina en 7 días',
  'Hola, {{nome_admin}}',
  'Quedan 7 días de trial',
  'Tu período de prueba de {{nome_cliente}} termina el {{data_expiracao}}. Para seguir usando sin interrupciones, elige un plan ahora — toma menos de un minuto.',
  'Ver planes',
);

const tpl_3_9_pt = t(
  'Faltam 3 dias do seu trial',
  'Olá, {{nome_admin}}',
  '3 dias até o fim do trial',
  'Seu trial da {{nome_cliente}} termina em {{data_expiracao}}. Depois disso, o acesso fica limitado até a contratação de um plano. Escolha agora pra não perder o ritmo.',
  'Ver planos',
);
const tpl_3_9_en = t(
  '3 days left in your trial',
  'Hi {{nome_admin}}',
  '3 days until trial ends',
  "Your trial for {{nome_cliente}} ends on {{data_expiracao}}. After that, access is limited until you pick a plan. Choose one now so you don't lose momentum.",
  'See plans',
);
const tpl_3_9_es = t(
  'Quedan 3 días de tu trial',
  'Hola, {{nome_admin}}',
  '3 días hasta el fin del trial',
  'Tu trial de {{nome_cliente}} termina el {{data_expiracao}}. Después de eso, el acceso queda limitado hasta contratar un plan. Elige ahora para no perder el ritmo.',
  'Ver planes',
);

const tpl_3_10_pt = t(
  'Último dia do seu trial',
  'Olá, {{nome_admin}}',
  'Hoje é o último dia',
  'Seu trial da {{nome_cliente}} termina amanhã. Se quiser manter pesquisas, personas e radar ativos, contrate um plano hoje.',
  'Contratar agora',
);
const tpl_3_10_en = t(
  'Last day of your trial',
  'Hi {{nome_admin}}',
  'Today is the last day',
  'Your trial for {{nome_cliente}} ends tomorrow. To keep studies, personas, and the radar active, pick a plan today.',
  'Subscribe now',
);
const tpl_3_10_es = t(
  'Último día de tu trial',
  'Hola, {{nome_admin}}',
  'Hoy es el último día',
  'Tu trial de {{nome_cliente}} termina mañana. Para mantener estudios, personas y radar activos, contrata un plan hoy.',
  'Contratar ahora',
);

const tpl_3_11_pt = t(
  'Seu trial terminou',
  'Olá, {{nome_admin}}',
  'Trial encerrado',
  'O trial da {{nome_cliente}} terminou. O espaço continua acessível em modo de leitura — para retomar pesquisas e geração de personas, contrate um plano. Seus dados estão preservados.',
  'Contratar plano',
);
const tpl_3_11_en = t(
  'Your trial has ended',
  'Hi {{nome_admin}}',
  'Trial ended',
  'The trial for {{nome_cliente}} has ended. The workspace is still accessible in read-only mode — to resume studies and persona generation, pick a plan. Your data is preserved.',
  'Choose plan',
);
const tpl_3_11_es = t(
  'Tu trial terminó',
  'Hola, {{nome_admin}}',
  'Trial finalizado',
  'El trial de {{nome_cliente}} terminó. El espacio sigue accesible en modo lectura — para retomar estudios y generación de personas, contrata un plan. Tus datos están preservados.',
  'Contratar plan',
);

const tpl_3_12_up_pt = t(
  'Plano da {{nome_cliente}} atualizado para {{plano}}',
  'Olá, {{nome_admin}}',
  'Novo plano ativo',
  'O plano da {{nome_cliente}} foi atualizado para {{plano}}. Os novos limites e recursos já estão disponíveis no painel.',
  'Ver plano',
);
const tpl_3_12_up_en = t(
  '{{nome_cliente}} plan upgraded to {{plano}}',
  'Hi {{nome_admin}}',
  'New plan is active',
  "{{nome_cliente}}'s plan was upgraded to {{plano}}. The new limits and features are already available in the dashboard.",
  'View plan',
);
const tpl_3_12_up_es = t(
  'Plan de {{nome_cliente}} actualizado a {{plano}}',
  'Hola, {{nome_admin}}',
  'Nuevo plan activo',
  'El plan de {{nome_cliente}} se actualizó a {{plano}}. Los nuevos límites y recursos ya están disponibles en el panel.',
  'Ver plan',
);

const tpl_3_12_down_pt = t(
  'Plano da {{nome_cliente}} alterado para {{plano}}',
  'Olá, {{nome_admin}}',
  'Plano atualizado',
  'O plano da {{nome_cliente}} passou para {{plano}}. As mudanças entram em vigor no próximo ciclo de cobrança. Revise os limites pra garantir que o uso atual cabe no novo plano.',
  'Ver detalhes',
);
const tpl_3_12_down_en = t(
  '{{nome_cliente}} plan changed to {{plano}}',
  'Hi {{nome_admin}}',
  'Plan updated',
  "{{nome_cliente}}'s plan switched to {{plano}}. Changes take effect on the next billing cycle. Review the limits to make sure your current usage fits the new plan.",
  'View details',
);
const tpl_3_12_down_es = t(
  'Plan de {{nome_cliente}} cambiado a {{plano}}',
  'Hola, {{nome_admin}}',
  'Plan actualizado',
  'El plan de {{nome_cliente}} pasó a {{plano}}. Los cambios entran en vigor en el próximo ciclo de cobranza. Revisa los límites para asegurarte de que el uso actual cabe en el nuevo plan.',
  'Ver detalles',
);

const tpl_3_13_pt = t(
  'Renovação automática em 7 dias',
  'Olá, {{nome_admin}}',
  'Renovação programada',
  'Em {{data_expiracao}} vamos cobrar {{moeda}} {{valor}} no cartão final {{ultimos_4_cartao}} para renovar o plano {{plano}} da {{nome_cliente}}. Se quiser ajustar plano ou método de pagamento, faça antes dessa data.',
  'Gerenciar assinatura',
);
const tpl_3_13_en = t(
  'Auto-renewal in 7 days',
  'Hi {{nome_admin}}',
  'Renewal scheduled',
  "On {{data_expiracao}} we'll charge {{moeda}} {{valor}} to the card ending in {{ultimos_4_cartao}} to renew the {{plano}} plan for {{nome_cliente}}. If you want to change plan or payment method, do it before that date.",
  'Manage subscription',
);
const tpl_3_13_es = t(
  'Renovación automática en 7 días',
  'Hola, {{nome_admin}}',
  'Renovación programada',
  'El {{data_expiracao}} cobraremos {{moeda}} {{valor}} en la tarjeta terminada en {{ultimos_4_cartao}} para renovar el plan {{plano}} de {{nome_cliente}}. Si quieres ajustar el plan o el método de pago, hazlo antes de esa fecha.',
  'Gestionar suscripción',
);

const tpl_3_14_pt = t(
  'Acesso da {{nome_cliente}} reativado',
  'Olá, {{nome_admin}}',
  'Bem-vindo(a) de volta',
  'Recebemos seu pagamento e o acesso da {{nome_cliente}} à Flint foi reativado. Pesquisas, personas e o radar voltam a ficar disponíveis em poucos minutos.',
  'Voltar ao painel',
);
const tpl_3_14_en = t(
  '{{nome_cliente}} access restored',
  'Hi {{nome_admin}}',
  'Welcome back',
  "We got your payment and {{nome_cliente}}'s access to Flint is restored. Studies, personas, and the radar will be back online in a few minutes.",
  'Back to dashboard',
);
const tpl_3_14_es = t(
  'Acceso de {{nome_cliente}} reactivado',
  'Hola, {{nome_admin}}',
  'Bienvenido/a de vuelta',
  'Recibimos tu pago y el acceso de {{nome_cliente}} a Flint se reactivó. Estudios, personas y el radar vuelven a estar disponibles en unos minutos.',
  'Volver al panel',
);

// ─────────────────────────────────────────────────────────────────────
// Categoria 4 — Permissões (4.1)
// ─────────────────────────────────────────────────────────────────────

const tpl_4_1_pt = t(
  'Você agora é admin da {{nome_cliente}}',
  'Olá, {{nome_destinatario}}',
  'Suas permissões mudaram',
  '{{nome_admin}} promoveu você a admin da {{nome_cliente}} na Flint. A partir de agora você pode convidar membros, configurar pilares e gerenciar a conta. Use com responsabilidade.',
  'Ver painel de admin',
);
const tpl_4_1_en = t(
  "You're now an admin on {{nome_cliente}}",
  'Hi {{nome_destinatario}}',
  'Your permissions changed',
  '{{nome_admin}} promoted you to admin on {{nome_cliente}} in Flint. You can now invite members, set up pillars, and manage the account. Use it wisely.',
  'Open admin panel',
);
const tpl_4_1_es = t(
  'Ahora eres admin de {{nome_cliente}}',
  'Hola, {{nome_destinatario}}',
  'Tus permisos cambiaron',
  '{{nome_admin}} te promovió a admin de {{nome_cliente}} en Flint. A partir de ahora puedes invitar miembros, configurar pilares y gestionar la cuenta. Úsalo con responsabilidad.',
  'Abrir panel de admin',
);

// ─────────────────────────────────────────────────────────────────────
// Mapa final
// ─────────────────────────────────────────────────────────────────────

export const EMAIL_TEMPLATE_DEFAULTS: EmailTemplatesByScenario = {
  // Onboarding — variantes SSO MJV (`onboarding.reminder.sso`,
  // `onboarding.invite.revoked-sso`) ficaram fora do MVP; ver
  // catálogo MVP — variantes específicas para perfis MJV virão em iteração futura.
  'onboarding.reminder.password': { 'pt-BR': tpl_1_4_default_pt, en: tpl_1_4_default_en, es: tpl_1_4_default_es },
  'onboarding.invite.revoked': { 'pt-BR': tpl_1_5_default_pt, en: tpl_1_5_default_en, es: tpl_1_5_default_es },
  'onboarding.invite.accepted': { 'pt-BR': tpl_1_6_pt, en: tpl_1_6_en, es: tpl_1_6_es },

  // Segurança — texto idêntico pros perfis aplicáveis (admin/user/mjv);
  // perfil cai pra metadata (badges) e não para storage.
  'auth.password.reset': { 'pt-BR': tpl_2_1_pt, en: tpl_2_1_en, es: tpl_2_1_es },
  'auth.password.changed': { 'pt-BR': tpl_2_2_pt, en: tpl_2_2_en, es: tpl_2_2_es },
  'auth.password.temp-expiring': { 'pt-BR': tpl_2_3_pt, en: tpl_2_3_en, es: tpl_2_3_es },
  'auth.email.verify': { 'pt-BR': tpl_2_4_pt, en: tpl_2_4_en, es: tpl_2_4_es },
  'auth.session.suspicious-login': { 'pt-BR': tpl_2_5_pt, en: tpl_2_5_en, es: tpl_2_5_es },
  'auth.account.locked': { 'pt-BR': tpl_2_6_pt, en: tpl_2_6_en, es: tpl_2_6_es },
  'auth.2fa.enabled': { 'pt-BR': tpl_2_7_on_pt, en: tpl_2_7_on_en, es: tpl_2_7_on_es },
  'auth.2fa.disabled': { 'pt-BR': tpl_2_7_off_pt, en: tpl_2_7_off_en, es: tpl_2_7_off_es },

  // Billing — só admin recebe, então sem ambiguidade.
  'billing.invoice.overdue.d1': { 'pt-BR': tpl_3_1_pt, en: tpl_3_1_en, es: tpl_3_1_es },
  'billing.invoice.overdue.d7': { 'pt-BR': tpl_3_2_pt, en: tpl_3_2_en, es: tpl_3_2_es },
  'billing.invoice.overdue.d14': { 'pt-BR': tpl_3_3_pt, en: tpl_3_3_en, es: tpl_3_3_es },
  'billing.account.suspended': { 'pt-BR': tpl_3_4_pt, en: tpl_3_4_en, es: tpl_3_4_es },
  'billing.payment.confirmed': { 'pt-BR': tpl_3_5_pt, en: tpl_3_5_en, es: tpl_3_5_es },
  'billing.payment.failed': { 'pt-BR': tpl_3_6_pt, en: tpl_3_6_en, es: tpl_3_6_es },
  'billing.card.expiring': { 'pt-BR': tpl_3_7_pt, en: tpl_3_7_en, es: tpl_3_7_es },
  'billing.trial.d-7': { 'pt-BR': tpl_3_8_pt, en: tpl_3_8_en, es: tpl_3_8_es },
  'billing.trial.d-3': { 'pt-BR': tpl_3_9_pt, en: tpl_3_9_en, es: tpl_3_9_es },
  'billing.trial.d-1': { 'pt-BR': tpl_3_10_pt, en: tpl_3_10_en, es: tpl_3_10_es },
  'billing.trial.expired': { 'pt-BR': tpl_3_11_pt, en: tpl_3_11_en, es: tpl_3_11_es },
  'billing.plan.upgraded': { 'pt-BR': tpl_3_12_up_pt, en: tpl_3_12_up_en, es: tpl_3_12_up_es },
  'billing.plan.downgraded': { 'pt-BR': tpl_3_12_down_pt, en: tpl_3_12_down_en, es: tpl_3_12_down_es },
  'billing.subscription.renewal-scheduled': { 'pt-BR': tpl_3_13_pt, en: tpl_3_13_en, es: tpl_3_13_es },
  'billing.account.reactivated': { 'pt-BR': tpl_3_14_pt, en: tpl_3_14_en, es: tpl_3_14_es },

  // Permissões / cargo
  'permissions.customer_admin.promoted': { 'pt-BR': tpl_4_1_pt, en: tpl_4_1_en, es: tpl_4_1_es },

  // Permissões granulares (decisão C1: workspace_added e feature_revoked aplicam
  // só a customer-member; mjv-member tem feature sempre ativa em v1)
  'permissions.workspace_added.customer_member': {
    'pt-BR': t(
      'Você foi adicionado(a) a um workspace na Flint',
      'Olá, {{nome_destinatario}}',
      'Novo workspace disponível',
      '{{nome_admin}} te adicionou ao workspace {{nome_workspace}} na {{nome_cliente}}. Você já pode acessar artefatos, rodar chat contextual e contribuir com novos materiais.',
      'Abrir workspace',
    ),
    en: t(
      'You were added to a workspace on Flint',
      'Hi {{nome_destinatario}}',
      'New workspace available',
      '{{nome_admin}} added you to the workspace {{nome_workspace}} on {{nome_cliente}}. You can now access artifacts, run contextual chat, and contribute new material.',
      'Open workspace',
    ),
    es: t(
      'Fuiste agregado(a) a un workspace en Flint',
      'Hola, {{nome_destinatario}}',
      'Nuevo workspace disponible',
      '{{nome_admin}} te agregó al workspace {{nome_workspace}} en {{nome_cliente}}. Ya puedes acceder a artefactos, usar el chat contextual y aportar material nuevo.',
      'Abrir workspace',
    ),
  },
  'permissions.feature_revoked.customer_member': {
    'pt-BR': t(
      'Acesso a uma funcionalidade foi desativado',
      'Olá, {{nome_destinatario}}',
      'Funcionalidade indisponível',
      '{{nome_admin}} desativou seu acesso a {{nome_feature}} na {{nome_cliente}}. Você continua com as demais funcionalidades. Se isso foi engano, fale com o admin do seu workspace.',
      '',
    ),
    en: t(
      'Access to a feature was disabled',
      'Hi {{nome_destinatario}}',
      'Feature unavailable',
      '{{nome_admin}} disabled your access to {{nome_feature}} on {{nome_cliente}}. Other features are still available. If this was a mistake, reach out to your workspace admin.',
      '',
    ),
    es: t(
      'Se desactivó el acceso a una funcionalidad',
      'Hola, {{nome_destinatario}}',
      'Funcionalidad no disponible',
      '{{nome_admin}} desactivó tu acceso a {{nome_feature}} en {{nome_cliente}}. Las demás funcionalidades siguen disponibles. Si fue un error, contacta al admin de tu workspace.',
      '',
    ),
  },
  'permissions.tenant_assigned.mjv_member': {
    'pt-BR': t(
      'Novo cliente atribuído ao seu escopo',
      'Olá, {{nome_destinatario}}',
      'Novo cliente disponível',
      '{{nome_admin}} atribuiu {{nome_cliente}} ao seu escopo de trabalho na Flint. Você agora pode acessar workspaces e artefatos desse cliente como membro MJV.',
      'Abrir cliente',
    ),
    en: t(
      'New client added to your scope',
      'Hi {{nome_destinatario}}',
      'New client available',
      '{{nome_admin}} added {{nome_cliente}} to your working scope on Flint. You can now access this client\'s workspaces and artifacts as an MJV member.',
      'Open client',
    ),
    es: t(
      'Nuevo cliente agregado a tu alcance',
      'Hola, {{nome_destinatario}}',
      'Nuevo cliente disponible',
      '{{nome_admin}} agregó {{nome_cliente}} a tu alcance de trabajo en Flint. Ahora puedes acceder a los workspaces y artefactos de ese cliente como miembro MJV.',
      'Abrir cliente',
    ),
  },

  // 4.2 — Conta de usuário reativada (cliente).
  // Espelho positivo de feature_revoked. Desativar não dispara e-mail; reativar sim.
  // Permissões anteriores voltam tal como estavam antes da desativação.
  'permissions.account.reactivated': {
    'pt-BR': t(
      'Seu acesso à {{nome_cliente}} foi reativado',
      'Olá, {{nome_destinatario}}',
      'Acesso reativado',
      '{{nome_admin}} reativou seu acesso à {{nome_cliente}} na Flint. Suas permissões anteriores voltam a valer e você já pode entrar pelo painel.',
      'Voltar ao painel',
    ),
    en: t(
      'Your access to {{nome_cliente}} is back',
      'Hi {{nome_destinatario}}',
      'Access restored',
      '{{nome_admin}} restored your access to {{nome_cliente}} on Flint. Your previous permissions are back and you can sign in from the dashboard.',
      'Back to dashboard',
    ),
    es: t(
      'Tu acceso a {{nome_cliente}} se reactivó',
      'Hola, {{nome_destinatario}}',
      'Acceso reactivado',
      '{{nome_admin}} reactivó tu acceso a {{nome_cliente}} en Flint. Tus permisos anteriores vuelven a estar activos y ya puedes entrar desde el panel.',
      'Volver al panel',
    ),
  },
  'permissions.account.reactivated.mjv_member': {
    'pt-BR': t(
      'Seu acesso MJV à Flint foi reativado',
      'Olá, {{nome_destinatario}}',
      'Acesso reativado',
      '{{nome_admin}} reativou seu acesso MJV à Flint. Você já pode entrar com sua conta @mjv.com.br e voltar aos clientes do seu escopo.',
      'Entrar com Google',
    ),
    en: t(
      'Your MJV access to Flint is back',
      'Hi {{nome_destinatario}}',
      'Access restored',
      '{{nome_admin}} restored your MJV access to Flint. You can sign in with your @mjv.com.br account and get back to the clients in your scope.',
      'Sign in with Google',
    ),
    es: t(
      'Tu acceso MJV a Flint se reactivó',
      'Hola, {{nome_destinatario}}',
      'Acceso reactivado',
      '{{nome_admin}} reactivó tu acceso MJV a Flint. Ya puedes entrar con tu cuenta @mjv.com.br y volver a los clientes de tu alcance.',
      'Entrar con Google',
    ),
  },
};

const EMPTY_TEMPLATE: EmailTemplate = {
  subject: '',
  greeting: '',
  title: '',
  body: '',
  cta_label: '',
};

/**
 * Lookup com fallback: retorna o default se existir; senão um template
 * vazio (cenários sem default ainda — ex.: traduções pendentes).
 */
export function getDefaultTemplate(
  scenarioId: string,
  locale: EmailLocale,
): EmailTemplate {
  const byLocale = EMAIL_TEMPLATE_DEFAULTS[scenarioId];
  if (!byLocale) return EMPTY_TEMPLATE;
  return byLocale[locale] ?? EMPTY_TEMPLATE;
}

function escapeHtml(str: string): string {
  return str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * Converte o template estruturado em HTML renderizável pelo Tiptap.
 * Saudação vira <p>, título vira <h2>, corpo vira parágrafos (split por
 * linhas em branco). Variáveis {{...}} permanecem como texto puro.
 */
function composeBodyHtml(t: EmailTemplate): string {
  const parts: string[] = [];
  if (t.greeting) parts.push(`<p>${escapeHtml(t.greeting)}</p>`);
  if (t.title) parts.push(`<h2>${escapeHtml(t.title)}</h2>`);
  if (t.body) {
    t.body.split(/\n\n+/).forEach((para) => {
      const trimmed = para.trim();
      if (trimmed) {
        parts.push(`<p>${escapeHtml(trimmed).replaceAll('\n', '<br />')}</p>`);
      }
    });
  }
  return parts.join('');
}

/**
 * Mensagem default no formato armazenado (subject + body_html + cta).
 */
export function getDefaultMessage(scenarioId: string, locale: EmailLocale): EmailMessage {
  const t = getDefaultTemplate(scenarioId, locale);
  return {
    subject: t.subject,
    body_html: composeBodyHtml(t),
    cta_label: t.cta_label,
  };
}
