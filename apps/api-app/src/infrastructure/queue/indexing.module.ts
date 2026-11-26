import { Module, type DynamicModule } from '@nestjs/common';
import { QueueModule } from './queue.module';
import { TextModule } from '../text/text.module';
import { PersistenceModule } from '../persistence/persistence.module';
import { VectorsModule } from '../vectors/vectors.module';
import { DocumentIndexingWorker } from './document-indexing.worker';
import { ProcessDocumentPipelineUseCase } from '../../application/document/process-document-pipeline.usecase';
import { PipelineDispatcherService } from '../../application/document/pipeline-dispatcher.service';
import { INDEXING_SIGNAL_PORT } from '../../application/ports/indexing-signal.port';
import { NoopIndexingSignal } from './noop-indexing-signal';
import { EventsModule } from '../events/events.module';
import { DocumentEventsController } from '../../presentation/documents/document-events.controller';
import { env } from '../../config/env';

@Module({})
export class IndexingModule {
  static register(): DynamicModule {
    if (env.USE_SERVERLESS_RAG_PIPELINE) {
      if (!env.ENABLE_INDEXING_WORKER || !env.SQS_AI_QUEUE_URL) {
        return {
          module: IndexingModule,
          providers: [
            { provide: INDEXING_SIGNAL_PORT, useClass: NoopIndexingSignal },
          ],
          exports: [INDEXING_SIGNAL_PORT],
          global: true,
        };
      }

      return {
        module: IndexingModule,
        imports: [QueueModule, TextModule, PersistenceModule, VectorsModule],
        providers: [
          DocumentIndexingWorker,
          ProcessDocumentPipelineUseCase,
          { provide: INDEXING_SIGNAL_PORT, useExisting: DocumentIndexingWorker },
        ],
        exports: [INDEXING_SIGNAL_PORT],
        global: true,
      };
    }

    return {
      module: IndexingModule,
      imports: [TextModule, PersistenceModule, VectorsModule, EventsModule],
      controllers: [DocumentEventsController],
      providers: [
        ProcessDocumentPipelineUseCase,
        PipelineDispatcherService,
        { provide: INDEXING_SIGNAL_PORT, useClass: NoopIndexingSignal },
      ],
      exports: [INDEXING_SIGNAL_PORT, PipelineDispatcherService],
      global: true,
    };
  }
}
