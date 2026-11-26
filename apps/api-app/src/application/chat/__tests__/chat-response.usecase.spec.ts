import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatResponseUseCase, type ChatResponseChunk } from '../chat-response.usecase';

function makeResult(overrides: Record<string, unknown> = {}) {
  return {
    vectorId: 'vec-1',
    score: 0.91,
    metadata: { content: 'texto do documento', fileName: 'contrato.pdf' },
    ...overrides,
  };
}

// Test double: o `any` é deliberado. Tipar a fábrica com a interface real obrigaria a
// implementar métodos que o teste não usa, e o `vi.fn()` inferiria assinatura vazia —
// que é de onde vinham os erros de `mock.calls[0][0]` e `mockResolvedValue(null)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeDeps(): any {
  const semanticSearch = { execute: vi.fn(async () => [makeResult()]) };
  const llm = {
    streamChat: vi.fn(() =>
      (async function* () {
        yield { type: 'text', text: 'resposta' };
        yield { type: 'done', inputTokens: 100, outputTokens: 40, model: 'gpt-4o' };
      })()
    ),
  };
  return { semanticSearch, llm };
}

function makeUseCase(deps = makeDeps()) {
  return {
    useCase: new ChatResponseUseCase(deps.semanticSearch as never, deps.llm as never),
    ...deps,
  };
}

async function coletar(stream: AsyncGenerator<ChatResponseChunk>) {
  const out: ChatResponseChunk[] = [];
  for await (const c of stream) out.push(c);
  return out;
}

const entrada = { tenantId: 'tenant-1', workspaceId: 'ws-1', query: 'qual o prazo?' };

