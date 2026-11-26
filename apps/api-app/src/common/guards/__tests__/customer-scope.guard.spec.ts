import type { ExecutionContext } from '@nestjs/common';

import { CustomerScopeGuard } from '../customer-scope.guard';
import { tenantIdFactory } from '../../decorators/tenant-id.decorator';

const TENANT = 'tenant-do-token';
const CUSTOMER = 'cliente-selecionado';

interface ReqLike {
  headers: Record<string, string | undefined>;
  user?: { roles?: readonly string[] };
  tenantScope?: string;
}

/**
 * Monta um `ExecutionContext` falso — mesma forma dos specs do `RolesGuard` e do
 * `GatewayContextGuard`. `user` é omitido de propósito quando não informado, pra
 * simular a rota `@Public` (o `GatewayContextGuard` sai antes de popular).
 */
function ctx(
  headers: Record<string, string | undefined>,
  user?: { roles?: readonly string[] }
): { context: ExecutionContext; req: ReqLike } {
  const req: ReqLike = { headers, ...(user ? { user } : {}) };
  const context = {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { context, req };
}

describe('CustomerScopeGuard', () => {
  it('mjv-admin com x-customer-id: grava o cliente selecionado em req.tenantScope', () => {
    const { context, req } = ctx(
      { 'x-tenant-id': TENANT, 'x-customer-id': CUSTOMER },
      { roles: ['mjv-admin'] }
    );
    expect(new CustomerScopeGuard().canActivate(context)).toBe(true);
    expect(req.tenantScope).toBe(CUSTOMER);
  });

  it('mjv-member com x-customer-id: ignora o customer e grava o x-tenant-id', () => {
    const { context, req } = ctx(
      { 'x-tenant-id': TENANT, 'x-customer-id': CUSTOMER },
      { roles: ['mjv-member'] }
    );
    expect(new CustomerScopeGuard().canActivate(context)).toBe(true);
    expect(req.tenantScope).toBe(TENANT);
  });

  it('sem x-customer-id: o escopo é o próprio x-tenant-id', () => {
    const { context, req } = ctx({ 'x-tenant-id': TENANT }, { roles: ['mjv-admin'] });
    expect(new CustomerScopeGuard().canActivate(context)).toBe(true);
    expect(req.tenantScope).toBe(TENANT);
  });

  it('sem req.user (rota @Public): não quebra e libera a requisição', () => {
    const { context, req } = ctx({});
    expect(new CustomerScopeGuard().canActivate(context)).toBe(true);
    expect(req.tenantScope).toBeUndefined();
  });

  it('sem req.user: cai no fallback de x-app-roles pra resolver o escopo', () => {
    const { context, req } = ctx({
      'x-tenant-id': TENANT,
      'x-customer-id': CUSTOMER,
      'x-app-roles': 'mjv-admin,customer-admin',
    });
    expect(new CustomerScopeGuard().canActivate(context)).toBe(true);
    expect(req.tenantScope).toBe(CUSTOMER);
  });

  it('sem req.user e sem x-app-roles: não honra o customer forjado pelo front', () => {
    const { context, req } = ctx({ 'x-tenant-id': TENANT, 'x-customer-id': CUSTOMER });
    expect(new CustomerScopeGuard().canActivate(context)).toBe(true);
    expect(req.tenantScope).toBe(TENANT);
  });

  it('não autoriza: devolve true mesmo com roles vazias', () => {
    const { context } = ctx({ 'x-tenant-id': TENANT }, { roles: [] });
    expect(new CustomerScopeGuard().canActivate(context)).toBe(true);
  });
});

describe('@TenantId()', () => {
  it('devolve o req.tenantScope gravado pelo CustomerScopeGuard', () => {
    const { context, req } = ctx(
      { 'x-tenant-id': TENANT, 'x-customer-id': CUSTOMER },
      { roles: ['mjv-admin'] }
    );
    new CustomerScopeGuard().canActivate(context);
    expect(req.tenantScope).toBe(CUSTOMER);
    expect(tenantIdFactory(undefined, context)).toBe(CUSTOMER);
  });

  it('sem req.tenantScope: cai no header x-tenant-id', () => {
    const { context } = ctx({ 'x-tenant-id': TENANT, 'x-customer-id': CUSTOMER });
    expect(tenantIdFactory(undefined, context)).toBe(TENANT);
  });

  it('sem escopo e sem header: devolve undefined', () => {
    const { context } = ctx({});
    expect(tenantIdFactory(undefined, context)).toBeUndefined();
  });
});
