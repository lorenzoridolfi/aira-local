import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { parseRolesHeader } from '../guards/gateway-context.guard';
import { resolveManagedCustomerId } from '../managed-customer';

interface RequisicaoDeGestao {
  headers: Record<string, string | undefined>;
  params?: Record<string, string | undefined>;
  user?: { roles?: readonly string[] };
}

/**
 * Fábrica do `@ManagedCustomerId()`, exportada à parte pra ser testável sem
 * subir o Nest — mesmo padrão do `tenantIdFactory`.
 *
 * As roles saem de `req.user.roles` (populado pelo `GatewayContextGuard`), com
 * fallback pro `x-app-roles` — mesma cadeia do `CustomerScopeGuard`, pelo mesmo
 * motivo: em rota `@Public` o guard sai antes de popular o `req.user`, e sem o
 * fallback um `mjv-admin` perderia o drill-in.
 *
 * A decisão em si é a função pura `resolveManagedCustomerId`. Aqui só se lê a
 * requisição.
 */
export function managedCustomerIdFactory(
  _data: unknown,
  context: ExecutionContext,
): string {
  const req = context.switchToHttp().getRequest<RequisicaoDeGestao>();
  return resolveManagedCustomerId({
    roles: req.user?.roles ?? parseRolesHeader(req.headers['x-app-roles']),
    tenantId: req.headers['x-tenant-id'] ?? '',
    customerIdParam: req.params?.customerId,
  });
}

/**
 * Injeta a organização que a requisição de gestão de acesso administra.
 *
 * Substitui o `@Param('customerId')` nos handlers de gestão de membros: perfis
 * MJV seguem escopando pelo parâmetro da rota; perfis de cliente operam sempre
 * na própria organização, com o parâmetro ignorado.
 */
export const ManagedCustomerId = createParamDecorator(managedCustomerIdFactory);
