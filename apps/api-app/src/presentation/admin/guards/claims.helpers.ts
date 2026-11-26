/**
 * Helpers puros, sem framework, para derivação de claims.
 */
import { APP_ROLES } from '../../../common/roles';

/**
 * Deriva a role administrativa primária a partir do conjunto de roles.
 * Precedência: `mjv-admin` > `customer-admin`. Retorna '' se nenhuma estiver presente.
 */
export function primaryAdminRole(roles: string[]): string {
  if (roles.includes(APP_ROLES[0])) return APP_ROLES[0]; // 'mjv-admin'
  if (roles.includes(APP_ROLES[1])) return APP_ROLES[1]; // 'customer-admin'
  return '';
}
