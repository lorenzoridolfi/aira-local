import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';

/**
 * Garante o passthrough de cookies em `/auth/*` (Cookie de entrada e Set-Cookie
 * de saída) e o CORS com credentials. Sobe um upstream HTTP fake como api-auth.
 *
 * `process.env` é populado ANTES de importar `buildApp` (env Proxy lazy).
 */

let upstream: http.Server;
let upstreamUrl: string;
let seenCookie: string | undefined;

beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    seenCookie = req.headers.cookie;
    res.setHeader('Set-Cookie', 'aira_rt=family.secret; HttpOnly; Path=/auth; SameSite=Lax');
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const addr = upstream.address();
  if (addr === null || typeof addr === 'string') throw new Error('sem porta');
  upstreamUrl = `http://127.0.0.1:${addr.port}`;
  process.env.API_AUTH_URL = upstreamUrl;
});

afterAll(async () => {
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

describe('CORS credentials + passthrough de cookie em /auth/*', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const { buildApp } = await import('../app.js');
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reflete a origin da request e habilita credentials (CORS_ORIGIN=*)', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/auth/login',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
      },
    });
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('repassa o Cookie de entrada para o upstream api-auth', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      headers: { cookie: 'aira_rt=incoming.value' },
    });
    expect(res.statusCode).toBe(200);
    expect(seenCookie).toBe('aira_rt=incoming.value');
  });

  it('repassa o Set-Cookie de saída do upstream para o cliente', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login' });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers['set-cookie'];
    const value = Array.isArray(setCookie) ? setCookie.join(';') : setCookie;
    expect(value).toContain('aira_rt=family.secret');
    expect(value).toContain('HttpOnly');
  });
});
