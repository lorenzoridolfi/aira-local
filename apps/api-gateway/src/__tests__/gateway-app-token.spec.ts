import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Prova de origem gateway→app: o proxy `/app` deve anexar `x-gateway-token`
 * (= GATEWAY_APP_TOKEN) em toda requisição encaminhada ao api-app, e somente ele.
 *
 * Teste de alta fidelidade: sobe um upstream-echo real, aponta API_APP_URL p/
 * ele e exercita o `buildApp` de verdade (em NODE_ENV=test o authPlugin é
 * pulado, então não precisamos de JWT — só validamos a injeção no proxy).
 *
 * `process.env` é populado ANTES de importar `buildApp` (env é Proxy lazy).
 */

// Upstream-echo que devolve os headers de origem recebidos.
const upstream = Fastify();
upstream.all('/*', async (request) => ({
  gatewayToken: request.headers['x-gateway-token'] ?? null,
}));
await upstream.listen({ host: '127.0.0.1', port: 0 });
const upstreamPort = (upstream.server.address() as { port: number }).port;

process.env.API_APP_URL = `http://127.0.0.1:${upstreamPort}`;
process.env.GATEWAY_APP_TOKEN = 'test-gateway-app-token-1234567890';

const { buildApp } = await import('../app.js');

describe('proxy /app injeta x-gateway-token (prova de origem)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await upstream.close();
  });

  it('anexa o GATEWAY_APP_TOKEN ao encaminhar para o api-app', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/customers' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ gatewayToken: 'test-gateway-app-token-1234567890' });
  });

  it('sobrescreve qualquer x-gateway-token enviado pelo cliente', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/app/customers',
      headers: { 'x-gateway-token': 'forjado-pelo-cliente' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ gatewayToken: 'test-gateway-app-token-1234567890' });
  });
});
