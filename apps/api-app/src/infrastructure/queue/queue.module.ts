import { Module } from '@nestjs/common';
import { sqsClientProvider, SQS_CLIENT } from './sqs-client.provider';
import { sfnClientProvider } from './sfn-client.provider';
import { SqsAdapter } from './sqs.adapter';
import { SfnAdapter } from './sfn.adapter';
import { QUEUE_PORT } from '../../application/ports/queue.port';
import { STEP_FUNCTIONS_PORT } from '../../application/ports/step-functions.port';

@Module({
  providers: [
    sqsClientProvider,
    sfnClientProvider,
    { provide: QUEUE_PORT, useClass: SqsAdapter },
    { provide: STEP_FUNCTIONS_PORT, useClass: SfnAdapter },
  ],
  exports: [QUEUE_PORT, STEP_FUNCTIONS_PORT, SQS_CLIENT],
})
export class QueueModule {}
