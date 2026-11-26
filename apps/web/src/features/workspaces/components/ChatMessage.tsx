import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Copy,
  CopyCheck,
  Loader2,
  Ban,
} from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Skeleton } from "@aira/ui/components/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { ChatMarkdown } from "./ChatMarkdown";
import type { Message } from "../types";

// ---------------------------------------------------------------------------
// Thinking State
// ---------------------------------------------------------------------------

const THINKING_MESSAGES = [
  "Analisando contexto...",
  "Consultando fontes...",
  "Cruzando dados...",
  "Gerando resposta...",
];

function ThinkingState() {
  return (
    <div className="flex flex-col gap-4 w-full pl-1 mt-2">
      <div className="flex items-center gap-3">
        <Loader2
          className="size-5 animate-spin text-primary shrink-0"
          aria-label="Processando"
        />
        <AnimatePresence mode="wait">
          <motion.span
            key={THINKING_MESSAGES[0]}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="text-sm font-medium text-muted-foreground"
          >
            {THINKING_MESSAGES[0]}
          </motion.span>
        </AnimatePresence>
      </div>
      <div className="space-y-2 max-w-[90%] pl-8">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-[82%]" />
        <Skeleton className="h-3.5 w-[91%]" />
        <Skeleton className="h-3.5 w-[70%]" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ChatMessage
// ---------------------------------------------------------------------------

interface ChatMessageProps {
  message: Message;
  isStreaming?: boolean;
}

export function ChatMessage({ message, isStreaming }: ChatMessageProps) {
  const isUser = message.role === "user";
  const [isCopied, setIsCopied] = useState(false);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(message.content);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  }, [message.content]);

  // ── User message ──
  if (isUser) {
    return (
      <div className="flex gap-3 w-full justify-end">
        <div className="flex flex-col gap-1 max-w-[80%] items-end">
          <div className="rounded-2xl px-4 py-3 bg-muted border border-transparent text-foreground rounded-tr-sm">
            <p className="text-sm leading-relaxed whitespace-pre-wrap">
              {message.content}
            </p>
          </div>
          <span className="text-[11px] text-muted-foreground px-2">
            {new Date(message.created_at).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
      </div>
    );
  }

  // ── Aviso do sistema ──
  // Não é fala de ninguém: "Sessão interrompida", "Sem conexão com o motor" são o
  // estado da sessão, e por isso uma linha discreta no centro, sem balão, sem o
  // Copiar e sem hora. A fala da Flint é a resposta abaixo; a da pessoa, o balão
  // acima (plano `docs/planning/ai-squads-interacoes-do-chat.md`, §4, 29/10).
  if (message.role === "system") {
    return (
      <div role="status" className="flex w-full justify-center px-2 py-1">
        <p className="text-center text-caption text-muted-foreground">{message.content}</p>
      </div>
    );
  }

  // ── Error bubble (failed stream, kept in the list so user has context) ──
  if (message.status === "error") {
    return (
      <div className="w-full">
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
          <Ban className="size-4 text-destructive shrink-0 mt-0.5" />
          <div className="flex flex-col gap-0.5">
            <p className="text-xs font-medium text-destructive">
              Não foi possível gerar a resposta
            </p>
            <p className="text-[11px] text-muted-foreground">
              Use "Tentar de novo" abaixo para reenviar a última mensagem.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ── Thinking (streaming with no content yet) ──
  if (isStreaming && !message.content) {
    return (
      <div className="w-full">
        <ThinkingState />
      </div>
    );
  }

  // ── Assistant response ──
  return (
    <div className="w-full">
      <div className="flex flex-col gap-2 w-full">
        {/* Content */}
        <div className="px-1">
          <ChatMarkdown content={message.content} />
        </div>

        {/* Footer actions */}
        {!isStreaming && message.content && (
          <div className="flex items-center justify-end w-full mt-3 pt-2 border-t border-border/20">
            <TooltipProvider>
              <div className="flex items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 transition-colors"
                      onClick={handleCopy}
                    >
                      {isCopied ? (
                        <CopyCheck className="size-4 text-success" />
                      ) : (
                        <Copy className="size-4 text-muted-foreground hover:text-foreground" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{isCopied ? "Copiado!" : "Copiar"}</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </TooltipProvider>
          </div>
        )}
      </div>
    </div>
  );
}
