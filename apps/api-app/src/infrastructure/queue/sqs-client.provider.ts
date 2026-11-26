import { SQSClient } from '@aws-sdk/client-sqs';
import type { Provider } from '@nestjs/common';
import { env } from '../../config/env';

export const SQS_CLIENT = Symbol('SQS_CLIENT');

export const sqsClientProvider: Provider = {
  provide: SQS_CLIENT,
  useFactory: (): SQSClient =>
    new SQSClient({
      region: env.AWS_REGION,
      endpoint: env.AWS_ENDPOINT_URL,
      ...(env.AWS_ENDPOINT_URL && { forcePathStyle: true }),
    }),
};
