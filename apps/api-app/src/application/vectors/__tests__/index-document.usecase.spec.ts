import { IndexDocumentUseCase, type IndexDocumentInput } from '../index-document.usecase';
import { FakeEmbeddingAdapter, InMemoryVectorRepository } from './fakes';
import { MissingTenantError, EmbeddingDimensionMismatchError } from '../../../domain/errors/vector-errors';
import type { EmbeddingPort } from '../../ports/embedding.port';

function makeValidInput(overrides: Partial<IndexDocumentInput> = {}): IndexDocumentInput {
  return {
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    assetId: 'asset-001',
    chunks: ['Chunk one content', 'Chunk two content', 'Chunk three content'],
    ...overrides,
  };
}

describe('IndexDocumentUseCase', () => {
  let useCase: IndexDocumentUseCase;
  let embedding: FakeEmbeddingAdapter;
  let vectors: InMemoryVectorRepository;

  beforeEach(() => {
    embedding = new FakeEmbeddingAdapter(1024, 3);
    vectors = new InMemoryVectorRepository();
    useCase = new IndexDocumentUseCase(embedding, vectors);
  });

  it('deve gerar embeddings e persistir vetores para documento com multiplos chunks', async () => {
    const result = await useCase.execute(makeValidInput());

    expect(result.indexed).toBe(3);
    expect(vectors.records).toHaveLength(3);
  });

  it('deve usar inputType search_document ao chamar EmbeddingPort', async () => {
    await useCase.execute(makeValidInput());

    expect(embedding.lastInputType).toBe('search_document');
  });

  it('deve deletar vetores antigos do asset antes de re-indexar', async () => {
    await useCase.execute(makeValidInput());
    expect(vectors.records).toHaveLength(3);

    await useCase.execute(makeValidInput({ chunks: ['New chunk'] }));
    expect(vectors.records).toHaveLength(1);
  });

  it('deve rejeitar documento sem tenantId', async () => {
    await expect(
      useCase.execute(makeValidInput({ tenantId: '' })),
    ).rejects.toBeInstanceOf(MissingTenantError);
  });

  it('deve respeitar maxBatchSize do adapter (chunked calls)', async () => {
    const chunks = Array.from({ length: 7 }, (_, i) => `Chunk ${i}`);
    await useCase.execute(makeValidInput({ chunks }));

    // maxBatchSize=3, 7 chunks => 3 batch calls (3+3+1)
    expect(embedding.callCount).toBe(3);
    expect(vectors.records).toHaveLength(7);
  });

  it('deve validar que embedding retornado tem dimensao correta', async () => {
    const mismatchEmbedding: EmbeddingPort = {
      dimensions: 1024,
      maxBatchSize: 3,
      async embed(texts) {
        return texts.map(() => new Array(512).fill(0.1));
      },
      async embedSingle() {
        return new Array(512).fill(0.1);
      },
    };
    const badUseCase = new IndexDocumentUseCase(mismatchEmbedding, vectors);

    await expect(
      badUseCase.execute(makeValidInput({ chunks: ['test'] })),
    ).rejects.toBeInstanceOf(EmbeddingDimensionMismatchError);
  });

  it('deve retornar indexed=0 e skipped=0 para chunks vazio', async () => {
    const result = await useCase.execute(makeValidInput({ chunks: [] }));

    expect(result.indexed).toBe(0);
    expect(result.skipped).toBe(0);
    expect(vectors.records).toHaveLength(0);
  });

  it('deve atribuir chunk_ordinal baseado na posicao do array', async () => {
    await useCase.execute(makeValidInput());

    expect(vectors.records[0].chunkOrdinal).toBe(0);
    expect(vectors.records[1].chunkOrdinal).toBe(1);
    expect(vectors.records[2].chunkOrdinal).toBe(2);
  });

  it('deve calcular content_hash SHA-256 para cada chunk', async () => {
    await useCase.execute(makeValidInput({ chunks: ['test content'] }));

    const record = vectors.records[0];
    expect(record.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('deve persistir tenantId, workspaceId e assetId em cada record', async () => {
    await useCase.execute(makeValidInput());

    for (const record of vectors.records) {
      expect(record.tenantId).toBe('tenant-001');
      expect(record.workspaceId).toBe('workspace-001');
      expect(record.assetId).toBe('asset-001');
    }
  });
});
