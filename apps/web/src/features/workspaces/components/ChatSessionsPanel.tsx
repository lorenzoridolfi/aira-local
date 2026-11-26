import { motion } from "motion/react";
import { X, Plus, MessageSquare, Pencil, Trash2 } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Heading } from "@aira/ui/components/heading";
import type { ChatSession } from "../hooks/use-chat-sessions";

function formatSessionName(name: string, createdAt: string): string {
  if (name && name !== "Nova conversa") return name;
  const d = new Date(createdAt);
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return `Sessão ${day}/${month}/${year} - ${hours}:${minutes}`;
}

function formatLastActivity(updatedAt: string): string {
  const d = new Date(updatedAt);
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  return `Última atividade: ${day}/${month} ${hours}:${minutes}`;
}

interface ChatSessionsPanelProps {
  sessions: ChatSession[];
  selectedSessionId: string | null;
  onSelectSession: (id: string) => void;
  onCreateSession: () => void;
  onRenameSession: (id: string, currentName: string) => void;
  onDeleteSession: (id: string) => void;
  onClose: () => void;
}

export function ChatSessionsPanel({
  sessions,
  selectedSessionId,
  onSelectSession,
  onCreateSession,
  onRenameSession,
  onDeleteSession,
  onClose,
}: ChatSessionsPanelProps) {
  return (
    <motion.aside
      key="chat-sessions-panel"
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: 400, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={{
        type: "spring",
        damping: 28,
        stiffness: 220,
        mass: 0.8,
      }}
      className="shrink-0 bg-card border border-border rounded-2xl overflow-hidden mr-4 mb-6"
      style={{ height: "calc(100% - 24px)" }}
    >
      <div className="h-full w-[400px] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-4 pb-3 border-b border-border shrink-0">
          <div className="flex items-center justify-between">
            <Heading variant="h6" as="h4">Conversas</Heading>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* New conversation button */}
        <div className="px-6 py-3 border-b border-border shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-center gap-2"
            onClick={onCreateSession}
          >
            <Plus className="w-4 h-4" />
            Nova conversa
          </Button>
        </div>

        {/* Session list */}
        {sessions.length > 0 ? (
          <ScrollArea className="flex-1 w-full">
            <div className="py-2">
              {sessions.map((session) => (
                <div // NOSONAR
                  // A linha aninha botões de ação (renomear/excluir) com
                  // `e.stopPropagation()` próprios; virar <button> nativo
                  // geraria botão-dentro-de-botão (HTML inválido) e quebraria
                  // esse isolamento de clique.
                  key={session.id}
                  role="button"
                  tabIndex={0}
                  className={`group flex items-center gap-3 px-6 py-3 cursor-pointer transition-colors ${
                    selectedSessionId === session.id
                      ? "bg-accent/10 text-accent-foreground"
                      : "hover:bg-accent/5"
                  }`}
                  onClick={() => onSelectSession(session.id)}
                  onKeyDown={(e) =>
                    (e.key === "Enter" || e.key === " ") &&
                    onSelectSession(session.id)
                  }
                >
                  <MessageSquare className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">
                      {formatSessionName(session.name, session.createdAt)}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {formatLastActivity(session.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center shrink-0 ml-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                      aria-label="Editar conversa"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRenameSession(session.id, session.name);
                      }}
                    >
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                      aria-label="Excluir conversa"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSession(session.id);
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center px-6">
            <MessageSquare className="h-10 w-10 text-muted-foreground/40 mb-4" />
            <p className="text-sm text-foreground text-center mb-1">
              Nenhuma conversa ainda
            </p>
            <p className="text-xs text-muted-foreground text-center mb-4">
              Inicie uma conversa usando o campo abaixo
            </p>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={onCreateSession}
            >
              <Plus className="w-4 h-4" />
              Nova conversa
            </Button>
          </div>
        )}
      </div>
    </motion.aside>
  );
}
