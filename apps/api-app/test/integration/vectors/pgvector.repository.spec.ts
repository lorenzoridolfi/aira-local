import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { PgVectorRepository } from '../../../src/infrastructure/vectors/pgvector.repository';
import type { VectorRecord } from '../../../src/application/ports/vectors.port';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://aira:aira@localhost:5432/aira_app_test';

// Precisa casar com a coluna criada pelo próprio SQL aplicado no `beforeAll` abaixo:
// `embedding vector(1024)` em sql/migrations/001-create-vector-store.sql — a dimensão
// do dev (cohere.embed-multilingual-v3). Divergir dá `expected 1024 dimensions, not N`
// em todo insert. A dimensão é fixa no SQL (não parametrizada), então não adianta lê-la
// de EMBEDDING_DIMENSIONS — cujo default, aliás, também é 1024.
const DIMENSIONS = 1024;

const TENANT_A = randomUUID();
const TENANT_B = randomUUID();
const WORKSPACE = randomUUID();
const ASSET_A = randomUUID();

function randomVector(dims = DIMENSIONS): number[] {
  return Array.from({ length: dims }, () => Math.random() * 2 - 1);
}

function normalizeVector(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
  return v.map((x) => x / norm);
}

describe('PgVectorRepository (Integration)', () => {
  let pool: InstanceType<typeof Pool>;
  let repo: PgVectorRepository;

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });

    // Apply pgvector migration
    const migrationPath = resolve(__dirname, '../../../sql/migrations/001-create-vector-store.sql');
    const migrationSql = readFileSync(migrationPath, 'utf8');
    await pool.query(migrationSql);

    repo = new PgVectorRepository(pool);
  });

  afterAll(async () => {
    await pool.query('DELETE FROM vector_store WHERE tenant_id IN ($1, $2)', [TENANT_A, TENANT_B]);
    await pool.end();
  });

  afterEach(async () => {
    await pool.query('DELETE FROM vector_store WHERE tenant_id IN ($1, $2)', [TENANT_A, TENANT_B]);
  });

  function makeRecord(overrides: Partial<VectorRecord> = {}): VectorRecord {
    return {
      vectorId: randomUUID(),
      tenantId: TENANT_A,
      workspaceId: WORKSPACE,
      assetId: ASSET_A,
      chunkOrdinal: 0,
      contentHash: 'hash-' + randomUUID().slice(0, 8),
      embedding: normalizeVector(randomVector()),
      metadata: { source: 'test' },
      ...overrides,
    };
  }

  it('deve inserir e recuperar vetor por similaridade cosine', async () => {
    const embedding = normalizeVector(randomVector());
    const record = makeRecord({ embedding });

    await repo.upsert([record]);

    const results = await repo.query({
      tenantId: TENANT_A,
      embedding,
      topK: 5,
      minScore: 0.5,
    });

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]!.vectorId).toBe(record.vectorId);
    expect(results[0]!.score).toBeCloseTo(1.0, 2);
  });

  it('deve respeitar isolamento de tenant (tenant A nao ve vetores de tenant B)', async () => {
    const embedding = normalizeVector(randomVector());
    const recordA = makeRecord({ tenantId: TENANT_A, embedding });

    await repo.upsert([recordA]);

    const results = await repo.query({
      tenantId: TENANT_B,
      embedding,
      topK: 10,
      minScore: 0.0,
    });

    expect(results).toHaveLength(0);
  });

  it('deve fazer upsert (atualizar embedding quando chunk_ordinal ja existe)', async () => {
    const firstEmbedding = normalizeVector(randomVector());
    const secondEmbedding = normalizeVector(randomVector());

    const record = makeRecord({ embedding: firstEmbedding });

    await repo.upsert([record]);

    const updatedRecord: VectorRecord = {
      ...record,
      vectorId: randomUUID(),
      embedding: secondEmbedding,
      contentHash: 'updated-hash',
    };
    await repo.upsert([updatedRecord]);

    // Query with the new embedding should score high
    const results = await repo.query({
      tenantId: TENANT_A,
      embedding: secondEmbedding,
      topK: 5,
      minScore: 0.5,
    });

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]!.score).toBeCloseTo(1.0, 2);

    // Verify only one record exists for this chunk_ordinal
    const countResult = await pool.query(
      'SELECT count(*) FROM vector_store WHERE tenant_id = $1 AND asset_id = $2 AND chunk_ordinal = $3',
      [TENANT_A, record.assetId, record.chunkOrdinal]
    );
    expect(Number(countResult.rows[0].count)).toBe(1);
  });

  it('deve deletar todos os vetores de um asset', async () => {
    const records = [
      makeRecord({ chunkOrdinal: 0 }),
      makeRecord({ chunkOrdinal: 1 }),
      makeRecord({ chunkOrdinal: 2 }),
    ];

    await repo.upsert(records);

    const deleted = await repo.deleteByAsset(TENANT_A, ASSET_A);
    expect(deleted).toBe(3);

    const countResult = await pool.query(
      'SELECT count(*) FROM vector_store WHERE tenant_id = $1 AND asset_id = $2',
      [TENANT_A, ASSET_A]
    );
    expect(Number(countResult.rows[0].count)).toBe(0);
  });

  it('deve deletar vetor individual por vectorId e tenantId', async () => {
    const record = makeRecord();
    await repo.upsert([record]);

    await repo.deleteByVector(TENANT_A, record.vectorId);

    const countResult = await pool.query('SELECT count(*) FROM vector_store WHERE id = $1', [
      record.vectorId,
    ]);
    expect(Number(countResult.rows[0].count)).toBe(0);
  });

  it('deve filtrar por workspaceId quando informado', async () => {
    const wsA = randomUUID();
    const wsB = randomUUID();
    const embedding = normalizeVector(randomVector());

    const recordWsA = makeRecord({ workspaceId: wsA, embedding, chunkOrdinal: 0 });
    const recordWsB = makeRecord({ workspaceId: wsB, chunkOrdinal: 1 });

    await repo.upsert([recordWsA, recordWsB]);

    const results = await repo.query({
      tenantId: TENANT_A,
      embedding,
      topK: 10,
      minScore: 0.0,
      workspaceId: wsA,
    });

    expect(results.length).toBe(1);
    expect(results[0]!.vectorId).toBe(recordWsA.vectorId);
  });

  it('deve respeitar minScore e retornar vazio quando nenhum resultado atinge threshold', async () => {
    const embedding = normalizeVector(randomVector());
    const unrelatedEmbedding = normalizeVector(randomVector());

    await repo.upsert([makeRecord({ embedding: unrelatedEmbedding })]);

    const results = await repo.query({
      tenantId: TENANT_A,
      embedding,
      topK: 10,
      minScore: 0.99,
    });

    expect(results).toHaveLength(0);
  });

  it('deve retornar resultados ordenados por score descendente', async () => {
    const baseVector = normalizeVector(randomVector());

    // Create vectors with known similarity relationship
    const similarVector = normalizeVector(
      baseVector.map((v, i) => (i < 512 ? v : Math.random() * 0.1))
    );
    const lessSimilarVector = normalizeVector(randomVector());

    await repo.upsert([
      makeRecord({ embedding: similarVector, chunkOrdinal: 0 }),
      makeRecord({ embedding: lessSimilarVector, chunkOrdinal: 1 }),
    ]);

    const results = await repo.query({
      tenantId: TENANT_A,
      embedding: baseVector,
      topK: 10,
      minScore: 0.0,
    });

    if (results.length >= 2) {
      expect(results[0]!.score).toBeGreaterThanOrEqual(results[1]!.score);
    }
  });

  it('deve persistir e retornar metadata JSONB', async () => {
    const embedding = normalizeVector(randomVector());
    const metadata = { page: 5, title: 'Test Document', tags: ['a', 'b'] };
    const record = makeRecord({ embedding, metadata });

    await repo.upsert([record]);

    const results = await repo.query({
      tenantId: TENANT_A,
      embedding,
      topK: 1,
      minScore: 0.5,
    });

    expect(results[0]!.metadata).toEqual(metadata);
  });

  it('nao deve permitir tenant B deletar vetores de tenant A', async () => {
    const record = makeRecord({ tenantId: TENANT_A });
    await repo.upsert([record]);

    const deleted = await repo.deleteByAsset(TENANT_B, record.assetId);
    expect(deleted).toBe(0);

    const countResult = await pool.query('SELECT count(*) FROM vector_store WHERE id = $1', [
      record.vectorId,
    ]);
    expect(Number(countResult.rows[0].count)).toBe(1);
  });
});
