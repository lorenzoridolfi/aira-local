import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { toSql } from 'pgvector';
import type {
  VectorsPort,
  VectorRecord,
  VectorQueryParams,
  VectorQueryResult,
} from '../../application/ports/vectors.port';
import { VECTOR_IVFFLAT_PROBES } from '../../config/constants';

export const PG_POOL = Symbol('PG_POOL');

@Injectable()
export class PgVectorRepository implements VectorsPort {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async upsert(records: VectorRecord[]): Promise<void> {
    if (records.length === 0) return;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      for (const record of records) {
        await client.query(
          `INSERT INTO vector_store (id, tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (tenant_id, asset_id, chunk_ordinal)
           DO UPDATE SET content_hash = EXCLUDED.content_hash,
                         embedding = EXCLUDED.embedding,
                         metadata = EXCLUDED.metadata`,
          [
            record.vectorId,
            record.tenantId,
            record.workspaceId,
            record.assetId,
            record.chunkOrdinal,
            record.contentHash,
            toSql(record.embedding),
            JSON.stringify(record.metadata),
          ]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async query(params: VectorQueryParams): Promise<VectorQueryResult[]> {
    const { tenantId, embedding, topK, minScore = 0.7, workspaceId } = params;

    const conditions = ['tenant_id = $1'];
    // $4 é o minScore; o workspaceId, quando presente, entra como $5. Nenhum dos dois
    // é interpolado na string: o minScore vinha por template literal e, embora tipado
    // como number, era a única superfície de injeção real desta query.
    const values: unknown[] = [tenantId, toSql(embedding), topK, minScore];

    if (workspaceId) {
      conditions.push(`workspace_id = $5`);
      values.push(workspaceId);
    }

    const whereClause = conditions.join(' AND ');

    const sql = `
      SELECT id AS vector_id,
             1 - (embedding <=> $2) AS score,
             metadata
      FROM vector_store
      WHERE ${whereClause}
        AND 1 - (embedding <=> $2) >= $4
      ORDER BY embedding <=> $2
      LIMIT $3`;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // RLS policy requires app.current_tenant_id to be set in the session
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      // `SET LOCAL` não aceita bind param, mas `set_config()` aceita — é a mesma
      // função usada na linha acima para o tenant. Com ela não sobra interpolação
      // de string nenhuma nesta query (typescript:S2077). O guard de inteiro
      // continua porque `set_config` recebe texto: sem ele, um valor não-numérico
      // viraria erro do Postgres em runtime em vez de falha explícita aqui.
      if (!Number.isInteger(VECTOR_IVFFLAT_PROBES)) {
        throw new TypeError('VECTOR_IVFFLAT_PROBES must be an integer');
      }
      await client.query(`SELECT set_config('ivfflat.probes', $1, true)`, [
        String(VECTOR_IVFFLAT_PROBES),
      ]);
      const result = await client.query(sql, values);
      await client.query('COMMIT');

      return result.rows.map(
        (row: { vector_id: string; score: number; metadata: Record<string, unknown> }) => ({
          vectorId: row.vector_id,
          score: row.score,
          metadata: row.metadata,
        })
      );
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteByAsset(tenantId: string, assetId: string): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // RLS policy requires app.current_tenant_id to be set in the session
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      const result = await client.query(
        'DELETE FROM vector_store WHERE tenant_id = $1 AND asset_id = $2',
        [tenantId, assetId]
      );
      await client.query('COMMIT');
      return result.rowCount ?? 0;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteByWorkspace(tenantId: string, workspaceId: string): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      const result = await client.query(
        'DELETE FROM vector_store WHERE tenant_id = $1 AND workspace_id = $2',
        [tenantId, workspaceId]
      );
      await client.query('COMMIT');
      return result.rowCount ?? 0;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteByVector(tenantId: string, vectorId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // RLS policy requires app.current_tenant_id to be set in the session
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      await client.query('DELETE FROM vector_store WHERE tenant_id = $1 AND id = $2', [
        tenantId,
        vectorId,
      ]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
