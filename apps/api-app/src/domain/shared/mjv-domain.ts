export const MJV_EMAIL_DOMAIN = 'mjv.com.br';

export function isMjvEmail(email: string): boolean {
  const domain = email.split('@')[1];
  return domain?.toLowerCase() === MJV_EMAIL_DOMAIN;
}
