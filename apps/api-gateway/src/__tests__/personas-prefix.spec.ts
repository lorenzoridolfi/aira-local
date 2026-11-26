import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Regressão do 307/404 em /api/personas/* (hairpin no ALB).
 *
 * O proxy `/personas` DEVE manter o prefixo ao encaminhar (rewritePrefix:'/personas'),
 * simétrico ao `/auth`. Em produção API_PERSONAS_URL aponta para o ALB público, que só
 * roteia /personas/* ao serviço; remover o prefixo reenviaria /grupos sem regra → 404.
 *
 * Teste de alta fidelidade: sobe um upstream-echo real, aponta API_PERSONAS_URL p/ ele,
 * seta GATEWAY_BASE_PATH=/api (como em prod) e valida o caminho encaminhado ponta a ponta.
 *
 * `process.env` é populado ANTES de importar `buildApp` (env é Proxy lazy).
 */

// Upstream-echo que devolve o path recebido (após o gateway reescrever o prefixo).
const upstream = Fastify();
upstream.all('/*', async (request) => ({ path: request.url }));
await upstream.listen({ host: '127.0.0.1', port: 0 });
const upstreamPort = (upstream.server.address() as { port: number }).port;

process.env.API_PERSONAS_URL = `http://127.0.0.1:${upstreamPort}`;
process.env.GATEWAY_BASE_PATH = '/api';

const { buildApp } = await import('../app.js');

describe('proxy /personas mantém o prefixo (regressão 307/404 hairpin)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await upstream.close();
  });

  it('encaminha /api/personas/grupos como /personas/grupos ao upstream', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/personas/grupos' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ path: '/personas/grupos' });
  });

  it('encaminha /api/personas/entrevistas como /personas/entrevistas ao upstream', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/personas/entrevistas' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ path: '/personas/entrevistas' });
  });

  it('encaminha a listagem /api/personas como /personas (sem 307)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/personas' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ path: '/personas' });
  });
});
