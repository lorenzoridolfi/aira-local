import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  gerarPersonas,
  confirmarPreview,
  gerarAtributosSSE,
  gerarDiretoEventSource,
  fetchGerarDiretoTicket,
} from './personas-sse';
import type { SSEChunk } from './personas-sse';
import { apiFetch } from '@/lib/api';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));

const API_BASE = 'http://localhost:3000';

type ReadResult = { done: boolean; value?: Uint8Array };

/**
 * Marcador de falha do stream. NÃO usar `instanceof Error` como sentinela: no
 * jsdom `DOMException` NÃO herda de Error, e o read jamais rejeitaria.
 */
type Throws = { throws: unknown };
const throws = (err: unknown): Throws => ({ throws: err });

type Chunk = string | Throws;

/** Reader fake: um item `throws(e)` faz o `read()` rejeitar naquele ponto. */
function makeReader(chunks: Chunk[]) {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    read: vi.fn(async (): Promise<ReadResult> => {
      if (i >= chunks.length) return { done: true, value: undefined };
      const next = chunks[i++];
      if (typeof next !== 'string') throw next.throws;
      return { done: false, value: encoder.encode(next) };
    }),
    releaseLock: vi.fn(),
  };
}

function mockFetch(
  chunks: Chunk[],
  init: { ok?: boolean; status?: number; text?: () => Promise<string>; noBody?: boolean } = {},
) {
  const reader = makeReader(chunks);
  const res = {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    text: init.text ?? (async () => ''),
    body: init.noBody ? undefined : { getReader: () => reader },
  };
  // Params tipados: sem eles o TS infere `mock.calls: [][]` e indexar dá TS2493.
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => res);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { fetchMock, reader };
}

function line(chunk: Partial<SSEChunk>): string {
  return `data: ${JSON.stringify(chunk)}\n`;
}

