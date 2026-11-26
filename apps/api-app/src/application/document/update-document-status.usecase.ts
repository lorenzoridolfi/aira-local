import { Inject, Injectable } from '@nestjs/common';
import {
  DOCUMENT_REPOSITORY,
  DocumentIndexingStatus,
  type DocumentRepository,
} from '../../domain/document';
import { DocumentNotFoundError } from '../../domain/errors';
import { QUEUE_PORT, type QueuePort } from '../ports/queue.port';
import { WS_EVENTS } from '../../config/constants';
import { env } from '../../config/env';

export interface UpdateDocumentStatusInput {
  documentId: string;
  status: DocumentIndexingStatus;
}

@Injectable()
export class UpdateDocumentStatusUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
    @Inject(QUEUE_PORT) private readonly queue: QueuePort,
  ) {}

  async execute(input: UpdateDocumentStatusInput): Promise<void> {
    const document = await this.repo.findById(input.documentId);
    if (!document) throw new DocumentNotFoundError('documento não encontrado');

    switch (input.status) {
      case DocumentIndexingStatus.PROCESSING:
        document.markIndexing();
        break;
      case DocumentIndexingStatus.INDEXED:
        document.markIndexed();
        break;
      case DocumentIndexingStatus.FAILED:
        document.markIndexFailed();
        break;
      default:
        throw new DocumentNotFoundError('status inválido para transição');
    }

    await this.repo.update(document);

    if (env.SQS_WEBSOCKET_DISPATCH_URL) {
      await this.queue.send(env.SQS_WEBSOCKET_DISPATCH_URL, {
        type: WS_EVENTS.DOCUMENT_STATUS_CHANGED,
        payload: {
          tenantId: document.tenantId,
          workspaceId: document.workspaceId,
          channel: `workspace:${document.workspaceId}`,
          event: WS_EVENTS.DOCUMENT_STATUS_CHANGED,
          data: {
            documentId: document.id,
            status: input.status,
            workspaceId: document.workspaceId,
          },
        },
      });
    }
  }
}
