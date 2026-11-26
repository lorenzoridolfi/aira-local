import { resolveTenantScope } from '../tenant-scope';

const TENANT = 'tenant-do-token';
const CUSTOMER = 'cliente-selecionado';

describe('resolveTenantScope', () => {
  it('mjv-admin com customer: o cliente selecionado vence o tenant do token', () => {
    expect(
      resolveTenantScope({ roles: ['mjv-admin'], tenantId: TENANT, customerId: CUSTOMER })
    ).toBe(CUSTOMER);
  });

  it('mjv-admin com customer vazio ou só espaços: trata como ausente e fica no tenant', () => {
    expect(resolveTenantScope({ roles: ['mjv-admin'], tenantId: TENANT, customerId: '' })).toBe(
      TENANT
    );
    expect(resolveTenantScope({ roles: ['mjv-admin'], tenantId: TENANT, customerId: '   ' })).toBe(
      TENANT
    );
  });

  it('mjv-admin sem customer: fica no tenant do token', () => {
    expect(resolveTenantScope({ roles: ['mjv-admin'], tenantId: TENANT })).toBe(TENANT);
    expect(
      resolveTenantScope({ roles: ['mjv-admin'], tenantId: TENANT, customerId: undefined })
    ).toBe(TENANT);
  });

  it('mjv-member com customer: IGNORA o customer (TD-2) e fica no tenant do token', () => {
    expect(
      resolveTenantScope({ roles: ['mjv-member'], tenantId: TENANT, customerId: CUSTOMER })
    ).toBe(TENANT);
  });

  it('customer-admin com customer: ignora o customer e fica no tenant do token', () => {
    expect(
      resolveTenantScope({ roles: ['customer-admin'], tenantId: TENANT, customerId: CUSTOMER })
    ).toBe(TENANT);
    expect(
      resolveTenantScope({ roles: ['customer-member'], tenantId: TENANT, customerId: CUSTOMER })
    ).toBe(TENANT);
  });

  it('sem roles (lista vazia ou ausente): ignora o customer e fica no tenant do token', () => {
    expect(resolveTenantScope({ roles: [], tenantId: TENANT, customerId: CUSTOMER })).toBe(TENANT);
    expect(resolveTenantScope({ tenantId: TENANT, customerId: CUSTOMER })).toBe(TENANT);
  });

  it('devolve o customer sem os espaços em volta', () => {
    expect(
      resolveTenantScope({ roles: ['mjv-admin'], tenantId: TENANT, customerId: `  ${CUSTOMER}  ` })
    ).toBe(CUSTOMER);
  });

  it('honra o mjv-admin mesmo acompanhado de outras roles', () => {
    expect(
      resolveTenantScope({
        roles: ['customer-member', 'mjv-admin'],
        tenantId: TENANT,
        customerId: CUSTOMER,
      })
    ).toBe(CUSTOMER);
  });
});
