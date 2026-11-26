import { AzureLlmAdapter } from '../azure-llm.adapter';
import type { LlmChunk } from '../../../application/ports/llm.port';

vi.mock('../../../config/env', () => ({
  env: {
    AZURE_OPENAI_ENDPOINT: 'https://test.openai.azure.com',
    AZURE_OPENAI_API_KEY: 'key-test',
    AZURE_OPENAI_CHAT_DEPLOYMENT: 'gpt-4o-mini',
  },
}));

const mockCreate = vi.fn();

vi.mock('openai', () => ({
  __esModule: true,
  default: class MockOpenAI {
    chat = { completions: { create: mockCreate } };
  },
  AzureOpenAI: class MockAzureOpenAI {
    chat = { completions: { create: mockCreate } };
  },
}));

/** Transforma uma lista de eventos no async iterable que o SDK devolve com `stream: true`. */
function streamDe(eventos: unknown[]): AsyncIterable<unknown> {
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

describe('AzureLlmAdapter', () => {
  let adapter: AzureLlmAdapter;

  beforeEach(() => {
    mockCreate.mockReset();
    adapter = new AzureLlmAdapter();
  });

  it('emite um chunk de texto por delta e fecha com done', async () => {
    mockCreate.mockResolvedValue(
      streamDe([
        { choices: [{ delta: { content: 'Olá' } }] },
        { choices: [{ delta: { content: ', mundo' } }] },
      ])
    );

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks).toEqual([
      { type: 'text', text: 'Olá' },
      { type: 'text', text: ', mundo' },
      { type: 'done', inputTokens: 0, outputTokens: 0, model: 'gpt-4o-mini' },
    ]);
  });

  it('ignora deltas vazios em vez de emitir chunk de texto em branco', async () => {
    mockCreate.mockResolvedValue(
      streamDe([
        { choices: [{ delta: { content: '' } }] },
        { choices: [{ delta: {} }] },
        { choices: [] },
        { choices: [{ delta: { content: 'x' } }] },
      ])
    );

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks.filter((c) => c.type === 'text')).toEqual([{ type: 'text', text: 'x' }]);
  });

  it('propaga a contagem de tokens do ultimo usage para o done', async () => {
    mockCreate.mockResolvedValue(
      streamDe([
        { choices: [{ delta: { content: 'a' } }] },
        { choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } },
      ])
    );

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks.at(-1)).toEqual({
      type: 'done',
      inputTokens: 11,
      outputTokens: 7,
      model: 'gpt-4o-mini',
    });
  });

  it('trata usage sem os campos de token como zero', async () => {
    mockCreate.mockResolvedValue(streamDe([{ choices: [], usage: {} }]));

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks.at(-1)).toMatchObject({ inputTokens: 0, outputTokens: 0 });
  });

  it('usa o deployment como model e envia o system antes das mensagens', async () => {
    mockCreate.mockResolvedValue(streamDe([]));

    await coletar(adapter.streamChat(params));

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-4o-mini',
        stream: true,
        max_completion_tokens: 2048,
        messages: [
          { role: 'system', content: 'voce e util' },
          { role: 'user', content: 'oi' },
        ],
      })
    );
  });

  it('respeita o maxTokens do chamador quando informado', async () => {
    mockCreate.mockResolvedValue(streamDe([]));

    await coletar(adapter.streamChat({ ...params, maxTokens: 128 }));

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ max_completion_tokens: 128 })
    );
  });

  it('emite done mesmo quando o stream nao devolve nenhum evento', async () => {
    mockCreate.mockResolvedValue(streamDe([]));

    const chunks = await coletar(adapter.streamChat(params));

    expect(chunks).toEqual([
      { type: 'done', inputTokens: 0, outputTokens: 0, model: 'gpt-4o-mini' },
    ]);
  });

  it('propaga erro do SDK', async () => {
    mockCreate.mockRejectedValue(new Error('Unauthorized'));

    await expect(coletar(adapter.streamChat(params))).rejects.toThrow('Unauthorized');
  });
});
