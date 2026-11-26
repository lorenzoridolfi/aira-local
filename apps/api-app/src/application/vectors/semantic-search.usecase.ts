import { Inject, Injectable } from '@nestjs/common';
import {
  EMBEDDING_PORT,
  type EmbeddingPort,
} from '../ports/embedding.port';
import {
  VECTORS_PORT,
  type VectorQueryResult,
  type VectorsPort,
} from '../ports/vectors.port';
import { MissingTenantError } from '../../domain/errors/vector-errors';
import { VECTOR_DEFAULT_TOP_K, VECTOR_MIN_SCORE } from '../../config/constants';

export interface SemanticSearchInput {
  tenantId: string;
  query: string;
  topK?: number;
  minScore?: number;
  workspaceId?: string;
}

@Injectable()
export class SemanticSearchUseCase {
  constructor(
    @Inject(EMBEDDING_PORT) private readonly embedding: EmbeddingPort,
    @Inject(VECTORS_PORT) private readonly vectors: VectorsPort,
  ) {}

  async execute(input: SemanticSearchInput): Promise<VectorQueryResult[]> {
    if (!input.tenantId) throw new MissingTenantError();

    const queryEmbedding = await this.embedding.embedSingle(
      input.query,
      'search_query',
    );

    return this.vectors.query({
      tenantId: input.tenantId,
      embedding: queryEmbedding,
      topK: input.topK ?? VECTOR_DEFAULT_TOP_K,
      minScore: input.minScore ?? VECTOR_MIN_SCORE,
      workspaceId: input.workspaceId,
    });
  }
}
