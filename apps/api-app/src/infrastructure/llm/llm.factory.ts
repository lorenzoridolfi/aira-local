import type { LlmPort } from '../../application/ports/llm.port';
import { BedrockLlmAdapter } from './bedrock-llm.adapter';
import { AzureLlmAdapter } from './azure-llm.adapter';
import { LiteLlmAdapter } from './litellm-llm.adapter';
import { env } from '../../config/env';
import { ValidationError } from '../../domain/errors';

export function createLlmAdapter(): LlmPort {
  const provider = env.LLM_PROVIDER;

  switch (provider) {
    case 'bedrock':
      return new BedrockLlmAdapter();

    case 'azure':
      if (
        !env.AZURE_OPENAI_ENDPOINT ||
        !env.AZURE_OPENAI_API_KEY ||
        !env.AZURE_OPENAI_CHAT_DEPLOYMENT
      ) {
        throw new ValidationError(
          'AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, and AZURE_OPENAI_CHAT_DEPLOYMENT are required when LLM_PROVIDER=azure',
        );
      }
      return new AzureLlmAdapter();

    case 'litellm':
      if (!env.LITELLM_BASE_URL || !env.LITELLM_API_KEY || !env.LITELLM_CHAT_MODEL) {
        throw new ValidationError(
          'LITELLM_BASE_URL, LITELLM_API_KEY, and LITELLM_CHAT_MODEL are required when LLM_PROVIDER=litellm',
        );
      }
      return new LiteLlmAdapter();

    default:
      throw new ValidationError(`Unknown LLM_PROVIDER: ${provider as string}`);
  }
}
