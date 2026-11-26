import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { TIMEOUTS } from '../config/constants.js';

/**
 * Upload de anexo (POST /squad/v1/rag/attachments) atravessando o proxy /squad.
 *
 * O corpo é `application/octet-stream`, e o gateway tem um parser que entrega o stream
 * cru como `request.body`; o reply-from faz pipe dele ao upstream. Este spec prova, com
 * um upstream de eco real:
 *
 *  1. O corpo chega inteiro (sha256 igual) e a query string (`filename`) é preservada.
 *  2. Chega em stream: o upstream recebe o 1º pedaço ANTES de o cliente mandar o resto.
 *  3. O `bodyLimit` global (UPLOAD_MAX_FILE_SIZE_BYTES, aqui 1 MiB) não barra um corpo de
 *     12 MiB, nem com Content-Length: o parser em função não passa pelo rawBody do Fastify.
 *  4. O `headersTimeout` do undici (TIMEOUTS.SQUAD, 120 s) só vale DEPOIS do corpo
 *     enviado. Medido no undici 7.29.0 do reply-from: o timer arma no início, mas o
 *     disparo é ignorado enquanto o corpo ainda está sendo escrito sem backpressure
 *     (`onParserTimeout` checa `socket[kWriting]`), e o fim do corpo renova o timer.
 *     Um upload lento não estoura o prazo; não precisa de proxy próprio.
 *
 * `process.env` é populado ANTES de importar `buildApp` (env é Proxy lazy).
 */

const MiB = 1024 * 1024;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Eco = { url: string; bytes: number; sha256: string; chunks: number };

// Avisa o teste quando o 1º pedaço do corpo chega ao upstream (item 2).
let onPrimeiroPedaco: (() => void) | undefined;

const upstream = Fastify({ bodyLimit: 100 * MiB });
upstream.addContentTypeParser('application/octet-stream', (_req, payload, done) => {
  done(null, payload);
});
upstream.post('/squad/*', async (request): Promise<Eco> => {
  const hash = createHash('sha256');
  let bytes = 0;
  let chunks = 0;
  for await (const chunk of request.body as AsyncIterable<Buffer>) {
    if (chunks === 0) onPrimeiroPedaco?.();
    chunks += 1;
    bytes += chunk.length;
    hash.update(chunk);
  }
  // Controle do item 4: responde só 1 s depois de ler o corpo inteiro.
  if (request.url.startsWith('/squad/v1/responde-tarde')) await sleep(1000);
  return { url: request.url, bytes, sha256: hash.digest('hex'), chunks };
});
await upstream.listen({ host: '127.0.0.1', port: 0 });
const upstreamPort = (upstream.server.address() as { port: number }).port;

process.env.API_AI_SQUAD_URL = `http://127.0.0.1:${upstreamPort}`;
process.env.GATEWAY_BASE_PATH = '/api';
process.env.UPLOAD_MAX_FILE_SIZE_BYTES = String(1 * MiB);

const { buildApp } = await import('../app.js');

async function listen(app: FastifyInstance): Promise<string> {
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as { port: number };
  return `http://127.0.0.1:${port}`;
}

const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

/** Corpo que pinga `pedacos` pedaços de 16 KiB, um a cada `intervaloMs`. */
function corpoLento(pedacos: number, intervaloMs: number): ReadableStream<Uint8Array> {
  let enviados = 0;
  return new ReadableStream({
    async pull(controller) {
      if (enviados === pedacos) return controller.close();
      if (enviados > 0) await sleep(intervaloMs);
      enviados += 1;
      controller.enqueue(new Uint8Array(16 * 1024));
    },
  });
}

/** POST com corpo em stream; erro de rede vira `status: 0`. */
async function postStream(url: string, body: ReadableStream<Uint8Array>) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body,
      duplex: 'half',
    } as RequestInit);
    return { status: res.status, json: (await res.json()) as Eco };
  } catch {
    return { status: 0, json: undefined };
  }
}

describe('upload de anexo atravessa o proxy /squad em stream', () => {
  let app: FastifyInstance;
  let base: string;

  beforeAll(async () => {
    app = await buildApp();
    base = await listen(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('entrega 12 MiB inteiros, com a query string, acima do bodyLimit de 1 MiB', async () => {
    const corpo = randomBytes(12 * MiB);
    const res = await fetch(`${base}/api/squad/v1/rag/attachments?filename=a.pdf`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: corpo,
    });

    expect(res.status).toBe(200);
    const eco = (await res.json()) as Eco;
    expect(eco.url).toBe('/squad/v1/rag/attachments?filename=a.pdf');
    expect(eco.bytes).toBe(corpo.length);
    expect(eco.sha256).toBe(sha256(corpo));
    expect(eco.chunks).toBeGreaterThan(1);
  });

  it('repassa o 1º pedaço ao upstream antes de o cliente mandar o resto', async () => {
    const primeiro = randomBytes(64 * 1024);
    const resto = randomBytes(6 * MiB);
    const chegou = new Promise<void>((resolve) => {
      onPrimeiroPedaco = resolve;
    });

    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(primeiro);
        // Se o gateway bufferizasse o corpo, o upstream nunca veria este pedaço sozinho
        // e o race abaixo venceria pelo prazo.
        const ok = await Promise.race([chegou.then(() => true), sleep(3000).then(() => false)]);
        if (!ok) return controller.error(new Error('upstream não recebeu o 1º pedaço'));
        controller.enqueue(resto);
        controller.close();
      },
    });

    const { status, json } = await postStream(`${base}/api/squad/v1/rag/attachments?filename=b.pdf`, body);
    onPrimeiroPedaco = undefined;

    expect(status).toBe(200);
    expect(json!.bytes).toBe(primeiro.length + resto.length);
    expect(json!.sha256).toBe(sha256(Buffer.concat([primeiro, resto])));
  });
});

describe('headersTimeout conta só depois do corpo enviado', () => {
  let app: FastifyInstance;
  let base: string;

  beforeAll(async () => {
    // Prazo curto só para esta instância: o proxy lê TIMEOUTS.SQUAD no registro.
    const t = TIMEOUTS as { SQUAD: number };
    const original = t.SQUAD;
    t.SQUAD = 300;
    app = await buildApp();
    t.SQUAD = original;
    base = await listen(app);
  });

  afterAll(async () => {
    await app.close();
    await upstream.close();
  });

  it('upload de ~1,2 s passa com headersTimeout de 300 ms', async () => {
    const { status, json } = await postStream(
      `${base}/api/squad/v1/rag/attachments?filename=c.pdf`,
      corpoLento(13, 100)
    );
    expect(status).toBe(200);
    expect(json!.bytes).toBe(13 * 16 * 1024);
    expect(json!.url).toBe('/squad/v1/rag/attachments?filename=c.pdf');
  });

  it('controle: o prazo de 300 ms vale, contado do fim do corpo (upstream que tarda 1 s → 502)', async () => {
    const res = await fetch(`${base}/api/squad/v1/responde-tarde`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: randomBytes(1024),
    });
    expect(res.status).toBe(502);
  });
});
