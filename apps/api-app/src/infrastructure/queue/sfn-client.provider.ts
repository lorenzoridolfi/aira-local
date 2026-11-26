import { SFNClient } from '@aws-sdk/client-sfn';
import type { Provider } from '@nestjs/common';
import { env } from '../../config/env';

export const SFN_CLIENT = Symbol('SFN_CLIENT');

export const sfnClientProvider: Provider = {
  provide: SFN_CLIENT,
  useFactory: (): SFNClient =>
    new SFNClient({
      region: env.AWS_REGION,
      endpoint: env.AWS_ENDPOINT_URL,
    }),
};