async function collect(gen: AsyncGenerator<SSEChunk>): Promise<SSEChunk[]> {
  const out: SSEChunk[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('streamSSE (via gerarPersonas)', () => {
  it('faz POST com Content-Type, Bearer e signal', async () => {
    const { fetchMock } = mockFetch([]);
    const controller = new AbortController();

    await collect(
      gerarPersonas({ quantidade: 3 } as never, {
        token: 'tok-1',
        signal: controller.signal,
      }),
    );

    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE}/personas/gerar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-1',
      },
      body: JSON.stringify({ quantidade: 3 }),
      signal: controller.signal,
    });
  });

  it('omite o header Authorization quando o token é null', async () => {
    const { fetchMock } = mockFetch([]);

    await collect(gerarPersonas({} as never, { token: null }));

    const init = fetchMock.mock.calls[0]?.[1] as unknown as {
      headers: Record<string, string>;
    };
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('emite os chunks na ordem recebida', async () => {
    mockFetch([
      line({ tipo: 'progresso', etapa: 'a', atual: 1, total: 3 }),
      line({ tipo: 'progresso', etapa: 'b', atual: 2, total: 3 }),
      line({ tipo: 'concluido', personas: [{ id: 'p1', nome: 'Ana' }] }),
    ]);

    const chunks = await collect(gerarPersonas({} as never, { token: 't' }));

    expect(chunks).toEqual([
      { tipo: 'progresso', etapa: 'a', atual: 1, total: 3 },
      { tipo: 'progresso', etapa: 'b', atual: 2, total: 3 },
      { tipo: 'concluido', personas: [{ id: 'p1', nome: 'Ana' }] },
    ]);
  });

  it('remonta um frame partido entre dois chunks da rede', async () => {
    const full = line({ tipo: 'progresso', etapa: 'partida' });
    const cut = Math.floor(full.length / 2);
    mockFetch([full.slice(0, cut), full.slice(cut)]);

    const chunks = await collect(gerarPersonas({} as never, { token: 't' }));

    expect(chunks).toEqual([{ tipo: 'progresso', etapa: 'partida' }]);
  });

  it('ignora linhas fora do protocolo, data vazio e JSON quebrado', async () => {
    mockFetch([
      ': keep-alive\n',
      'event: message\n',
      '\n',
      'data:\n',
      'data:    \n',
      'data: {nao-e-json\n',
      line({ tipo: 'concluido' }),
    ]);

    const chunks = await collect(gerarPersonas({} as never, { token: 't' }));

    expect(chunks).toEqual([{ tipo: 'concluido' }]);
  });

  it('faz flush do último frame quando o stream fecha sem \\n final', async () => {
    mockFetch([
      line({ tipo: 'progresso' }),
      `data: ${JSON.stringify({ tipo: 'concluido' })}`,
    ]);

    const chunks = await collect(gerarPersonas({} as never, { token: 't' }));

    expect(chunks).toEqual([{ tipo: 'progresso' }, { tipo: 'concluido' }]);
  });

  it('descarta a cauda quando ela não é um frame data: válido', async () => {
    mockFetch([line({ tipo: 'progresso' }), 'data: {cauda-quebrada']);

    const chunks = await collect(gerarPersonas({} as never, { token: 't' }));

    expect(chunks).toEqual([{ tipo: 'progresso' }]);
  });

  it('descarta a cauda quando ela não começa com data:', async () => {
    mockFetch([line({ tipo: 'progresso' }), 'lixo sem prefixo']);

    const chunks = await collect(gerarPersonas({} as never, { token: 't' }));

    expect(chunks).toEqual([{ tipo: 'progresso' }]);
  });

  it('descarta a cauda quando o data: vem vazio', async () => {
    mockFetch([line({ tipo: 'progresso' }), 'data:   ']);

    const chunks = await collect(gerarPersonas({} as never, { token: 't' }));

    expect(chunks).toEqual([{ tipo: 'progresso' }]);
  });

  it('lança com o corpo do erro quando a resposta não é ok', async () => {
    mockFetch([], { ok: false, status: 422, text: async () => 'payload inválido' });

    await expect(
      collect(gerarPersonas({} as never, { token: 't' })),
    ).rejects.toThrow('payload inválido');
  });

  it('lança com status quando o corpo do erro vem vazio', async () => {
    mockFetch([], { ok: false, status: 500 });

    await expect(
      collect(gerarPersonas({} as never, { token: 't' })),
    ).rejects.toThrow('SSE request failed: 500');
  });

  it('lança com status quando o corpo do erro é ilegível', async () => {
    mockFetch([], {
      ok: false,
      status: 502,
      text: async () => {
        throw new Error('sem corpo');
      },
    });

    await expect(
      collect(gerarPersonas({} as never, { token: 't' })),
    ).rejects.toThrow('SSE request failed: 502');
  });

  it('lança quando a resposta não tem body legível', async () => {
    mockFetch([], { noBody: true });

    await expect(
      collect(gerarPersonas({} as never, { token: 't' })),
    ).rejects.toThrow('Response body is not readable');
  });

  it('libera o lock ao terminar o stream', async () => {
    const { reader } = mockFetch([line({ tipo: 'concluido' })]);

    await collect(gerarPersonas({} as never, { token: 't' }));

    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it('libera o lock quando o consumidor abandona o generator (break)', async () => {
    const { reader } = mockFetch([
      line({ tipo: 'progresso' }),
      line({ tipo: 'concluido' }),
    ]);

    for await (const _c of gerarPersonas({} as never, { token: 't' })) {
      break;
    }

    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it('propaga erro de leitura e ainda libera o lock', async () => {
    const { reader } = mockFetch([throws(new Error('socket reset'))]);

    await expect(
      collect(gerarPersonas({} as never, { token: 't' })),
    ).rejects.toThrow('socket reset');
    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it('confirmarPreview e gerarAtributosSSE apontam para as próprias rotas', async () => {
    const { fetchMock } = mockFetch([]);
    await collect(confirmarPreview({ token: 't' }));
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `${API_BASE}/personas/confirmar-preview`,
    );

    const { fetchMock: f2 } = mockFetch([]);
    await collect(gerarAtributosSSE({ x: 1 } as never, { token: 't' }));
    expect(f2.mock.calls[0]?.[0]).toBe(`${API_BASE}/personas/gerar-atributos`);
    expect((f2.mock.calls[0]?.[1] as unknown as { body: string }).body).toBe(
      JSON.stringify({ x: 1 }),
    );
  });
});

describe('fetchGerarDiretoTicket', () => {
  it('delega ao apiFetch com POST + token + payload', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ticket: 'tk', expires_in: 60 });

    await expect(
      fetchGerarDiretoTicket({ quantidade: 2 } as never, 'tok'),
    ).resolves.toEqual({ ticket: 'tk', expires_in: 60 });

    expect(apiFetch).toHaveBeenCalledWith('/personas/gerar-direto/ticket', {
      method: 'POST',
      token: 'tok',
      body: JSON.stringify({ quantidade: 2 }),
    });
  });
});

// ─── EventSource fake (jsdom não implementa EventSource) ───

class FakeEventSource {
  static last: FakeEventSource | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();

  constructor(public url: string) {
    FakeEventSource.last = this;
  }

  emit(data: unknown) {
    this.onmessage?.({
      data: typeof data === 'string' ? data : JSON.stringify(data),
    } as MessageEvent);
  }
}

describe('gerarDiretoEventSource', () => {
  beforeEach(() => {
    FakeEventSource.last = null;
    (globalThis as { EventSource?: unknown }).EventSource = FakeEventSource;
  });

  afterEach(() => {
    delete (globalThis as { EventSource?: unknown }).EventSource;
  });

  it('abre o stream com o ticket encodado na query', () => {
    void gerarDiretoEventSource('tk 1/2');
    expect(FakeEventSource.last?.url).toBe(
      `${API_BASE}/personas/gerar-direto/stream?ticket=${encodeURIComponent('tk 1/2')}`,
    );
  });

  it('resolve concluido e fecha a conexão no terminal de sucesso', async () => {
    const onProgress = vi.fn();
    const promise = gerarDiretoEventSource('tk', { onProgress });
    const es = FakeEventSource.last!;

    es.emit({ tipo: 'progresso', etapa: 'a' });
    es.emit({ tipo: 'concluido' });

    await expect(promise).resolves.toEqual({ status: 'concluido' });
    expect(onProgress).toHaveBeenCalledExactlyOnceWith({
      tipo: 'progresso',
      etapa: 'a',
    });
    expect(es.close).toHaveBeenCalledOnce();
  });

  it('resolve erro com a mensagem do backend', async () => {
    const promise = gerarDiretoEventSource('tk');
    FakeEventSource.last!.emit({ tipo: 'erro', mensagem: 'LLM fora do ar' });

    await expect(promise).resolves.toEqual({
      status: 'erro',
      mensagem: 'LLM fora do ar',
    });
  });

  it('usa mensagem padrão quando o erro vem sem mensagem', async () => {
    const promise = gerarDiretoEventSource('tk');
    FakeEventSource.last!.emit({ tipo: 'erro' });

    await expect(promise).resolves.toEqual({
      status: 'erro',
      mensagem: 'Erro na geração',
    });
  });

  it('ignora data vazio e JSON quebrado sem encerrar', async () => {
    const onProgress = vi.fn();
    const promise = gerarDiretoEventSource('tk', { onProgress });
    const es = FakeEventSource.last!;

    es.emit('');
    es.emit('{nao-e-json');
    es.emit({ tipo: 'progresso' });
    expect(es.close).not.toHaveBeenCalled();

    es.emit({ tipo: 'concluido' });
    await expect(promise).resolves.toEqual({ status: 'concluido' });
    expect(onProgress).toHaveBeenCalledOnce();
  });

  it('onerror antes do terminal vira interrompido', async () => {
    const promise = gerarDiretoEventSource('tk');
    FakeEventSource.last!.onerror?.();

    await expect(promise).resolves.toEqual({ status: 'interrompido' });
  });

  it('só resolve uma vez — onerror depois do terminal é ignorado', async () => {
    const promise = gerarDiretoEventSource('tk');
    const es = FakeEventSource.last!;

    es.emit({ tipo: 'concluido' });
    es.onerror?.();

    await expect(promise).resolves.toEqual({ status: 'concluido' });
    expect(es.close).toHaveBeenCalledOnce();
  });

  it('signal já abortado resolve cancelado imediatamente', async () => {
    const controller = new AbortController();
    controller.abort();

    const promise = gerarDiretoEventSource('tk', { signal: controller.signal });

    await expect(promise).resolves.toEqual({ status: 'cancelado' });
    expect(FakeEventSource.last?.close).toHaveBeenCalledOnce();
  });

  it('abort durante o stream resolve cancelado e fecha a conexão', async () => {
    const controller = new AbortController();
    const promise = gerarDiretoEventSource('tk', { signal: controller.signal });
    const es = FakeEventSource.last!;

    es.emit({ tipo: 'progresso' });
    controller.abort();

    await expect(promise).resolves.toEqual({ status: 'cancelado' });
    expect(es.close).toHaveBeenCalledOnce();
  });
});
