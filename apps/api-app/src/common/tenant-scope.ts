import type { AppRole } from './roles';

const MJV_ADMIN_ROLE: AppRole = 'mjv-admin';

export interface TenantScopeInput {
  /**
   * Roles do usuário, já em lista — o `GatewayContextGuard` popula `req.user.roles`
   * a partir do `x-app-roles` via `parseRolesHeader`.
   */
  roles?: readonly string[];
  /** `x-tenant-id`: derivado do JWT pelo gateway, portanto confiável. */
  tenantId: string;
  /** `x-customer-id`: o cliente SELECIONADO, enviado pelo próprio front. */
  customerId?: string;
}

/**
 * Resolve o tenant efetivo da requisição. Função pura: sem Nest, sem I/O.
 *
 * Só `mjv-admin` troca de cliente. O `x-app-roles` e o `x-tenant-id` são
 * re-derivados do JWT pelo gateway (que apaga os headers vindos do cliente),
 * mas o `x-customer-id` NÃO é: ele vem do front. Honrá-lo sem checar o papel
 * seria escalonamento de privilégio — qualquer usuário leria o inventário de
 * qualquer cliente só mandando um header.
 *
 * Assimetria deliberada em relação ao `_resolve_tenant_id` da api-personas
 * (que também deixa `mjv-member` trocar): honrar o member exigiria checar a
 * atribuição dele em `mjv_customer_assignments` a cada requisição. O lookup
 * existe — o `x-user-sub` É o `public.users.id` (o api-auth assina
 * `sub: user.id`), e o `ListCustomersUseCase` já recorta a lista por ele —, mas
 * estendê-lo a todos os controllers gateados é follow-up. Fail-closed não
 * regride nada — o member segue vendo o que já via.
 *
 * `customerId` vazio ou só espaços é tratado como ausente.
 */
export function resolveTenantScope({ roles, tenantId, customerId }: TenantScopeInput): string {
  const customer = customerId?.trim();
  if (customer && roles?.includes(MJV_ADMIN_ROLE)) {
    return customer;
  }
  return tenantId;
}
