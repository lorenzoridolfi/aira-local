import { apiFetch } from '@/lib/api';
import type { GeradorPayload, AtributosPayload } from './personas-api';

const API_BASE = (import.meta as any).env?.VITE_API_URL ?? 'http://localhost:3000';
const BASE = '';

// Contrato real emitido pelo backend (services/persona.py): apenas estes três
// tipos. `progresso` carrega etapa/atual/total; `concluido` é o terminal de
// sucesso; `erro` é o terminal de falha. (Não existe `persona` nem `fim`.)
export type SSEChunkTipo = 'progresso' | 'concluido' | 'erro';

export interface SSEChunk {
  tipo: SSEChunkTipo;
  etapa?: string;
  sub_etapa?: string;
  sub_etapa_label?: string;
  sub_etapa_atual?: number;
  total_sub_etapas?: number;
  progresso_percentual?: number;
  persona_atual?: number;
  total_personas?: number;
  persona_nome?: string | null;
  etapa_global_atual?: number;
  total_etapas?: number;
  atual?: number;
  total?: number;
  quantidade?: number;
  personas?: Array<{ id: string; nome: string }>;
  mensagem?: string;
  [key: string]: unknown;
}

interface SSEOptions {
  token: string | null;
  signal?: AbortSignal;
}

function sseHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

/** Payload JSON de uma linha `data:`; null se a linha não for uma (ou vier vazia). */
function sseDataPayload(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return null;
  return trimmed.slice(5).trim() || null;
}

/** Emite os chunks das linhas `data:`; linha fora do protocolo ou JSON quebrado é ignorada. */
function* parseDataLines(lines: string[]): Generator<SSEChunk> {
  for (const line of lines) {
    const jsonStr = sseDataPayload(line);
    if (!jsonStr) continue;

    try {
      yield JSON.parse(jsonStr) as SSEChunk;
    } catch {
      // skip malformed chunks
    }
  }
}

async function* streamSSE(url: string, body: unknown, opts: SSEOptions): AsyncGenerator<SSEChunk> {
  const res = await fetch(`${API_BASE}${url}`, {
    method: 'POST',
    headers: sseHeaders(opts.token),
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `SSE request failed: ${res.status}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Response body is not readable');

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      yield* parseDataLines(lines);
    }

    // Flush da cauda: o backend pode fechar o stream sem `\n` no último frame.
    yield* parseDataLines([buffer]);
  } finally {
    reader.releaseLock();
  }
}

export type GerarDiretoStatus = 'concluido' | 'erro' | 'interrompido' | 'cancelado';

export interface GerarDiretoOutcome {
  status: GerarDiretoStatus;
  mensagem?: string;
}

export interface GerarDiretoTicket {
  ticket: string;
  expires_in: number;
}

/**
 * Passo 1: emite o ticket de uso único e stagea o payload no backend (POST + Bearer).
 *
 * `headers` carrega o escopo de cliente (`x-customer-id`) — é ele que amarra o
 * ticket, e portanto o EventSource aberto com ele, ao cliente selecionado. O
 * backend usa o tenant efetivo para escopar o uso de LLM e para gravar o
 * `tenant_id` das personas geradas: sem o header, um usuário MJV gera no tenant
 * de origem, não no cliente que está na tela.
 */
export function fetchGerarDiretoTicket(
  payload: GeradorPayload,
  token: string | null,
  headers?: Record<string, string>,
): Promise<GerarDiretoTicket> {
  return apiFetch<GerarDiretoTicket>('/personas/gerar-direto/ticket', {
    method: 'POST',
    token,
    headers,
    body: JSON.stringify(payload),
  });
}

interface GerarDiretoEventSourceOptions {

  onProgress?: (chunk: SSEChunk) => void;
  signal?: AbortSignal;
}

/**
 * Passo 2: consome o SSE de gerar-direto via EventSource NATIVO (Type=eventsource
 * no DevTools). Auth por ticket na query — o EventSource não envia headers.
 *
 * Sucesso SÓ com o terminal `tipo:"concluido"`; a conexão é fechada no terminal.
 * `onerror` (queda OU fim de stream sem terminal) → `interrompido`: não deixamos o
 * EventSource reconectar (regeraria); o ticket é de uso único de qualquer forma, o
 * que já barraria um 2º GET. Abort do signal externo → `cancelado` (silencioso).
 */
export function gerarDiretoEventSource(
  ticket: string,
  opts: GerarDiretoEventSourceOptions = {},
): Promise<GerarDiretoOutcome> {
  return new Promise<GerarDiretoOutcome>((resolve) => {
    const url = `${API_BASE}${BASE}/personas/gerar-direto/stream?ticket=${encodeURIComponent(ticket)}`;
    const es = new EventSource(url);
    let settled = false;

    const onAbort = () => finish({ status: 'cancelado' });
    const finish = (outcome: GerarDiretoOutcome) => {
      if (settled) return;
      settled = true;
      es.close();
      opts.signal?.removeEventListener('abort', onAbort);
      resolve(outcome);
    };

    es.onmessage = (ev: MessageEvent) => {
      if (!ev.data) return;
      let chunk: SSEChunk;
      try {
        chunk = JSON.parse(ev.data) as SSEChunk;
      } catch {
        return; // skip malformed chunks
      }
      if (chunk.tipo === 'erro') {
        finish({ status: 'erro', mensagem: chunk.mensagem ?? 'Erro na geração' });
        return;
      }
      if (chunk.tipo === 'concluido') {
        finish({ status: 'concluido' });
        return;
      }
      if (chunk.tipo === 'progresso') {
        opts.onProgress?.(chunk);
      }
    };

    es.onerror = () => {
      finish({ status: 'interrompido' });
    };

    if (opts.signal) {
      if (opts.signal.aborted) finish({ status: 'cancelado' });
      else opts.signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export function gerarPersonas(payload: GeradorPayload, opts: SSEOptions): AsyncGenerator<SSEChunk> {
  return streamSSE(`${BASE}/personas/gerar`, payload, opts);
}

export function confirmarPreview(opts: SSEOptions): AsyncGenerator<SSEChunk> {
  return streamSSE(`${BASE}/personas/confirmar-preview`, {}, opts);
}

export function gerarAtributosSSE(payload: AtributosPayload, opts: SSEOptions): AsyncGenerator<SSEChunk> {
  return streamSSE(`${BASE}/personas/gerar-atributos`, payload, opts);
}
