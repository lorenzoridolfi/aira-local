import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Testa a configuração do verificador do gateway sem a api-auth viva: gera um
 * par de chaves RSA local e injeta a chave pública em `AUTH_JWT_PUBLIC_KEY`
 * (validação offline RS256, sem JWKS). Os tokens são assinados manualmente.
 *
 * `process.env` precisa ser populado ANTES do primeiro acesso a `env` (Proxy
 * lazy) e à importação do plugin.
 */

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const PUBLIC_PEM = publicKey.export({ format: 'pem', type: 'spki' }) as string;

const ISSUER = 'http://localhost:3002';
process.env.AUTH_JWT_PUBLIC_KEY = PUBLIC_PEM;
process.env.AUTH_ISSUER = ISSUER;

const { authPlugin } = await import('../plugins/auth.js');
const { stripBasePath } = await import('../plugins/auth.helpers.js');
const { env } = await import('../config/env.js');

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

interface SignOpts {
  alg?: 'RS256' | 'HS256' | 'none';
  iss?: string;
  payload?: Record<string, unknown>;
}

function sign({ alg = 'RS256', iss = ISSUER, payload = {} }: SignOpts): string {
  const header = { alg, typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const body = {
    sub: 'user-1',
    iss,
    azp: 'aira-auth',
    aud: env.AUTH_AUDIENCE,
    iat: now,
    exp: now + 3600,
    ...payload,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(body))}`;

  if (alg === 'none') {
    return `${signingInput}.`;
  }
  if (alg === 'HS256') {
    const mac = crypto.createHmac('sha256', 'attacker-secret').update(signingInput).digest();
    return `${signingInput}.${b64url(mac)}`;
  }
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey);
  return `${signingInput}.${b64url(sig)}`;
}

describe('authPlugin verify (RS256 chave pública estática da api-auth)', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify();
    await app.register(authPlugin);
    app.get('/protected', async () => ({ ok: true }));
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  function call(token: string) {
    return app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: `Bearer ${token}` },
    });
  }

  it('aceita um token RS256 legítimo (iss/azp corretos)', async () => {
    const res = await call(sign({}));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('rejeita token HS256 (algoritmo fora da allowlist RS256)', async () => {
    const res = await call(sign({ alg: 'HS256' }));
    expect(res.statusCode).toBe(401);
  });

  it('rejeita token com alg:none', async () => {
    const res = await call(sign({ alg: 'none' }));
    expect(res.statusCode).toBe(401);
  });

  it('rejeita token com issuer errado', async () => {
    const res = await call(sign({ iss: 'https://evil.example.com' }));
    expect(res.statusCode).toBe(401);
  });

  it('rejeita token cujo azp/aud não batem com a allowlist', async () => {
    const res = await call(sign({ payload: { azp: 'outro-client', aud: ['account'] } }));
    expect(res.statusCode).toBe(401);
  });

  it('aceita token cujo azp está na allowlist (aira-auth)', async () => {
    const res = await call(sign({ payload: { azp: 'aira-auth', aud: ['account'] } }));
    expect(res.statusCode).toBe(200);
  });

  it('rejeita token cujo azp NÃO está na allowlist', async () => {
    const res = await call(sign({ payload: { azp: 'malicious-client', aud: ['account'] } }));
    expect(res.statusCode).toBe(401);
  });

  it('aceita token cujo aud (array) intersecta a allowlist', async () => {
    // sem azp, mas aud contém um client da allowlist
    const res = await call(sign({ payload: { azp: undefined, aud: ['account', 'aira-auth'] } }));
    expect(res.statusCode).toBe(200);
  });
});

describe('authPlugin onRequest (isenção pública e não-mascaramento de 404)', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify();
    await app.register(authPlugin);
    // simula o proxy de /auth (rota pública, sem JWT) e uma rota protegida.
    app.post('/auth/google', async () => ({ logged: true }));
    app.get('/app/users', async () => ({ ok: true }));
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('libera /auth/google sem Authorization (login Google não tem JWT prévio)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/google',
      payload: { id_token: 'fake' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ logged: true });
  });

  it('exige JWT em rota protegida sem Authorization (401)', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/users' });
    expect(res.statusCode).toBe(401);
  });

  it('retorna 404 (não 401) para rota inexistente sem Authorization', async () => {
    // regressão do bug: o hook global roda no 404 e antes mascarava como 401.
    const res = await app.inject({ method: 'POST', url: '/nao/existe' });
    expect(res.statusCode).toBe(404);
  });
});

describe('rewriteUrl + isenção atrás de base-path (GATEWAY_BASE_PATH)', () => {
  let app: FastifyInstance;
  const BASE = '/api';

  beforeEach(async () => {
    app = Fastify({ rewriteUrl: (req) => stripBasePath(req.url ?? '/', BASE) });
    await app.register(authPlugin);
    app.post('/auth/google', async () => ({ logged: true }));
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('libera /api/auth/google: rewriteUrl normaliza e a isenção de /auth casa', async () => {
    // sem o rewriteUrl, /api/auth/google viraria 404 mascarado em 401 (o bug).
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/google',
      payload: { id_token: 'fake' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ logged: true });
  });
});
