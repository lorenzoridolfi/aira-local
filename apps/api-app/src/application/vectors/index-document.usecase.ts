import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  EMBEDDING_PORT,
  type EmbeddingPort,
} from '../ports/embedding.port';
import {
  VECTORS_PORT,
  type VectorRecord,
  type VectorsPort,
} from '../ports/vectors.port';
import {
  MissingTenantError,
  EmbeddingDimensionMismatchError,
} from '../../domain/errors/vector-errors';

export interface IndexDocumentInput {
  tenantId: string;
  workspaceId: string;
  assetId: string;
  chunks: string[];
  fileName?: string;
}

export interface IndexDocumentOutput {
  indexed: number;
  skipped: number;
}

@Injectable()
export class IndexDocumentUseCase {
  constructor(
    @Inject(EMBEDDING_PORT) private readonly embedding: EmbeddingPort,
    @Inject(VECTORS_PORT) private readonly vectors: VectorsPort,
  ) {}

  async execute(input: IndexDocumentInput): Promise<IndexDocumentOutput> {
    if (!input.tenantId) throw new MissingTenantError();

    await this.vectors.deleteByAsset(input.tenantId, input.assetId);

    const hashMap = input.chunks.map((chunk, index) => ({
      chunk,
      ordinal: index,
      hash: createHash('sha256').update(chunk).digest('hex'),
    }));

    const toEmbed = hashMap.map((entry) => entry.chunk);

    if (toEmbed.length === 0) {
      return { indexed: 0, skipped: 0 };
    }

    const embeddings = await this.embedInBatches(toEmbed);

    const records: VectorRecord[] = hashMap.map((entry, i) => {
      const emb = embeddings[i]!;
      if (emb.length !== this.embedding.dimensions) {
        throw new EmbeddingDimensionMismatchError(
          this.embedding.dimensions,
          emb.length,
        );
      }

      return {
        vectorId: randomUUID(),
        tenantId: input.tenantId,
        workspaceId: input.workspaceId,
        assetId: input.assetId,
        chunkOrdinal: entry.ordinal,
        contentHash: entry.hash,
        embedding: emb,
        metadata: {
          content: entry.chunk,
          ...(input.fileName && { fileName: input.fileName }),
        },
      };
    });

    await this.vectors.upsert(records);

    return { indexed: records.length, skipped: 0 };
  }

  private async embedInBatches(texts: string[]): Promise<number[][]> {
    const batchSize = this.embedding.maxBatchSize;
    const results: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const embedded = await this.embedding.embed(batch, 'search_document');
      results.push(...embedded);
    }

    return results;
  }
}
