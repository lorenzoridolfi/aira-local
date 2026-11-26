import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Proxy /squad → api-ai-squad.
 *
 * O proxy `/squad` DEVE manter o prefixo ao encaminhar (rewritePrefix:'/squad'),
 * simétrico ao `/personas`. Em produção API_AI_SQUAD_URL aponta para o ALB público,
 * que só roteia /squad/* ao serviço; remover o prefixo reenviaria o path sem regra → 404.
 *
 * Teste de alta fidelidade: sobe um upstream-echo real, aponta API_AI_SQUAD_URL p/ ele,
 * seta GATEWAY_BASE_PATH=/api (como em prod) e valida o caminho encaminhado ponta a ponta.
 *
 * `process.env` é populado ANTES de importar `buildApp` (env é Proxy lazy).
 */

// Upstream-echo que devolve o path recebido (após o gateway reescrever o prefixo).
const upstream = Fastify();
upstream.all('/*', async (request) => ({ path: request.url }));
await upstream.listen({ host: '127.0.0.1', port: 0 });
const upstreamPort = (upstream.server.address() as { port: number }).port;

process.env.API_AI_SQUAD_URL = `http://127.0.0.1:${upstreamPort}`;
process.env.GATEWAY_BASE_PATH = '/api';

const { buildApp } = await import('../app.js');

describe('proxy /squad mantém o prefixo', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await upstream.close();
  });

  it('encaminha /api/squad/agents como /squad/agents ao upstream', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/squad/agents' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ path: '/squad/agents' });
  });

  it('encaminha /api/squad/tasks como /squad/tasks ao upstream', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/squad/tasks' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ path: '/squad/tasks' });
  });

  it('encaminha a listagem /api/squad como /squad (sem 307)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/squad' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ path: '/squad' });
  });
});
