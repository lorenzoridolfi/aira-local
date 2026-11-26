import { Injectable } from '@nestjs/common';
import { AzureOpenAI } from 'openai';
import type { LlmPort, LlmStreamParams, LlmChunk } from '../../application/ports/llm.port';
import { env } from '../../config/env';

@Injectable()
export class AzureLlmAdapter implements LlmPort {
  private readonly client: AzureOpenAI;
  private readonly deployment: string;

  constructor() {
    this.deployment = env.AZURE_OPENAI_CHAT_DEPLOYMENT!;
    this.client = new AzureOpenAI({
      endpoint: env.AZURE_OPENAI_ENDPOINT!,
      apiKey: env.AZURE_OPENAI_API_KEY!,
      apiVersion: '2024-06-01',
    });
  }

  async *streamChat(params: LlmStreamParams): AsyncGenerator<LlmChunk> {
    const stream = await this.client.chat.completions.create({
      model: this.deployment,
      stream: true,
      max_completion_tokens: params.maxTokens ?? 2048,
      messages: [
        { role: 'system', content: params.system },
        ...params.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      ],
    });

    let inputTokens = 0;
    let outputTokens = 0;

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) {
        yield { type: 'text', text: delta };
      }

      if (chunk.usage) {
        inputTokens = chunk.usage.prompt_tokens ?? 0;
        outputTokens = chunk.usage.completion_tokens ?? 0;
      }
    }

    yield { type: 'done', inputTokens, outputTokens, model: this.deployment };
  }
}
