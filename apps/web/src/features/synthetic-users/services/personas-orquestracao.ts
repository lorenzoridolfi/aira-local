import { apiFetch } from '@/lib/api';
import { API_BASE } from '@/lib/env';

import type { GeradorPayload } from './personas-api';
import type { GerarDiretoOutcome, SSEChunk } from './personas-sse';

export interface OrquestracaoTicket {
  job_id: string;
  ticket: string;
  expires_in: number;
}

/**
 * Dispara o job. 503 (fila não configurada) e 502 (falha ao publicar) chegam aqui
 * como erro do apiFetch — o backend NÃO devolve job_id nesses casos, então não há
 * job órfão para acompanhar.
 *
 * `headers` carrega o escopo de cliente (`x-customer-id`), pelo mesmo motivo do
 * `fetchGerarDiretoTicket`: o tenant efetivo resolvido no POST é o que o job
 * carrega até as personas gravadas.
 */
export function solicitarOrquestracao(
  payload: GeradorPayload,
  token: string | null,
  headers?: Record<string, string>,
): Promise<OrquestracaoTicket> {
  return apiFetch<OrquestracaoTicket>('/personas/orquestracao', {
    method: 'POST',
    token,
    headers,
    body: JSON.stringify(payload),
  });
}


interface OrquestracaoEventSourceOptions {
  onProgress?: (chunk: SSEChunk) => void;
  signal?: AbortSignal;
  /** Quedas consecutivas toleradas antes de desistir. */
  maxReconexoes?: number;
}

const MAX_RECONEXOES_PADRAO = 5;

/**
 * Consome o SSE do job via EventSource nativo (auth por ticket na query).
 *
 * DIFERENÇA CENTRAL em relação a `gerarDiretoEventSource`: aqui `onerror` NÃO
 * encerra como 'interrompido'. Lá, a geração morria junto com a conexão, então
 * insistir não adiantava. Aqui o job roda nas lambdas e continua vivo do outro
 * lado — reconectar recupera o acompanhamento em vez de perder o trabalho. O
 * ticket é reutilizável exatamente para isso.
 *
 * O limite de reconexões existe porque o EventSource reconecta em loop também
 * quando a causa é permanente (ticket expirado → 401): sem teto, a tela ficaria
 * "gerando" para sempre.
 */
export function orquestracaoEventSource(
  jobId: string,
  ticket: string,
  opts: OrquestracaoEventSourceOptions = {},
): Promise<GerarDiretoOutcome> {
  const maxReconexoes = opts.maxReconexoes ?? MAX_RECONEXOES_PADRAO;

  return new Promise<GerarDiretoOutcome>((resolve) => {
    const url =
      `${API_BASE}/personas/orquestracao/${encodeURIComponent(jobId)}/stream` +
      `?ticket=${encodeURIComponent(ticket)}`;
    const es = new EventSource(url);
    let settled = false;
    let quedas = 0;

    const onAbort = () => finish({ status: 'cancelado' });
    const finish = (outcome: GerarDiretoOutcome) => {
      if (settled) return;
      settled = true;
      es.close();
      opts.signal?.removeEventListener('abort', onAbort);
      resolve(outcome);
    };

    es.onopen = () => {
      quedas = 0; // reconectou: o contador vale por sequência de falhas, não por sessão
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
      quedas += 1;
      if (quedas > maxReconexoes) {
        finish({ status: 'interrompido' });
      }
      // Abaixo do teto: não fecha — o EventSource reconecta sozinho e o job
      // continua rodando nas lambdas enquanto isso.
    };

    if (opts.signal) {
      if (opts.signal.aborted) finish({ status: 'cancelado' });
      else opts.signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}
