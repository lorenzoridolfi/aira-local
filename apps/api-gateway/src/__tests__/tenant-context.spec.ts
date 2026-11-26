import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Sanitização + propagação de contexto (KCR-01/02/03). Emite tokens reais
 * (assinados com uma chave RSA local cuja pública é injetada em
 * `AUTH_JWT_PUBLIC_KEY`) e inspeciona os headers que chegariam ao upstream.
 *
 * `process.env` precisa ser populado ANTES do primeiro acesso a `env` (Proxy
 * lazy) e à importação dos plugins.
 */

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const PUBLIC_PEM = publicKey.export({ format: 'pem', type: 'spki' }) as string;

const ISSUER = 'http://localhost:3002';
process.env.AUTH_JWT_PUBLIC_KEY = PUBLIC_PEM;
process.env.AUTH_ISSUER = ISSUER;

const { authPlugin } = await import('../plugins/auth.js');
const { tenantContextPlugin } = await import('../plugins/tenant-context.js');
const { env } = await import('../config/env.js');

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function sign(payload: Record<string, unknown>): string {
  const header = { alg: 'RS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  // `tenant_id` no default: desde que o fallback do gateway foi removido, um token
  // autenticado sem o claim é recusado com 401. Estes testes são sobre sanitização e
  // propagação de header, não sobre ausência de tenant — quem exercita a ausência
  // passa `tenant_id: undefined` explicitamente.
  const body = {
    sub: 'user-1',
    iss: ISSUER,
    azp: 'aira-auth',
    aud: env.AUTH_AUDIENCE,
    tenant_id: 'tenant-padrao',
    iat: now,
    exp: now + 3600,
    ...payload,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(body))}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
  return `${signingInput}.${b64url(sig)}`;
}

