// Tipos compartilhados para o sistema de templates de e-mail.
// O modelo é (scenarioId, perfil, locale) → EmailTemplate.

export type EmailLocale = 'pt-BR' | 'en' | 'es';

// Perfil de destinatário alinhado ao role canônico (decisão C6 do design doc — ver
// D:\Git\.tasks\roles-fe-rendering-and-access-design.md §13 C6).
// mjv-admin é singleton, provisionado internamente — sem fluxo de e-mail aplicável.
export type EmailProfile = 'customer-admin' | 'customer-member' | 'mjv-member';

export interface EmailTemplate {
  subject: string;
  greeting: string;
  title: string;
  body: string;
  cta_label: string;
}

export const LOCALES: readonly EmailLocale[] = ['pt-BR', 'en', 'es'];

export const LOCALE_LABEL: Record<EmailLocale, string> = {
  'pt-BR': 'PT-BR',
  en: 'EN',
  es: 'ES',
};

export const EMAIL_PROFILES: readonly EmailProfile[] = [
  'customer-admin',
  'customer-member',
  'mjv-member',
];

export const PROFILE_LABEL: Record<EmailProfile, string> = {
  'customer-admin': 'Admin do cliente',
  'customer-member': 'Membro do cliente',
  'mjv-member': 'Membro MJV',
};

export function isEmailLocale(value: string | null | undefined): value is EmailLocale {
  return value === 'pt-BR' || value === 'en' || value === 'es';
}

export function isEmailProfile(value: string | null | undefined): value is EmailProfile {
  return (
    value === 'customer-admin' ||
    value === 'customer-member' ||
    value === 'mjv-member'
  );
}

// Storage do produto não é mais perfil-aware: cenários onde a copy
// realmente diverge por perfil (1.4, 1.5) têm scenarioIds separados
// (`.sso`), o que mantém o modelo (scenario × locale) → mensagem.

/**
 * Mensagem armazenada — formato pra rich editor (Tiptap):
 * - subject: linha do assunto (texto puro)
 * - body_html: HTML formatado renderizado pelo Tiptap (saudação + título + corpo
 *   misturados; o admin formata visualmente)
 * - cta_label: texto do botão de ação (vazio = e-mail informativo sem CTA)
 */
export interface EmailMessage {
  subject: string;
  body_html: string;
  cta_label: string;
}
