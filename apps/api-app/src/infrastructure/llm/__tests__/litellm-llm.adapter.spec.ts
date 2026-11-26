import { LiteLlmAdapter } from '../litellm-llm.adapter';
import type { LlmChunk } from '../../../application/ports/llm.port';

vi.mock('../../../config/env', () => ({
  env: {
    LITELLM_BASE_URL: 'https://litellm.test/v1/',
    LITELLM_API_KEY: 'sk-litellm-test',
    LITELLM_CHAT_MODEL: 'gpt-5.4',
  },
}));

const mockFetch = vi.fn();

/** Resposta SSE como o gateway manda, com o corpo partido nos `pedacos` dados. */
function sseResponse(pedacos: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of pedacos) controller.enqueue(encoder.encode(p));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function evento(dados: unknown): string {
  return `data: ${JSON.stringify(dados)}\n\n`;
}

async function coletar(gen: AsyncGenerator<LlmChunk>): Promise<LlmChunk[]> {
  const out: LlmChunk[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

function corpoEnviado(): Record<string, unknown> {
  const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

const params = { system: 'voce e util', messages: [{ role: 'user' as const, content: 'oi' }] };

describe('LiteLlmAdapter', () => {
  let adapter: LiteLlmAdapter;

  beforeEach(() => {
    mockFetch.mockReset();
    vi.stubGlobal('fetch', mockFetch);
    adapter = new LiteLlmAdapter();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('chama /chat/completions do gateway com a key no Bearer', async () => {
    mockFetch.mockResolvedValue(sseResponse(['data: [DONE]\n\n']));

    await coletar(adapter.streamChat(params));

    expect(mockFetch).toHaveBeenCalledWith(
      'https://litellm.test/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer sk-litellm-test',
        },
      }),
    );
  });

  it('emite um chunk de texto por delta e fecha com done', async () => {
    mockFetch.mockResolvedValue(
      sseResponse([
        evento({ choices: [{ delta: { content: 'Olá' } }] }),
        evento({ choices: [{ delta: { content: ', mundo' } }] }),
        'data: [DONE]\n\n',
      ]),
    );

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks).toEqual([
      { type: 'text', text: 'Olá' },
      { type: 'text', text: ', mundo' },
      { type: 'done', inputTokens: 0, outputTokens: 0, model: 'gpt-5.4' },
    ]);
  });

  it('remonta um evento partido entre dois chunks do stream', async () => {
    const inteiro = evento({ choices: [{ delta: { content: 'partido' } }] });
    mockFetch.mockResolvedValue(
      sseResponse([inteiro.slice(0, 15), inteiro.slice(15), 'data: [DONE]\n\n']),
    );

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks[0]).toEqual({ type: 'text', text: 'partido' });
  });

  it('propaga a contagem de tokens do ultimo usage para o done', async () => {
    mockFetch.mockResolvedValue(
      sseResponse([
        evento({ choices: [{ delta: { content: 'a' } }] }),
        evento({ choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } }),
        'data: [DONE]\n\n',
      ]),
    );

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks.at(-1)).toEqual({
      type: 'done',
      inputTokens: 11,
      outputTokens: 7,
      model: 'gpt-5.4',
    });
  });

  // Sem include_usage o gateway não manda `usage` no stream e o done sai com tokens zerados.
  it('pede usage no stream e envia o system antes das mensagens', async () => {
    mockFetch.mockResolvedValue(sseResponse([]));

    await coletar(adapter.streamChat(params));

    expect(corpoEnviado()).toEqual({
      model: 'gpt-5.4',
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: 2048,
      messages: [
        { role: 'system', content: 'voce e util' },
        { role: 'user', content: 'oi' },
      ],
    });
  });

  it('respeita o maxTokens do chamador quando informado', async () => {
    mockFetch.mockResolvedValue(sseResponse([]));

    await coletar(adapter.streamChat({ ...params, maxTokens: 128 }));

    expect(corpoEnviado()).toEqual(expect.objectContaining({ max_completion_tokens: 128 }));
  });

  it('transforma resposta HTTP de erro em exceção com o status', async () => {
    mockFetch.mockResolvedValue(new Response('{"error":"Unauthorized"}', { status: 401 }));

    await expect(coletar(adapter.streamChat(params))).rejects.toThrow(
      'LiteLLM /chat/completions falhou (401): {"error":"Unauthorized"}',
    );
  });

  it('propaga falha de rede', async () => {
    mockFetch.mockRejectedValue(new TypeError('fetch failed'));

    await expect(coletar(adapter.streamChat(params))).rejects.toThrow('fetch failed');
  });
});
