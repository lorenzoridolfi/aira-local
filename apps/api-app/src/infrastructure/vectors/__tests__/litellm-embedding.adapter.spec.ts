import { LiteLlmEmbeddingAdapter } from '../litellm-embedding.adapter';

vi.mock('../../../config/env', () => ({
  env: {
    EMBEDDING_PROVIDER: 'litellm',
    EMBEDDING_DIMENSIONS: 1024,
    LITELLM_BASE_URL: 'https://litellm.test/v1',
    LITELLM_API_KEY: 'sk-litellm-test',
    LITELLM_EMBEDDING_MODEL: 'embed-multilingual',
  },
}));

const mockFetch = vi.fn();

function jsonResponse(dados: unknown): Response {
  return new Response(JSON.stringify(dados), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function corpoEnviado(): Record<string, unknown> {
  const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

describe('LiteLlmEmbeddingAdapter', () => {
  let adapter: LiteLlmEmbeddingAdapter;

  beforeEach(() => {
    mockFetch.mockReset();
    vi.stubGlobal('fetch', mockFetch);
    adapter = new LiteLlmEmbeddingAdapter();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deve ter dimensions e maxBatchSize corretos', () => {
    expect(adapter.dimensions).toBe(1024);
    expect(adapter.maxBatchSize).toBe(96);
  });

  it('deve chamar /embeddings do gateway com a key no Bearer', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ data: [{ index: 0, embedding: [0.1] }] }));

    await adapter.embed(['texto'], 'search_query');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://litellm.test/v1/embeddings',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer sk-litellm-test',
        },
      }),
    );
  });

  it('deve retornar embeddings ordenados por index', async () => {
    mockFetch.mockResolvedValue(
      jsonResponse({
        data: [
          { index: 1, embedding: [0.2] },
          { index: 0, embedding: [0.1] },
        ],
      }),
    );

    const result = await adapter.embed(['texto 1', 'texto 2'], 'search_document');

    expect(result).toEqual([[0.1], [0.2]]);
  });

  it('deve enviar o model do gateway, a dimensao e o input_type', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ data: [{ index: 0, embedding: [0.1] }] }));

    await adapter.embed(['texto'], 'search_query');

    expect(corpoEnviado()).toEqual({
      model: 'embed-multilingual',
      input: ['texto'],
      dimensions: 1024,
      input_type: 'search_query',
    });
  });

  it('deve repassar search_document ao indexar', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ data: [{ index: 0, embedding: [0.1] }] }));

    await adapter.embed(['texto'], 'search_document');

    expect(corpoEnviado()).toEqual(expect.objectContaining({ input_type: 'search_document' }));
  });

  it('deve usar embedSingle para retornar um unico vetor', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ data: [{ index: 0, embedding: [0.3, 0.4] }] }));

    const result = await adapter.embedSingle('texto', 'search_document');

    expect(result).toEqual([0.3, 0.4]);
  });

  it('deve transformar resposta HTTP de erro em excecao com o status', async () => {
    mockFetch.mockResolvedValue(new Response('Rate limit exceeded', { status: 429 }));

    await expect(adapter.embed(['texto'], 'search_document')).rejects.toThrow(
      'LiteLLM /embeddings falhou (429): Rate limit exceeded',
    );
  });
});
