import { Logger, type Provider } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';
import { DOCUMENT_URL_PORT, type DocumentUrlPort } from '../../application/document/ports/document-url.port';
import { S3PresignedUrlService } from './s3-presigned-url.service';
import { CloudFrontUrlService } from './cloudfront-url.service';
import { S3_CLIENT } from './s3-client.provider';
import { env } from '../../config/env';

type DocumentUrlEnv = Pick<
  typeof env,
  'AWS_ENDPOINT_URL' | 'CLOUDFRONT_DOMAIN' | 'CLOUDFRONT_KEY_PAIR_ID' | 'CLOUDFRONT_PRIVATE_KEY'
>;

// CloudFront só com as três envs presentes: sem a chave privada o `getSignedUrl`
// lança TypeError e derruba a listagem inteira de documentos com 500.
export function createDocumentUrlService(s3: S3Client, cfg: DocumentUrlEnv): DocumentUrlPort {
  if (cfg.AWS_ENDPOINT_URL) {
    return new S3PresignedUrlService(s3);
  }
  if (cfg.CLOUDFRONT_DOMAIN && cfg.CLOUDFRONT_KEY_PAIR_ID && cfg.CLOUDFRONT_PRIVATE_KEY) {
    return new CloudFrontUrlService();
  }
  new Logger('DocumentUrlProvider').warn(
    'CLOUDFRONT_DOMAIN/CLOUDFRONT_KEY_PAIR_ID/CLOUDFRONT_PRIVATE_KEY incompletos — usando URL pré-assinada do S3',
  );
  return new S3PresignedUrlService(s3);
}

export const documentUrlProvider: Provider = {
  provide: DOCUMENT_URL_PORT,
  useFactory: (s3: S3Client) => createDocumentUrlService(s3, env),
  inject: [S3_CLIENT],
};
