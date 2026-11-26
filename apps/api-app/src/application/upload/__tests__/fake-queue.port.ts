import type { QueueMessage, QueuePort } from '../../ports/queue.port';

export class FakeQueuePort implements QueuePort {
  messages: Array<{ queueUrl: string; message: QueueMessage }> = [];

  async send(queueUrl: string, message: QueueMessage): Promise<void> {
    this.messages.push({ queueUrl, message });
  }
}
