import { ApiError } from "@/lib/api";
import type { RoteiroEstruturado } from "@/features/quali-research/services/questionario-api";

const API_BASE = (import.meta as any).env?.VITE_API_URL ?? "http://localhost:3000";

/** Corpo JSON do endpoint v2: nome, questionário estruturado e ids de personas. */
export interface IniciarEntrevistaV2Request {
  nome: string;
  /** Roteiro em blocos; cada bloco tem titulo_bloco e a lista de perguntas. */
  questionario: RoteiroEstruturado;
  persona_ids: string[];
}

/**
 * Eventos emitidos pelo endpoint SSE `POST /personas/entrevistas/v2/iniciar`
 * (backend: apps/api-personas-sinteticas-quali/services/entrevista.py).
 * Cada evento carrega `type`. `iniciada` é o primeiro; `progress` por persona
 * processada; `done` é o terminal de sucesso; `error` é o terminal de falha.
 */
export type EntrevistaV2Event =
  | {
      type: "iniciada";
      entrevista_id: string;
      perguntas_encontradas: number;
      blocos: string[];
      total_personas: number;
    }
  | {
      type: "progress";
      persona_id?: string;
      persona_nome?: string | null;
      ok?: boolean;
      current: number;
      total: number;
      pct: number;
    }
  | { type: "done"; total: number; processadas: number }
  | { type: "error"; detail: string };

export interface IniciarEntrevistaV2Opts {
  token: string | null;
  signal?: AbortSignal;
}

/**
 * Dispara `POST /personas/entrevistas/v2/iniciar` com corpo JSON
 * `{ nome, questionario, persona_ids }` e consome a resposta SSE, emitindo cada
 * evento como item de um async generator.
 *
 * O parser linha-a-linha (`data:`) espelha `synthetic-users/services/personas-sse.ts`.
 * Um HTTP não-ok (ex.: 422 de validação antes do stream) é propagado como `ApiError`.
 */
export async function* iniciarEntrevistaV2(
  body: IniciarEntrevistaV2Request,
  opts: IniciarEntrevistaV2Opts,
): AsyncGenerator<EntrevistaV2Event> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) {
    headers["Authorization"] = `Bearer ${opts.token}`;
  }

  const res = await fetch(`${API_BASE}/personas/entrevistas/v2/iniciar`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(res.status, text || `iniciar v2 falhou: ${res.status}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Response body is not readable");

  const decoder = new TextDecoder();
  let buffer = "";

  const parse = (raw: string): EntrevistaV2Event | null => {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("data:")) return null;
    const jsonStr = trimmed.slice(5).trim();
    if (!jsonStr) return null;
    try {
      return JSON.parse(jsonStr) as EntrevistaV2Event;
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
