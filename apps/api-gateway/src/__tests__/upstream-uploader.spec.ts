import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockAgent, setGlobalDispatcher } from 'undici';
import { proxyUpload } from '../services/upstream-uploader.js';
import { UpstreamError } from '../errors/app-error.js';

/**
 * Cobre os dois `throw` de `proxyUpload` — falha de conexão e resposta ≥ 400.
 *
 * Arquivo próprio, e não extensão de `documents-upload.spec.ts`: `proxyUpload` é chamável
 * direto, sem subir o gateway, e o isolamento mantém os dois arquivos independentes.
 *
 * ⚠️ O `MockAgent` funciona AQUI porque `proxyUpload` chama `undiciRequest` diretamente, e
 * portanto respeita `setGlobalDispatcher`. Não funcionaria para os proxies do
 * `@fastify/http-proxy`, que montam o próprio Pool via `reply-from`.
 */
describe('proxyUpload', () => {
  const UPSTREAM = 'http://api-app.test';
  const PATH = '/documents/upload';
  let mockAgent: MockAgent;

  const params = () => ({
    upstreamUrl: `${UPSTREAM}${PATH}`,
    body: Readable.from([Buffer.from('conteudo')]),
    headers: { 'x-correlation-id': 'cid-1' },
    internalToken: 'token-interno',
    fileSize: 8,
  });

  beforeEach(() => {
    mockAgent = new MockAgent();
    mockAgent.disableNetConnect();
    setGlobalDispatcher(mockAgent);
  });

  afterEach(async () => {
    await mockAgent.close();
  });

  it('repassa o stream e devolve status e corpo do upstream', async () => {
    mockAgent.get(UPSTREAM).intercept({ path: PATH, method: 'POST' }).reply(201, { id: 'doc-1' });

    const result = await proxyUpload(params());

    expect(result.statusCode).toBe(201);
    expect(result.body).toEqual({ id: 'doc-1' });
  });

  it('anexa x-internal-token e content-length do tamanho declarado', async () => {
    let sent: Record<string, string> | undefined;
    mockAgent
      .get(UPSTREAM)
      .intercept({
        path: PATH,
        method: 'POST',
        headers: (h: Record<string, string>) => {
          sent = h;
          return true;
        },
      })
      .reply(200, {});

    await proxyUpload(params());

    expect(sent?.['x-internal-token']).toBe('token-interno');
    expect(sent?.['content-length']).toBe('8');
    expect(sent?.['content-type']).toBe('application/octet-stream');
    // Headers da request original seguem adiante.
    expect(sent?.['x-correlation-id']).toBe('cid-1');
  });

  it('falha de conexão vira UpstreamError com a causa preservada', async () => {
    mockAgent
      .get(UPSTREAM)
      .intercept({ path: PATH, method: 'POST' })
      .replyWithError(new Error('ECONNREFUSED'));

    const err = await proxyUpload(params()).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UpstreamError);
    const upstreamErr = err as UpstreamError;
    expect(upstreamErr.message).toBe('falha ao conectar ao api-app');
    expect(String(upstreamErr.details?.cause)).toContain('ECONNREFUSED');
  });

  it('resposta >= 400 vira UpstreamError com status e corpo do upstream', async () => {
    mockAgent
      .get(UPSTREAM)
      .intercept({ path: PATH, method: 'POST' })
      .reply(500, { detail: 'boom no api-app' });

    const err = await proxyUpload(params()).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(UpstreamError);
    const upstreamErr = err as UpstreamError;
    expect(upstreamErr.message).toBe('upstream rejeitou o upload');
    expect(upstreamErr.details?.statusCode).toBe(500);
    expect(upstreamErr.details?.upstreamBody).toEqual({ detail: 'boom no api-app' });
  });

  it('corpo não-JSON do upstream não derruba a chamada', async () => {
    mockAgent
      .get(UPSTREAM)
      .intercept({ path: PATH, method: 'POST' })
      .reply(200, 'texto puro, não é JSON');

    const result = await proxyUpload(params());

    expect(result.statusCode).toBe(200);
    expect(result.body).toEqual({});
  });
});
