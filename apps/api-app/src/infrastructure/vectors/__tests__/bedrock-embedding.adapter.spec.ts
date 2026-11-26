import { mockClient } from 'aws-sdk-client-mock';
import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { BedrockEmbeddingAdapter } from '../bedrock-embedding.adapter';

vi.mock('../../../config/env', () => ({
  env: {
    EMBEDDING_PROVIDER: 'bedrock',
    EMBEDDING_DIMENSIONS: 1024,
    AWS_REGION: 'us-east-1',
    BEDROCK_EMBEDDING_MODEL_ID: 'cohere.embed-multilingual-v3',
  },
}));

const bedrockMock = mockClient(BedrockRuntimeClient);

function makeEmbeddingResponse(embeddings: number[][]) {
  const bytes = new TextEncoder().encode(JSON.stringify({ embeddings }));
  return Object.assign(bytes, { transformToString: () => JSON.stringify({ embeddings }) });
}

describe('BedrockEmbeddingAdapter', () => {
  let adapter: BedrockEmbeddingAdapter;

  beforeEach(() => {
    bedrockMock.reset();
    adapter = new BedrockEmbeddingAdapter();
  });

  it('deve ter dimensions e maxBatchSize corretos', () => {
    expect(adapter.dimensions).toBe(1024);
    expect(adapter.maxBatchSize).toBe(96);
  });

  it('deve retornar embeddings para batch de textos', async () => {
    const fakeEmbeddings = [
      Array.from({ length: 1024 }, () => 0.1),
      Array.from({ length: 1024 }, () => 0.2),
    ];

    bedrockMock.on(InvokeModelCommand).resolves({
      body: makeEmbeddingResponse(fakeEmbeddings),
    });

    const result = await adapter.embed(
      ['texto 1', 'texto 2'],
      'search_document',
    );

    expect(result).toHaveLength(2);
    expect(result[0]).toHaveLength(1024);
    expect(result[1]).toHaveLength(1024);
  });

  it('deve serializar input_type corretamente para search_document', async () => {
    bedrockMock.on(InvokeModelCommand).callsFake((input) => {
      const body = JSON.parse(new TextDecoder().decode(input.body));
      expect(body.input_type).toBe('search_document');
      expect(body.truncate).toBe('END');
      return { body: makeEmbeddingResponse([Array.from({ length: 1024 }, () => 0.1)]) };
    });

    await adapter.embed(['texto'], 'search_document');
  });

  it('deve serializar input_type corretamente para search_query', async () => {
    bedrockMock.on(InvokeModelCommand).callsFake((input) => {
      const body = JSON.parse(new TextDecoder().decode(input.body));
      expect(body.input_type).toBe('search_query');
      return { body: makeEmbeddingResponse([Array.from({ length: 1024 }, () => 0.1)]) };
    });

    await adapter.embed(['query'], 'search_query');
  });

  it('deve usar embedSingle para retornar um unico vetor', async () => {
    const fakeEmbedding = Array.from({ length: 1024 }, () => 0.5);
    bedrockMock.on(InvokeModelCommand).resolves({
      body: makeEmbeddingResponse([fakeEmbedding]),
    });

    const result = await adapter.embedSingle('texto', 'search_query');
    expect(result).toHaveLength(1024);
    expect(result[0]).toBe(0.5);
  });

  it('deve propagar erro do SDK', async () => {
    bedrockMock.on(InvokeModelCommand).rejects(new Error('ThrottlingException'));

    await expect(adapter.embed(['texto'], 'search_document')).rejects.toThrow(
      'ThrottlingException',
    );
  });
});
