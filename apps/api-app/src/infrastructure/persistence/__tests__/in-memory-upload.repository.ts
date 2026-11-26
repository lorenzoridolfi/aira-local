import { Upload, type UploadPartProps, type UploadRepository } from '../../../domain/upload';

export class InMemoryUploadRepository implements UploadRepository {
  readonly uploads: Upload[] = [];

  async create(upload: Upload): Promise<void> {
    this.uploads.push(upload);
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<Upload | null> {
    const found = this.uploads.find((u) => u.id === id && u.tenantId === tenantId);
    return found ?? null;
  }

  async update(upload: Upload): Promise<void> {
    const idx = this.uploads.findIndex((u) => u.id === upload.id);
    if (idx >= 0) {
      this.uploads[idx] = upload;
    }
  }

  async addPart(uploadId: string, part: UploadPartProps): Promise<void> {
    const upload = this.uploads.find((u) => u.id === uploadId);
    if (upload) {
      upload.registerPart(part);
    }
  }
}
