export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type LlmChunk =
  | { type: 'text'; text: string }
  | { type: 'done'; inputTokens: number; outputTokens: number; model: string };

export interface LlmStreamParams {
  system: string;
  messages: LlmMessage[];
  maxTokens?: number;
}

export interface LlmPort {
  streamChat(params: LlmStreamParams): AsyncGenerator<LlmChunk>;
}

export const LLM_PORT = Symbol('LlmPort');
