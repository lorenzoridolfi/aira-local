import type { Upload, UploadPartProps } from './upload.entity';

export interface UploadRepository {
  create(upload: Upload): Promise<void>;
  findByIdAndTenant(id: string, tenantId: string): Promise<Upload | null>;
  update(upload: Upload): Promise<void>;
  addPart(uploadId: string, part: UploadPartProps): Promise<void>;
}

export const UPLOAD_REPOSITORY = Symbol('UploadRepository');
