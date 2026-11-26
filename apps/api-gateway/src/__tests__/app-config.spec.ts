import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

/**
 * Fecha as condições de `app.ts` que hoje só são avaliadas por UMA das pernas:
 *
 *  1. `checkUpstream` (app.ts:27) — `body.status === 'ok' ? 'ok' : 'degraded'`.
 *     A suíte existente (health.spec.ts) só cobre 'ok' (corpo `{status:'ok'}`) e
 *     'down' (fetch rejeitado ou `res.ok === false`). A perna 'degraded' — HTTP 200
 *     com corpo que NÃO diz 'ok' — nunca era exercida. Em operação ela representa
 *     o upstream que responde (processo vivo, porta aberta) mas se auto-declara
 *     não-pronto: banco fora, migration pendente, dependência caída. O gateway
 *     trata isso como indisponível (todos os upstreams do readiness são críticos).
 *
 *  2. CORS (app.ts:60) — `env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN`.
 *     Só a perna `'*'` (default de dev, reflete a origin) era exercida. A perna do
 *     valor explícito — o que roda em produção, onde `credentials:true` proíbe o
 *     coringa `Access-Control-Allow-Origin: *` — não tinha teste.
 *
 * MECÂNICA DO `env`: `config/env.ts` exporta um Proxy com cache preguiçoso
 * (`_env ??= loadEnv()`), memoizado no PRIMEIRO acesso a qualquer campo. Logo
 * `process.env` precisa estar montado ANTES do `await import('../app.js')` —
 * mesmo padrão de personas-prefix.spec.ts e cors-cookie.spec.ts.
 *
 * E como o cache é por MÓDULO, dois apps com `CORS_ORIGIN` diferente exigem
 * `vi.resetModules()` entre eles: sem isso o segundo `import` devolveria a mesma
 * instância de `config/env.js` (com o `_env` já resolvido) e o segundo app nasceria
 * com o CORS do primeiro. Verificado: com `resetModules()` funciona.
 */

// NODE_ENV=test ANTES de qualquer import de app.js: em app.ts o bloco
// `if (env.NODE_ENV !== 'test')` registra o authPlugin real, que exigiria JWT
// válido e transformaria os inject() abaixo em 401.
process.env.NODE_ENV = 'test';

// Guarda o valor original para não vazar a env alterada para outros arquivos da
// suíte, caso o runner reaproveite o worker.
const ORIGINAL_CORS_ORIGIN = process.env.CORS_ORIGIN;

/** Apps construídos ao longo do arquivo — todos fechados no afterAll global. */
const builtApps: FastifyInstance[] = [];

/** Reimporta `app.js` com um `CORS_ORIGIN` específico e devolve o app pronto. */
async function buildAppWithCorsOrigin(corsOrigin: string): Promise<FastifyInstance> {
  vi.resetModules();
  process.env.NODE_ENV = 'test';
  process.env.CORS_ORIGIN = corsOrigin;
  const { buildApp } = await import('../app.js');
  const app = await buildApp();
  await app.ready();
  builtApps.push(app);
  return app;
}

afterAll(async () => {
  await Promise.all(builtApps.map((app) => app.close()));
  if (ORIGINAL_CORS_ORIGIN === undefined) delete process.env.CORS_ORIGIN;
  else process.env.CORS_ORIGIN = ORIGINAL_CORS_ORIGIN;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('readiness: upstream que responde 200 mas se declara não-pronto (degraded)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    // `fetch` global é o que `checkUpstream` usa; stubá-lo evita rede real.
    // Corpo com `status` diferente de 'ok' ⇒ checkUpstream devolve 'degraded'.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          service: 'upstream',
          status: 'algo-diferente-de-ok',
          timestamp: new Date().toISOString(),
        }),
      } as unknown as Response),
    );
    app = await buildAppWithCorsOrigin('*');
  });

  it('converte degraded em down no campo checks e responde 503', async () => {
    const res = await app.inject({ method: 'GET', url: '/health/ready' });

    // Comportamento OBSERVADO: o readiness não expõe 'degraded'. O tipo
    // CheckStatus é 'ok' | 'down', então a linha 121 achata qualquer não-'ok'
    // em 'down' e o agregado allOk vira false ⇒ 503 com status 'down'.
    expect(res.statusCode).toBe(503);
    const body = res.json();
    expect(body.service).toBe('api-gateway');
    expect(body.status).toBe('down');
    expect(body.checks).toEqual({
      'api-auth': 'down',
      'api-app': 'down',
      'api-personas': 'down',
    });
    // Nenhum check sobrevive como 'degraded' na resposta HTTP.
    expect(Object.values(body.checks)).not.toContain('degraded');
    // Os 3 upstreams críticos foram consultados.
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('CORS origin: as duas pernas de env.CORS_ORIGIN', () => {
  describe("CORS_ORIGIN='*' (default de dev) — reflete a origin da request", () => {
    let app: FastifyInstance;

    beforeAll(async () => {
      app = await buildAppWithCorsOrigin('*');
    });

    it('devolve a própria origin enviada em access-control-allow-origin', async () => {
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/health',
        headers: {
          origin: 'http://localhost:5173',
          'access-control-request-method': 'GET',
        },
      });

      // `origin: true` no @fastify/cors = espelha a origin recebida. É o que
      // mantém `credentials: true` utilizável em dev — o browser recusaria '*'.
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(res.headers['access-control-allow-origin']).not.toBe('*');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('espelha qualquer outra origin (o coringa não filtra nada)', async () => {
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/health',
        headers: {
          origin: 'https://qualquer-coisa.exemplo.test',
          'access-control-request-method': 'GET',
        },
      });

      expect(res.headers['access-control-allow-origin']).toBe('https://qualquer-coisa.exemplo.test');
    });
  });

  describe('CORS_ORIGIN explícito (produção) — allowlist de uma origin', () => {
    const ALLOWED = 'https://app.exemplo.test';
    let app: FastifyInstance;

    beforeAll(async () => {
      app = await buildAppWithCorsOrigin(ALLOWED);
    });

    it('devolve exatamente o valor configurado quando a request vem dessa origin', async () => {
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/health',
        headers: {
          origin: ALLOWED,
          'access-control-request-method': 'GET',
        },
      });

      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('não autoriza uma origin fora da allowlist', async () => {
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/health',
        headers: {
          origin: 'https://intruso.exemplo.test',
          'access-control-request-method': 'GET',
        },
      });

      // Sem o header, o browser bloqueia a resposta no cliente. O importante é
      // que o gateway NUNCA ecoe a origin do intruso quando há allowlist.
      expect(res.headers['access-control-allow-origin']).not.toBe('https://intruso.exemplo.test');
    });
  });
});
