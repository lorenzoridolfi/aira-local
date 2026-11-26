import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';

interface RequisicaoComEscopo {
  headers: Record<string, string | undefined>;
  tenantScope?: string;
}

/**
 * Fábrica do `@TenantId()`, exportada à parte pra ser testável sem subir o Nest.
 *
 * Prefere o `req.tenantScope` (gravado pelo `CustomerScopeGuard`, já com a troca
 * de cliente do `mjv-admin` aplicada) e cai no `x-tenant-id` cru quando a rota
 * não tem o guard — assim um controller sem o guard segue no tenant do token, e
 * não sem tenant nenhum.
 */
export function tenantIdFactory(_data: unknown, context: ExecutionContext): string | undefined {
  const req = context.switchToHttp().getRequest<RequisicaoComEscopo>();
  return req.tenantScope ?? req.headers['x-tenant-id'];
}

/** Injeta o tenant efetivo da requisição num parâmetro do handler. */
export const TenantId = createParamDecorator(tenantIdFactory);
