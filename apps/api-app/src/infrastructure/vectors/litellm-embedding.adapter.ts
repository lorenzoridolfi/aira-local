import { Injectable } from '@nestjs/common';
import type {
  EmbeddingPort,
  EmbeddingInputType,
} from '../../application/ports/embedding.port';
import { env } from '../../config/env';
import { EMBEDDING_MAX_BATCH_SIZES } from '../../config/constants';
import { litellmPost } from '../llm/litellm-http';

interface EmbeddingResponse {
  data: { index: number; embedding: number[] }[];
}

@Injectable()
export class LiteLlmEmbeddingAdapter implements EmbeddingPort {
  readonly dimensions: number;
  readonly maxBatchSize: number;
  private readonly model: string;

  constructor() {
    this.dimensions = env.EMBEDDING_DIMENSIONS;
    this.maxBatchSize = EMBEDDING_MAX_BATCH_SIZES.litellm ?? 96;
    this.model = env.LITELLM_EMBEDDING_MODEL!;
  }

  async embed(texts: string[], inputType: EmbeddingInputType): Promise<number[][]> {
    const res = await litellmPost('/embeddings', {
      model: this.model,
      input: texts,
      // A coluna é vector(EMBEDDING_DIMENSIONS); o Cohere v4 do gateway gera 1536 se
      // ninguém pedir outra dimensão.
      dimensions: this.dimensions,
      // Fora do contrato da OpenAI: o LiteLLM repassa ao Cohere, que embeda documento e
      // pergunta de jeitos diferentes (o adapter do Bedrock manda o mesmo campo).
      input_type: inputType,
    });
    const response = (await res.json()) as EmbeddingResponse;

    // Cópia antes do `sort`: ele ordena no lugar e não queremos mexer na resposta.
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
