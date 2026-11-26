import { Inject, Injectable, Optional } from '@nestjs/common';
import { UPLOAD_REPOSITORY, type UploadRepository } from '../../domain/upload';
import { UploadNotFoundError } from '../../domain/errors';
import { STORAGE_PORT, type StoragePort } from './ports/storage.port';
import { QUEUE_PORT, type QueuePort } from '../ports/queue.port';
import { INDEXING_SIGNAL_PORT, type IndexingSignalPort } from '../ports/indexing-signal.port';
import { CreateDocumentUseCase } from '../document/create-document.usecase';
import { PipelineDispatcherService } from '../document/pipeline-dispatcher.service';
import { EVENT_NAMES } from '../../config/constants';
import { env } from '../../config/env';

export interface CompleteUploadInput {
  uploadId: string;
  tenantId: string;
  parts: Array<{ partNumber: number; etag: string }>;
}

export interface CompleteUploadOutput {
  uploadId: string;
  documentId: string | null;
  key: string;
  bucket: string;
  etag: string;
  size: number;
}

@Injectable()
export class CompleteUploadUseCase {
  constructor(
    @Inject(UPLOAD_REPOSITORY) private readonly repo: UploadRepository,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    @Inject(QUEUE_PORT) private readonly queue: QueuePort,
    @Inject(INDEXING_SIGNAL_PORT) private readonly indexingSignal: IndexingSignalPort,
    private readonly createDocument: CreateDocumentUseCase,
    // Opcional: só existe no modo não-serverless (IndexingModule exporta o dispatcher).
    // No modo serverless, o fluxo usa INDEXING_SIGNAL_PORT e o dispatcher fica undefined.
    @Optional()
    @Inject(PipelineDispatcherService)
    private readonly pipelineDispatcher?: PipelineDispatcherService,
  ) {}

  async execute(input: CompleteUploadInput): Promise<CompleteUploadOutput> {
    const upload = await this.repo.findByIdAndTenant(input.uploadId, input.tenantId);
    if (!upload) throw new UploadNotFoundError('upload não encontrado');

    upload.validateComplete(input.parts);

    const etag = await this.storage.completeMultipartUpload({
      bucket: upload.s3Bucket,
      key: upload.s3Key,
      uploadId: upload.s3UploadId,
      parts: input.parts.map((p) => ({ ETag: p.etag, PartNumber: p.partNumber })),
    });

    upload.markCompleted();
    await this.repo.update(upload);

    let documentId: string | null = null;
    if (upload.workspaceId) {
      // `workspaceId` é getter: o TypeScript perde o estreitamento do `if` depois dos
      // `await` abaixo, e era isso que sustentava o `!` mais adiante. O const estreita de
      // uma vez — o `!` some sem afrouxar tipo nenhum (typescript:S4325).
      const workspaceId = upload.workspaceId;
      const result = await this.createDocument.execute({
        tenantId: upload.tenantId,
        workspaceId,
        uploadId: upload.id,
        title: upload.fileName,
        fileName: upload.fileName,
        mimeType: upload.mimeType,
        fileSize: upload.fileSize,
        s3Bucket: upload.s3Bucket,
        s3Key: upload.s3Key,
        s3Etag: etag,
      });
      documentId = result.documentId;

      if (env.USE_SERVERLESS_RAG_PIPELINE) {
        if (env.SQS_AI_QUEUE_URL) {
          await this.queue.send(env.SQS_AI_QUEUE_URL, {
            type: EVENT_NAMES.DOCUMENT_UPLOADED,
            payload: {
              tenantId: upload.tenantId,
              workspaceId: upload.workspaceId,
              documentId,
              s3Bucket: upload.s3Bucket,
              s3Key: upload.s3Key,
            },
          });
          this.indexingSignal.notifyWork();
        }
      } else {
        this.pipelineDispatcher?.dispatch({
          tenantId: upload.tenantId,
          workspaceId,
          documentId,
          s3Bucket: upload.s3Bucket,
          s3Key: upload.s3Key,
        });
      }
    }

    return {
      uploadId: upload.id,
      documentId,
      key: upload.s3Key,
      bucket: upload.s3Bucket,
      etag,
      size: upload.fileSize,
    };
  }
}
