import { managedCustomerIdFactory } from '../managed-customer-id.decorator';
import type { ExecutionContext } from '@nestjs/common';

const TENANT = 'tenant-do-token';
const OUTRA_ORG = 'organizacao-da-url';

function makeContext(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

describe('managedCustomerIdFactory', () => {
  it('caller MJV: devolve o :customerId da rota', () => {
    const ctx = makeContext({
      headers: { 'x-tenant-id': TENANT },
      params: { customerId: OUTRA_ORG },
      user: { roles: ['mjv-admin'] },
    });

    expect(managedCustomerIdFactory(undefined, ctx)).toBe(OUTRA_ORG);
  });

  it('caller de cliente: ignora o :customerId e devolve o tenant do token', () => {
    const ctx = makeContext({
      headers: { 'x-tenant-id': TENANT },
      params: { customerId: OUTRA_ORG },
      user: { roles: ['customer-admin'] },
    });

    expect(managedCustomerIdFactory(undefined, ctx)).toBe(TENANT);
  });

  it('sem req.user: recai no x-app-roles, como faz o CustomerScopeGuard', () => {
    const ctx = makeContext({
      headers: { 'x-tenant-id': TENANT, 'x-app-roles': 'mjv-member, outra-role' },
      params: { customerId: OUTRA_ORG },
    });

    expect(managedCustomerIdFactory(undefined, ctx)).toBe(OUTRA_ORG);
  });

  it('sem roles em lugar nenhum: fail-closed no tenant do token', () => {
    const ctx = makeContext({
      headers: { 'x-tenant-id': TENANT },
      params: { customerId: OUTRA_ORG },
    });

    expect(managedCustomerIdFactory(undefined, ctx)).toBe(TENANT);
  });

  it('rota sem params (self-scoped): devolve o tenant do token', () => {
    const ctx = makeContext({
      headers: { 'x-tenant-id': TENANT },
      user: { roles: ['mjv-admin'] },
    });

    expect(managedCustomerIdFactory(undefined, ctx)).toBe(TENANT);
  });
});
