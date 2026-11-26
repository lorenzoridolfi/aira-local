import { describe, expect, it } from 'vitest';
import {
  assertAzpOrAud,
  azpAllowed,
  deriveAuthHeaders,
  extractNativeRoles,
  isPublicPath,
  parseAllowlist,
  resolveIssuer,
  stripBasePath,
  type ClientClaims,
} from '../plugins/auth.helpers.js';

const CLIENT = 'nest-app';

describe('assertAzpOrAud', () => {
  it('aceita quando azp === clientId', () => {
    expect(assertAzpOrAud({ azp: CLIENT }, CLIENT)).toBe(true);
  });

  it('aceita quando aud (string) === clientId', () => {
    expect(assertAzpOrAud({ aud: CLIENT }, CLIENT)).toBe(true);
  });

  it('aceita quando aud (array) contém clientId', () => {
    expect(assertAzpOrAud({ aud: ['account', CLIENT] }, CLIENT)).toBe(true);
  });

  it('aceita azp correto mesmo com aud sem o client', () => {
    expect(assertAzpOrAud({ azp: CLIENT, aud: ['account'] }, CLIENT)).toBe(true);
  });

  it('rejeita quando azp e aud não batem (string)', () => {
    expect(assertAzpOrAud({ azp: 'outro', aud: 'account' }, CLIENT)).toBe(false);
  });

  it('rejeita quando aud (array) não contém clientId', () => {
    expect(assertAzpOrAud({ aud: ['account', 'realm-management'] }, CLIENT)).toBe(false);
  });

  it('rejeita quando não há azp nem aud', () => {
    expect(assertAzpOrAud({}, CLIENT)).toBe(false);
  });
});

describe('extractNativeRoles', () => {
  it('retorna roles presentes apenas em realm_access', () => {
    const claims: ClientClaims = {
      realm_access: { roles: ['mjv-admin', 'mjv-member'] },
    };
    expect(extractNativeRoles(claims, CLIENT)).toEqual(['mjv-admin', 'mjv-member']);
  });

  it('retorna roles presentes apenas em resource_access[clientId]', () => {
    const claims: ClientClaims = {
      resource_access: { [CLIENT]: { roles: ['mjv-admin'] } },
    };
    expect(extractNativeRoles(claims, CLIENT)).toEqual(['mjv-admin']);
  });

  it('retorna a união DEDUPLICADA de realm_access e resource_access', () => {
    const claims: ClientClaims = {
      realm_access: { roles: ['mjv-admin', 'shared'] },
      resource_access: { [CLIENT]: { roles: ['shared', 'mjv-member'] } },
    };
    expect(extractNativeRoles(claims, CLIENT)).toEqual(['mjv-admin', 'shared', 'mjv-member']);
  });

  it('ignora roles sob outro client na união', () => {
    const claims: ClientClaims = {
      realm_access: { roles: ['mjv-admin'] },
      resource_access: { 'other-client': { roles: ['outra'] } },
    };
    expect(extractNativeRoles(claims, CLIENT)).toEqual(['mjv-admin']);
  });

  it('retorna [] quando não há roles em nenhuma fonte', () => {
    expect(extractNativeRoles({}, CLIENT)).toEqual([]);
  });
});

describe('azpAllowed', () => {
  it('aceita quando azp está na allowlist', () => {
    expect(azpAllowed({ azp: CLIENT }, ['account', CLIENT])).toBe(true);
  });

  it('aceita quando aud (string) está na allowlist', () => {
    expect(azpAllowed({ aud: CLIENT }, [CLIENT])).toBe(true);
  });

  it('aceita quando aud (array) intersecta a allowlist', () => {
    expect(azpAllowed({ aud: ['account', CLIENT] }, ['realm', CLIENT])).toBe(true);
  });

  it('rejeita quando azp e aud não intersectam a allowlist', () => {
    expect(azpAllowed({ azp: 'outro', aud: ['account'] }, [CLIENT])).toBe(false);
  });

  it('rejeita quando não há azp nem aud', () => {
    expect(azpAllowed({}, [CLIENT])).toBe(false);
  });

  it('rejeita contra allowlist vazia', () => {
    expect(azpAllowed({ azp: CLIENT, aud: [CLIENT] }, [])).toBe(false);
  });
});

