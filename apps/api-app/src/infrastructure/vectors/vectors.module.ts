import { Module } from '@nestjs/common';
import { EMBEDDING_PORT } from '../../application/ports/embedding.port';
import { VECTORS_PORT } from '../../application/ports/vectors.port';
import { IndexDocumentUseCase } from '../../application/vectors/index-document.usecase';
import { SemanticSearchUseCase } from '../../application/vectors/semantic-search.usecase';
import { createEmbeddingAdapter } from './embedding.factory';
import { PgVectorRepository } from './pgvector.repository';
import { pgPoolProvider } from './pg-pool.provider';

@Module({
  providers: [
    pgPoolProvider,
    { provide: EMBEDDING_PORT, useFactory: createEmbeddingAdapter },
    { provide: VECTORS_PORT, useClass: PgVectorRepository },
    IndexDocumentUseCase,
    SemanticSearchUseCase,
  ],
  exports: [EMBEDDING_PORT, VECTORS_PORT, IndexDocumentUseCase, SemanticSearchUseCase],
})
export class VectorsModule {}
