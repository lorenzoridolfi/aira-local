import { mockClient } from 'aws-sdk-client-mock';
import {
  BedrockRuntimeClient,
  ConverseStreamCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { BedrockLlmAdapter } from '../bedrock-llm.adapter';
import type { LlmChunk } from '../../../application/ports/llm.port';

// `vi.mock` é içado para o topo do arquivo, então a fábrica não enxerga variáveis
// declaradas aqui em cima. `vi.hoisted` sobe a declaração junto.
const { envMock, fromIniMock } = vi.hoisted(() => ({
  envMock: {
    AWS_REGION: 'us-east-1',
    BEDROCK_LLM_MODEL_ID: 'anthropic.claude-3-5-sonnet',
    BEDROCK_LLM_MAX_TOKENS: 4096,
    BEDROCK_AWS_PROFILE: undefined as string | undefined,
  },
  fromIniMock: vi.fn(() => vi.fn()),
}));

vi.mock('../../../config/env', () => ({ env: envMock }));
vi.mock('@aws-sdk/credential-provider-ini', () => ({ fromIni: fromIniMock }));

const bedrockMock = mockClient(BedrockRuntimeClient);

/** Async iterable no formato do `response.stream` do ConverseStream. */
function streamDe(eventos: unknown[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const e of eventos) yield e;
    },
  };
}

async function coletar(gen: AsyncGenerator<LlmChunk>): Promise<LlmChunk[]> {
  const out: LlmChunk[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

const params = { system: 'voce e util', messages: [{ role: 'user' as const, content: 'oi' }] };

describe('BedrockLlmAdapter', () => {
  beforeEach(() => {
    bedrockMock.reset();
    fromIniMock.mockClear();
    envMock.BEDROCK_AWS_PROFILE = undefined;
  });

  it('emite um chunk por contentBlockDelta e fecha com done', async () => {
    bedrockMock.on(ConverseStreamCommand).resolves({
      stream: streamDe([
        { contentBlockDelta: { delta: { text: 'Olá' } } },
        { contentBlockDelta: { delta: { text: ', mundo' } } },
      ]),
    } as never);

    const chunks = await coletar(new BedrockLlmAdapter().streamChat(params));

    expect(chunks).toEqual([
      { type: 'text', text: 'Olá' },
      { type: 'text', text: ', mundo' },
      {
        type: 'done',
        inputTokens: 0,
        outputTokens: 0,
        model: 'anthropic.claude-3-5-sonnet',
      },
    ]);
  });

  it('propaga a contagem de tokens do metadata para o done', async () => {
    bedrockMock.on(ConverseStreamCommand).resolves({
      stream: streamDe([
        { contentBlockDelta: { delta: { text: 'a' } } },
        { metadata: { usage: { inputTokens: 21, outputTokens: 5 } } },
      ]),
    } as never);

    const chunks = await coletar(new BedrockLlmAdapter().streamChat(params));

    expect(chunks.at(-1)).toMatchObject({ inputTokens: 21, outputTokens: 5 });
  });

  it('trata usage sem os campos de token como zero', async () => {
    bedrockMock.on(ConverseStreamCommand).resolves({
      stream: streamDe([{ metadata: { usage: {} } }]),
    } as never);

    const chunks = await coletar(new BedrockLlmAdapter().streamChat(params));

    expect(chunks.at(-1)).toMatchObject({ inputTokens: 0, outputTokens: 0 });
  });

  it('ignora eventos sem texto', async () => {
    bedrockMock.on(ConverseStreamCommand).resolves({
      stream: streamDe([
        { contentBlockDelta: { delta: {} } },
        { contentBlockStop: {} },
        { contentBlockDelta: { delta: { text: 'x' } } },
      ]),
    } as never);

    const chunks = await coletar(new BedrockLlmAdapter().streamChat(params));

    expect(chunks.filter((c) => c.type === 'text')).toEqual([{ type: 'text', text: 'x' }]);
  });

  // Sem `stream` o gerador RETORNA — não emite nem `done`. Quem consome precisa aguentar
  // um stream que termina sem fechamento; é isso que este teste fixa.
  it('encerra sem emitir nada quando a resposta nao traz stream', async () => {
    bedrockMock.on(ConverseStreamCommand).resolves({} as never);

    const chunks = await coletar(new BedrockLlmAdapter().streamChat(params));

    expect(chunks).toEqual([]);
  });

  it('monta o comando com system, mensagens e o maxTokens padrao', async () => {
    bedrockMock.on(ConverseStreamCommand).resolves({ stream: streamDe([]) } as never);

    await coletar(new BedrockLlmAdapter().streamChat(params));

    const input = bedrockMock.commandCalls(ConverseStreamCommand)[0]!.args[0].input;
    expect(input).toMatchObject({
      modelId: 'anthropic.claude-3-5-sonnet',
      system: [{ text: 'voce e util' }],
      messages: [{ role: 'user', content: [{ text: 'oi' }] }],
      inferenceConfig: { maxTokens: 4096 },
    });
  });

  it('respeita o maxTokens do chamador quando informado', async () => {
    bedrockMock.on(ConverseStreamCommand).resolves({ stream: streamDe([]) } as never);

    await coletar(new BedrockLlmAdapter().streamChat({ ...params, maxTokens: 256 }));

    const input = bedrockMock.commandCalls(ConverseStreamCommand)[0]!.args[0].input;
    expect(input.inferenceConfig).toEqual({ maxTokens: 256 });
  });

  it('so resolve credenciais por perfil quando BEDROCK_AWS_PROFILE esta setado', () => {
    new BedrockLlmAdapter();
    expect(fromIniMock).not.toHaveBeenCalled();

    envMock.BEDROCK_AWS_PROFILE = 'aira-dev';
    new BedrockLlmAdapter();
    expect(fromIniMock).toHaveBeenCalledWith({ profile: 'aira-dev' });
  });

  it('propaga erro do SDK', async () => {
    bedrockMock.on(ConverseStreamCommand).rejects(new Error('AccessDenied'));

    await expect(coletar(new BedrockLlmAdapter().streamChat(params))).rejects.toThrow(
      'AccessDenied'
    );
  });
});
