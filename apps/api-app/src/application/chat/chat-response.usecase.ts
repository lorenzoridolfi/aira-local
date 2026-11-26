import { Inject, Injectable, Logger } from '@nestjs/common';
import { SemanticSearchUseCase } from '../vectors/semantic-search.usecase';
import { LLM_PORT, type LlmPort, type LlmMessage } from '../ports/llm.port';
import type { VectorQueryResult } from '../ports/vectors.port';

export type ChatResponseChunk =
  | { type: 'text'; text: string }
  | { type: 'sources'; sources: SourceRef[] }
  | { type: 'done'; totalTokens: number; model: string };

export interface SourceRef {
  vectorId: string;
  score: number;
  metadata: Record<string, unknown>;
}

export interface ChatResponseInput {
  tenantId: string;
  workspaceId: string;
  query: string;
  history?: LlmMessage[];
  signal?: AbortSignal;
}

const SYSTEM_PROMPT = `Você é um assistente inteligente que responde perguntas com base nos documentos disponíveis no espaço de trabalho do usuário.

Regras:
- Responda APENAS com base no contexto fornecido abaixo.
- Se o contexto não contiver informação suficiente, diga claramente que não encontrou informações relevantes nos documentos.
- Cite as fontes quando possível.
- Responda no mesmo idioma da pergunta do usuário.
- Seja conciso e direto.`;

const MAX_CONCURRENT = 10;
const QUEUE_TIMEOUT_MS = 5000;

@Injectable()
export class ChatResponseUseCase {
  private readonly logger = new Logger(ChatResponseUseCase.name);
  private running = 0;
  private readonly queue: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];

  constructor(
    private readonly semanticSearch: SemanticSearchUseCase,
    @Inject(LLM_PORT) private readonly llm: LlmPort,
  ) {}

  async *execute(input: ChatResponseInput): AsyncGenerator<ChatResponseChunk> {
    await this.acquireSemaphore();
    try {
      const results = await this.semanticSearch.execute({
        tenantId: input.tenantId,
        workspaceId: input.workspaceId,
        query: input.query,
        topK: 5,
        minScore: 0.5,
      });

      const sources: SourceRef[] = results.map((r) => ({
        vectorId: r.vectorId,
        score: r.score,
        metadata: r.metadata,
      }));

      if (sources.length > 0) {
        yield { type: 'sources', sources };
      }

      const context = this.buildContext(results);
      const messages = this.buildMessages(input.query, context, input.history ?? []);

      const stream = this.llm.streamChat({
        system: SYSTEM_PROMPT,
        messages,
      });

      for await (const chunk of stream) {
        if (input.signal?.aborted) break;

        if (chunk.type === 'text') {
          yield { type: 'text', text: chunk.text };
        } else if (chunk.type === 'done') {
          yield {
            type: 'done',
            totalTokens: chunk.inputTokens + chunk.outputTokens,
            model: chunk.model,
          };
        }
      }
    } finally {
      this.releaseSemaphore();
    }
  }

  private buildContext(results: VectorQueryResult[]): string {
    if (results.length === 0) return '';
    const chunks = results.map((r, i) => {
      const content = (r.metadata as any).content || (r.metadata as any).text || '';
      const source = (r.metadata as any).fileName || (r.metadata as any).title || `Fonte ${i + 1}`;
      return `[${source}] (relevância: ${(r.score * 100).toFixed(0)}%)\n${content}`;
    });
    return chunks.join('\n\n---\n\n');
  }

  private buildMessages(query: string, context: string, history: LlmMessage[]): LlmMessage[] {
    const recentHistory = history.slice(-10);
    const firstUserIdx = recentHistory.findIndex((m) => m.role === 'user');
    const safeHistory = firstUserIdx >= 0 ? recentHistory.slice(firstUserIdx) : [];

    const contextBlock = context
      ? `\n\n<contexto>\n${context}\n</contexto>`
      : '\n\n<contexto>\nNenhum documento relevante encontrado.\n</contexto>';

    return [
      ...safeHistory,
      { role: 'user', content: `${query}${contextBlock}` },
    ];
  }

  private acquireSemaphore(): Promise<void> {
    if (this.running < MAX_CONCURRENT) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.queue.indexOf(entry);
        if (idx >= 0) this.queue.splice(idx, 1);
        reject(new Error('SERVER_BUSY'));
      }, QUEUE_TIMEOUT_MS);

      const entry = {
        resolve: () => { clearTimeout(timer); this.running++; resolve(); },
        reject,
      };
      this.queue.push(entry);
    });
  }

  private releaseSemaphore(): void {
    this.running--;
    const next = this.queue.shift();
    if (next) next.resolve();
  }
}
