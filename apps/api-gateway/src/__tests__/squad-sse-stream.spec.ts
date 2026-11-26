import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { TIMEOUTS } from '../config/constants.js';

/**
 * SSE de sessão do squad (/squad/sessions/{id}/stream) atravessando o proxy.
 *
 * Dois contratos, e eles se complementam:
 *
 *  1. O `bodyTimeout` do proxy /squad é 0. O bodyTimeout do undici é INATIVIDADE entre
 *     chunks — medido: undici 8.5.0 com keepalive de 500ms sobrevive a um bodyTimeout
 *     de 3s. Então 120s NÃO cortava o stream enquanto o keepalive de 1s do motor
 *     fluísse; cortava quando ele parasse (o keepalive atravessa um `db_call` por
 *     volta). É um contrato de CONFIG porque é assim que ele regride: alguém unifica os
 *     timeouts do gateway e o stream volta a ter deadline. Não dá para provar por
 *     comportamento em teste rápido — a prova exigiria 2min de silêncio real.
 *
 *  2. O `headersTimeout` NÃO é 0. Ele guarda o time-to-first-byte, e o uvicorn só
 *     descarrega os headers junto do 1º chunk (catch-up ou o primeiro keepalive, <=1s).
 *     Zerar os dois — como o APP_SSE faz — deixaria um upstream morto pendurar o
 *     gateway para sempre.
 *
 *  3. O proxy repassa o corpo INCREMENTALMENTE. Este sim é comportamental: se alguém
 *     ligar compressão ou bufferização no gateway, o entregável só apareceria no fim
 *     e a UI ficaria parada — exatamente o sintoma que o bodyTimeout mascarava.
 */

// Upstream SSE: manda o 1º evento na hora e o "ended" só depois de uma pausa. Se o
// proxy bufferizar, os dois chegam juntos no fim e a asserção de tempo quebra.
const PAUSA_MS = 700;

const upstream = Fastify();
upstream.get('/squad/sessions/:sid/stream', (_request, reply) => {
  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
  });
  reply.raw.write('event: progress\ndata: {"activity":"generating"}\n\n');
  setTimeout(() => {
    reply.raw.write('event: ended\ndata: {"status":"done"}\n\n');
    reply.raw.end();
  }, PAUSA_MS);
});
await upstream.listen({ host: '127.0.0.1', port: 0 });
const upstreamPort = (upstream.server.address() as { port: number }).port;

process.env.API_AI_SQUAD_URL = `http://127.0.0.1:${upstreamPort}`;
process.env.GATEWAY_BASE_PATH = '/api';

const { buildApp } = await import('../app.js');

describe('SSE do squad atravessa o proxy sem deadline de corpo', () => {
  let app: FastifyInstance;
  let base: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = app.server.address() as { port: number };
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app.close();
    await upstream.close();
  });

  it('não impõe bodyTimeout ao stream (o keepalive do motor não é garantia)', () => {
    expect(TIMEOUTS.SQUAD_STREAM).toBe(0);
  });

  it('mantém o headersTimeout guardando o upstream morto', () => {
    expect(TIMEOUTS.SQUAD).toBeGreaterThan(0);
  });

  it('entrega o 1º evento ANTES do fim do stream (sem bufferizar)', async () => {
    const t0 = Date.now();
    const res = await fetch(`${base}/api/squad/sessions/34c938f90953/stream?ticket=x`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();

    const primeiro = await reader.read();
    const tPrimeiro = Date.now() - t0;
    expect(decoder.decode(primeiro.value)).toContain('event: progress');
    // Chegou enquanto o upstream ainda dormia — logo, não veio de um buffer do fim.
    expect(tPrimeiro).toBeLessThan(PAUSA_MS);

    let resto = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      resto += decoder.decode(value, { stream: true });
    }
    expect(resto).toContain('event: ended');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(PAUSA_MS);
  });
});