describe('resolveIssuer', () => {
  it('monta o issuer a partir do publicUrl quando presente', () => {
    expect(resolveIssuer('https://kc.example.com', 'http://base', 'MJV')).toBe(
      'https://kc.example.com/realms/MJV'
    );
  });

  it('remove a barra final do publicUrl', () => {
    expect(resolveIssuer('https://kc.example.com/', 'http://base', 'MJV')).toBe(
      'https://kc.example.com/realms/MJV'
    );
  });

  it('cai no baseUrl quando publicUrl é undefined', () => {
    expect(resolveIssuer(undefined, 'http://base:8080', 'MJV')).toBe(
      'http://base:8080/realms/MJV'
    );
  });

  it('remove a barra final do baseUrl no fallback', () => {
    expect(resolveIssuer(undefined, 'http://base:8080/', 'MJV')).toBe(
      'http://base:8080/realms/MJV'
    );
  });
});

describe('parseAllowlist', () => {
  it('faz split, trim e remove vazios', () => {
    expect(parseAllowlist(' nest-app , web-app ,, ')).toEqual(['nest-app', 'web-app']);
  });

  it('retorna [] para string vazia', () => {
    expect(parseAllowlist('')).toEqual([]);
  });

  it('retorna [] quando só há vírgulas e espaços', () => {
    expect(parseAllowlist(' , , ')).toEqual([]);
  });
});

describe('stripBasePath', () => {
  it('é no-op quando basePath vazio', () => {
    expect(stripBasePath('/auth/google', '')).toBe('/auth/google');
  });

  it('remove o prefixo de um path com segmento completo', () => {
    expect(stripBasePath('/api/auth/google', '/api')).toBe('/auth/google');
  });

  it('aceita basePath sem barra inicial', () => {
    expect(stripBasePath('/api/auth/google', 'api')).toBe('/auth/google');
  });

  it('aceita basePath com barras nas pontas', () => {
    expect(stripBasePath('/api/auth/google', '/api/')).toBe('/auth/google');
  });

  it('preserva a querystring', () => {
    expect(stripBasePath('/api/auth/google?x=1', '/api')).toBe('/auth/google?x=1');
  });

  it('mapeia o prefixo exato para a raiz', () => {
    expect(stripBasePath('/api', '/api')).toBe('/');
  });

  it('mapeia o prefixo exato com querystring para a raiz', () => {
    expect(stripBasePath('/api?x=1', '/api')).toBe('/?x=1');
  });

  it('NÃO remove quando o prefixo não é segmento completo (/apixyz)', () => {
    expect(stripBasePath('/apixyz/auth', '/api')).toBe('/apixyz/auth');
  });

  it('não altera URLs que não começam com o prefixo', () => {
    expect(stripBasePath('/auth/google', '/api')).toBe('/auth/google');
  });

  it('suporta prefixo de múltiplos segmentos (stage)', () => {
    expect(stripBasePath('/prod/auth/google', '/prod')).toBe('/auth/google');
  });

  it('basePath composto só de barras é no-op (sem custo quadrático no trim)', () => {
    expect(stripBasePath('/auth/google', '/////')).toBe('/auth/google');
  });
});

