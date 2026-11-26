import type { StoragePort } from '../ports/storage.port';

export class FakeStoragePort implements StoragePort {
  readonly calls: Array<{ method: string; input: unknown }> = [];
  private partCounter = 0;
  shouldFail = false;

  async createMultipartUpload(input: { bucket: string; key: string; contentType: string }) {
    this.record('createMultipartUpload', input);
    if (this.shouldFail) throw new Error('S3 error');
    return { s3UploadId: `fake-s3-upload-${Date.now()}` };
  }

  async uploadPart(input: { bucket: string; key: string; uploadId: string; partNumber: number; body: Buffer }) {
    this.record('uploadPart', { ...input, body: `[Buffer ${input.body.byteLength}B]` });
    if (this.shouldFail) throw new Error('S3 error');
    this.partCounter += 1;
    return { etag: `etag-${input.partNumber}-${this.partCounter}` };
  }

  async completeMultipartUpload(input: { bucket: string; key: string; uploadId: string; parts: unknown[] }) {
    this.record('completeMultipartUpload', input);
    if (this.shouldFail) throw new Error('S3 error');
    return 'final-etag-abc';
  }

  async abortMultipartUpload(input: { bucket: string; key: string; uploadId: string }) {
    this.record('abortMultipartUpload', input);
    if (this.shouldFail) throw new Error('S3 error');
  }

  async deleteObject(input: { bucket: string; key: string }) {
    this.record('deleteObject', input);
    if (this.shouldFail) throw new Error('S3 error');
  }

  private record(method: string, input: unknown) {
    this.calls.push({ method, input });
  }
}
