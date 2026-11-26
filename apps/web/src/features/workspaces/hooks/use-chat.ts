// src/features/workspaces/hooks/use-chat.ts
//
// Hook de chat que delega RAG + LLM ao backend (FastAPI, port 5802).
// O backend faz retrieval, ranking e geração — o frontend só gerencia
// streaming e estado de UI.

import { useState, useCallback, useRef, useEffect } from "react";
import type { Message } from "../types";
import { chatService } from "../services/chat-service";
import {
  WORKSPACE_MOCK_CHAT,
  streamMockResponse,
  workspaceHasMockChat,
} from "../mock-chat-responses";
import { generateId } from "@/lib/id";

const CONVERSATION_KEY = (wsId: string) => `aira_conv_${wsId}`;

function getOrCreateConversationId(workspaceId: string): string {
  try {
    const existing = localStorage.getItem(CONVERSATION_KEY(workspaceId));
    if (existing) return existing;
  } catch {
    // ignore
  }
  const id = generateId();
  try {
    localStorage.setItem(CONVERSATION_KEY(workspaceId), id);
  } catch {
    // ignore
  }
  return id;
}

/**
 * Aplica um patch parcial à mensagem `id`, preservando as demais.
 * Vive no escopo do módulo (não captura estado nem props) para que os
 * updaters de `setMessages` não precisem aninhar mais um callback.
 */
function patchMessage(
  messages: Message[],
  id: string,
  patch: Partial<Message>
): Message[] {
  return messages.map((m) => (m.id === id ? { ...m, ...patch } : m));
}

/**
 * Troca a mensagem `id` pela versão `next` vinda do backend, mantendo o id
 * local (a UI referencia a bolha por ele).
 */
function replaceMessageKeepingId(
  messages: Message[],
  id: string,
  next: Message
): Message[] {
  return messages.map((m) => (m.id === id ? { ...next, id } : m));
}

export function useChat(workspaceId: string | undefined) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastFailedPromptRef = useRef<string | null>(null);
  const workspaceIdRef = useRef(workspaceId);
  workspaceIdRef.current = workspaceId;

  const conversationId = workspaceId
    ? getOrCreateConversationId(workspaceId)
    : "";

  // Load chat history from backend on mount / workspace change
  useEffect(() => {
    if (!workspaceId) {
      setMessages([]);
      return;
    }
    setError(null);
    chatService
      .getChatHistory(workspaceId, getOrCreateConversationId(workspaceId))
      .then(setMessages)
      .catch(() => {
        setMessages([]);
      });
  }, [workspaceId]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const sendMessage = useCallback(
    async (content: string) => {
      if (!workspaceId || !content.trim() || streaming) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setError(null);

      const trimmed = content.trim();

      // Optimistic user message (will be replaced by backend's version via meta event)
      const tempUserId = generateId();
      const tempUserMsg: Message = {
        id: tempUserId,
        role: "user",
        content: trimmed,
        sources_used: [],
        created_at: new Date().toISOString(),
      };

      const assistantId = generateId();
      const assistantMsg: Message = {
        id: assistantId,
        role: "assistant",
        content: "",
        sources_used: [],
        created_at: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, tempUserMsg, assistantMsg]);
      setStreaming(true);

      // ── Mock response path (demo spaces) ───────────────────────────────
      if (workspaceHasMockChat(workspaceId)) {
        try {
          let full = "";
          await streamMockResponse(
            workspaceId,
            (chunk) => {
              full += chunk;
              setMessages((prev) =>
                patchMessage(prev, assistantId, { content: full })
              );
            },
            controller.signal
          );
          if (!controller.signal.aborted) {
            const mock = WORKSPACE_MOCK_CHAT[workspaceId];
            setMessages((prev) =>
              patchMessage(prev, assistantId, {
                content: mock?.text ?? full,
                sources_used: mock?.sources ?? [],
                resolved_mode: "sources",
              })
            );
          }
        } finally {
          if (!controller.signal.aborted) setStreaming(false);
        }
        return;
      }

      try {
        let fullResponse = "";

        const result = await chatService.sendMessage(
          workspaceId,
          conversationId,
          trimmed,
          (chunk) => {
            fullResponse += chunk;
            setMessages((prev) =>
              patchMessage(prev, assistantId, { content: fullResponse })
            );
          },
          (meta) => {
            // Replace optimistic user msg with backend's persisted version
            setMessages((prev) =>
              replaceMessageKeepingId(prev, tempUserId, meta.userMessage)
            );
          },
          controller.signal
        );

        if (!controller.signal.aborted && result) {
          // Replace placeholder assistant msg with final backend version
          setMessages((prev) =>
            replaceMessageKeepingId(prev, assistantId, result)
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Erro desconhecido");
        // Marca a bolha do assistente como falha em vez de removê-la —
        // o retryLastMessage troca por uma nova ao reenviar.
        setMessages((prev) =>
          patchMessage(prev, assistantId, { content: "", status: "error" })
        );
        lastFailedPromptRef.current = trimmed;
      } finally {
        if (!controller.signal.aborted) {
          setStreaming(false);
        }
      }
    },
    [workspaceId, conversationId, streaming]
  );

  const clearChat = useCallback(() => {
    if (!workspaceId) return;
    setMessages([]);
    setError(null);
    lastFailedPromptRef.current = null;
    chatService.clearHistory(workspaceId);
    // Start a new conversation
    const newConvId = generateId();
    try {
      localStorage.setItem(CONVERSATION_KEY(workspaceId), newConvId);
    } catch {
      // ignore
    }
  }, [workspaceId]);

  const retryLastMessage = useCallback(() => {
    const prompt = lastFailedPromptRef.current;
    if (!prompt) return;
    lastFailedPromptRef.current = null;
    setError(null);
    // Remove a bolha marcada como erro antes de reenviar — sendMessage cria uma nova.
    setMessages((prev) => prev.filter((m) => m.status !== "error"));
    return sendMessage(prompt);
  }, [sendMessage]);

  const dismissError = useCallback(() => {
    setError(null);
    lastFailedPromptRef.current = null;
    setMessages((prev) => prev.filter((m) => m.status !== "error"));
  }, []);

  return {
    messages,
    streaming,
    error,
    sendMessage,
    clearChat,
    retryLastMessage,
    dismissError,
  };
}