describe('isPublicPath', () => {
  it('libera /health', () => {
    expect(isPublicPath('/health')).toBe(true);
  });

  it('libera /health/ready', () => {
    expect(isPublicPath('/health/ready')).toBe(true);
  });

  it('libera /auth exato', () => {
    expect(isPublicPath('/auth')).toBe(true);
  });

  it('libera /auth/google', () => {
    expect(isPublicPath('/auth/google')).toBe(true);
  });

  it('libera /auth/google/verify', () => {
    expect(isPublicPath('/auth/google/verify')).toBe(true);
  });

  it('ignora a querystring ao decidir', () => {
    expect(isPublicPath('/auth/google?foo=bar')).toBe(true);
  });

  it('NÃO libera /authxyz (não é segmento /auth)', () => {
    expect(isPublicPath('/authxyz')).toBe(false);
  });

  it('NÃO libera rotas protegidas', () => {
    expect(isPublicPath('/app/users')).toBe(false);
    expect(isPublicPath('/personas/quali')).toBe(false);
  });

  it('libera GET /personas/grupos/stream (autenticado por ticket, não JWT)', () => {
    expect(isPublicPath('/personas/grupos/stream')).toBe(true);
  });

  it('libera /personas/grupos/stream com querystring de ticket', () => {
    expect(isPublicPath('/personas/grupos/stream?ticket=abc123')).toBe(true);
  });

  it('NÃO libera /personas/grupos/stream/ticket (emissão de ticket exige JWT normal)', () => {
    expect(isPublicPath('/personas/grupos/stream/ticket')).toBe(false);
  });

  it('libera GET /personas/gerar-direto/stream (autenticado por ticket, não JWT)', () => {
    expect(isPublicPath('/personas/gerar-direto/stream')).toBe(true);
  });

  it('libera /personas/gerar-direto/stream com querystring de ticket', () => {
    expect(isPublicPath('/personas/gerar-direto/stream?ticket=abc123')).toBe(true);
  });

  it('NÃO libera /personas/gerar-direto/ticket (emissão de ticket exige JWT normal)', () => {
    expect(isPublicPath('/personas/gerar-direto/ticket')).toBe(false);
  });

  it('libera GET /squad/sessions/{id}/stream (autenticado por ticket, não JWT)', () => {
    expect(isPublicPath('/squad/sessions/e68cc29e7afd/stream')).toBe(true);
    expect(isPublicPath('/squad/sessions/e68cc29e7afd/stream?ticket=abc123')).toBe(true);
  });

  it('NÃO libera /squad/sessions/{id}/stream/ticket (emissão de ticket exige JWT normal)', () => {
    expect(isPublicPath('/squad/sessions/e68cc29e7afd/stream/ticket')).toBe(false);
  });

  it('NÃO libera outras rotas /squad (catálogo, sessões) — seguem exigindo JWT', () => {
    expect(isPublicPath('/squad/catalog/experts')).toBe(false);
    expect(isPublicPath('/squad/sessions')).toBe(false);
    expect(isPublicPath('/squad/sessions/e68cc29e7afd')).toBe(false);
  });

  it('libera GET /squad/v2/sessions/{id}/stream (motor v2, mesmo ticket)', () => {
    expect(isPublicPath('/squad/v2/sessions/e68cc29e7afd/stream')).toBe(true);
    expect(isPublicPath('/squad/v2/sessions/e68cc29e7afd/stream?ticket=abc123')).toBe(true);
  });

  it('NÃO libera as demais rotas da v2 (criação e emissão de ticket exigem JWT)', () => {
    expect(isPublicPath('/squad/v2/sessions/e68cc29e7afd/stream/ticket')).toBe(false);
    expect(isPublicPath('/squad/v2/sessions')).toBe(false);
  });

  it('libera GET /squad/v1/session/{id}/stream (sessão do v4, ticket)', () => {
    const id = '01a1212a-8ff4-7973-80e4-348169497ec3';
    expect(isPublicPath(`/squad/v1/session/${id}/stream`)).toBe(true);
    expect(isPublicPath(`/squad/v1/session/${id}/stream?ticket=abc123`)).toBe(true);
  });

  it('NÃO libera as demais rotas da sessão do v4 (criar, cancelar e emitir ticket exigem JWT)', () => {
    const id = '01a1212a-8ff4-7973-80e4-348169497ec3';
    expect(isPublicPath('/squad/v1/session')).toBe(false);
    expect(isPublicPath(`/squad/v1/session/${id}/stream/ticket`)).toBe(false);
    expect(isPublicPath(`/squad/v1/session/${id}/cancel`)).toBe(false);
    expect(isPublicPath('/squad/v1/session/a/b/stream')).toBe(false);
  });

  it('libera GET /squad/v1/rag/attachments/{id}/events (progresso do anexo, ticket)', () => {
    const id = '01a1212a-8ff4-7973-80e4-348169497ec3';
    expect(isPublicPath(`/squad/v1/rag/attachments/${id}/events`)).toBe(true);
    expect(isPublicPath(`/squad/v1/rag/attachments/${id}/events?ticket=abc123`)).toBe(true);
  });

  it('NÃO libera o upload nem a emissão do ticket do anexo (exigem JWT)', () => {
    const id = '01a1212a-8ff4-7973-80e4-348169497ec3';
    expect(isPublicPath('/squad/v1/rag/attachments')).toBe(false);
    expect(isPublicPath('/squad/v1/rag/attachments?filename=a.pdf')).toBe(false);
    expect(isPublicPath(`/squad/v1/rag/attachments/${id}/events/ticket`)).toBe(false);
    expect(isPublicPath('/squad/v1/rag/attachments/a/b/events')).toBe(false);
    expect(isPublicPath(`/squad/v1/rag/documents/${id}`)).toBe(false);
  });
});

