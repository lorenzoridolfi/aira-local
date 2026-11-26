/**
 * Fonte única de strings de configuração. Nomes de fila, eventos de domínio e chaves
 * de cache NUNCA aparecem como literal fora deste arquivo.
 *
 * Entradas são adicionadas conforme as US que as utilizam chegam ao backlog.
 */

export const UPLOAD_ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export const UPLOAD_MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024;

export const QUEUES = {
  AI: 'sqs-ai',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const EVENT_NAMES = {
  DOCUMENT_UPLOADED: 'DOCUMENT_UPLOADED',
  DOCUMENT_DELETED: 'DOCUMENT_DELETED',
} as const;
export type EventName = (typeof EVENT_NAMES)[keyof typeof EVENT_NAMES];

export const WS_EVENTS = {
  DOCUMENT_STATUS_CHANGED: 'document:status-changed',
} as const;
export type WsEventName = (typeof WS_EVENTS)[keyof typeof WS_EVENTS];

export const CACHE_KEYS = {} as const;
export type CacheKey = (typeof CACHE_KEYS)[keyof typeof CACHE_KEYS];

export const FEATURE_FLAGS = {} as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[keyof typeof FEATURE_FLAGS];

// --- Embedding / Vector Search ---
export const VECTOR_MIN_SCORE = 0.7;
export const VECTOR_DEFAULT_TOP_K = 10;
export const VECTOR_IVFFLAT_PROBES = 10;
export const EMBEDDING_MAX_BATCH_SIZES: Record<string, number> = {
  bedrock: 96,
  openai: 2048,
  azure: 2048,
  // Conservador: o gateway pode rotear para Cohere/Bedrock, que aceita até 96.
  litellm: 96,
};
