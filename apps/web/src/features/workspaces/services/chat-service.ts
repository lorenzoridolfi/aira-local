// src/features/workspaces/services/chat-service.ts
//
// Chat service que conecta ao backend NestJS (port 3000).
// Usa SSE streaming para respostas em tempo real.
// Fallback para Ollama local se o backend estiver indisponível.

import type { Message, SourceUsed, OllamaConfig } from "../types";
import { DEFAULT_OLLAMA_CONFIG } from "../types";
import { API_BASE } from "@/lib/env";
import { generateId } from "@/lib/id";

const CONFIG_KEY = "aira_ollama_config";

/** Resultado do streaming — contém a mensagem final do assistant e metadata. */
interface StreamResult {
  userMessage: Message;
  sourcesUsed: SourceUsed[];
}

/**
 * Union frouxa dos payloads dos três eventos SSE do backend: `meta` traz
 * `user`/`sources_used`, `chunk` traz `text` e `done` traz a Message completa.
 */
interface SseEventData extends Partial<Message> {
  user?: Message;
  sources_used?: SourceUsed[];
  text?: string;
}

/** Corpo de erro do backend; string vazia se ilegível. */
function readBodyText(res: Response): Promise<string> {
  return res.text().catch(() => "");
}

/** Lê os campos `event:`/`data:` de um frame SSE (bloco separado por \n\n). */
function parseSseFrame(frame: string): { event: string; data: string } {
  let event = "";
  let data = "";
  for (const line of frame.split("\n")) {
    event = fieldValue(line, "event: ") ?? event;
    data = fieldValue(line, "data: ") ?? data;
  }
  return { event, data };
}

/** Valor de um campo SSE, ou null se a linha não for daquele campo. */
function fieldValue(line: string, prefix: string): string | null {
  return line.startsWith(prefix) ? line.slice(prefix.length) : null;
}

const FLINT_SYSTEM = `Você é a Flint, uma assistente de inteligência estratégica especializada em análise de personas e pesquisa de mercado.
Responda sempre em Português do Brasil. Seja concisa, precisa e estratégica.
Use o contexto dos artefatos quando disponível. Se não souber algo com certeza, diga claramente.
Nunca invente dados ou fontes.`;

/** Monta o prompt do Ollama: system + instruções + contexto + 20 últimas msgs. */
function buildOllamaPrompt(
  messages: Message[],
  artifactContext: string,
  instructions?: string
): string {
  let systemPrompt = FLINT_SYSTEM;
  if (instructions) {
    systemPrompt += `\n\n## Instruções personalizadas:\n${instructions}`;
  }
  if (artifactContext) {
    systemPrompt += `\n\n## Contexto dos artefatos:\n${artifactContext}`;
  }

  const history = messages
    .slice(-20)
    .map((m) => `${m.role === "user" ? "Usuário" : "Flint"}: ${m.content}`)
    .join("\n");

  return `${systemPrompt}\n\n${history}\nFlint:`;
}

/** Traduz o erro HTTP do Ollama: modelo ausente tem instrução própria. */
function ollamaError(status: number, errText: string, model: string): Error {
  if (errText.includes("model") && errText.includes("not found")) {
    return new Error(
      `Modelo "${model}" não encontrado. Execute: ollama pull ${model}`
    );
  }
  return new Error(
    `Erro ao conectar com Ollama (${status}). Verifique se está rodando: ollama serve`
  );
}

/** Uma linha NDJSON do Ollama: emite o texto quando houver `response`. */
function emitOllamaLine(line: string, onChunk: (chunk: string) => void): void {
  try {
    const json = JSON.parse(line);
    if (json.response) {
      onChunk(json.response);
    }
  } catch {
    // skip malformed lines
  }
}

export const chatService = {
  // ─── Config (mantido para backward compat com ConfigTab) ───

  getConfig: (): OllamaConfig => {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      if (!raw) return { ...DEFAULT_OLLAMA_CONFIG };
      return { ...DEFAULT_OLLAMA_CONFIG, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_OLLAMA_CONFIG };
    }
  },

  saveConfig: (config: Partial<OllamaConfig>): void => {
    const current = chatService.getConfig();
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ ...current, ...config }));
  },

  // ─── Chat history (from backend) ───
  //
  // Propaga erros para o caller decidir (hook use-chat exibe toast e
  // mantem messages=[]). Evita "somem os erros de rede" sem UI aware.

  getChatHistory: async (
    workspaceId: string,
    conversationId: string
  ): Promise<Message[]> => {
    const res = await fetch(
      `${API_BASE}/workspaces/${workspaceId}/messages?conversation_id=${conversationId}`,
      { headers: { "Content-Type": "application/json" } }
    );
    if (!res.ok) {
      const text = await readBodyText(res);
      throw new Error(`Backend ${res.status}: ${text || res.statusText}`);
    }
    return res.json();
  },

  // ─── Send message via backend SSE streaming ───

  sendMessage: async (
    workspaceId: string,
    conversationId: string,
    content: string,
    onChunk: (chunk: string) => void,
    onMeta?: (meta: StreamResult) => void,
    signal?: AbortSignal
  ): Promise<Message | null> => {
    const res = await fetch(
      `${API_BASE}/workspaces/${workspaceId}/messages/stream`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conversationId, content }),
        signal,
      }
    );

    if (!res.ok) {
      const errText = await readBodyText(res);
      throw new Error(
        `Backend error (${res.status}): ${errText || res.statusText}`
      );
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error("Stream não disponível");

    const decoder = new TextDecoder();
    // Box mutável: o handler roda dentro de um callback e precisa escrever aqui.
    const state: { assistant: Message | null } = { assistant: null };

    /** Despacha um evento já desserializado. Ordem: meta → chunk → done. */
    const emit = (event: string, parsed: SseEventData): void => {
      if (event === "meta") {
        onMeta?.({
          userMessage: parsed.user,
          sourcesUsed: parsed.sources_used,
        });
        return;
      }
      if (event === "chunk") {
        onChunk(parsed.text);
        return;
      }
      if (event === "done") {
        state.assistant = parsed as Message;
      }
    };

    /** Frame sem event/data ou com JSON inválido é ignorado, como no original. */
    const handleFrame = (frame: string): void => {
      const { event, data } = parseSseFrame(frame);
      if (!event || !data) return;
      try {
        emit(event, JSON.parse(data));
      } catch {
        // skip malformed JSON
      }
    };

    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Parse SSE events from buffer
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";
      frames.forEach(handleFrame);
    }

    return state.assistant;
  },

  // ─── Ollama fallback (quando backend indisponível) ───

  sendMessageOllama: async (
    messages: Message[],
    artifactContext: string,
    onChunk: (chunk: string) => void,
    signal?: AbortSignal,
    workspaceInstructions?: string
  ): Promise<void> => {
    const config = chatService.getConfig();

    const prompt = buildOllamaPrompt(
      messages,
      artifactContext,
      workspaceInstructions || config.customInstructions
    );

    const res = await fetch(`${config.url}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        prompt,
        stream: true,
        options: { temperature: 0.5 },
      }),
      signal,
    });

    if (!res.ok) {
      const errText = await readBodyText(res);
      throw ollamaError(res.status, errText, config.model);
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error("Stream não disponível");

    const dec = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const text = dec.decode(value, { stream: true });
      text
        .split("\n")
        .filter(Boolean)
        .forEach((line) => emitOllamaLine(line, onChunk));
    }
  },

  clearHistory: (_workspaceId: string): void => {
    // Backend persists history — clearing is a no-op for now.
    // Could call DELETE endpoint in the future.
  },
};
