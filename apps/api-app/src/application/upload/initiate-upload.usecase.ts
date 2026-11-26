import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Upload, UPLOAD_REPOSITORY, type UploadRepository } from '../../domain/upload';
import { WORKSPACE_REPOSITORY, type WorkspaceRepository } from '../../domain/workspace';
import { WorkspaceNotFoundError } from '../../domain/errors/workspace-errors';
import { env } from '../../config/env';
import { STORAGE_PORT, type StoragePort } from './ports/storage.port';

export interface InitiateUploadInput {
  tenantId: string;
  workspaceId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

export interface InitiateUploadOutput {
  uploadId: string;
  s3Key: string;
  chunkSize: number;
  totalParts: number;
}

@Injectable()
export class InitiateUploadUseCase {
  constructor(
    @Inject(UPLOAD_REPOSITORY) private readonly repo: UploadRepository,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort,
    @Inject(WORKSPACE_REPOSITORY) private readonly workspaces: WorkspaceRepository
  ) {}

  async execute(input: InitiateUploadInput): Promise<InitiateUploadOutput> {
    // O documento herda o tenant do upload, e a listagem e o RAG do chat filtram
    // pelo tenant do espaço. Aceitar espaço de outro tenant gravaria um documento
    // que nunca aparece nem é recuperado — falha silenciosa. 404, não 403, para não
    // confirmar a existência do espaço.
    const workspace = await this.workspaces.findByIdAndTenant(input.workspaceId, input.tenantId);
    if (!workspace) {
      throw new WorkspaceNotFoundError(`workspace ${input.workspaceId} não encontrado`);
    }

    const uploadId = randomUUID();
    const chunkSize = env.CHUNK_SIZE_MB * 1024 * 1024;
    const bucket = env.S3_DOCUMENTS_BUCKET;
    const key = `tenants/${input.tenantId}/documents/${uploadId}/${input.fileName}`;

    const { s3UploadId } = await this.storage.createMultipartUpload({
      bucket,
      key,
      contentType: input.mimeType,
      metadata: { 'tenant-id': input.tenantId, 'upload-id': uploadId },
    });

    const upload = Upload.create({
      id: uploadId,
      tenantId: input.tenantId,
      workspaceId: input.workspaceId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      s3UploadId,
      s3Bucket: bucket,
      s3Key: key,
      chunkSizeBytes: chunkSize,
    });

    await this.repo.create(upload);

    return {
      uploadId: upload.id,
      s3Key: upload.s3Key,
      chunkSize,
      totalParts: upload.totalParts,
    };
  }
}
