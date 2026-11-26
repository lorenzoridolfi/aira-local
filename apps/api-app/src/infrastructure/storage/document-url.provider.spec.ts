import { S3Client } from '@aws-sdk/client-s3';
import { createDocumentUrlService } from './document-url.provider';
import { S3PresignedUrlService } from './s3-presigned-url.service';
import { CloudFrontUrlService } from './cloudfront-url.service';

const s3 = new S3Client({ region: 'us-east-1' });
const cloudfront = {
  CLOUDFRONT_DOMAIN: 'd123.cloudfront.net',
  CLOUDFRONT_KEY_PAIR_ID: 'K123',
  CLOUDFRONT_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----',
};

describe('createDocumentUrlService', () => {
  it('usa S3 pré-assinado quando há AWS_ENDPOINT_URL (local)', () => {
    const svc = createDocumentUrlService(s3, { AWS_ENDPOINT_URL: 'http://localhost:4566', ...cloudfront });
    expect(svc).toBeInstanceOf(S3PresignedUrlService);
  });

  it('usa CloudFront quando as três envs estão presentes', () => {
    const svc = createDocumentUrlService(s3, { AWS_ENDPOINT_URL: undefined, ...cloudfront });
    expect(svc).toBeInstanceOf(CloudFrontUrlService);
  });

  it.each(['CLOUDFRONT_DOMAIN', 'CLOUDFRONT_KEY_PAIR_ID', 'CLOUDFRONT_PRIVATE_KEY'] as const)(
    'cai no S3 pré-assinado sem %s (evita 500 na listagem)',
    (missing) => {
      const svc = createDocumentUrlService(s3, {
        AWS_ENDPOINT_URL: undefined,
        ...cloudfront,
        [missing]: undefined,
      });
      expect(svc).toBeInstanceOf(S3PresignedUrlService);
    },
  );
});
