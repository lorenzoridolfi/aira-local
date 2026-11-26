import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { xhrUpload } from './xhr-upload';

// `XMLHttpRequest` falso: guarda o que a função configurou e deixa o teste
// disparar progresso, resposta, erro de rede e abort na mão.
class FakeXhr {
  static last: FakeXhr | null = null;

  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: unknown = undefined;
  status = 0;
  responseText = '';
  aborted = false;

  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
    onprogress: null,
  };

  constructor() {
    FakeXhr.last = this;
  }

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  send(body: unknown) {
    this.body = body;
  }

  abort() {
    this.aborted = true;
    this.onabort?.();
  }

  respond(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    this.onload?.();
  }
}

function lastXhr(): FakeXhr {
  if (!FakeXhr.last) throw new Error('nenhum XMLHttpRequest criado');
  return FakeXhr.last;
}

describe('xhrUpload', () => {
  beforeEach(() => {
    FakeXhr.last = null;
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('faz POST com o corpo e os cabeçalhos e devolve status e JSON', async () => {
    const body = new Blob(['abc']);
    const promise = xhrUpload('/squad/v1/rag/attachments?filename=a.pdf', body, {
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/octet-stream' },
    });

    const xhr = lastXhr();
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('/squad/v1/rag/attachments?filename=a.pdf');
    expect(xhr.headers).toEqual({ Authorization: 'Bearer t', 'Content-Type': 'application/octet-stream' });
    expect(xhr.body).toBe(body);

    xhr.respond(202, '{"id":"x1"}');
    await expect(promise).resolves.toEqual({ status: 202, json: { id: 'x1' } });
  });

  it('emite o progresso do envio em percentual', async () => {
    const onProgress = vi.fn();
    const promise = xhrUpload('/u', new Blob(['abc']), { onProgress });

    const xhr = lastXhr();
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
    // Sem tamanho conhecido não há percentual a emitir.
    xhr.upload.onprogress?.({ lengthComputable: false, loaded: 10, total: 0 });
    xhr.respond(200, '{}');
    await promise;

    expect(onProgress.mock.calls).toEqual([[25], [100]]);
  });

  it('devolve 413 como resultado, não como exceção', async () => {
    const promise = xhrUpload('/u', new Blob(['abc']));
    lastXhr().respond(413, '{"detail":"too large"}');
    await expect(promise).resolves.toEqual({ status: 413, json: { detail: 'too large' } });
  });

  it('corpo que não é JSON volta como json null', async () => {
    const promise = xhrUpload('/u', new Blob(['abc']));
    lastXhr().respond(502, '<html>bad gateway</html>');
    await expect(promise).resolves.toEqual({ status: 502, json: null });
  });

  it('erro de rede vira status 0', async () => {
    const promise = xhrUpload('/u', new Blob(['abc']));
    lastXhr().onerror?.();
    await expect(promise).resolves.toEqual({ status: 0, json: null });
  });

  it('o abort do signal cancela o envio e rejeita com AbortError', async () => {
    const controller = new AbortController();
    const promise = xhrUpload('/u', new Blob(['abc']), { signal: controller.signal });

    controller.abort();

    expect(lastXhr().aborted).toBe(true);
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('signal já abortado rejeita sem enviar', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(xhrUpload('/u', new Blob(['abc']), { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(FakeXhr.last).toBeNull();
  });
});
