import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Document, DOCUMENT_REPOSITORY, type DocumentRepository } from '../../domain/document';

export interface CreateDocumentInput {
  tenantId: string;
  workspaceId: string;
  uploadId?: string;
  title: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  s3Bucket: string;
  s3Key: string;
  s3Etag?: string;
  metadata?: Record<string, unknown>;
}

export interface CreateDocumentOutput {
  documentId: string;
}

@Injectable()
export class CreateDocumentUseCase {
  constructor(
    @Inject(DOCUMENT_REPOSITORY) private readonly repo: DocumentRepository,
  ) {}

  async execute(input: CreateDocumentInput): Promise<CreateDocumentOutput> {
    const document = Document.create({
      id: randomUUID(),
      tenantId: input.tenantId,
      workspaceId: input.workspaceId,
      uploadId: input.uploadId,
      title: input.title,
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      s3Bucket: input.s3Bucket,
      s3Key: input.s3Key,
      s3Etag: input.s3Etag,
      metadata: input.metadata,
    });

    await this.repo.create(document);

    return { documentId: document.id };
  }
}
