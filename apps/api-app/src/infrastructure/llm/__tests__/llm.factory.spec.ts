import { createLlmAdapter } from '../llm.factory';
import { BedrockLlmAdapter } from '../bedrock-llm.adapter';
import { AzureLlmAdapter } from '../azure-llm.adapter';
import { LiteLlmAdapter } from '../litellm-llm.adapter';
import { ValidationError } from '../../../domain/errors';

// Mesma forma do embedding.factory.spec: o módulo de env é mockado e cada teste reescreve
// as chaves que importam. `vi.hoisted` porque a fábrica do `vi.mock` é içada.
const { envMock } = vi.hoisted(() => ({
  envMock: {
    LLM_PROVIDER: 'bedrock',
    AWS_REGION: 'us-east-1',
    BEDROCK_LLM_MODEL_ID: 'anthropic.claude-3-5-sonnet',
    BEDROCK_LLM_MAX_TOKENS: 4096,
    BEDROCK_AWS_PROFILE: undefined as string | undefined,
    AZURE_OPENAI_ENDPOINT: undefined as string | undefined,
    AZURE_OPENAI_API_KEY: undefined as string | undefined,
    AZURE_OPENAI_CHAT_DEPLOYMENT: undefined as string | undefined,
    LITELLM_BASE_URL: undefined as string | undefined,
    LITELLM_API_KEY: undefined as string | undefined,
    LITELLM_CHAT_MODEL: undefined as string | undefined,
  },
}));

vi.mock('../../../config/env', () => ({ env: envMock }));

function configurarAzureCompleto() {
  envMock.LLM_PROVIDER = 'azure';
  envMock.AZURE_OPENAI_ENDPOINT = 'https://test.openai.azure.com';
  envMock.AZURE_OPENAI_API_KEY = 'key-test';
  envMock.AZURE_OPENAI_CHAT_DEPLOYMENT = 'gpt-4o-mini';
}

function configurarLiteLlmCompleto() {
  envMock.LLM_PROVIDER = 'litellm';
  envMock.LITELLM_BASE_URL = 'https://litellm.test/v1';
  envMock.LITELLM_API_KEY = 'sk-litellm-test';
  envMock.LITELLM_CHAT_MODEL = 'gpt-5.4';
}

describe('createLlmAdapter', () => {
  beforeEach(() => {
    envMock.LLM_PROVIDER = 'bedrock';
    envMock.AZURE_OPENAI_ENDPOINT = undefined;
    envMock.AZURE_OPENAI_API_KEY = undefined;
    envMock.AZURE_OPENAI_CHAT_DEPLOYMENT = undefined;
    envMock.LITELLM_BASE_URL = undefined;
    envMock.LITELLM_API_KEY = undefined;
    envMock.LITELLM_CHAT_MODEL = undefined;
  });

  it('devolve o adapter da Bedrock quando LLM_PROVIDER=bedrock', () => {
    expect(createLlmAdapter()).toBeInstanceOf(BedrockLlmAdapter);
  });

  it('devolve o adapter da Azure quando LLM_PROVIDER=azure e a config esta completa', () => {
    configurarAzureCompleto();

    expect(createLlmAdapter()).toBeInstanceOf(AzureLlmAdapter);
  });

  // Cada env obrigatória sai sozinha: um teste só, com as três ausentes, passaria mesmo que
  // a fábrica checasse apenas uma delas.
  it.each([
    ['AZURE_OPENAI_ENDPOINT'],
    ['AZURE_OPENAI_API_KEY'],
    ['AZURE_OPENAI_CHAT_DEPLOYMENT'],
  ] as const)('recusa LLM_PROVIDER=azure sem %s', (chave) => {
    configurarAzureCompleto();
    envMock[chave] = undefined;

    expect(() => createLlmAdapter()).toThrow(ValidationError);
  });

  it('devolve o adapter do LiteLLM quando LLM_PROVIDER=litellm e a config esta completa', () => {
    configurarLiteLlmCompleto();

    expect(createLlmAdapter()).toBeInstanceOf(LiteLlmAdapter);
  });

  it.each([['LITELLM_BASE_URL'], ['LITELLM_API_KEY'], ['LITELLM_CHAT_MODEL']] as const)(
    'recusa LLM_PROVIDER=litellm sem %s',
    (chave) => {
      configurarLiteLlmCompleto();
      envMock[chave] = undefined;

      expect(() => createLlmAdapter()).toThrow(ValidationError);
    }
  );

  it('recusa provider desconhecido citando o valor recebido', () => {
    envMock.LLM_PROVIDER = 'ollama';

    expect(() => createLlmAdapter()).toThrow(/ollama/);
  });
});
