export const APP_ROLES = ['mjv-admin', 'customer-admin', 'mjv-member', 'customer-member'] as const;
export type AppRole = (typeof APP_ROLES)[number];
