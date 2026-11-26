import { Inject, Injectable } from '@nestjs/common';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { DocumentUrlPort } from '../../application/document/ports/document-url.port';
import { S3_CLIENT } from './s3-client.provider';
import { env } from '../../config/env';

@Injectable()
export class S3PresignedUrlService implements DocumentUrlPort {
  constructor(@Inject(S3_CLIENT) private readonly s3: S3Client) {}

  async generateSignedUrl(bucket: string, key: string): Promise<string> {
    const command = new GetObjectCommand({ Bucket: bucket, Key: key });
    return getSignedUrl(this.s3, command, {
      expiresIn: env.SIGNED_URL_EXPIRES_IN,
    });
  }
}
