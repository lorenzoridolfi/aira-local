import { PgVectorRepository } from '../pgvector.repository';

vi.mock('pgvector', () => ({
  toSql: (vec: number[]) => `[${vec.join(',')}]`,
}));

function createMockPool() {
  const mockClient = {
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: vi.fn(),
  };

  const pool = {
    connect: vi.fn().mockResolvedValue(mockClient),
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  };

  return { pool, mockClient };
}

describe('PgVectorRepository', () => {
  let repository: PgVectorRepository;
  let pool: ReturnType<typeof createMockPool>['pool'];
  let mockClient: ReturnType<typeof createMockPool>['mockClient'];

  beforeEach(() => {
    ({ pool, mockClient } = createMockPool());
    repository = new PgVectorRepository(pool as unknown as import('pg').Pool);
  });

  describe('upsert', () => {
    it('deve executar INSERT com ON CONFLICT para cada record', async () => {
      const records = [
        {
          vectorId: 'vec-1',
          tenantId: 'tenant-1',
          workspaceId: 'ws-1',
          assetId: 'asset-1',
          chunkOrdinal: 0,
          contentHash: 'hash-abc',
          embedding: [0.1, 0.2, 0.3],
          metadata: { page: 1 },
        },
      ];

      await repository.upsert(records);

      expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
      expect(mockClient.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO vector_store'),
        ['vec-1', 'tenant-1', 'ws-1', 'asset-1', 0, 'hash-abc', '[0.1,0.2,0.3]', '{"page":1}']
      );
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockClient.release).toHaveBeenCalled();
    });

    it('deve fazer ROLLBACK em caso de erro', async () => {
      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockRejectedValueOnce(new Error('DB error'));

      const records = [
        {
          vectorId: 'vec-1',
          tenantId: 'tenant-1',
          workspaceId: 'ws-1',
          assetId: 'asset-1',
          chunkOrdinal: 0,
          contentHash: 'hash',
          embedding: [0.1],
          metadata: {},
        },
      ];

      await expect(repository.upsert(records)).rejects.toThrow('DB error');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalled();
    });

    it('deve ser no-op para array vazio', async () => {
      await repository.upsert([]);
      expect(pool.connect).not.toHaveBeenCalled();
    });
  });

  describe('query', () => {
    // A transação de query executa, nesta ordem: BEGIN, set_config (RLS),
    // SET LOCAL ivfflat.probes, SELECT (índice 3) e COMMIT.
    it('deve filtrar por tenant_id obrigatoriamente', async () => {
      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // set_config (RLS)
        .mockResolvedValueOnce(undefined) // SET LOCAL ivfflat.probes
        .mockResolvedValueOnce({ rows: [] }) // SELECT
        .mockResolvedValueOnce(undefined); // COMMIT

      await repository.query({
        tenantId: 'tenant-1',
        embedding: [0.1, 0.2],
        topK: 5,
      });

      const selectCall = mockClient.query.mock.calls[3]!;
      expect(selectCall[0]).toContain('tenant_id = $1');
      expect(selectCall[1]![0]).toBe('tenant-1');
      // O minScore não é mais interpolado no SQL: entra como $4.
      expect(selectCall[0]).toContain('>= $4');
      expect(selectCall[0]).not.toMatch(/>=\s*0\.\d/);
      expect(selectCall[1]![3]).toBe(0.7);
    });

    it('deve filtrar por workspace_id quando informado', async () => {
      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // set_config (RLS)
        .mockResolvedValueOnce(undefined) // SET LOCAL ivfflat.probes
        .mockResolvedValueOnce({ rows: [] }) // SELECT
        .mockResolvedValueOnce(undefined); // COMMIT

      await repository.query({
        tenantId: 'tenant-1',
        embedding: [0.1, 0.2],
        topK: 5,
        workspaceId: 'ws-1',
      });

      const selectCall = mockClient.query.mock.calls[3]!;
      // $4 é o minScore (bind desde a correção do S2077); o workspaceId é $5.
      expect(selectCall[0]).toContain('workspace_id = $5');
      expect(selectCall[1]).toContain('ws-1');
    });

    it('deve incluir SET ivfflat.probes na query', async () => {
      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // set_config (RLS)
        .mockResolvedValueOnce(undefined) // SET LOCAL ivfflat.probes
        .mockResolvedValueOnce({ rows: [] }) // SELECT
        .mockResolvedValueOnce(undefined); // COMMIT

      await repository.query({
        tenantId: 'tenant-1',
        embedding: [0.1],
        topK: 5,
      });

      // `set_config('ivfflat.probes', $1, true)` no lugar do `SET LOCAL` interpolado:
      // o valor vai como bind param, sem concatenação de SQL (typescript:S2077).
      const probesCall = mockClient.query.mock.calls[2]!;
      expect(probesCall[0]).toContain("set_config('ivfflat.probes', $1, true)");
      expect(probesCall[0]).not.toContain('SET LOCAL');
      expect(probesCall[1]).toEqual(['10']);
    });

    it('deve mapear resultados para VectorQueryResult', async () => {
      const mockRows = [
        { vector_id: 'v1', score: 0.95, metadata: { page: 1 } },
        { vector_id: 'v2', score: 0.85, metadata: { page: 2 } },
      ];

      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // set_config (RLS)
        .mockResolvedValueOnce(undefined) // SET LOCAL ivfflat.probes
        .mockResolvedValueOnce({ rows: mockRows }) // SELECT
        .mockResolvedValueOnce(undefined); // COMMIT

      const results = await repository.query({
        tenantId: 'tenant-1',
        embedding: [0.1],
        topK: 5,
      });

      expect(results).toEqual([
        { vectorId: 'v1', score: 0.95, metadata: { page: 1 } },
        { vectorId: 'v2', score: 0.85, metadata: { page: 2 } },
      ]);
    });
  });

  describe('deleteByAsset', () => {
    // Os deletes rodam numa transação com client dedicado: BEGIN, set_config (RLS),
    // DELETE (índice 2) e COMMIT — o rowCount vem da resposta do DELETE.
    it('deve filtrar por tenant_id e asset_id', async () => {
      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // set_config (RLS)
        .mockResolvedValueOnce({ rowCount: 3 }) // DELETE
        .mockResolvedValueOnce(undefined); // COMMIT

      const count = await repository.deleteByAsset('tenant-1', 'asset-1');

      expect(mockClient.query).toHaveBeenCalledWith(
        'DELETE FROM vector_store WHERE tenant_id = $1 AND asset_id = $2',
        ['tenant-1', 'asset-1']
      );
      expect(count).toBe(3);
    });
  });

  describe('deleteByVector', () => {
    it('deve filtrar por tenant_id e vector id', async () => {
      mockClient.query
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // set_config (RLS)
        .mockResolvedValueOnce({ rowCount: 1 }) // DELETE
        .mockResolvedValueOnce(undefined); // COMMIT

      await repository.deleteByVector('tenant-1', 'vec-1');

      expect(mockClient.query).toHaveBeenCalledWith(
        'DELETE FROM vector_store WHERE tenant_id = $1 AND id = $2',
        ['tenant-1', 'vec-1']
      );
    });
  });
});
