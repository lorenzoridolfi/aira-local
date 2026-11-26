import { Injectable } from '@nestjs/common';
import { S3UploadService } from './s3-upload.service';
import type { StoragePort } from '../../application/upload/ports/storage.port';

@Injectable()
export class S3StorageAdapter implements StoragePort {
  constructor(private readonly s3: S3UploadService) {}

  async createMultipartUpload(input: { bucket: string; key: string; contentType: string; metadata?: Record<string, string> }) {
    const s3UploadId = await this.s3.createMultipart(input);
    return { s3UploadId };
  }

  async uploadPart(input: { bucket: string; key: string; uploadId: string; partNumber: number; body: Buffer }) {
    const part = await this.s3.uploadSinglePart(input);
    return { etag: (part.ETag ?? '').replaceAll('"', '') };
  }

  async completeMultipartUpload(input: { bucket: string; key: string; uploadId: string; parts: Array<{ ETag: string; PartNumber: number }> }) {
    return this.s3.completeMultipart({ ...input, parts: input.parts.map((p) => ({ ETag: p.ETag, PartNumber: p.PartNumber })) });
  }

  async abortMultipartUpload(input: { bucket: string; key: string; uploadId: string }) {
    await this.s3.abortMultipart(input);
  }

  async deleteObject(input: { bucket: string; key: string }): Promise<void> {
    await this.s3.deleteObject(input);
  }
}
