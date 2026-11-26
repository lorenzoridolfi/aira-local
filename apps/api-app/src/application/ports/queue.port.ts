export interface QueueMessage {
  type: string;
  payload: Record<string, unknown>;
}

export interface QueuePort {
  send(queueUrl: string, message: QueueMessage): Promise<void>;
}

export const QUEUE_PORT = Symbol('QueuePort');
