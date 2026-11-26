import { resolveManagedCustomerId } from '../managed-customer';

const TENANT = 'tenant-do-token';
const OUTRA_ORG = 'organizacao-da-url';

describe('resolveManagedCustomerId', () => {
  it('mjv-admin: administra a organização apontada pelo parâmetro da rota', () => {
    expect(
      resolveManagedCustomerId({
        roles: ['mjv-admin'],
        tenantId: TENANT,
        customerIdParam: OUTRA_ORG,
      }),
    ).toBe(OUTRA_ORG);
  });

  it('mjv-member: administra a organização apontada pelo parâmetro da rota', () => {
    expect(
      resolveManagedCustomerId({
        roles: ['mjv-member'],
        tenantId: TENANT,
        customerIdParam: OUTRA_ORG,
      }),
    ).toBe(OUTRA_ORG);
  });

  it('customer-admin: o parâmetro da rota é ignorado — sempre a própria organização', () => {
    expect(
      resolveManagedCustomerId({
        roles: ['customer-admin'],
        tenantId: TENANT,
        customerIdParam: OUTRA_ORG,
      }),
    ).toBe(TENANT);
  });

  it('customer-member: o parâmetro da rota é ignorado — sempre a própria organização', () => {
    expect(
      resolveManagedCustomerId({
        roles: ['customer-member'],
        tenantId: TENANT,
        customerIdParam: OUTRA_ORG,
      }),
    ).toBe(TENANT);
  });

  it('sem roles: fail-closed no tenant do token', () => {
    expect(resolveManagedCustomerId({ tenantId: TENANT, customerIdParam: OUTRA_ORG })).toBe(TENANT);
    expect(
      resolveManagedCustomerId({ roles: [], tenantId: TENANT, customerIdParam: OUTRA_ORG }),
    ).toBe(TENANT);
  });

  it('caller MJV sem parâmetro, vazio ou só espaços: recai no tenant do token', () => {
    expect(resolveManagedCustomerId({ roles: ['mjv-admin'], tenantId: TENANT })).toBe(TENANT);
    expect(
      resolveManagedCustomerId({ roles: ['mjv-admin'], tenantId: TENANT, customerIdParam: '' }),
    ).toBe(TENANT);
    expect(
      resolveManagedCustomerId({ roles: ['mjv-admin'], tenantId: TENANT, customerIdParam: '   ' }),
    ).toBe(TENANT);
  });

  it('customer-admin que também carrega uma role MJV segue o perfil MJV', () => {
    // Não é combinação esperada em produção, mas fixa a semântica: a presença de
    // qualquer role MJV é o que habilita o parâmetro da rota.
    expect(
      resolveManagedCustomerId({
        roles: ['customer-admin', 'mjv-admin'],
        tenantId: TENANT,
        customerIdParam: OUTRA_ORG,
      }),
    ).toBe(OUTRA_ORG);
  });
});
