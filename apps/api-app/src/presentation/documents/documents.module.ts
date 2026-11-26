import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from '@nestjs/common';
import { DocumentsController } from './documents.controller';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { QueueModule } from '../../infrastructure/queue/queue.module';
import { CorrelationIdMiddleware } from '../middleware/correlation-id.middleware';
import { InternalAuthMiddleware } from '../middleware/internal-auth.middleware';
import { UpdateDocumentStatusUseCase } from '../../application/document/update-document-status.usecase';

@Module({
  imports: [StorageModule, PersistenceModule, QueueModule],
  controllers: [DocumentsController],
  providers: [UpdateDocumentStatusUseCase],
})
export class DocumentsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(CorrelationIdMiddleware, InternalAuthMiddleware)
      .forRoutes(
        { path: 'internal/documents/upload', method: RequestMethod.POST },
        { path: 'internal/documents/:documentId/status', method: RequestMethod.PATCH },
      );
  }
}
