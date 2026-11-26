import { type AppRole } from '@aira/shared-types';

/**
 * Papéis usados pela api-auth, ancorados no enum compartilhado `AppRole`
 * de `@aira/shared-types` (fonte única da verdade). Não declarar literais
 * de papel soltos aqui — derive sempre de `AppRole`.
 */
export const ROLES = {
  MJV_USER: 'mjv-member',
  CUSTOMER_USER: 'customer-member',
} as const satisfies Record<string, AppRole>;

export type Role = (typeof ROLES)[keyof typeof ROLES];

/** Domínio reservado ao SSO Google. Não é permitido via login com senha. */
export const MJV_EMAIL_DOMAIN = '@mjv';

// Injection tokens para os ports (interfaces de domínio)
export const GOOGLE_AUTH_PORT = Symbol('IGoogleAuthPort');
export const APP_PROVISION_PORT = Symbol('IAppProvisionPort');
export const PASSWORD_RESET_TOKEN_PORT = Symbol('IPasswordResetTokenPort');
export const MAILER_PORT = Symbol('IMailerPort');
export const REFRESH_TOKEN_STORE_PORT = Symbol('IRefreshTokenStorePort');
export const CAPTCHA_PORT = Symbol('ICaptchaPort');
