export interface IndexingSignalPort {
  notifyWork(): void;
}

export const INDEXING_SIGNAL_PORT = Symbol('IndexingSignalPort');
