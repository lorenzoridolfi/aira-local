export interface VectorRecord {
  vectorId: string;
  tenantId: string;
  workspaceId: string;
  assetId: string;
  chunkOrdinal: number;
  contentHash: string;
  embedding: number[];
  metadata: Record<string, unknown>;
}

export interface VectorQueryParams {
  tenantId: string;
  embedding: number[];
  topK: number;
  minScore?: number;
  workspaceId?: string;
}

export interface VectorQueryResult {
  vectorId: string;
  score: number;
  metadata: Record<string, unknown>;
}

export interface VectorsPort {
  upsert(records: VectorRecord[]): Promise<void>;
  query(params: VectorQueryParams): Promise<VectorQueryResult[]>;
  deleteByAsset(tenantId: string, assetId: string): Promise<number>;
  deleteByWorkspace(tenantId: string, workspaceId: string): Promise<number>;
  deleteByVector(tenantId: string, vectorId: string): Promise<void>;
}

export const VECTORS_PORT = Symbol('VectorsPort');
