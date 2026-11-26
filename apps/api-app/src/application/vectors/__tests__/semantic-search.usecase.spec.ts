import { SemanticSearchUseCase, type SemanticSearchInput } from '../semantic-search.usecase';
import { FakeEmbeddingAdapter, InMemoryVectorRepository } from './fakes';
import { MissingTenantError } from '../../../domain/errors/vector-errors';
import type { VectorRecord } from '../../ports/vectors.port';
import { VECTOR_DEFAULT_TOP_K, VECTOR_MIN_SCORE } from '../../../config/constants';

function makeRecord(overrides: Partial<VectorRecord> = {}): VectorRecord {
  return {
    vectorId: 'vec-001',
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    assetId: 'asset-001',
    chunkOrdinal: 0,
    contentHash: 'hash-001',
    embedding: [],
    metadata: {},
    ...overrides,
  };
}

describe('SemanticSearchUseCase', () => {
  let useCase: SemanticSearchUseCase;
  let embedding: FakeEmbeddingAdapter;
  let vectors: InMemoryVectorRepository;

  beforeEach(() => {
    embedding = new FakeEmbeddingAdapter(1024, 3);
    vectors = new InMemoryVectorRepository();
    useCase = new SemanticSearchUseCase(embedding, vectors);
  });

  it('deve usar inputType search_query ao chamar EmbeddingPort', async () => {
    await useCase.execute({ tenantId: 'tenant-001', query: 'test query' });

    expect(embedding.lastInputType).toBe('search_query');
  });

  it('deve filtrar por tenantId obrigatoriamente', async () => {
    const vec = embedding['deterministicVector']('some text');
    await vectors.upsert([
      makeRecord({ tenantId: 'tenant-A', embedding: vec }),
      makeRecord({ tenantId: 'tenant-B', vectorId: 'vec-002', embedding: vec }),
    ]);

    const results = await useCase.execute({
      tenantId: 'tenant-A',
      query: 'some text',
      minScore: 0,
    });

    expect(results.every((r) => r.vectorId !== 'vec-002')).toBe(true);
  });

  it('deve filtrar por workspaceId quando informado', async () => {
    const vec = embedding['deterministicVector']('content');
    await vectors.upsert([
      makeRecord({ workspaceId: 'ws-1', embedding: vec }),
      makeRecord({ workspaceId: 'ws-2', vectorId: 'vec-002', chunkOrdinal: 1, embedding: vec }),
    ]);

    const results = await useCase.execute({
      tenantId: 'tenant-001',
      query: 'content',
      workspaceId: 'ws-1',
      minScore: 0,
    });

    expect(results).toHaveLength(1);
    expect(results[0].vectorId).toBe('vec-001');
  });

  it('deve respeitar topK', async () => {
    const vec = embedding['deterministicVector']('text');
    await vectors.upsert(
      Array.from({ length: 5 }, (_, i) =>
        makeRecord({ vectorId: `vec-${i}`, chunkOrdinal: i, embedding: vec }),
      ),
    );

    const results = await useCase.execute({
      tenantId: 'tenant-001',
      query: 'text',
      topK: 2,
      minScore: 0,
    });

    expect(results).toHaveLength(2);
  });

  it('deve retornar array vazio quando nenhum resultado atinge minScore', async () => {
    const vec = embedding['deterministicVector']('unrelated content');
    await vectors.upsert([makeRecord({ embedding: vec })]);

    const results = await useCase.execute({
      tenantId: 'tenant-001',
      query: 'completely different text that will have low similarity',
      minScore: 0.99,
    });

    expect(results).toHaveLength(0);
  });

  it('deve rejeitar query sem tenantId', async () => {
    await expect(
      useCase.execute({ tenantId: '', query: 'test' }),
    ).rejects.toBeInstanceOf(MissingTenantError);
  });

  it('deve retornar resultados ordenados por score descendente', async () => {
    const vec1 = embedding['deterministicVector']('exact match query');
    const vec2 = embedding['deterministicVector']('somewhat similar');
    await vectors.upsert([
      makeRecord({ vectorId: 'vec-1', chunkOrdinal: 0, embedding: vec2 }),
      makeRecord({ vectorId: 'vec-2', chunkOrdinal: 1, embedding: vec1 }),
    ]);

    const results = await useCase.execute({
      tenantId: 'tenant-001',
      query: 'exact match query',
      minScore: 0,
      topK: 10,
    });

    if (results.length >= 2) {
      expect(results[0].score).toBeGreaterThanOrEqual(results[1].score);
    }
  });

  it('deve usar VECTOR_DEFAULT_TOP_K quando topK nao informado', async () => {
    const vec = embedding['deterministicVector']('text');
    await vectors.upsert(
      Array.from({ length: 15 }, (_, i) =>
        makeRecord({ vectorId: `vec-${i}`, chunkOrdinal: i, embedding: vec }),
      ),
    );

    const results = await useCase.execute({
      tenantId: 'tenant-001',
      query: 'text',
      minScore: 0,
    });

    expect(results.length).toBeLessThanOrEqual(VECTOR_DEFAULT_TOP_K);
  });

  it('deve usar VECTOR_MIN_SCORE quando minScore nao informado', async () => {
    const vec = embedding['deterministicVector']('content');
    await vectors.upsert([makeRecord({ embedding: vec })]);

    const results = await useCase.execute({
      tenantId: 'tenant-001',
      query: 'content',
    });

    for (const result of results) {
      expect(result.score).toBeGreaterThanOrEqual(VECTOR_MIN_SCORE);
    }
  });
});
