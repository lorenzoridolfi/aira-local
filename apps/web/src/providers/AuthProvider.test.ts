import { describe, it, expect } from 'vitest';
import * as AuthModule from './AuthProvider';
import { appRoleFromToken } from './AuthProvider';

// Regression test pro bug "module does not provide an export named 'useCanUseFeature'"
// AppSidebar e HomeView importam esses símbolos; se algum sumir, build/runtime quebra.
describe('AuthProvider — exports contract', () => {
  it.each([
    ['AuthProvider', 'function'],
    ['useAuth', 'function'],
    ['useIsMJV', 'function'],
    ['useCanUseFeature', 'function'],
  ] as const)('exporta %s como %s', (name, kind) => {
    expect(typeof (AuthModule as Record<string, unknown>)[name]).toBe(kind);
  });
});

// Monta um JWT fake (header.payload.signature) com o payload pedido. Só o payload
// importa para appRoleFromToken — header/assinatura são ignorados no decode.
function fakeJwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(payload)}.sig`;
}

describe('appRoleFromToken — deriva AppRole das roles nativas do Keycloak', () => {
  it('lê a role de realm_access.roles (caso mjv-admin)', () => {
    const token = fakeJwt({ realm_access: { roles: ['mjv-admin'] } });
    expect(appRoleFromToken(token)).toBe('mjv-admin');
  });

  it('ignora roles internas do Keycloak (offline_access, default-roles-*)', () => {
    const token = fakeJwt({
      realm_access: { roles: ['offline_access', 'uma_authorization', 'default-roles-aira', 'mjv-member'] },
    });
    expect(appRoleFromToken(token)).toBe('mjv-member');
  });

  it('admin vence member quando ambos presentes (prioridade)', () => {
    const token = fakeJwt({ realm_access: { roles: ['mjv-member', 'mjv-admin'] } });
    expect(appRoleFromToken(token)).toBe('mjv-admin');
  });

  it('também considera resource_access[client].roles (client roles)', () => {
    const token = fakeJwt({
      realm_access: { roles: ['default-roles-aira'] },
      resource_access: { 'nest-app': { roles: ['customer-admin'] } },
    });
    expect(appRoleFromToken(token)).toBe('customer-admin');
  });

  it("retorna '' quando o token não carrega nenhuma AppRole conhecida", () => {
    const token = fakeJwt({ realm_access: { roles: ['offline_access'] } });
    expect(appRoleFromToken(token)).toBe('');
  });
});
