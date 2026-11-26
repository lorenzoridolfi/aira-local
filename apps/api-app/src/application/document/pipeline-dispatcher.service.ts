import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { Semaphore } from '../../infrastructure/storage/semaphore';
import { DocumentEventBus } from '../../infrastructure/events/document-event-bus';
import { ProcessDocumentPipelineUseCase, type ProcessDocumentPipelineInput } from './process-document-pipeline.usecase';
import { env } from '../../config/env';

@Injectable()
export class PipelineDispatcherService {
  private readonly semaphore: Semaphore;

  constructor(
    private readonly pipeline: ProcessDocumentPipelineUseCase,
    private readonly events: DocumentEventBus,
    @InjectPinoLogger(PipelineDispatcherService.name)
    private readonly logger: PinoLogger,
  ) {
    this.semaphore = new Semaphore(env.MAX_CONCURRENT_INDEXING);
  }

  dispatch(input: ProcessDocumentPipelineInput): void {
    this.logger.info({ documentId: input.documentId }, 'pipeline dispatch started');
    // fire-and-forget: processAsync trata os próprios erros internamente (try/catch),
    // então nunca rejeita — o void evita floating promise sem bloquear o chamador.
    void this.processAsync(input);
  }

  private async processAsync(input: ProcessDocumentPipelineInput): Promise<void> {
    await this.semaphore.acquire();
    try {
      this.events.emit('status', {
        documentId: input.documentId,
        status: 'PROCESSING',
        workspaceId: input.workspaceId,
      });
      await this.pipeline.execute(input);
      this.events.emit('status', {
        documentId: input.documentId,
        status: 'INDEXED',
        workspaceId: input.workspaceId,
      });
    } catch (error) {
      this.events.emit('status', {
        documentId: input.documentId,
        status: 'FAILED',
        workspaceId: input.workspaceId,
      });
      this.logger.error({ documentId: input.documentId, error }, 'pipeline failed');
    } finally {
      this.semaphore.release();
    }
  }
}
