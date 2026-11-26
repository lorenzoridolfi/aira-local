import type { EmbeddingPort } from '../../application/ports/embedding.port';
import { BedrockEmbeddingAdapter } from './bedrock-embedding.adapter';
import { OpenAIEmbeddingAdapter } from './openai-embedding.adapter';
import { AzureEmbeddingAdapter } from './azure-embedding.adapter';
import { LiteLlmEmbeddingAdapter } from './litellm-embedding.adapter';
import { env } from '../../config/env';
import { ValidationError } from '../../domain/errors';

export type EmbeddingProvider = 'bedrock' | 'openai' | 'azure' | 'litellm' | 'disabled';

export function createEmbeddingAdapter(): EmbeddingPort {
  const provider = env.EMBEDDING_PROVIDER;

  switch (provider) {
    case 'disabled': {
      if (env.ENABLE_INDEXING_WORKER) {
        throw new ValidationError('Indexing requires an embedding provider');
      }
      const unavailable = (): never => {
        throw new ValidationError('Embeddings are disabled in this installation');
      };
      return {
        dimensions: env.EMBEDDING_DIMENSIONS,
        get maxBatchSize() { return unavailable(); },
        embed: async () => unavailable(),
        embedSingle: async () => unavailable(),
      };
    }

    case 'bedrock':
      return new BedrockEmbeddingAdapter();

    case 'openai':
      if (!env.OPENAI_API_KEY || !env.OPENAI_EMBEDDING_MODEL) {
        throw new ValidationError(
          'OPENAI_API_KEY and OPENAI_EMBEDDING_MODEL are required when EMBEDDING_PROVIDER=openai',
        );
      }
      return new OpenAIEmbeddingAdapter();

    case 'azure':
      if (
        !env.AZURE_OPENAI_ENDPOINT ||
        !env.AZURE_OPENAI_API_KEY ||
        !env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT
      ) {
        throw new ValidationError(
          'AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, and AZURE_OPENAI_EMBEDDING_DEPLOYMENT are required when EMBEDDING_PROVIDER=azure',
        );
      }
      return new AzureEmbeddingAdapter();

    case 'litellm':
      if (!env.LITELLM_BASE_URL || !env.LITELLM_API_KEY || !env.LITELLM_EMBEDDING_MODEL) {
        throw new ValidationError(
          'LITELLM_BASE_URL, LITELLM_API_KEY, and LITELLM_EMBEDDING_MODEL are required when EMBEDDING_PROVIDER=litellm',
        );
      }
      return new LiteLlmEmbeddingAdapter();

    default:
      throw new ValidationError(`Unknown EMBEDDING_PROVIDER: ${provider as string}`);
  }
}
