export interface CreateMultipartResult {
  s3UploadId: string;
}

export interface UploadPartResult {
  etag: string;
}

export interface StoragePort {
  createMultipartUpload(input: {
    bucket: string;
    key: string;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<CreateMultipartResult>;

  uploadPart(input: {
    bucket: string;
    key: string;
    uploadId: string;
    partNumber: number;
    body: Buffer;
  }): Promise<UploadPartResult>;

  completeMultipartUpload(input: {
    bucket: string;
    key: string;
    uploadId: string;
    parts: Array<{ ETag: string; PartNumber: number }>;
  }): Promise<string>;

  abortMultipartUpload(input: {
    bucket: string;
    key: string;
    uploadId: string;
  }): Promise<void>;

  deleteObject(input: { bucket: string; key: string }): Promise<void>;
}

export const STORAGE_PORT = Symbol('StoragePort');
