import {
  Inject,
  Injectable,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  ReceiveMessageCommand,
  DeleteMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { SQS_CLIENT } from './sqs-client.provider';
import { STEP_FUNCTIONS_PORT, type StepFunctionsPort } from '../../application/ports/step-functions.port';
import { ProcessDocumentPipelineUseCase } from '../../application/document/process-document-pipeline.usecase';
import type { IndexingSignalPort } from '../../application/ports/indexing-signal.port';
import { EVENT_NAMES } from '../../config/constants';
import { env } from '../../config/env';

@Injectable()
export class DocumentIndexingWorker implements OnModuleDestroy, IndexingSignalPort {
  private polling = false;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private idleCount = 0;
  private readonly IDLE_THRESHOLD = 3;

  constructor(
    @Inject(SQS_CLIENT) private readonly sqs: SQSClient,
    @Inject(STEP_FUNCTIONS_PORT) private readonly sfn: StepFunctionsPort,
    private readonly pipeline: ProcessDocumentPipelineUseCase,
    @InjectPinoLogger(DocumentIndexingWorker.name) private readonly logger: PinoLogger,
  ) {}

  notifyWork(): void {
    if (this.polling) return;
    if (!env.SQS_AI_QUEUE_URL) {
      this.logger.warn('SQS_AI_QUEUE_URL not configured — ignoring notifyWork');
      return;
    }
    this.idleCount = 0;
    this.polling = true;
    this.logger.info('waking up — starting SQS polling');
    this.poll();
  }

  onModuleDestroy(): void {
    this.polling = false;
    if (this.pollTimer) clearTimeout(this.pollTimer);
  }

  private poll(): void {
    if (!this.polling) return;
    this.processMessages()
      .catch((err) => this.logger.error({ error: err }, 'worker poll error'))
      .finally(() => {
        if (this.polling) {
          this.pollTimer = setTimeout(() => this.poll(), 1000);
        }
      });
  }

  private async processMessages(): Promise<void> {
    const response = await this.sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: env.SQS_AI_QUEUE_URL,
        MaxNumberOfMessages: 5,
        WaitTimeSeconds: 10,
        VisibilityTimeout: 120,
      }),
    );

    if (!response.Messages?.length) {
      this.idleCount++;
      if (this.idleCount >= this.IDLE_THRESHOLD) {
        this.polling = false;
        this.logger.info('queue drained after %d empty polls — stopping', this.IDLE_THRESHOLD);
      }
      return;
    }

    this.idleCount = 0;

    for (const message of response.Messages) {
      try {
        await this.handleMessage(message.Body!);
        await this.sqs.send(
          new DeleteMessageCommand({
            QueueUrl: env.SQS_AI_QUEUE_URL,
            ReceiptHandle: message.ReceiptHandle!,
          }),
        );
      } catch (error) {
        this.logger.error(
          { messageId: message.MessageId, error },
          'failed to process message',
        );
      }
    }
  }

  private async handleMessage(body: string): Promise<void> {
    const parsed = JSON.parse(body);
    if (parsed.type !== EVENT_NAMES.DOCUMENT_UPLOADED) return;

    const { tenantId, workspaceId, documentId, s3Bucket, s3Key } = parsed.payload;

    if (env.STEP_FUNCTION_VECTORIZE_ARN) {
      await this.sfn.startExecution(env.STEP_FUNCTION_VECTORIZE_ARN, {
        tenantId,
        workspaceId,
        documentId,
        assetId: documentId,
        s3Bucket,
        s3Key,
      });
      this.logger.info({ documentId }, 'started Step Function execution');
    } else {
      await this.pipeline.execute({ tenantId, workspaceId, documentId, s3Bucket, s3Key });
    }
  }
}
