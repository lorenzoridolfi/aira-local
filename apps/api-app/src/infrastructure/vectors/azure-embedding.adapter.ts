import { Injectable } from '@nestjs/common';
import { AzureOpenAI } from 'openai';
import type {
  EmbeddingPort,
  EmbeddingInputType,
} from '../../application/ports/embedding.port';
import { env } from '../../config/env';
import { EMBEDDING_MAX_BATCH_SIZES } from '../../config/constants';

@Injectable()
export class AzureEmbeddingAdapter implements EmbeddingPort {
  private readonly client: AzureOpenAI;
  readonly dimensions: number;
  readonly maxBatchSize: number;
  private readonly deployment: string;

  constructor() {
    this.dimensions = env.EMBEDDING_DIMENSIONS;
    this.maxBatchSize = EMBEDDING_MAX_BATCH_SIZES.azure ?? 2048;
    this.deployment = env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT!;
    this.client = new AzureOpenAI({
      endpoint: env.AZURE_OPENAI_ENDPOINT!,
      apiKey: env.AZURE_OPENAI_API_KEY!,
      apiVersion: '2024-06-01',
    });
  }

  async embed(texts: string[], _inputType: EmbeddingInputType): Promise<number[][]> {
    const response = await this.client.embeddings.create({
      model: this.deployment,
      input: texts,
    });

    // Cópia antes do `sort`: ele ordena no lugar e `response.data` é do SDK, não nosso.
    // `toSorted()` seria mais direto, mas é ES2023 e o `lib` de @aira/tsconfig é ES2022.
    return [...response.data]
      .sort((a, b) => a.index - b.index)
      .map((item) => item.embedding);
  }

  async embedSingle(text: string, inputType: EmbeddingInputType): Promise<number[]> {
    const results = await this.embed([text], inputType);
    return results[0]!;
  }
}
