export type EmbeddingInputType = 'search_document' | 'search_query';

export interface EmbeddingPort {
  embed(texts: string[], inputType: EmbeddingInputType): Promise<number[][]>;
  embedSingle(text: string, inputType: EmbeddingInputType): Promise<number[]>;
  readonly dimensions: number;
  readonly maxBatchSize: number;
}

export const EMBEDDING_PORT = Symbol('EmbeddingPort');