describe('deriveAuthHeaders', () => {
  it('extrai roles do resource_access do client e gera CSV', () => {
    const claims: ClientClaims = {
      resource_access: { [CLIENT]: { roles: ['mjv-admin', 'mjv-member'] } },
    };
    const headers = deriveAuthHeaders(claims, CLIENT);
    expect(headers['x-app-roles']).toBe('mjv-admin,mjv-member');
  });

  it('usa a união de realm_access e resource_access nas roles', () => {
    const claims: ClientClaims = {
      realm_access: { roles: ['mjv-admin', 'shared'] },
      resource_access: { [CLIENT]: { roles: ['shared', 'mjv-member'] } },
    };
    const headers = deriveAuthHeaders(claims, CLIENT);
    expect(headers['x-app-roles']).toBe('mjv-admin,shared,mjv-member');
  });

  it('extrai roles apenas de realm_access quando não há resource_access', () => {
    const claims: ClientClaims = {
      realm_access: { roles: ['mjv-admin'] },
    };
    const headers = deriveAuthHeaders(claims, CLIENT);
    expect(headers['x-app-roles']).toBe('mjv-admin');
  });

  it('omite x-app-roles quando não há roles', () => {
    const headers = deriveAuthHeaders({}, CLIENT);
    expect(headers['x-app-roles']).toBeUndefined();
    expect('x-app-roles' in headers).toBe(false);
  });

  it('ignora roles sob outro client', () => {
    const claims: ClientClaims = {
      resource_access: { 'other-client': { roles: ['mjv-admin'] } },
    };
    const headers = deriveAuthHeaders(claims, CLIENT);
    expect(headers['x-app-roles']).toBeUndefined();
  });

  it('usa o tenant_id do claim quando presente', () => {
    const headers = deriveAuthHeaders({ tenant_id: 'tenant-123' }, CLIENT);
    expect(headers['x-tenant-id']).toBe('tenant-123');
  });

  it('OMITE x-tenant-id quando o claim tenant_id está ausente', () => {
    // Regressão: o fallback carimbava 00000000-…-000000000000, um tenant que não
    // existe em public.tenants. A requisição seguia inteira e só a publicação de
    // consumo LLM batia em 404 — engolido pelo fail-open. Tenant não se inventa.
    const headers = deriveAuthHeaders({}, CLIENT);
    expect(headers['x-tenant-id']).toBeUndefined();
  });

  it('inclui x-user-name quando o claim name está presente', () => {
    const headers = deriveAuthHeaders({ name: 'Ana Silva' }, CLIENT);
    expect(headers['x-user-name']).toBe('Ana Silva');
  });

  it('omite x-user-name quando o claim name está ausente', () => {
    const headers = deriveAuthHeaders({}, CLIENT);
    expect(headers['x-user-name']).toBeUndefined();
    expect('x-user-name' in headers).toBe(false);
  });

  it('inclui x-user-sub quando o claim sub está presente', () => {
    const headers = deriveAuthHeaders({ sub: 'kc-uuid-123' }, CLIENT);
    expect(headers['x-user-sub']).toBe('kc-uuid-123');
  });

  it('omite x-user-sub quando o claim sub está ausente', () => {
    const headers = deriveAuthHeaders({}, CLIENT);
    expect(headers['x-user-sub']).toBeUndefined();
  });

  it('inclui x-user-email quando o claim email está presente', () => {
    const headers = deriveAuthHeaders({ email: 'user@mjv.com.br' }, CLIENT);
    expect(headers['x-user-email']).toBe('user@mjv.com.br');
  });

  it('omite x-user-email quando o claim email está ausente', () => {
    const headers = deriveAuthHeaders({}, CLIENT);
    expect(headers['x-user-email']).toBeUndefined();
  });
});

