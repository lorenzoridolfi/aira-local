import { DomainError, ValidationError } from './domain-error';

export class MissingTenantError extends ValidationError {
  constructor() {
    super('tenantId is required for vector operations');
  }
}

export class EmbeddingDimensionMismatchError extends DomainError {
  readonly code = 'EMBEDDING_DIMENSION_MISMATCH';
  readonly httpStatus = 500;

  constructor(expected: number, received: number) {
    super(
      `Embedding dimension mismatch: expected ${expected}, received ${received}`,
    );
  }
}
