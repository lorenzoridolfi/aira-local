import { Inject, Injectable } from '@nestjs/common';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { SQS_CLIENT } from './sqs-client.provider';
import type { QueueMessage, QueuePort } from '../../application/ports/queue.port';

@Injectable()
export class SqsAdapter implements QueuePort {
  constructor(@Inject(SQS_CLIENT) private readonly client: SQSClient) {}

  async send(queueUrl: string, message: QueueMessage): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify(message),
        MessageAttributes: {
          EventType: { DataType: 'String', StringValue: message.type },
        },
      }),
    );
  }
}
