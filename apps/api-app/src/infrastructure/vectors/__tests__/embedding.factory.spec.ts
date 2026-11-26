import { createEmbeddingAdapter } from '../embedding.factory';
import { BedrockEmbeddingAdapter } from '../bedrock-embedding.adapter';
import { OpenAIEmbeddingAdapter } from '../openai-embedding.adapter';
import { AzureEmbeddingAdapter } from '../azure-embedding.adapter';
import { LiteLlmEmbeddingAdapter } from '../litellm-embedding.adapter';
import { ValidationError } from '../../../domain/errors';
import { env } from '../../../config/env';

vi.mock('../../../config/env', () => ({
  env: {
    EMBEDDING_PROVIDER: 'bedrock',
    EMBEDDING_DIMENSIONS: 1024,
    AWS_REGION: 'us-east-1',
    BEDROCK_EMBEDDING_MODEL_ID: 'cohere.embed-multilingual-v3',
    OPENAI_API_KEY: undefined,
    OPENAI_EMBEDDING_MODEL: undefined,
    AZURE_OPENAI_ENDPOINT: undefined,
    AZURE_OPENAI_API_KEY: undefined,
    AZURE_OPENAI_EMBEDDING_DEPLOYMENT: undefined,
    LITELLM_BASE_URL: undefined,
    LITELLM_API_KEY: undefined,
    LITELLM_EMBEDDING_MODEL: undefined,
  },
}));

const envModule = { env: env as unknown as Record<string, unknown> };

describe('createEmbeddingAdapter', () => {
  it('deve retornar BedrockEmbeddingAdapter quando EMBEDDING_PROVIDER=bedrock', () => {
    envModule.env.EMBEDDING_PROVIDER = 'bedrock';
    const adapter = createEmbeddingAdapter();
    expect(adapter).toBeInstanceOf(BedrockEmbeddingAdapter);
  });

  it('deve retornar OpenAIEmbeddingAdapter quando EMBEDDING_PROVIDER=openai', () => {
    envModule.env.EMBEDDING_PROVIDER = 'openai';
    envModule.env.OPENAI_API_KEY = 'sk-test';
    envModule.env.OPENAI_EMBEDDING_MODEL = 'text-embedding-3-small';
    const adapter = createEmbeddingAdapter();
    expect(adapter).toBeInstanceOf(OpenAIEmbeddingAdapter);
  });

  it('deve retornar AzureEmbeddingAdapter quando EMBEDDING_PROVIDER=azure', () => {
    envModule.env.EMBEDDING_PROVIDER = 'azure';
    envModule.env.AZURE_OPENAI_ENDPOINT = 'https://test.openai.azure.com';
    envModule.env.AZURE_OPENAI_API_KEY = 'key-test';
    envModule.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT = 'text-embedding-3-small';
    const adapter = createEmbeddingAdapter();
    expect(adapter).toBeInstanceOf(AzureEmbeddingAdapter);
  });

  it('deve retornar LiteLlmEmbeddingAdapter quando EMBEDDING_PROVIDER=litellm', () => {
    envModule.env.EMBEDDING_PROVIDER = 'litellm';
    envModule.env.LITELLM_BASE_URL = 'https://litellm.test/v1';
    envModule.env.LITELLM_API_KEY = 'sk-litellm-test';
    envModule.env.LITELLM_EMBEDDING_MODEL = 'embed-multilingual';
    const adapter = createEmbeddingAdapter();
    expect(adapter).toBeInstanceOf(LiteLlmEmbeddingAdapter);
  });

  it.each([['LITELLM_BASE_URL'], ['LITELLM_API_KEY'], ['LITELLM_EMBEDDING_MODEL']])(
    'deve lancar erro quando litellm sem %s',
    (chave) => {
      envModule.env.EMBEDDING_PROVIDER = 'litellm';
      envModule.env.LITELLM_BASE_URL = 'https://litellm.test/v1';
      envModule.env.LITELLM_API_KEY = 'sk-litellm-test';
      envModule.env.LITELLM_EMBEDDING_MODEL = 'embed-multilingual';
      envModule.env[chave] = undefined;
      expect(() => createEmbeddingAdapter()).toThrow(ValidationError);
    },
  );

  it('deve lancar erro para provider desconhecido', () => {
    envModule.env.EMBEDDING_PROVIDER = 'unknown';
    expect(() => createEmbeddingAdapter()).toThrow(ValidationError);
    expect(() => createEmbeddingAdapter()).toThrow('Unknown EMBEDDING_PROVIDER: unknown');
  });

  it('deve lancar erro quando openai sem API key', () => {
    envModule.env.EMBEDDING_PROVIDER = 'openai';
    envModule.env.OPENAI_API_KEY = undefined;
    envModule.env.OPENAI_EMBEDDING_MODEL = undefined;
    expect(() => createEmbeddingAdapter()).toThrow(ValidationError);
  });

  it('deve lancar erro quando azure sem env vars obrigatorias', () => {
    envModule.env.EMBEDDING_PROVIDER = 'azure';
    envModule.env.AZURE_OPENAI_ENDPOINT = undefined;
    envModule.env.AZURE_OPENAI_API_KEY = undefined;
    envModule.env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT = undefined;
    expect(() => createEmbeddingAdapter()).toThrow(ValidationError);
  });
});
