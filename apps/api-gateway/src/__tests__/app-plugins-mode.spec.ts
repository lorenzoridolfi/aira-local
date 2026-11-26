import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

/**
 * Cobre o ramo `env.NODE_ENV !== 'test'` de `buildApp` (app.ts:75-77), onde o `authPlugin` e o
 * `tenantContextPlugin` são registrados.
 *
 * Os outros specs constroem o app com `NODE_ENV=test` justamente para NÃO ligar autenticação —
 * é o que permite exercitar proxies e rotas sem forjar JWT. O efeito colateral é que essas duas
 * linhas nunca executam, e o registro dos dois plugins fica sem prova nenhuma.
 *
 * ⚠️ A chave é GERADA no boot do teste, não embutida. O `EnvSchema` aceita
 * `AUTH_JWT_PUBLIC_KEY` vazia fora de produção, mas o `@fastify/jwt` não: ele falha o registro
 * com "missing public key" e o app nem sobe. Gerar é preferível a embutir um PEM literal —
 * chave pública não é segredo, mas um bloco PEM no fonte é candidato a virar security hotspot
 * no scanner, e o objetivo desta feature é justamente não criar achados novos.
 *
 * Não é preciso assinar nada: o teste prova que a rota protegida passa a EXIGIR token, não que
 * um token válido é aceito — para isso já existem `auth-verify.spec.ts` e `auth.helpers.spec.ts`.
 *
 * `process.env` antes do `import()` e `vi.resetModules()` porque `env` é um Proxy com cache
 * preguiçoso — sem isso o app nasceria com o `NODE_ENV` que outro arquivo já materializou.
 */
/**
 * Porta que o SO acabou de ceder e já foi liberada: nada escuta nela. Sem isto, o `/auth`
 * caía no default `http://localhost:3002` — e numa máquina com a api-auth de pé o upstream
 * respondia 404 em vez do 502 esperado, quebrando o spec fora do CI.
 */
async function portaFechada(): Promise<number> {
  const srv = createServer();
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address() as { port: number };
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return port;
}

describe('buildApp fora do modo de teste', () => {
  let app: FastifyInstance;
  const authUrlOriginal = process.env.API_AUTH_URL;

  beforeAll(async () => {
    const { publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    vi.resetModules();
    process.env.NODE_ENV = 'development';
    process.env.AUTH_JWT_PUBLIC_KEY = publicKey;
    process.env.GATEWAY_BASE_PATH = '';
    process.env.API_AUTH_URL = `http://127.0.0.1:${await portaFechada()}`;
    const { buildApp } = await import('../app.js');
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    process.env.NODE_ENV = 'test';
    if (authUrlOriginal === undefined) delete process.env.API_AUTH_URL;
    else process.env.API_AUTH_URL = authUrlOriginal;
    vi.resetModules();
  });

  it('registra o authPlugin: rota nao publica passa a exigir token', async () => {
    const res = await app.inject({ method: 'GET', url: '/personas/grupos' });

    // 401 (e não 502 de upstream inacessível) prova que o hook onRequest do authPlugin
    // interceptou ANTES de a request chegar ao proxy.
    expect(res.statusCode).toBe(401);
  });

  it('mantem /health publico mesmo com autenticacao ligada', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });

    // `config: { public: true }` é o opt-out declarado na rota; sem ele, o liveness do ECS
    // passaria a receber 401 e o container entraria em ciclo de restart.
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });

  it('isenta /auth por path, sem exigir token', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth/qualquer' });

    // /auth é onde o token é EMITIDO — exigir token aqui seria um deadlock de login.
    // Sem upstream de pé, o esperado é o 502 do onError, e não 401.
    expect(res.statusCode).toBe(502);
  });

  it('decora a instancia com authenticate', () => {
    expect(app.hasDecorator('authenticate')).toBe(true);
  });
});
