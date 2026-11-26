import { Inject, Injectable } from '@nestjs/common';
import {
  TextractClient,
  StartDocumentTextDetectionCommand,
  GetDocumentTextDetectionCommand,
  type Block,
} from '@aws-sdk/client-textract';
import { TEXTRACT_CLIENT } from './textract-client.provider';
import type { TextExtractorPort } from '../../application/ports/text-extractor.port';

@Injectable()
export class TextractAdapter implements TextExtractorPort {
  constructor(@Inject(TEXTRACT_CLIENT) private readonly client: TextractClient) {}

  async extract(bucket: string, key: string): Promise<string> {
    const jobId = await this.startDetection(bucket, key);
    return this.waitForCompletion(jobId);
  }

  private async startDetection(bucket: string, key: string): Promise<string> {
    const result = await this.client.send(
      new StartDocumentTextDetectionCommand({
        DocumentLocation: { S3Object: { Bucket: bucket, Name: key } },
      }),
    );
    if (!result.JobId) throw new Error('Textract did not return a JobId');
    return result.JobId;
  }

  private async waitForCompletion(jobId: string): Promise<string> {
    const lines: string[] = [];
    let nextToken: string | undefined;
    let status = 'IN_PROGRESS';

    while (status === 'IN_PROGRESS') {
      await this.sleep(1000);

      const response = await this.client.send(
        new GetDocumentTextDetectionCommand({ JobId: jobId, NextToken: nextToken }),
      );

      status = response.JobStatus ?? 'FAILED';

      if (status === 'SUCCEEDED' && response.Blocks) {
        lines.push(...TextractAdapter.extractLineTexts(response.Blocks));
        nextToken = response.NextToken;
        if (nextToken) status = 'IN_PROGRESS';
      }
    }

    if (status === 'FAILED') throw new Error(`Textract job ${jobId} failed`);

    return lines.join('\n');
  }

  private static extractLineTexts(blocks: Block[]): string[] {
    const texts: string[] = [];
    for (const block of blocks) {
      if (block.BlockType === 'LINE' && block.Text) {
        texts.push(block.Text);
      }
    }
    return texts;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
