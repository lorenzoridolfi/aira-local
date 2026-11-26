import { createHash } from 'node:crypto';
import type { EmbeddingInputType, EmbeddingPort } from '../../ports/embedding.port';
import type {
  VectorRecord,
  VectorQueryParams,
  VectorQueryResult,
  VectorsPort,
} from '../../ports/vectors.port';

export class FakeEmbeddingAdapter implements EmbeddingPort {
  readonly dimensions: number;
  readonly maxBatchSize: number;
  callCount = 0;
  lastInputType: EmbeddingInputType | null = null;

  constructor(dimensions = 1024, maxBatchSize = 3) {
    this.dimensions = dimensions;
    this.maxBatchSize = maxBatchSize;
  }

  async embed(texts: string[], inputType: EmbeddingInputType): Promise<number[][]> {
    this.callCount++;
    this.lastInputType = inputType;
    return texts.map((text) => this.deterministicVector(text));
  }

  async embedSingle(text: string, inputType: EmbeddingInputType): Promise<number[]> {
    this.callCount++;
    this.lastInputType = inputType;
    return this.deterministicVector(text);
  }

  private deterministicVector(text: string): number[] {
    const hash = createHash('sha256').update(text).digest();
    const vector: number[] = [];
    for (let i = 0; i < this.dimensions; i++) {
      vector.push(((hash[i % hash.length] as number) / 255) * 2 - 1);
    }
    return vector;
  }
}

export class InMemoryVectorRepository implements VectorsPort {
  records: VectorRecord[] = [];

  async upsert(records: VectorRecord[]): Promise<void> {
    for (const record of records) {
      const existingIndex = this.records.findIndex(
        (r) =>
          r.tenantId === record.tenantId &&
          r.assetId === record.assetId &&
          r.chunkOrdinal === record.chunkOrdinal,
      );
      if (existingIndex >= 0) {
        this.records[existingIndex] = record;
      } else {
        this.records.push(record);
      }
    }
  }

  async query(params: VectorQueryParams): Promise<VectorQueryResult[]> {
    const filtered = this.records.filter((r) => {
      if (r.tenantId !== params.tenantId) return false;
      if (params.workspaceId && r.workspaceId !== params.workspaceId) return false;
      return true;
    });

    const scored = filtered.map((r) => ({
      vectorId: r.vectorId,
      score: this.cosineSimilarity(r.embedding, params.embedding),
      metadata: r.metadata,
    }));

    const minScore = params.minScore ?? 0.7;
    return scored
      .filter((r) => r.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, params.topK);
  }

  async deleteByAsset(tenantId: string, assetId: string): Promise<number> {
    const before = this.records.length;
    this.records = this.records.filter(
      (r) => !(r.tenantId === tenantId && r.assetId === assetId),
    );
    return before - this.records.length;
  }

  async deleteByWorkspace(tenantId: string, workspaceId: string): Promise<number> {
    const before = this.records.length;
    this.records = this.records.filter(
      (r) => !(r.tenantId === tenantId && r.workspaceId === workspaceId),
    );
    return before - this.records.length;
  }

  async deleteByVector(tenantId: string, vectorId: string): Promise<void> {
    this.records = this.records.filter(
      (r) => !(r.tenantId === tenantId && r.vectorId === vectorId),
    );
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      const ai = a[i] as number;
      const bi = b[i] as number;
      dot += ai * bi;
      normA += ai * ai;
      normB += bi * bi;
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom === 0 ? 0 : dot / denom;
  }
}
