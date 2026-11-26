import { generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * A isenção de JWT do aceite de convite, medida contra o app de verdade.
 *
 * ⚠️ **Por que este arquivo existe, e por que o teste unitário de `isPublicPath`
 * não bastava.** A pergunta que a T21 mandava medir antes de escrever era: o
 * path que chega ao hook `onRequest` inclui o prefixo `/app`? Um teste da função
 * isolada não responde isso — ele só confirma a regex que eu mesmo escrevi. Só
 * subindo o app e injetando a requisição dá para saber o que o hook vê.
 *
 * A resposta é **sim, inclui**: o hook roda antes do handler, e o
 * `rewritePrefix: ''` do `@fastify/http-proxy` só age ao encaminhar. Já havia
 * prova disso em produção — o `blockInternalPlugin` casa `/app/internal` e
 * funciona —, mas o design tinha anotado o contrário, com os dois paths sem
 * prefixo. Escrito daquele jeito, nada casaria: o gateway devolveria 401 e o
 * sintoma no front seria "convite inválido" para um convite perfeitamente bom.
 *
 * O upstream-echo devolve o path recebido, então o mesmo teste também fixa o
 * outro lado: a api-app vê `/invitations/...`, **sem** o `/app`. É disso que
 * depende o `maskInvitationToken` lá (`api-app/src/common/logging/`).
 *
 * `NODE_ENV=development` porque com `test` o `authPlugin` nem é registrado
 * (`app.ts:75`) — e aí não haveria autenticação nenhuma para isentar.
 */

const TOKEN = 'Xk3u1n0pQrStUvWxYz-_abcdefghijklmnopqrstuvwxyz012345';

describe('aceite de convite atravessa o gateway sem JWT', () => {
  let app: FastifyInstance;
  let upstream: FastifyInstance;

  beforeAll(async () => {
    upstream = Fastify();
    upstream.all('/*', async (request) => ({ path: request.url }));
    await upstream.listen({ host: '127.0.0.1', port: 0 });
    const upstreamPort = (upstream.server.address() as { port: number }).port;

    const { publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    vi.resetModules();
    process.env.NODE_ENV = 'development';
    process.env.AUTH_JWT_PUBLIC_KEY = publicKey;
    process.env.GATEWAY_BASE_PATH = '';
    process.env.API_APP_URL = `http://127.0.0.1:${upstreamPort}`;
    const { buildApp } = await import('../app.js');
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await upstream.close();
    process.env.NODE_ENV = 'test';
    vi.resetModules();
  });

  it('GET /app/invitations/:token chega ao api-app sem Authorization', async () => {
    const res = await app.inject({ method: 'GET', url: `/app/invitations/${TOKEN}` });

    // 200 (e não 401) prova que o hook do authPlugin liberou. Se a regex tivesse
    // sido escrita sem o `/app`, esta linha seria 401.
    expect(res.statusCode).toBe(200);
  });

  it('POST /app/invitations/:token/accept também chega sem Authorization', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/app/invitations/${TOKEN}/accept`,
      payload: { name: 'Ana Lima', password: 'SenhaBoa1' },
    });

    expect(res.statusCode).toBe(200);
  });

  // Mede o outro lado: `rewritePrefix: ''` remove o `/app` ao encaminhar. É o
  // que faz `@Controller('invitations')` na api-app responder em
  // `/app/invitations` por fora — e é a premissa do mascaramento do token no log
  // de lá, que casa `/invitations/:token` sem prefixo.
  it('a api-app recebe o path SEM o prefixo /app', async () => {
    const res = await app.inject({ method: 'GET', url: `/app/invitations/${TOKEN}` });

    expect(res.json()).toEqual({ path: `/invitations/${TOKEN}` });
  });

  it('o token chega íntegro ao upstream', async () => {
    const res = await app.inject({ method: 'GET', url: `/app/invitations/${TOKEN}` });

    expect(res.json().path).toContain(TOKEN);
  });

  // ⚠️ O contraponto: listar, reenviar e revogar são de quem administra e
  // seguem exigindo token. 401 aqui, e não 200, é o que separa a superfície
  // pública da administrativa.
  it.each([
    '/app/admin/customers/cus-1/invitations',
    '/app/admin/customers/cus-1/invitations/inv-1/resend',
    '/app/admin/organization/invitations',
  ])('%s continua exigindo JWT', async (url) => {
    const res = await app.inject({ method: 'GET', url });

    expect(res.statusCode).toBe(401);
  });

  it('path parecido não passa', async () => {
    const res = await app.inject({ method: 'GET', url: `/app/invitationsxyz/${TOKEN}` });

    expect(res.statusCode).toBe(401);
  });

  it('segmento a mais depois de /accept não passa', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/app/invitations/${TOKEN}/accept/extra`,
    });

    expect(res.statusCode).toBe(401);
  });

  // A isenção é por path, e o `blockInternalPlugin` roda ANTES dela (`app.ts:73`
  // vs. `:76`). Confirmar que abrir a rota de convite não abriu nada de
  // `/app/internal/*` por tabela.
  it('não afrouxa o bloqueio de /app/internal/*', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/internal/users/provision' });

    expect(res.statusCode).toBe(404);
  });

  it('/app/users segue exigindo JWT', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/users' });

    expect(res.statusCode).toBe(401);
  });
});