/**
 * Aceite de convite (CLA-US-03). Quem abre o link não tem conta, logo não tem
 * JWT: sem a isenção o gateway devolve 401 antes de a requisição chegar à
 * api-app, e o sintoma no front parece convite inválido quando é rota fechada.
 *
 * ⚠️ O prefixo `/app` é obrigatório nestes paths — ver
 * `invitations-public-path.spec.ts`, que mede isso contra o app de verdade em
 * vez de afirmar sobre a função isolada.
 */
describe('isPublicPath — aceite de convite', () => {
  const TOKEN = 'Xk3u1n0pQrStUvWxYz-_abcdefghijklmnopqrstuvwxyz012345';

  it('libera GET /app/invitations/:token', () => {
    expect(isPublicPath(`/app/invitations/${TOKEN}`)).toBe(true);
  });

  it('libera POST /app/invitations/:token/accept', () => {
    expect(isPublicPath(`/app/invitations/${TOKEN}/accept`)).toBe(true);
  });

  it('ignora a querystring', () => {
    expect(isPublicPath(`/app/invitations/${TOKEN}?locale=pt-BR`)).toBe(true);
  });

  // ⚠️ O ponto da âncora. Estas rotas listam, reenviam e revogam convites de uma
  // organização — são de quem administra, e precisam continuar exigindo JWT. Um
  // `startsWith('/app/invitations')` não as pegaria, mas trocar a regra por
  // qualquer coisa mais frouxa pegaria.
  it('NÃO libera as rotas administrativas de convite', () => {
    expect(isPublicPath('/app/admin/customers/cus-1/invitations')).toBe(false);
    expect(isPublicPath('/app/admin/customers/cus-1/invitations/inv-1/resend')).toBe(false);
    expect(isPublicPath('/app/admin/organization/invitations')).toBe(false);
  });

  it('NÃO libera segmento a mais nem a menos', () => {
    expect(isPublicPath('/app/invitations')).toBe(false);
    expect(isPublicPath(`/app/invitations/${TOKEN}/accept/extra`)).toBe(false);
    expect(isPublicPath(`/app/invitations/${TOKEN}/revoke`)).toBe(false);
  });

  it('NÃO libera prefixo parecido', () => {
    expect(isPublicPath(`/app/invitationsxyz/${TOKEN}`)).toBe(false);
    expect(isPublicPath(`/invitations/${TOKEN}`)).toBe(false);
  });
});
