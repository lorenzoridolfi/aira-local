import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import FormData from 'form-data';
import type { FastifyInstance } from 'fastify';
import { MockAgent, setGlobalDispatcher } from 'undici';
import { buildApp } from '../app.js';

describe('POST /documents/upload', () => {
  let app: FastifyInstance;
  let mockAgent: MockAgent;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.INTERNAL_UPLOAD_TOKEN = 'test-token-with-min-16-chars';
    app = await buildApp();
    await app.ready();
  });

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    setGlobalDispatcher(mockAgent);
  });

  afterAll(async () => {
    await app.close();
  });

  function buildMultipart(content: Buffer, filename: string, mime: string): {
    payload: Buffer;
    headers: Record<string, string>;
  } {
    const form = new FormData();
    form.append('file', content, { filename, contentType: mime });
    return {
      payload: form.getBuffer(),
      headers: form.getHeaders(),
    };
  }

  it('rejeita MIME não permitido com 415', async () => {
    const { payload, headers } = buildMultipart(Buffer.from('hello'), 'evil.exe', 'application/x-msdownload');
    const res = await app.inject({
      method: 'POST',
      url: '/documents/upload',
      headers: { ...headers, 'x-file-size': '5' },
      payload,
    });
    expect(res.statusCode).toBe(415);
    expect(res.json().code).toBe('UPLOAD_MIME_NOT_ALLOWED');
  });

  it('rejeita tamanho declarado acima do limite com 413', async () => {
    const { payload, headers } = buildMultipart(Buffer.from('x'), 'a.pdf', 'application/pdf');
    const res = await app.inject({
      method: 'POST',
      url: '/documents/upload',
      headers: { ...headers, 'x-file-size': String(600 * 1024 * 1024) },
      payload,
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('UPLOAD_TOO_LARGE');
  });

  it('faz proxy do stream para o api-app preservando headers', async () => {
    const upstreamUrl = process.env.API_APP_URL ?? 'http://localhost:3001';
    const url = new URL(upstreamUrl);
    const pool = mockAgent.get(`${url.protocol}//${url.host}`);
    pool
      .intercept({ method: 'POST', path: '/internal/documents/upload' })
      .reply(201, { bucket: 'b', key: 'k', etag: 'e', size: 5, correlationId: 'c' });

    const { payload, headers } = buildMultipart(Buffer.from('hello'), 'a.pdf', 'application/pdf');
    const res = await app.inject({
      method: 'POST',
      url: '/documents/upload',
      headers: { ...headers, 'x-file-size': '5' },
      payload,
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ bucket: 'b', key: 'k', etag: 'e' });
    expect(res.headers['x-correlation-id']).toBeDefined();
  });

  it('rejeita multipart sem campo de arquivo com 422', async () => {
    // `request.file()` percorre as partes e só devolve a que tem `.file`; um
    // multipart apenas com campos de texto esgota o iterador e resolve
    // `undefined` — o ramo de guarda da rota. Por isso NÃO usamos
    // buildMultipart aqui: ele sempre anexa um arquivo.
    const form = new FormData();
    form.append('descricao', 'formulário sem anexo');
    const res = await app.inject({
      method: 'POST',
      url: '/documents/upload',
      headers: { ...form.getHeaders(), 'x-file-size': '5' },
      payload: form.getBuffer(),
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('UPLOAD_VALIDATION_ERROR');
  });

  it('rejeita ausência do header x-file-size com 422 e received null', async () => {
    // MIME permitido de propósito: o header só é lido DEPOIS da checagem de
    // MIME, então um tipo inválido mascararia este ramo com um 415.
    const { payload, headers } = buildMultipart(Buffer.from('hello'), 'a.pdf', 'application/pdf');
    const res = await app.inject({
      method: 'POST',
      url: '/documents/upload',
      headers,
      payload,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('UPLOAD_VALIDATION_ERROR');
    // Header ausente chega como `undefined`; o `?? null` da rota o normaliza
    // para null, que é o que sobrevive à serialização JSON da resposta.
    expect(res.json().details.received).toBeNull();
  });

  it('rejeita x-file-size não numérico com 422 ecoando o valor recebido', async () => {
    const { payload, headers } = buildMultipart(Buffer.from('hello'), 'a.pdf', 'application/pdf');
    const res = await app.inject({
      method: 'POST',
      url: '/documents/upload',
      headers: { ...headers, 'x-file-size': 'abc' },
      payload,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('UPLOAD_VALIDATION_ERROR');
    // `Number('abc')` é NaN — reprovado por `Number.isFinite`. O corpo devolve o
    // valor cru para o cliente conseguir depurar o próprio envio.
    expect(res.json().details.received).toBe('abc');
  });

  it('rejeita stream truncado pelo limite do gateway com 413', async () => {
    // Este ramo exige que o busboy corte o arquivo no `limits.fileSize` — ou
    // seja, payload MAIOR que UPLOAD_MAX_FILE_SIZE_BYTES. Com o default de
    // 500 MB isso é inviável num teste, então precisamos de um app com limite
    // pequeno. Só que `env` é um Proxy com cache preguiçoso: o `buildApp()` do
    // beforeAll já materializou `_env`, e mexer em process.env agora não teria
    // efeito algum sobre o `app` compartilhado. Daí o `vi.resetModules()` +
    // import dinâmico: derruba o registro de módulos e faz o config/env.ts ser
    // reavaliado com o limite reduzido, gerando uma instância isolada.
    const limiteOriginal = process.env.UPLOAD_MAX_FILE_SIZE_BYTES;
    process.env.UPLOAD_MAX_FILE_SIZE_BYTES = '1024';
    vi.resetModules();
    const { buildApp: buildAppLimitado } = await import('../app.js');
    const appLimitado = await buildAppLimitado();
    await appLimitado.ready();

    try {
      // O upstream PRECISA responder: a rota só consulta `file.file.truncated`
      // depois de `proxyUpload` resolver. Sem o interceptor, o MockAgent com
      // disableNetConnect faria a chamada explodir em 502 antes do ramo alvo.
      const upstreamUrl = process.env.API_APP_URL ?? 'http://localhost:3001';
      const url = new URL(upstreamUrl);
      const pool = mockAgent.get(`${url.protocol}//${url.host}`);
      pool
        .intercept({ method: 'POST', path: '/internal/documents/upload' })
        .reply(201, { bucket: 'b', key: 'k', etag: 'e', size: 10, correlationId: 'c' });

      // x-file-size declarado pequeno (10 ≤ 1024) para passar pela validação de
      // tamanho DECLARADO; quem estoura é o conteúdo real (4 KiB), que o busboy
      // trunca marcando `truncated` já na primeira escrita do payload.
      const { payload, headers } = buildMultipart(
        Buffer.alloc(4096, 0x41),
        'grande.pdf',
        'application/pdf'
      );
      const res = await appLimitado.inject({
        method: 'POST',
        url: '/documents/upload',
        headers: { ...headers, 'x-file-size': '10' },
        payload,
      });

      expect(res.statusCode).toBe(413);
      expect(res.json().code).toBe('UPLOAD_TOO_LARGE');
    } finally {
      await appLimitado.close();
      if (limiteOriginal === undefined) {
        delete process.env.UPLOAD_MAX_FILE_SIZE_BYTES;
      } else {
        process.env.UPLOAD_MAX_FILE_SIZE_BYTES = limiteOriginal;
      }
      // Devolve o registro de módulos ao estado limpo para não contaminar os
      // demais arquivos de teste com o env de limite reduzido.
      vi.resetModules();
    }
  });

  it('aceita application/octet-stream pelo parser que nao bufferiza o corpo', async () => {
    // `app.addContentTypeParser('application/octet-stream', …)` faz `done(null, payload)`:
    // repassa o Readable SEM consumi-lo, que é o que permite ao reply-from dar pipe direto
    // ao upstream preservando backpressure. Se algum dia isso for "melhorado" para
    // bufferizar, um upload de 500 MB passa a caber na memória do gateway.
    //
    // A rota espera multipart e recusa este corpo — o que se prova aqui é que o PARSER
    // executou: a resposta é um erro de aplicação tratado, e não o 415
    // FST_ERR_CTP_INVALID_MEDIA_TYPE que o Fastify devolveria se não houvesse parser
    // registrado para este content-type.
    const res = await app.inject({
      method: 'POST',
      url: '/documents/upload',
      headers: { 'content-type': 'application/octet-stream', 'x-file-size': '4' },
      payload: Buffer.from('bits'),
    });

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.json().code).not.toBe('FST_ERR_CTP_INVALID_MEDIA_TYPE');
  });
});
