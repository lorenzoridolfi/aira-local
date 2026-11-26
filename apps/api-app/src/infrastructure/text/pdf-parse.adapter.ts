import { Inject, Injectable } from '@nestjs/common';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { S3_CLIENT } from '../storage/s3-client.provider';
import type { TextExtractorPort } from '../../application/ports/text-extractor.port';

@Injectable()
export class PdfParseAdapter implements TextExtractorPort {
  constructor(@Inject(S3_CLIENT) private readonly s3: S3Client) {}

  async extract(bucket: string, key: string): Promise<string> {
    const response = await this.s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );

    const bytes = await response.Body!.transformToByteArray();
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(bytes) });
    const result = await parser.getText();
    await parser.destroy();

    return result.text;
  }
}
