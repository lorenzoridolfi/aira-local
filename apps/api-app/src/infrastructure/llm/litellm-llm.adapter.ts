import { Injectable } from '@nestjs/common';
import type { LlmPort, LlmStreamParams, LlmChunk } from '../../application/ports/llm.port';
import { env } from '../../config/env';
import { litellmPost, parseSse } from './litellm-http';

/** Evento do stream de `/chat/completions` (só os campos que usamos). */
interface ChatCompletionChunk {
  choices?: { delta?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

@Injectable()
export class LiteLlmAdapter implements LlmPort {
  private readonly model: string;

  constructor() {
    this.model = env.LITELLM_CHAT_MODEL!;
  }

  async *streamChat(params: LlmStreamParams): AsyncGenerator<LlmChunk> {
    const res = await litellmPost('/chat/completions', {
      model: this.model,
      stream: true,
      // Sem include_usage, servidores OpenAI-compatíveis não mandam `usage` no stream.
      stream_options: { include_usage: true },
      max_completion_tokens: params.maxTokens ?? 2048,
      messages: [
        { role: 'system', content: params.system },
        ...params.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      ],
    });
    if (!res.body) {
      throw new Error('LiteLLM /chat/completions respondeu sem corpo');
    }

    let inputTokens = 0;
    let outputTokens = 0;

    for await (const chunk of parseSse<ChatCompletionChunk>(res.body)) {
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        yield { type: 'text', text: delta };
      }

      if (chunk.usage) {
        inputTokens = chunk.usage.prompt_tokens ?? 0;
        outputTokens = chunk.usage.completion_tokens ?? 0;
      }
    }

    yield { type: 'done', inputTokens, outputTokens, model: this.model };
  }
}
