import { Inject, Injectable } from '@nestjs/common';
import { DOCUMENT_REPOSITORY, type DocumentRepository } from '../../domain/document';
import { STORAGE_PORT, type StoragePort } from '../upload/ports/storage.port';
import { VECTORS_PORT, type VectorsPort } from '../ports/vectors.port';
import { QUEUE_PORT, type QueuePort } from '../ports/queue.port';
import { DocumentNotFoundError } from '../../domain/errors';
import { EVENT_NAMES } from '../../config/constants';
import { env } from '../../config/env';

export interface DeleteDocumentInput {
  tenantId: string;
  documentId: string;
}

@Injectable()
export class DeleteDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    @Inject(VECTORS_PORT) private readonly vectors: VectorsPort,
    @Inject(QUEUE_PORT) private readonly queue: QueuePort,
  ) {}

  async execute(input: DeleteDocumentInput): Promise<void> {
    const document = await this.repo.findByIdAndTenant(input.documentId, input.tenantId);
    if (!document) throw new DocumentNotFoundError('documento não encontrado');

    await this.vectors.deleteByAsset(input.tenantId, document.id);
    await this.storage.deleteObject({ bucket: document.s3Bucket, key: document.s3Key });
    await this.repo.delete(document.id, input.tenantId);

    if (env.SQS_AI_QUEUE_URL) {
      await this.queue.send(env.SQS_AI_QUEUE_URL, {
        type: EVENT_NAMES.DOCUMENT_DELETED,
        payload: {
          tenantId: input.tenantId,
          documentId: document.id,
          workspaceId: document.workspaceId,
          s3Bucket: document.s3Bucket,
          s3Key: document.s3Key,
        },
      });
    }
  }
}
