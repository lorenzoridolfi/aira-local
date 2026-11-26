import { Injectable } from '@nestjs/common';
import {
  BedrockRuntimeClient,
  ConverseStreamCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { fromIni } from '@aws-sdk/credential-provider-ini';
import type { LlmPort, LlmStreamParams, LlmChunk } from '../../application/ports/llm.port';
import { env } from '../../config/env';

@Injectable()
export class BedrockLlmAdapter implements LlmPort {
  private readonly client: BedrockRuntimeClient;
  private readonly modelId: string;
  private readonly defaultMaxTokens: number;

  constructor() {
    const region = env.AWS_REGION;

    this.client = new BedrockRuntimeClient({
      region,
      endpoint: `https://bedrock-runtime.${region}.amazonaws.com`,
      credentials: env.BEDROCK_AWS_PROFILE
        ? fromIni({ profile: env.BEDROCK_AWS_PROFILE })
        : undefined,
    });
    this.modelId = env.BEDROCK_LLM_MODEL_ID;
    this.defaultMaxTokens = env.BEDROCK_LLM_MAX_TOKENS;
  }
  
  async *streamChat(params: LlmStreamParams): AsyncGenerator<LlmChunk> {
    const command = new ConverseStreamCommand({
      modelId: this.modelId,
      system: [{ text: params.system }],
      messages: params.messages.map((m) => ({
        role: m.role,
        content: [{ text: m.content }],
      })),
      inferenceConfig: {
        maxTokens: params.maxTokens ?? this.defaultMaxTokens,
      },
    });

    const response = await this.client.send(command);

    if (!response.stream) {
      return;
    }

    let inputTokens = 0;
    let outputTokens = 0;

    for await (const event of response.stream) {
      if (event.contentBlockDelta?.delta?.text) {
        yield { type: 'text', text: event.contentBlockDelta.delta.text };
      }
      if (event.metadata?.usage) {
        inputTokens = event.metadata.usage.inputTokens ?? 0;
        outputTokens = event.metadata.usage.outputTokens ?? 0;
      }
    }

    yield { type: 'done', inputTokens, outputTokens, model: this.modelId };
  }
}
