import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Contrato de degradação dos 6 proxies do gateway: upstream fora do ar ⇒ 502
 * `{ code: 'UPSTREAM_UNAVAILABLE' }`, nunca um 500 cru nem o stack do undici
 * vazando para o cliente.
 *
 * Cada `app.register(httpProxy, ...)` em `app.ts` declara seu PRÓPRIO
 * `replyOptions.onError`. São 6 closures independentes (uma por prefixo) — um
 * teste que cobrisse só `/auth` não provaria nada sobre `/squad`. Por isso há
 * um caso nomeado por prefixo abaixo, e não um laço genérico: quando um deles
 * quebrar, o nome do teste que falha já diz qual proxy regrediu.
 *
 * ── Por que uma porta FECHADA em vez de mock ────────────────────────────────
 * ⛔ MockAgent/setGlobalDispatcher (undici) NÃO servem aqui. O
 * `@fastify/http-proxy` delega ao `@fastify/reply-from`, que monta o próprio
 * `undici.Pool` para o upstream — esse Pool não consulta o dispatcher global,
 * então o mock jamais seria consultado e o teste passaria a medir outra coisa
 * (um 502 vindo de outro caminho de erro, ou nem 502).
 *
 * A falha real que queremos é ECONNREFUSED. Para obtê-la de forma determinística
 * subimos um servidor em `port: 0` (o SO escolhe uma porta livre), lemos a porta
 * efetiva e FECHAMOS o servidor. O que sobra é uma porta que o SO acabou de
 * confirmar como disponível e onde agora nada escuta — bem mais confiável do que
 * chutar um número de porta alto e torcer para estar livre.
 *
 * ── Por que as envs ANTES do import ─────────────────────────────────────────
 * `config/env.ts` exporta um Proxy com cache preguiçoso: o `loadEnv()` roda no
 * PRIMEIRO acesso a qualquer chave e o resultado fica memoizado no módulo. Como
 * `buildApp()` lê `env.API_*_URL` ao registrar os proxies, qualquer escrita em
 * `process.env` depois do `import` chegaria tarde demais. Daí o import dinâmico
 * no fim do bloco de setup, e não um `import` estático no topo.
 *
 * `NODE_ENV=test` é obrigatório: fora de 'test' o `buildApp` registra o
 * `authPlugin`, e todas as requisições abaixo voltariam 401 (sem JWT) antes de
 * sequer alcançar o proxy — os `onError` continuariam com 0 hits e o teste
 * estaria verde medindo autenticação, não indisponibilidade.
 */

// Porta comprovadamente livre: aberta pelo SO e devolvida em seguida.
const probe = Fastify();
await probe.listen({ host: '127.0.0.1', port: 0 });
const deadPort = (probe.server.address() as { port: number }).port;
await probe.close();

const DEAD_UPSTREAM = `http://127.0.0.1:${deadPort}`;

process.env.NODE_ENV = 'test';
// Explícito: outros specs setam '/api' e, dependendo do isolamento do pool do
// vitest, o valor pode vazar entre arquivos. Aqui exercitamos os prefixos na
// raiz, então o base-path precisa ser vazio (no-op no rewriteUrl).
process.env.GATEWAY_BASE_PATH = '';
process.env.API_AUTH_URL = DEAD_UPSTREAM;
process.env.API_APP_URL = DEAD_UPSTREAM;
process.env.API_PERSONAS_URL = DEAD_UPSTREAM;
process.env.API_AI_SQUAD_URL = DEAD_UPSTREAM;

const { buildApp } = await import('../app.js');

/** Contrato único de resposta dos 6 `onError` — status e envelope de erro. */
function expectUpstreamUnavailable(res: { statusCode: number; json: () => unknown }): void {
  expect(res.statusCode).toBe(502);
  expect(res.json()).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
}

describe('proxies do gateway com upstream indisponível respondem 502 UPSTREAM_UNAVAILABLE', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    // O `probe` já foi fechado no setup (é justamente o ponto do teste); resta
    // fechar o gateway para não deixar handle/porta aberta ao fim do arquivo.
    await app.close();
  });

  it('proxy /auth (API_AUTH_URL fora do ar) responde 502', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth/google' });
    expectUpstreamUnavailable(res);
  });

  it('proxy /app/documents/events (SSE, API_APP_URL fora do ar) responde 502 e passa pelo rewriteRequestHeaders', async () => {
    // Este prefixo é registrado ANTES de `/app` justamente para vencê-lo no
    // roteamento. Além do onError, o request atravessa o `rewriteRequestHeaders`
    // desse proxy (injeção do `x-gateway-token`), que roda ao montar a chamada
    // ao upstream — antes, portanto, de a conexão ser recusada. Não dá para
    // observar o header do lado de fora (não há upstream para recebê-lo); o que
    // se prova aqui é que a montagem do request não explode e o erro de conexão
    // chega ao onError como 502, e não como 500 do handler de erro global.
    const res = await app.inject({ method: 'GET', url: '/app/documents/events' });
    expectUpstreamUnavailable(res);
  });

  it('proxy /app (API_APP_URL fora do ar) responde 502', async () => {
    const res = await app.inject({ method: 'GET', url: '/app/health' });
    expectUpstreamUnavailable(res);
  });

  it('proxy /socket.io (API_APP_URL fora do ar) responde 502 no transporte HTTP do handshake', async () => {
    // Este proxy é registrado com `websocket: true`, mas isso ADICIONA o
    // tratamento de upgrade — não substitui a rota HTTP: o `@fastify/http-proxy`
    // segue registrando o handler `all('/*')` normal, com o mesmo `onError`.
    // Isso é fiel ao protocolo do Socket.IO, cujo handshake do engine.io começa
    // em long-polling HTTP (`?EIO=4&transport=polling`) e só então tenta o
    // upgrade. Ou seja: o 502 aqui é o caminho REAL que um cliente Socket.IO
    // percorre quando o api-app está fora do ar, e não um atalho de teste —
    // `app.inject` não precisa forjar upgrade de WebSocket para chegar nele.
    const res = await app.inject({ method: 'GET', url: '/socket.io/?EIO=4&transport=polling' });
    expectUpstreamUnavailable(res);
  });

  it('proxy /personas (API_PERSONAS_URL fora do ar) responde 502', async () => {
    const res = await app.inject({ method: 'GET', url: '/personas/grupos' });
    expectUpstreamUnavailable(res);
  });

  it('proxy /squad (API_AI_SQUAD_URL fora do ar) responde 502', async () => {
    const res = await app.inject({ method: 'GET', url: '/squad/teams' });
    expectUpstreamUnavailable(res);
  });
});
