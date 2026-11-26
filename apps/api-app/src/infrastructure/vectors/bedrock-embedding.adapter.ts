import { Injectable } from '@nestjs/common';
import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { fromIni } from '@aws-sdk/credential-provider-ini';
import type {
  EmbeddingPort,
  EmbeddingInputType,
} from '../../application/ports/embedding.port';
import { env } from '../../config/env';
import { EMBEDDING_MAX_BATCH_SIZES } from '../../config/constants';

interface CohereEmbedV3Response {
  embeddings: number[][];
}

interface CohereEmbedV4Response {
  embeddings: { float: number[][] };
}

type CohereEmbedResponse = CohereEmbedV3Response | CohereEmbedV4Response;

@Injectable()
export class BedrockEmbeddingAdapter implements EmbeddingPort {
  private readonly client: BedrockRuntimeClient;
  readonly dimensions: number;
  readonly maxBatchSize: number;

  constructor() {
    this.dimensions = env.EMBEDDING_DIMENSIONS;
    this.maxBatchSize = EMBEDDING_MAX_BATCH_SIZES.bedrock ?? 96;
    this.client = new BedrockRuntimeClient({
      region: env.AWS_REGION,
      endpoint: `https://bedrock-runtime.${env.AWS_REGION}.amazonaws.com`,
      ...(env.BEDROCK_AWS_PROFILE && {
        credentials: fromIni({ profile: env.BEDROCK_AWS_PROFILE }),
      }),
    });
  }

  async embed(texts: string[], inputType: EmbeddingInputType): Promise<number[][]> {
    const body = JSON.stringify({
      texts,
      input_type: inputType,
      truncate: 'END',
    });

    const command = new InvokeModelCommand({
      modelId: env.BEDROCK_EMBEDDING_MODEL_ID,
      contentType: 'application/json',
      accept: 'application/json',
      body: new TextEncoder().encode(body),
    });

    const response = await this.client.send(command);
    const parsed: CohereEmbedResponse = JSON.parse(
      new TextDecoder().decode(response.body),
    );

    return Array.isArray(parsed.embeddings)
      ? parsed.embeddings
      : parsed.embeddings.float;
  }

  async embedSingle(text: string, inputType: EmbeddingInputType): Promise<number[]> {
    const results = await this.embed([text], inputType);
    return results[0]!;
  }
}