describe('tenantContextPlugin sanitize + propagate (KCR-01/02/03)', () => {
  let app: FastifyInstance;
  let seen: Record<string, string | string[] | undefined>;


  beforeEach(async () => {
    seen = {};
    app = Fastify();
    await app.register(authPlugin);
    await app.register(tenantContextPlugin);
    app.get('/protected', async (request) => {
      seen = {
        'x-app-roles': request.headers['x-app-roles'],
        'x-app-role': request.headers['x-app-role'],
        'x-tenant-id': request.headers['x-tenant-id'],
        'x-internal-token': request.headers['x-internal-token'],
        'x-user-name': request.headers['x-user-name'],
        'x-user-sub': request.headers['x-user-sub'],
        'x-user-email': request.headers['x-user-email'],
        'x-customer-id': request.headers['x-customer-id'],
        'x-gateway-token': request.headers['x-gateway-token'],
      };
      return { ok: true };
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  function call(token: string, extraHeaders: Record<string, string> = {}) {
    return app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: `Bearer ${token}`, ...extraHeaders },
    });
  }

  it('propaga x-app-roles a partir de realm_access.roles (token da api-auth)', async () => {
    const token = sign({ realm_access: { roles: ['mjv-admin'] } });
    const res = await call(token);
    expect(res.statusCode).toBe(200);
    expect(seen['x-app-roles']).toBe('mjv-admin');
  });

  it('propaga x-app-roles a partir de resource_access[client].roles', async () => {
    const token = sign({ resource_access: { [env.KEYCLOAK_CLIENT_ID]: { roles: ['mjv-admin'] } } });
    const res = await call(token);
    expect(res.statusCode).toBe(200);
    expect(seen['x-app-roles']).toBe('mjv-admin');
  });

  it('remove x-app-roles forjado e omite o header quando não há roles', async () => {
    const token = sign({});
    const res = await call(token, { 'x-app-roles': 'mjv-admin' });
    expect(res.statusCode).toBe(200);
    expect(seen['x-app-roles']).toBeUndefined();
  });

  it('ignora roles sob um client diferente', async () => {
    const token = sign({ resource_access: { 'outro-client': { roles: ['mjv-admin'] } } });
    const res = await call(token);
    expect(res.statusCode).toBe(200);
    expect(seen['x-app-roles']).toBeUndefined();
  });

  it('nunca propaga x-app-role (singular) nem x-internal-token forjados', async () => {
    const token = sign({ app_role: 'mjv-admin', realm_access: { roles: ['mjv-member'] } });
    const res = await call(token, { 'x-app-role': 'mjv-admin', 'x-internal-token': 'forged' });
    expect(res.statusCode).toBe(200);
    expect(seen['x-app-role']).toBeUndefined();
    expect(seen['x-internal-token']).toBeUndefined();
    expect(seen['x-app-roles']).toBe('mjv-member');
  });

  it('RECUSA com 401 quando o claim não traz tenant_id, sem propagar header', async () => {
    // Antes respondia 200 carimbando um tenant inexistente. O upstream aceitava, e a
    // única coisa que quebrava era o ledger de consumo — em silêncio, por fail-open.
    const token = sign({ tenant_id: undefined });
    const res = await call(token);
    expect(res.statusCode).toBe(401);
    expect(seen['x-tenant-id']).toBeUndefined();
  });

  it('usa o tenant_id do claim quando presente', async () => {
    const token = sign({ tenant_id: 'tenant-xyz' });
    const res = await call(token);
    expect(res.statusCode).toBe(200);
    expect(seen['x-tenant-id']).toBe('tenant-xyz');
  });

  it('propaga x-user-name a partir do claim name do JWT', async () => {
    const token = sign({ name: 'Ana Silva' });
    const res = await call(token);
    expect(res.statusCode).toBe(200);
    expect(seen['x-user-name']).toBe('Ana Silva');
  });

  it('remove x-user-name forjado e omite quando claim name está ausente', async () => {
    const token = sign({});
    const res = await call(token, { 'x-user-name': 'forged' });
    expect(res.statusCode).toBe(200);
    expect(seen['x-user-name']).toBeUndefined();
  });

  it('propaga x-user-sub a partir do claim sub do JWT', async () => {
    const token = sign({ sub: 'kc-user-uuid' });
    const res = await call(token);
    expect(res.statusCode).toBe(200);
    expect(seen['x-user-sub']).toBe('kc-user-uuid');
  });

  it('remove x-user-sub forjado pelo cliente', async () => {
    const token = sign({ sub: 'real-sub' });
    const res = await call(token, { 'x-user-sub': 'forged-sub' });
    expect(res.statusCode).toBe(200);
    expect(seen['x-user-sub']).toBe('real-sub');
  });

  it('propaga x-user-email a partir do claim email do JWT', async () => {
    const token = sign({ email: 'user@mjv.com.br' });
    const res = await call(token);
    expect(res.statusCode).toBe(200);
    expect(seen['x-user-email']).toBe('user@mjv.com.br');
  });

  it('remove x-user-email forjado e omite quando claim email está ausente', async () => {
    const token = sign({});
    const res = await call(token, { 'x-user-email': 'forged@evil.com' });
    expect(res.statusCode).toBe(200);
    expect(seen['x-user-email']).toBeUndefined();
  });

  it('remove x-gateway-token forjado pelo cliente (prova de origem só vem do proxy)', async () => {
    const token = sign({});
    const res = await call(token, { 'x-gateway-token': 'forged-origin' });
    expect(res.statusCode).toBe(200);
    expect(seen['x-gateway-token']).toBeUndefined();
  });

  // x-customer-id é o customer atual selecionado (MJV cross-tenant). Não é derivado
  // do JWT — vem do TenantProvider do front e é VALIDADO no upstream (personas)
  // contra mjv_customer_assignments. Por isso o gateway o encaminha intacto.
  it('encaminha x-customer-id do cliente para o upstream (validado downstream)', async () => {
    const token = sign({ realm_access: { roles: ['mjv-admin'] } });
    const res = await call(token, { 'x-customer-id': 'cust-123' });
    expect(res.statusCode).toBe(200);
    expect(seen['x-customer-id']).toBe('cust-123');
  });
});
