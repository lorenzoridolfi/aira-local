import { Inject, Injectable } from '@nestjs/common';
import { UPLOAD_REPOSITORY, type UploadRepository } from '../../domain/upload';
import { UploadNotFoundError } from '../../domain/errors';
import { STORAGE_PORT, type StoragePort } from './ports/storage.port';

export interface UploadPartInput {
  uploadId: string;
  tenantId: string;
  partNumber: number;
  body: Buffer;
}

export interface UploadPartOutput {
  partNumber: number;
  etag: string;
}

@Injectable()
export class UploadPartUseCase {
  constructor(
    @Inject(UPLOAD_REPOSITORY) private readonly repo: UploadRepository,
    @Inject(STORAGE_PORT) private readonly storage: StoragePort
  ) {}

  async execute(input: UploadPartInput): Promise<UploadPartOutput> {
    const upload = await this.repo.findByIdAndTenant(input.uploadId, input.tenantId);
    if (!upload) throw new UploadNotFoundError('upload não encontrado');

    upload.validatePartUpload(input.partNumber, input.body.byteLength);

    const { etag } = await this.storage.uploadPart({
      bucket: upload.s3Bucket,
      key: upload.s3Key,
      uploadId: upload.s3UploadId,
      partNumber: input.partNumber,
      body: input.body,
    });

    const part = {
      partNumber: input.partNumber,
      etag,
      size: input.body.byteLength,
      uploadedAt: new Date(),
    };

    upload.registerPart(part);
    await this.repo.addPart(upload.id, part);
    await this.repo.update(upload);

    return { partNumber: input.partNumber, etag };
  }
}
