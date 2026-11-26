/**
 * ChatView — Página /chat.
 *
 * Área leve de interação com o chat: SEM elementos de Space (sem header de
 * workspace, sem knowledge panel, sem artifacts, sem pesquisa focada).
 * Usada quando o usuário envia um prompt direto pela Home sem querer abrir
 * um Espaço completo.
 *
 * Persistência: mensagens salvas em localStorage sob `aira_chat_messages`,
 * de modo que a conversa sobreviva entre navegações e reloads.
 *
 * Resposta do assistente: mock local (HOME_MOCK_CHAT) com streaming simulado
 * (~1.6s). Qualquer pergunta cai na resposta canned de oportunidades na
 * jornada de manutenção de veículos. Substituir por chamada real quando
 * disponível.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { ChatMessage } from "@/features/workspaces/components/ChatMessage";
import { PromptBar } from "@/features/workspaces/components/PromptBar";
import type { Message } from "@/features/workspaces/types";
import {
  HOME_MOCK_CHAT,
  streamMockText,
} from "@/features/workspaces/mock-chat-responses";
import { generateId } from "@/lib/id";

const STORAGE_KEY = "aira_chat_messages";

function loadMessages(): Message[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Message[]) : [];
  } catch {
    return [];
  }
}

/**
 * Retorna a lista com a mensagem `id` atualizada pelo `patch` (as demais
 * intactas). Vive no escopo do módulo — e recebe `id`/`patch` por parâmetro —
 * para não aninhar mais um nível de função dentro dos updaters de `setMessages`
 * (typescript:S2004).
 */
function patchMessage(
  messages: Message[],
  id: string,
  patch: Partial<Message>
): Message[] {
  return messages.map((m) => (m.id === id ? { ...m, ...patch } : m));
}

function saveMessages(messages: Message[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
  } catch {
    // ignore quota / private mode
  }
}

export function ChatView() {
  const location = useLocation();
  const [messages, setMessages] = useState<Message[]>(() => loadMessages());
  const [streaming, setStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialPromptSent = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  // Persist on every change
  useEffect(() => {
    saveMessages(messages);
  }, [messages]);

  // Auto-scroll on new content
  useEffect(() => {
    if (!scrollRef.current) return;
    const viewport = scrollRef.current.querySelector(
      "[data-radix-scroll-area-viewport]"
    );
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [messages, messages[messages.length - 1]?.content]);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || streaming) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const userMsg: Message = {
        id: generateId(),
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

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setStreaming(true);

      try {
        let full = "";
        await streamMockText(
          HOME_MOCK_CHAT.text,
          (chunk) => {
            full += chunk;
            setMessages((prev) =>
              patchMessage(prev, assistantId, { content: full })
            );
          },
          controller.signal
        );
        if (!controller.signal.aborted) {
          setMessages((prev) =>
            patchMessage(prev, assistantId, {
              content: HOME_MOCK_CHAT.text,
              sources_used: HOME_MOCK_CHAT.sources ?? [],
              resolved_mode: "sources",
            })
          );
        }
      } finally {
        if (!controller.signal.aborted) setStreaming(false);
      }
    },
    [streaming]
  );

  // Cleanup in-flight stream on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Auto-enviar prompt inicial vindo da Home (navigate(..., { state: { initialPrompt } }))
  useEffect(() => {
    const prompt = (location.state as { initialPrompt?: string } | null)?.initialPrompt;
    if (prompt && !initialPromptSent.current) {
      initialPromptSent.current = true;
      window.history.replaceState({}, "");
      sendMessage(prompt);
    }
  }, [location.state, sendMessage]);

  return (
    <div className="h-full bg-background flex flex-col font-sans overflow-hidden">
      <div className="flex flex-1 overflow-hidden">
        <div className="flex flex-col h-full flex-1 min-w-0 relative bg-background">
          <ScrollArea ref={scrollRef} className="h-full w-full">
            <div className="flex flex-col pb-40">
              <div className="w-full max-w-[780px] mx-auto flex flex-col gap-8 pb-32 pt-0 px-4">
                {messages.length > 0 ? (
                  <div className="flex flex-col gap-4 mt-8">
                    {messages.map((message, idx) => (
                      <ChatMessage
                        key={message.id}
                        message={message}
                        isStreaming={
                          streaming &&
                          idx === messages.length - 1 &&
                          message.role === "assistant"
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center pt-32 text-center">
                    <p className="font-dm-sans font-semibold text-lg text-foreground mb-2">
                      Olá! Como posso ajudar?
                    </p>
                    <p className="text-sm text-muted-foreground max-w-md">
                      Converse livremente. Para respostas apoiadas em materiais,
                      abra um Espaço.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </ScrollArea>

          {/* Floating PromptBar */}
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-background via-background/95 to-transparent pt-10 pb-6 px-4 z-10">
            <div className="max-w-3xl mx-auto flex flex-col gap-4">
              <PromptBar
                onSubmit={sendMessage}
                disabled={streaming}
                placeholder={streaming ? "Flint está respondendo..." : undefined}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
