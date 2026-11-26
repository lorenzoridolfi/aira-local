import { S3Client } from '@aws-sdk/client-s3';
import type { Provider } from '@nestjs/common';
import { env } from '../../config/env';

export const S3_CLIENT = Symbol('S3_CLIENT');

export const s3ClientProvider: Provider = {
  provide: S3_CLIENT,
  useFactory: (): S3Client =>
    new S3Client({
      region: env.AWS_REGION,
      // Em dev local apontamos para a ministack (path-style obrigatório).
      // Em staging/prod, AWS_ENDPOINT_URL vem vazio e o SDK fala com a AWS real.
      endpoint: env.AWS_ENDPOINT_URL,
      forcePathStyle: Boolean(env.AWS_ENDPOINT_URL),
    }),
};
