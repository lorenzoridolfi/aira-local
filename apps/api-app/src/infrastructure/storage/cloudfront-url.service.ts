import { Injectable } from '@nestjs/common';
import { getSignedUrl } from '@aws-sdk/cloudfront-signer';
import type { DocumentUrlPort } from '../../application/document/ports/document-url.port';
import { env } from '../../config/env';

@Injectable()
export class CloudFrontUrlService implements DocumentUrlPort {
  async generateSignedUrl(_bucket: string, key: string): Promise<string> {
    const url = `https://${env.CLOUDFRONT_DOMAIN}/${key}`;
    const dateLessThan = new Date(Date.now() + env.SIGNED_URL_EXPIRES_IN * 1000).toISOString();

    return getSignedUrl({
      url,
      keyPairId: env.CLOUDFRONT_KEY_PAIR_ID!,
      privateKey: env.CLOUDFRONT_PRIVATE_KEY!,
      dateLessThan,
    });
  }
}
