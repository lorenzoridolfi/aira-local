import { AzureEmbeddingAdapter } from '../azure-embedding.adapter';

vi.mock('../../../config/env', () => ({
  env: {
    EMBEDDING_PROVIDER: 'azure',
    EMBEDDING_DIMENSIONS: 1536,
    AZURE_OPENAI_ENDPOINT: 'https://test.openai.azure.com',
    AZURE_OPENAI_API_KEY: 'key-test',
    AZURE_OPENAI_EMBEDDING_DEPLOYMENT: 'text-embedding-3-small',
  },
}));

const mockCreate = vi.fn();

vi.mock('openai', () => {
  return {
    __esModule: true,
    default: class MockOpenAI {
      embeddings = { create: mockCreate };
    },
    AzureOpenAI: class MockAzureOpenAI {
      embeddings = { create: mockCreate };
    },
  };
});

describe('AzureEmbeddingAdapter', () => {
  let adapter: AzureEmbeddingAdapter;

  beforeEach(() => {
    mockCreate.mockReset();
    adapter = new AzureEmbeddingAdapter();
  });

  it('deve ter dimensions e maxBatchSize corretos', () => {
    expect(adapter.dimensions).toBe(1536);
    expect(adapter.maxBatchSize).toBe(2048);
  });

  it('deve retornar embeddings ordenados por index', async () => {
    const fakeData = [
      { index: 1, embedding: Array.from({ length: 1536 }, () => 0.4) },
      { index: 0, embedding: Array.from({ length: 1536 }, () => 0.3) },
    ];
    mockCreate.mockResolvedValue({ data: fakeData });

    const result = await adapter.embed(['texto 1', 'texto 2'], 'search_document');

    expect(result).toHaveLength(2);
    expect(result[0]![0]).toBe(0.3);
    expect(result[1]![0]).toBe(0.4);
  });

  // Regra typescript:S4043 — `Array#sort` ordena NO LUGAR. Ordenar `response.data` direto
  // muda um objeto que veio de fora do adapter; quem tivesse referência para ele veria a
  // ordem trocar sem ter pedido. O teste acima só prova o RETORNO ordenado e passa nas duas
  // implementações — é este aqui que separa uma da outra.
  it('nao deve mutar a ordem do array recebido do SDK', async () => {
    const fakeData = [
      { index: 1, embedding: [0.4] },
      { index: 0, embedding: [0.3] },
    ];
    mockCreate.mockResolvedValue({ data: fakeData });

    const result = await adapter.embed(['texto 1', 'texto 2'], 'search_document');

    expect(result[0]![0]).toBe(0.3);
    expect(fakeData.map((item) => item.index)).toEqual([1, 0]);
  });

  it('deve usar deployment name como model', async () => {
    mockCreate.mockResolvedValue({
      data: [{ index: 0, embedding: Array.from({ length: 1536 }, () => 0.1) }],
    });

    await adapter.embed(['texto'], 'search_query');

    expect(mockCreate).toHaveBeenCalledWith({
      model: 'text-embedding-3-small',
      input: ['texto'],
    });
  });

  it('deve usar embedSingle para retornar um unico vetor', async () => {
    mockCreate.mockResolvedValue({
      data: [{ index: 0, embedding: Array.from({ length: 1536 }, () => 0.7) }],
    });

    const result = await adapter.embedSingle('texto', 'search_query');
    expect(result).toHaveLength(1536);
    expect(result[0]).toBe(0.7);
  });

  it('deve propagar erro do SDK', async () => {
    mockCreate.mockRejectedValue(new Error('Unauthorized'));

    await expect(adapter.embed(['texto'], 'search_document')).rejects.toThrow(
      'Unauthorized',
    );
  });
});
