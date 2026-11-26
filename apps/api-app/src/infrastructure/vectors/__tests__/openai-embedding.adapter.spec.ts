import { OpenAIEmbeddingAdapter } from '../openai-embedding.adapter';

vi.mock('../../../config/env', () => ({
  env: {
    EMBEDDING_PROVIDER: 'openai',
    EMBEDDING_DIMENSIONS: 1536,
    OPENAI_API_KEY: 'sk-test-key',
    OPENAI_EMBEDDING_MODEL: 'text-embedding-3-small',
  },
}));

const mockCreate = vi.fn();

vi.mock('openai', () => {
  return {
    __esModule: true,
    default: class MockOpenAI {
      embeddings = { create: mockCreate };
    },
  };
});

describe('OpenAIEmbeddingAdapter', () => {
  let adapter: OpenAIEmbeddingAdapter;

  beforeEach(() => {
    mockCreate.mockReset();
    adapter = new OpenAIEmbeddingAdapter();
  });

  it('deve ter dimensions e maxBatchSize corretos', () => {
    expect(adapter.dimensions).toBe(1536);
    expect(adapter.maxBatchSize).toBe(2048);
  });

  it('deve retornar embeddings ordenados por index', async () => {
    const fakeData = [
      { index: 1, embedding: Array.from({ length: 1536 }, () => 0.2) },
      { index: 0, embedding: Array.from({ length: 1536 }, () => 0.1) },
    ];
    mockCreate.mockResolvedValue({ data: fakeData });

    const result = await adapter.embed(['texto 1', 'texto 2'], 'search_document');

    expect(result).toHaveLength(2);
    expect(result[0]![0]).toBe(0.1);
    expect(result[1]![0]).toBe(0.2);
  });

  // Regra typescript:S4043 — `Array#sort` ordena NO LUGAR. Ordenar `response.data` direto
  // muda um objeto que veio de fora do adapter; quem tivesse referência para ele veria a
  // ordem trocar sem ter pedido. O teste acima só prova o RETORNO ordenado e passa nas duas
  // implementações — é este aqui que separa uma da outra.
  it('nao deve mutar a ordem do array recebido do SDK', async () => {
    const fakeData = [
      { index: 1, embedding: [0.2] },
      { index: 0, embedding: [0.1] },
    ];
    mockCreate.mockResolvedValue({ data: fakeData });

    const result = await adapter.embed(['texto 1', 'texto 2'], 'search_document');

    expect(result[0]![0]).toBe(0.1);
    expect(fakeData.map((item) => item.index)).toEqual([1, 0]);
  });

  it('deve chamar o SDK com model correto', async () => {
    mockCreate.mockResolvedValue({
      data: [{ index: 0, embedding: Array.from({ length: 1536 }, () => 0.1) }],
    });

    await adapter.embed(['texto'], 'search_query');

    expect(mockCreate).toHaveBeenCalledWith({
      model: 'text-embedding-3-small',
      input: ['texto'],
    });
  });

  it('deve ignorar inputType (OpenAI nao diferencia)', async () => {
    mockCreate.mockResolvedValue({
      data: [{ index: 0, embedding: Array.from({ length: 1536 }, () => 0.1) }],
    });

    await adapter.embed(['texto'], 'search_document');
    await adapter.embed(['texto'], 'search_query');

    const calls = mockCreate.mock.calls;
    expect(calls[0][0]).not.toHaveProperty('input_type');
    expect(calls[1][0]).not.toHaveProperty('input_type');
  });

  it('deve usar embedSingle para retornar um unico vetor', async () => {
    mockCreate.mockResolvedValue({
      data: [{ index: 0, embedding: Array.from({ length: 1536 }, () => 0.3) }],
    });

    const result = await adapter.embedSingle('texto', 'search_document');
    expect(result).toHaveLength(1536);
    expect(result[0]).toBe(0.3);
  });

  it('deve propagar erro do SDK', async () => {
    mockCreate.mockRejectedValue(new Error('Rate limit exceeded'));

    await expect(adapter.embed(['texto'], 'search_document')).rejects.toThrow(
      'Rate limit exceeded',
    );
  });
});
