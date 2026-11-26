import { ApiError } from "@/lib/api";

const API_BASE = (import.meta as any).env?.VITE_API_URL ?? "http://localhost:3000";

/**
 * Eventos do endpoint SSE `POST /personas/entrevistas/{id}/sintetizar`
 * (backend: services/entrevista.py:sintetizar_entrevista_stream). `progress` por
 * bloco/pergunta; `done` carrega as sínteses geradas; `error` é o terminal de falha.
 */
export type SintetizarEvent =
  | {
      type: "progress";
      step: "bloco" | "pergunta";
      bloco?: string;
      pergunta?: string;
      current: number;
      total: number;
      pct: number;
    }
  | {
      type: "done";
      sinteses: Record<string, string>;
      sinteses_perguntas: { bloco: string; pergunta: string; sintese: string }[];
    }
  | { type: "error"; detail: string };

export interface SintetizarOpts {
  token: string | null;
  signal?: AbortSignal;
}

/**
 * Dispara a síntese da entrevista (POST sem corpo) e consome a resposta SSE,
 * emitindo cada evento. O parser linha-a-linha espelha `entrevistas-v2-sse.ts`.
 * HTTP não-ok (ex.: 404) é propagado como `ApiError`.
 */
export async function* sintetizarEntrevista(
  entrevistaId: string,
  opts: SintetizarOpts,
): AsyncGenerator<SintetizarEvent> {
  const headers: Record<string, string> = {};
  if (opts.token) {
    headers["Authorization"] = `Bearer ${opts.token}`;
  }

  const res = await fetch(`${API_BASE}/personas/entrevistas/${entrevistaId}/sintetizar`, {
    method: "POST",
    headers,
    signal: opts.signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(res.status, text || `sintetizar falhou: ${res.status}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Response body is not readable");

  const decoder = new TextDecoder();
  let buffer = "";

  const parse = (raw: string): SintetizarEvent | null => {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("data:")) return null;
    const jsonStr = trimmed.slice(5).trim();
    if (!jsonStr) return null;
    try {
      return JSON.parse(jsonStr) as SintetizarEvent;
    } catch {
      return null;
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const ev = parse(line);
        if (ev) yield ev;
      }
    }

    const ev = parse(buffer);
    if (ev) yield ev;
  } finally {
    reader.releaseLock();
  }
}
