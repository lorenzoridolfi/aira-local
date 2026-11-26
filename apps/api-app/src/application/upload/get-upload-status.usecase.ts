import { Inject, Injectable } from '@nestjs/common';
import { UPLOAD_REPOSITORY, type UploadRepository, type UploadStatus } from '../../domain/upload';
import { UploadNotFoundError } from '../../domain/errors';

export interface GetUploadStatusInput {
  uploadId: string;
  tenantId: string;
}

export interface GetUploadStatusOutput {
  uploadId: string;
  status: UploadStatus;
  fileName: string;
  totalParts: number;
  uploadedParts: number[];
  createdAt: Date;
}

@Injectable()
export class GetUploadStatusUseCase {
  constructor(
    @Inject(UPLOAD_REPOSITORY) private readonly repo: UploadRepository
  ) {}

  async execute(input: GetUploadStatusInput): Promise<GetUploadStatusOutput> {
    const upload = await this.repo.findByIdAndTenant(input.uploadId, input.tenantId);
    if (!upload) throw new UploadNotFoundError('upload não encontrado');

    return {
      uploadId: upload.id,
      status: upload.status,
      fileName: upload.fileName,
      totalParts: upload.totalParts,
      uploadedParts: upload.uploadedPartNumbers,
      createdAt: upload.createdAt,
    };
  }
}
