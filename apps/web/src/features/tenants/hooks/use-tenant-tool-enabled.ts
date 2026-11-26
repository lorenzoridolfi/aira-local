import { useIsMJV } from '@/providers/AuthProvider';
import { useTenant } from '@/providers/TenantProvider';
import { useTenants } from './use-tenants';
import { resolveToolsEnabled } from '../tools-meta';
import type { TenantToolsEnabled } from '../types';

/**
 * Resolve se uma tool está habilitada no tenant corrente.
 *
 *  - mjv-*: retorna `true` (mjv opera cross-tenant; as homes /quali e /personas
 *    não são tenant-scoped pra eles).
 *  - demais: lê a tool no `tools_enabled` do tenant em `currentTenantId`
 *    (spec `ferramentas-so-no-tenant`: o plano não tem ferramentas). Chave
 *    ausente ou `tools_enabled` NULL = ligada (D-7), pelo `resolveToolsEnabled`.
 *    Default `true` quando o tenant não foi encontrado.
 */
export function useTenantToolEnabled(key: keyof TenantToolsEnabled): boolean {
  const isMJV = useIsMJV();
  const { currentTenantId } = useTenant();
  const { tenants } = useTenants();

  if (isMJV) return true;
  if (!currentTenantId) return true;

  const tenant = tenants.find((t) => t.id === currentTenantId);
  if (!tenant) return true;
  return resolveToolsEnabled(tenant.tools_enabled)[key] === true;
}
