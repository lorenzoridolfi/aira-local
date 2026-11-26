import { Inject, Injectable } from '@nestjs/common';
import { UPLOAD_REPOSITORY, type UploadRepository } from '../../domain/upload';
import { UploadNotFoundError } from '../../domain/errors';
import { STORAGE_PORT, type StoragePort } from './ports/storage.port';

export interface AbortUploadInput {
  uploadId: string;
  tenantId: string;
}

@Injectable()
export class AbortUploadUseCase {
  constructor(
    @Inject(UPLOAD_REPOSITORY) private readonly repo: UploadRepository,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort
  ) {}

  async execute(input: AbortUploadInput): Promise<void> {
    const upload = await this.repo.findByIdAndTenant(input.uploadId, input.tenantId);
    if (!upload) throw new UploadNotFoundError('upload não encontrado');

    upload.markAborted();

    await this.storage.abortMultipartUpload({
      bucket: upload.s3Bucket,
      key: upload.s3Key,
      uploadId: upload.s3UploadId,
    });

    await this.repo.update(upload);
  }
}
