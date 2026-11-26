import { Inject, Injectable, Optional } from '@nestjs/common';
import { DOCUMENT_REPOSITORY, type DocumentRepository } from '../../domain/document';
import { QUEUE_PORT, type QueuePort } from '../ports/queue.port';
import { INDEXING_SIGNAL_PORT, type IndexingSignalPort } from '../ports/indexing-signal.port';
import { DocumentNotFoundError } from '../../domain/errors';
import { EVENT_NAMES } from '../../config/constants';
import { env } from '../../config/env';
import { PipelineDispatcherService } from './pipeline-dispatcher.service';

export interface RetryIndexingInput {
  tenantId: string;
  workspaceId: string;
  documentId: string;
}

@Injectable()
export class RetryIndexingUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
    @Inject(QUEUE_PORT) private readonly queue: QueuePort,
    @Inject(INDEXING_SIGNAL_PORT) private readonly indexingSignal: IndexingSignalPort,
    @Optional() private readonly pipelineDispatcher: PipelineDispatcherService | null,
  ) {}

  async execute(input: RetryIndexingInput): Promise<void> {
    const document = await this.repo.findByIdAndTenant(input.documentId, input.tenantId);
    if (!document) throw new DocumentNotFoundError('documento não encontrado');

    document.markPending();
    await this.repo.update(document);

    if (env.USE_SERVERLESS_RAG_PIPELINE) {
      if (env.SQS_AI_QUEUE_URL) {
        const props = document.toProps();
        await this.queue.send(env.SQS_AI_QUEUE_URL, {
          type: EVENT_NAMES.DOCUMENT_UPLOADED,
          payload: {
            tenantId: props.tenantId,
            workspaceId: props.workspaceId,
            documentId: props.id,
            s3Bucket: props.s3Bucket,
            s3Key: props.s3Key,
          },
        });
        this.indexingSignal.notifyWork();
      }
    } else if (this.pipelineDispatcher) {
      const props = document.toProps();
      this.pipelineDispatcher.dispatch({
        tenantId: props.tenantId,
        workspaceId: props.workspaceId,
        documentId: props.id,
        s3Bucket: props.s3Bucket,
        s3Key: props.s3Key,
      });
    }
  }
}
