import { TextractClient } from '@aws-sdk/client-textract';
import type { Provider } from '@nestjs/common';
import { env } from '../../config/env';

export const TEXTRACT_CLIENT = Symbol('TEXTRACT_CLIENT');

export const textractClientProvider: Provider = {
  provide: TEXTRACT_CLIENT,
  useFactory: (): TextractClient =>
    new TextractClient({
      region: env.AWS_REGION,
      endpoint: env.AWS_ENDPOINT_URL,
    }),
};