describe('ChatResponseUseCase', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('fluxo de resposta', () => {
    it('emite sources antes do texto e soma os tokens no done', async () => {
      const { useCase } = makeUseCase();

      const chunks = await coletar(useCase.execute(entrada));

      expect(chunks[0]).toEqual({
        type: 'sources',
        sources: [{ vectorId: 'vec-1', score: 0.91, metadata: expect.any(Object) }],
      });
      expect(chunks).toContainEqual({ type: 'text', text: 'resposta' });
      // 100 de entrada + 40 de saída: o consumidor recebe o total, não as partes.
      expect(chunks.at(-1)).toEqual({ type: 'done', totalTokens: 140, model: 'gpt-4o' });
    });

    it('sem documentos relevantes: não emite sources e avisa o modelo no contexto', async () => {
      const deps = makeDeps();
      deps.semanticSearch.execute.mockResolvedValue([]);
      const { useCase, llm } = makeUseCase(deps);

      const chunks = await coletar(useCase.execute(entrada));

      expect(chunks.some((c) => c.type === 'sources')).toBe(false);
      const { messages } = llm.streamChat.mock.calls[0]![0];
      expect(messages.at(-1).content).toContain('Nenhum documento relevante encontrado');
    });

    it('a busca semântica é chamada com o recorte esperado', async () => {
      const { useCase, semanticSearch } = makeUseCase();

      await coletar(useCase.execute(entrada));

      expect(semanticSearch.execute).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        query: 'qual o prazo?',
        topK: 5,
        minScore: 0.5,
      });
    });

    it('signal abortado interrompe o consumo do stream do LLM', async () => {
      const deps = makeDeps();
      const controller = new AbortController();
      deps.llm.streamChat.mockImplementation(() =>
        (async function* () {
          yield { type: 'text', text: 'primeiro' };
          controller.abort();
          yield { type: 'text', text: 'nao deveria sair' };
        })()
      );
      const { useCase } = makeUseCase(deps);

      const chunks = await coletar(useCase.execute({ ...entrada, signal: controller.signal }));

      expect(chunks.filter((c) => c.type === 'text')).toEqual([{ type: 'text', text: 'primeiro' }]);
    });
  });

  describe('montagem do contexto', () => {
    it('usa fileName e o percentual de relevância; cai em `content` ou `text` do metadata', async () => {
      const deps = makeDeps();
      deps.semanticSearch.execute.mockResolvedValue([
        makeResult({ metadata: { content: 'de content', fileName: 'a.pdf' }, score: 0.9 }),
        makeResult({ vectorId: 'vec-2', metadata: { text: 'de text', title: 'B' }, score: 0.75 }),
      ]);
      const { useCase, llm } = makeUseCase(deps);

      await coletar(useCase.execute(entrada));

      const prompt = llm.streamChat.mock.calls[0]![0].messages.at(-1).content;
      expect(prompt).toContain('[a.pdf] (relevância: 90%)');
      expect(prompt).toContain('de content');
      expect(prompt).toContain('[B] (relevância: 75%)');
      expect(prompt).toContain('de text');
    });

    it('metadata sem nome nem conteúdo: rotula como "Fonte N" e não quebra', async () => {
      const deps = makeDeps();
      deps.semanticSearch.execute.mockResolvedValue([makeResult({ metadata: {} })]);
      const { useCase, llm } = makeUseCase(deps);

      await coletar(useCase.execute(entrada));

      expect(llm.streamChat.mock.calls[0]![0].messages.at(-1).content).toContain('[Fonte 1]');
    });
  });

  describe('montagem do histórico', () => {
    it('mantém no máximo as 10 últimas mensagens', async () => {
      const deps = makeDeps();
      const history = Array.from({ length: 14 }, (_, i) => ({
        role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
        content: `msg-${i}`,
      }));
      const { useCase, llm } = makeUseCase(deps);

      await coletar(useCase.execute({ ...entrada, history }));

      const messages = llm.streamChat.mock.calls[0]![0].messages;
      // 10 do histórico + a pergunta atual.
      expect(messages).toHaveLength(11);
      expect(messages[0].content).toBe('msg-4');
    });

    it('⚠️ o histórico SEMPRE começa num turno de usuário', async () => {
      const deps = makeDeps();
      const { useCase, llm } = makeUseCase(deps);

      // Uma janela que começa com `assistant` é inválida para a maioria dos provedores.
      await coletar(
        useCase.execute({
          ...entrada,
          history: [
            { role: 'assistant', content: 'sobra de turno anterior' },
            { role: 'user', content: 'pergunta' },
            { role: 'assistant', content: 'resposta' },
          ],
        })
      );

      const messages = llm.streamChat.mock.calls[0]![0].messages;
      expect(messages[0]).toEqual({ role: 'user', content: 'pergunta' });
    });

    it('histórico só com assistant é descartado inteiro', async () => {
      const deps = makeDeps();
      const { useCase, llm } = makeUseCase(deps);

      await coletar(
        useCase.execute({ ...entrada, history: [{ role: 'assistant', content: 'orfa' }] })
      );

      const messages = llm.streamChat.mock.calls[0]![0].messages;
      expect(messages).toHaveLength(1);
      expect(messages[0].role).toBe('user');
    });
  });

  describe('semáforo de concorrência', () => {
    afterEach(() => vi.useRealTimers());

    it('libera a vaga ao fim do stream, inclusive quando ele falha', async () => {
      const deps = makeDeps();
      deps.semanticSearch.execute.mockRejectedValueOnce(new Error('pgvector fora'));
      const { useCase } = makeUseCase(deps);

      await expect(coletar(useCase.execute(entrada))).rejects.toThrow('pgvector fora');

      // Se o `finally` não devolvesse a vaga, esta segunda execução ficaria presa.
      const chunks = await coletar(useCase.execute(entrada));
      expect(chunks.at(-1)).toMatchObject({ type: 'done' });
    });

    it('acima de 10 execuções simultâneas, a 11ª espera — e estoura SERVER_BUSY em 5s', async () => {
      vi.useFakeTimers();
      const deps = makeDeps();
      // Streams que nunca terminam sozinhos: seguram as 10 vagas.
      const travas: Array<() => void> = [];
      deps.llm.streamChat.mockImplementation(() =>
        (async function* () {
          await new Promise<void>((r) => travas.push(r));
          yield { type: 'done', inputTokens: 0, outputTokens: 0, model: 'm' };
        })()
      );
      const { useCase } = makeUseCase(deps);

      const ocupadas = Array.from({ length: 10 }, () => coletar(useCase.execute(entrada)));
      await vi.advanceTimersByTimeAsync(0);

      const decimaPrimeira = coletar(useCase.execute(entrada));
      const veredito = expect(decimaPrimeira).rejects.toThrow('SERVER_BUSY');
      await vi.advanceTimersByTimeAsync(5000);
      await veredito;

      travas.forEach((r) => r());
      await vi.advanceTimersByTimeAsync(0);
      await Promise.all(ocupadas);
    });
  });
});
