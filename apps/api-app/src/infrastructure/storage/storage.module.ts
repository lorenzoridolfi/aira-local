import { Module } from '@nestjs/common';
import { S3UploadService } from './s3-upload.service';
import { S3StorageAdapter } from './s3-storage.adapter';
import { S3_CLIENT, s3ClientProvider } from './s3-client.provider';
import { documentUrlProvider } from './document-url.provider';
import { STORAGE_PORT } from '../../application/upload/ports/storage.port';
import { DOCUMENT_URL_PORT } from '../../application/document/ports/document-url.port';

@Module({
  providers: [
    s3ClientProvider,
    S3UploadService,
    { provide: STORAGE_PORT, useClass: S3StorageAdapter },
    documentUrlProvider,
  ],
  exports: [S3_CLIENT, S3UploadService, STORAGE_PORT, DOCUMENT_URL_PORT],
})
export class StorageModule {}
