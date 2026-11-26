import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { blockInternalPlugin } from '../plugins/block-internal.js';

describe('blockInternalPlugin (ARP-05)', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify();
    await app.register(blockInternalPlugin);
    // catch-all simulando o proxy /app -> api-app
    app.all('/app/*', async () => ({ proxied: true }));
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('404 em /app/internal/users/provision', async () => {
    const res = await app.inject({ method: 'POST', url: '/app/internal/users/provision' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('404 em /app/internal/documents/upload com query string', async () => {
    const res = await app.inject({ method: 'POST', url: '/app/internal/documents/upload?x=1' });
    expect(res.statusCode).toBe(404);
  });

  it('404 mesmo com variação de caixa (/app/Internal/...) — api-app roteia case-insensitive', async () => {
    const res = await app.inject({ method: 'POST', url: '/app/Internal/users/provision' });
    expect(res.statusCode).toBe(404);
  });

  it('não bloqueia /app/admin/customers (segue para o proxy)', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/admin/customers' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ proxied: true });
  });

  it('não bloqueia caminho que apenas contém "internal" fora do prefixo', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/admin/internal-notes' });
    expect(res.statusCode).toBe(200);
  });
});
