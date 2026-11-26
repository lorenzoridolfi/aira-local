import { ApiError } from "@/lib/api";
import type { Amostra } from "@/features/users/types";

const API_BASE = (import.meta as any).env?.VITE_API_URL ?? "http://localhost:3000";

export interface GerarPesquisaArgs {
  nome: string;
  objetivo?: string;
  questionario: { blocos: Array<{ titulo_bloco: string; perguntas: string[] }> };
  personaIds: string[];
  /**
   * Id da pesquisa deste grupo, cunhado no setup. O backend o adota como
   * `entrevista_id` quando ele passa na validação — é assim que o roteiro e a
   * pesquisa terminam sob um `correlation_id` só.
   */
  pesquisaId?: string;
  /** Chave do foco do setup (a mesma do `GerarQuestionarioPayload.foco`). */
  foco?: string;
  /** Introdução do roteiro gerado — o material apresentado ao entrevistado. */
  introducao?: string;
  /** Guia de condução do roteiro gerado, como o gerador o devolveu. */
  guia?: Record<string, unknown>;
  accessToken: string;
  /**
   * `x-customer-id` do cliente selecionado (`useTenantScope().customerHeaders`).
   * Sem ele, um mjv-* resolve o tenant DEFAULT no backend: as personas do
   * cliente escolhido ficam de fora ("Nenhuma persona encontrada") e o
   * `pesquisa_id` registrado no setup do cliente é rejeitado.
   */
  customerHeaders?: Record<string, string>;
  signal?: AbortSignal;
}

export type GerarPesquisaEvent =
  | {
      type: "iniciada";
      entrevista_id: string;
      perguntas_encontradas: number;
      blocos: string[];
      total_personas: number;
    }
  | {
      type: "progress";
      fase: "geracao" | "sintese" | "sintese_geral";
      persona_id?: string;
      persona_nome?: string;
      ok?: boolean;
      current?: number;
      total?: number;
      pct: number;
      step?: string;
      bloco?: string;
      pergunta?: string;
    }
  | {
      type: "resultado";
      nome: string;
      stats: { personas: number; blocos: number; perguntas: number; respostas: number };
      blocos: string[];
      sintese: Record<string, string>;
      sintese_perguntas: Array<{ bloco: string; pergunta: string; sintese: string }>;
      personas: Array<{
        persona_id: string;
        nome: string;
        info: {
          genero: string | null;
          idade: number | null;
          ocupacao: string | null;
          cidade: string | null;
          escolaridade?: string | null;
          bairro?: string | null;
          classe?: string | null;
        };
        respostas: Array<{ bloco: string; pergunta: string; resposta: string }>;
      }>;
      sintese_geral?: {
        resposta_objetivo: string;
        highlights: Array<{ texto: string; bloco_origem?: string }>;
        divergencias?: string[];
        citacao_destaque?: { texto: string; persona_id: string };
        numeros?: Array<{ valor: string; rotulo: string; icone?: string }>;
      };
      amostra?: Amostra;
    }
  | { type: "error"; fase?: string; detail: string };

/**
 * Dispara `POST /personas/entrevistas/v2/gerar` com corpo JSON e consome a resposta
 * SSE, emitindo cada evento como item de um async generator.
 *
 * Espelha o padrão de `iniciarEntrevistaV2` em `entrevistas-v2-sse.ts`.
 */
export async function* gerarPesquisa(args: GerarPesquisaArgs): AsyncGenerator<GerarPesquisaEvent> {
  const { nome, objetivo, questionario, personaIds, pesquisaId, foco, introducao, guia, accessToken, customerHeaders, signal } = args;

  const bodyObj: Record<string, unknown> = {
    nome,
    questionario,
    persona_ids: personaIds,
  };
  if (objetivo !== undefined) {
    bodyObj.objetivo = objetivo;
  }
  if (pesquisaId !== undefined) {
    bodyObj.pesquisa_id = pesquisaId;
  }
  // Opcionais: só vão quando há valor — omitir é o roteiro sem contexto.
  if (foco) bodyObj.foco = foco;
  if (introducao) bodyObj.introducao = introducao;
  if (guia) bodyObj.guia = guia;

  const res = await fetch(`${API_BASE}/personas/entrevistas/v2/gerar`, {
    method: "POST",
    headers: {
      ...customerHeaders,
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(bodyObj),
    signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(res.status, text || `gerar pesquisa falhou: ${res.status}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Response body is not readable");

  const decoder = new TextDecoder();
  let buffer = "";

  const parse = (raw: string): GerarPesquisaEvent | null => {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("data:")) return null;
    const jsonStr = trimmed.slice(5).trim();
    if (!jsonStr) return null;
    try {
      return JSON.parse(jsonStr) as GerarPesquisaEvent;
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
