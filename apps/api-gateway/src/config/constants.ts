/**
 * Timeouts por upstream (ms). Valores derivam do perfil de cada serviço:
 * - app:      operações transacionais + WebSocket do chatbot, até 15s.
 * - personas: chamadas a LLMs para geração de personas, 120s cobre streaming.
 * - upload:   upload de documentos grandes (até 500 MB), 10 min cobre folga.
 */
export const TIMEOUTS = {
  AUTH: 10_000,
  APP: 15_000,
  APP_SSE: 0,
  PERSONAS: 120_000,
  // squad: motor LangGraph SSE (analyze/plan/resume) com chamadas a LLM; 120s cobre
  // o time-to-first-frame do modelo, alinhado ao perfil de streaming do PERSONAS.
  SQUAD: 120_000,
  // O MESMO proxy /squad serve o SSE de sessão (/squad/sessions/{id}/stream), que fica
  // aberto pela run inteira — minutos, não segundos. Vale só para o bodyTimeout.
  //
  // Por que 0, se o bodyTimeout do undici é INATIVIDADE entre chunks (medido: undici
  // 8.5.0 com keepalive de 500ms sobrevive a um bodyTimeout de 3s) e o motor manda
  // ": keepalive" a cada 1s? Porque esse keepalive atravessa um `db_call` por volta
  // (o watchdog do stream relê o status no banco): uma pausa de 2min ali — pool
  // saturado, failover do RDS — derruba a conexão no meio da sessão. O front trata
  // isso como "Perdi a conexão com o motor", sem entregável, com a sessão concluindo
  // no servidor mesmo assim. Mesmo precedente do APP_SSE.
  //
  // O headersTimeout segue em SQUAD (não zera): ele guarda o time-to-first-byte, e o
  // uvicorn só descarrega os headers junto do 1º chunk — que sai em <=1s (catch-up ou
  // o primeiro keepalive). Upstream morto continua falhando rápido.
  SQUAD_STREAM: 0,
  UPLOAD: 600_000,
} as const;

export type UpstreamName = keyof typeof TIMEOUTS;

export const ALLOWED_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];
