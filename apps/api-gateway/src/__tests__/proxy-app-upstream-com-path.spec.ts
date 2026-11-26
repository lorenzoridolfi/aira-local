import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Em dev/homolog o API_APP_URL do secret aponta para o ALB COM path
 * (`https://<gateway>/app`): o ALB encaminha `/app/*` ao api-app com o prefixo.
 * O proxy do SSE (`/app/documents/events`) reescrevia para `/documents/events`,
 * uma URL FORA do upstream — o @fastify/reply-from recusa com
 * "source must be a relative path string" e o gateway devolvia 500.
 *
 * O upstream-echo aqui só atende sob `/app`, como o ALB.
 */

const upstream = Fastify();
upstream.all('/app/*', async (request) => ({ url: request.url }));
await upstream.listen({ host: '127.0.0.1', port: 0 });
const upstreamPort = (upstream.server.address() as { port: number }).port;

process.env.API_APP_URL = `http://127.0.0.1:${upstreamPort}/app`;
process.env.GATEWAY_APP_TOKEN = 'test-gateway-app-token-1234567890';

const { buildApp } = await import('../app.js');

describe('proxy /app com API_APP_URL que tem path', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await upstream.close();
  });

  it('SSE /app/documents/events preserva o path do upstream e a query', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/documents/events?workspaceId=ws-1' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ url: '/app/documents/events?workspaceId=ws-1' });
  });

  it('rota /app genérica segue preservando o path do upstream', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/workspaces?page=1' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ url: '/app/workspaces?page=1' });
  });
});
