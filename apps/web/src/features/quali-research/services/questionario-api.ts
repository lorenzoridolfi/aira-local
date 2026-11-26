import { ApiError } from "@/lib/api";
import { resolveMock } from "@/lib/api-mocks";
import { USE_MOCKS } from "@/lib/env";

const API_BASE = (import.meta as any).env?.VITE_API_URL ?? "http://localhost:3000";

export interface GerarQuestionarioPayload {
  objetivo: string;
  grupo_id?: string;
  grupo_nome?: string;
  contexto?: string[];
  /**
   * Id da pesquisa deste grupo — agrega o custo LLM das regerações do roteiro e,
   * quando a pesquisa nasce, é adotado como `entrevista_id`. É isso que faz o
   * roteiro e a pesquisa caírem num `correlation_id` só.
   */
  pesquisa_id?: string;
  /**
   * Foco escolhido no 1º passo do setup. A chave do card (`FocoPesquisa`) faz o
   * backend seguir o processo do foco (validação adapta um template;
   * exploratório gera perguntas de pesquisa, tópicos e o guia) e ler resumo,
   * tipo, atributos e contexto do grupo pelo `grupo_id`. Outro texto, como o
   * rótulo do card, só orienta o roteiro genérico. Sem ele, sai o genérico.
   */
  foco?: FocoPesquisa | string;
}

export type FocoPesquisa =
  | "percepcao_marca"
  | "proposta_valor"
  | "comportamento_consumo"
  | "exploracao_livre";

export interface RoteiroBloco {
  titulo_bloco: string;
  perguntas: string[];
}

export interface RoteiroEstruturado {
  blocos: RoteiroBloco[];
  /** O foco que gerou o roteiro; ausente no roteiro genérico. */
  foco?: FocoPesquisa | null;
  /** Texto que apresenta marca ou conceito ao entrevistado (só na validação). */
  introducao?: string | null;
  /** Saída completa do processo: follow-ups, perguntas de pesquisa e tópicos. */
  guia?: Record<string, unknown> | null;
}

type EventoRoteiro =
  | { tipo: "concluido"; roteiro: RoteiroEstruturado }
  | { tipo: "erro"; mensagem?: string };

function parseEvento(linha: string): EventoRoteiro | null {
  const trimmed = linha.trim();
  if (!trimmed.startsWith("data:")) return null; // inclui o `: ping`
  try {
    return JSON.parse(trimmed.slice(5).trim()) as EventoRoteiro;
  } catch {
    return null;
  }
}

/**
 * Consome o SSE de `/questionarios/gerar/stream` até o evento terminal.
 *
 * Fim de stream sem `concluido` é falha, não sucesso: um corte do ALB ou da
 * rede fecha o body sem evento nenhum.
 */
async function lerRoteiro(res: Response): Promise<RoteiroEstruturado> {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Response body is not readable");

  const decoder = new TextDecoder();
  let buffer = "";
  const terminal = (linhas: string[]): RoteiroEstruturado | null => {
    for (const linha of linhas) {
      const ev = parseEvento(linha);
      if (ev?.tipo === "concluido") return ev.roteiro;
      if (ev?.tipo === "erro") throw new ApiError(502, ev.mensagem ?? "Falha ao gerar questionário.");
    }
    return null;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const linhas = buffer.split("\n");
      buffer = linhas.pop() ?? "";
      const roteiro = terminal(linhas);
      if (roteiro) return roteiro;
    }
    const roteiro = terminal([buffer]);
    if (roteiro) return roteiro;
  } finally {
    reader.releaseLock();
  }
  throw new Error("A geração do questionário foi interrompida antes de terminar.");
}

export const questionarioApi = {
  /**
   * Gera o roteiro pela rota SSE. A rota JSON (`/questionarios/gerar`) ficava
   * muda durante as três chamadas LLM do foco exploratório e passava do idle
   * timeout de 60s do ALB — 504. No stream o backend manda `: ping` a cada 20s.
   */
  gerar: async (
    token: string | null,
    payload: GerarQuestionarioPayload,
    customerHeaders?: Record<string, string>,
  ): Promise<RoteiroEstruturado> => {
    // O stream não passa pelo apiFetch, então consulta o mock à mão: no modo
    // mock o roteiro sai do `/questionarios/gerar` de `lib/api-mocks.ts`.
    if (USE_MOCKS) {
      const mock = resolveMock("/personas/questionarios/gerar", "POST", { ...payload });
      if (mock) return (await mock.data) as RoteiroEstruturado;
    }
    const res = await fetch(`${API_BASE}/personas/questionarios/gerar/stream`, {
      method: "POST",
      headers: {
        ...customerHeaders,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new ApiError(res.status, text || `gerar questionário falhou: ${res.status}`);
    }
    return lerRoteiro(res);
  },
};
