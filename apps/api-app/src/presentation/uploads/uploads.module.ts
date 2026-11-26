import { Module } from '@nestjs/common';
import { UploadsController } from './uploads.controller';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { QueueModule } from '../../infrastructure/queue/queue.module';
import {
  InitiateUploadUseCase,
  UploadPartUseCase,
  CompleteUploadUseCase,
  AbortUploadUseCase,
  GetUploadStatusUseCase,
} from '../../application/upload';
import { CreateDocumentUseCase } from '../../application/document';

@Module({
  imports: [StorageModule, PersistenceModule, QueueModule],
  controllers: [UploadsController],
  providers: [
    InitiateUploadUseCase,
    UploadPartUseCase,
    CompleteUploadUseCase,
    AbortUploadUseCase,
    GetUploadStatusUseCase,
    CreateDocumentUseCase,
  ],
})
export class UploadsModule {}
