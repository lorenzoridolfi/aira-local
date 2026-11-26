import { useState, useRef, useEffect, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router";
import { AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Button } from "@aira/ui/components/button";
import { useWorkspace } from "../hooks/use-workspace";
import { useChatSessions } from "../hooks/use-chat-sessions";
import {
  useChatWebSocket,
  type ChatMessageEvent,
  type ChatChunkEvent,
  type ChatErrorEvent,
} from "../hooks/use-chat-websocket";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { SelectCustomerState } from "@/components/shared/SelectCustomerState";
import { apiFetch } from "@/lib/api";
import { MessageSquare, Plus } from "lucide-react";
import { ChatMessage } from "./ChatMessage";
import { PromptBar } from "./PromptBar";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { KnowledgePanel } from "./KnowledgePanel";
import { ChatSessionsPanel } from "./ChatSessionsPanel";
import { RenameSessionDialog } from "./RenameSessionDialog";
import { DestructiveConfirmDialog } from "@/components/shared/DestructiveConfirmDialog";
import { CreateWorkspaceModal } from "./CreateWorkspaceModal";
import { artifactService } from "../services/artifact-service";
import { MOCK_RESEARCHES } from "@/mocks"; // @mock
import {
  WORKSPACE_MOCK_SOURCES,
  workspaceHasMockSources,
  getLockedProjectTitle,
} from "../mock-workspace-sources";
import { useCanPublishWorkspace } from "@/providers/app-role";
import type { LockedSource } from "./SourceProjectGroup";
import type { Message } from "../types";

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

/** Pesquisa em foco do espaço — id ausente ou desconhecido vira `null`. */
function findFocusedResearch(focusQualiId: string | null | undefined) {
  if (!focusQualiId) return null;
  return MOCK_RESEARCHES.find((r) => r.id === focusQualiId) ?? null;
}

/**
 * Texto do PromptBar. `undefined` = placeholder padrão do componente, usado
 * quando dá pra digitar livremente.
 */
function promptPlaceholder(streaming: boolean, mustPickSession: boolean): string | undefined {
  if (streaming) return "Flint está respondendo...";
  if (mustPickSession) return "Selecione uma conversa para começar";
  return undefined;
}

function mapBackendMessage(msg: ChatMessageEvent): Message {
  return {
    id: msg.id,
    role: msg.role === "agent" ? "assistant" : "user",
    content: msg.content,
    sources_used: (msg.sourcesUsed as any) ?? [],
    created_at: msg.createdAt,
  };
}

export function WorkspaceView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { accessToken } = useAuth();
  // mjv-admin sem cliente escolhido: nem `useWorkspace` nem `useChatSessions` buscam.
  const { deferred, customerHeaders, scopeKey } = useTenantScope();
  const {
    workspace,
    artifacts,
    documents,
    loading,
    error,
    refreshDocuments,
    update,
    attachArtifact,
    detachArtifact,
    connected,
  } = useWorkspace(id);

  // Publicar / editar nome / grupo do projeto: só mjv-admin (F12/R1).
  // Var mantém o nome `isMJV` para minimizar o diff; semântica em useCanPublishWorkspace.
  const isMJV = useCanPublishWorkspace();
  const [isKnowledgePanelOpen, setIsKnowledgePanelOpen] = useState(() =>
    workspaceHasMockSources(id)
  );
  const [isChatPanelOpen, setIsChatPanelOpen] = useState(false);

  // State editável do grupo do projeto (mjv-admin em spaces MJV/AiraInsight).
  // Re-semeia ao trocar de workspace via key implícita do `id`.
  const [projectGroupItems, setProjectGroupItems] = useState<LockedSource[]>(
    () => (id && isMJV ? WORKSPACE_MOCK_SOURCES[id] ?? [] : [])
  );
  useEffect(() => {
    if (isMJV && id) {
      setProjectGroupItems(WORKSPACE_MOCK_SOURCES[id] ?? []);
    }
  }, [id, isMJV]);

  // Sincroniza com navegação entre spaces: abre automaticamente quando o
  // novo workspace tem fontes predefinidas.
  useEffect(() => {
    if (workspaceHasMockSources(id)) {
      setIsKnowledgePanelOpen(true);
      setIsChatPanelOpen(false);
    }
  }, [id]);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  // Publicação local (mock) — backend hoje não tem campo `published`.
  // Quando o BE expor, trocar por workspace.published + mutação no service.
  const [isPublished, setIsPublished] = useState(false);

  // Reseta estado de publicação ao trocar de workspace.
  useEffect(() => {
    setIsPublished(false);
  }, [id]);

  const handlePublish = () => {
    setIsPublished(true);
    toast.success("Espaço publicado", {
      description: workspace
        ? `${workspace.name} já pode ser acessado pelo cliente. Artefatos ficam bloqueados para edição.`
        : "Cliente já pode acessar com artefatos bloqueados para edição.",
    });
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialPromptSent = useRef(false);

  // ─── Chat: sessões + websocket (substituiu useChat legacy) ────────────
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);

  const {
    sessions,
    selectedSessionId,
    createSession,
    renameSession,
    deleteSession,
    selectSession,
  } = useChatSessions(workspace?.id);

  // Reseta seleção ao trocar de workspace
  useEffect(() => {
    selectSession(null);
  }, [id, selectSession]);

  // Carrega mensagens da sessão selecionada
  useEffect(() => {
    if (!selectedSessionId || !accessToken || !workspace?.id) {
      setMessages([]);
      return;
    }
    apiFetch<{ messages: ChatMessageEvent[]; nextCursor: string | null }>(
      `/app/workspaces/${workspace.id}/chat/sessions/${selectedSessionId}/messages`,
      // Mesmo escopo do POST que criou a sessão (`useChatSessions`): sem o header,
      // o mjv-admin procurava a sessão do cliente no tenant da MJV e levava 404.
      { token: accessToken, headers: customerHeaders },
    )
      .then((data) => {
        setMessages(data.messages.map(mapBackendMessage));
      })
      .catch(() => setMessages([]));
  }, [selectedSessionId, workspace?.id, accessToken, customerHeaders]);

  const handleUserMessage = useCallback((msg: ChatMessageEvent) => {
    setMessages((prev) => [...prev, mapBackendMessage(msg)]);
  }, []);

  const handleTyping = useCallback(() => {
    setStreaming(true);
    setStreamingContent("");
  }, []);

  const handleChunk = useCallback((event: ChatChunkEvent) => {
    setStreamingContent((prev) => prev + event.text);
  }, []);

  const handleDone = useCallback((msg: ChatMessageEvent) => {
    setStreaming(false);
    setStreamingContent("");
    setMessages((prev) => [...prev, mapBackendMessage(msg)]);
  }, []);

  const handleWsError = useCallback((event: ChatErrorEvent) => {
    setStreaming(false);
    setStreamingContent("");
    setChatError(event.message);
  }, []);

  const { sendMessage: wsSendMessage } = useChatWebSocket({
    workspaceId: workspace?.id,
    accessToken,
    customerId: scopeKey || undefined,
    onUserMessage: handleUserMessage,
    onTyping: handleTyping,
    onChunk: handleChunk,
    onDone: handleDone,
    onError: handleWsError,
  });

  const sendMessage = useCallback(
    async (content: string) => {
      if (!content.trim() || !workspace?.id) return;
      setChatError(null);

      let sessionId = selectedSessionId;
      if (!sessionId) {
        const session = await createSession();
        if (!session) return;
        sessionId = session.id;
      }

      wsSendMessage(sessionId, content.trim());
    },
    [workspace?.id, selectedSessionId, createSession, wsSendMessage],
  );

  const navState = location.state as
    | {
        initialPrompt?: string;
        focusQuali?: { id: string; title: string };
        openKnowledgePanel?: boolean;
      }
    | null;

  // Vindo do CreateWorkspaceModal: o painel de KB substitui o antigo step 2
  // do modal — abre logo no mount pra usuário adicionar fontes.
  const openKbAppliedRef = useRef(false);
  useEffect(() => {
    if (navState?.openKnowledgePanel && !openKbAppliedRef.current) {
      openKbAppliedRef.current = true;
      setIsKnowledgePanelOpen(true);
      setIsChatPanelOpen(false);
      window.history.replaceState({}, "");
    }
  }, [navState]);

  // Auto-send initial prompt from home page navigation
  useEffect(() => {
    const prompt = navState?.initialPrompt;
    if (prompt && workspace && !initialPromptSent.current && !loading) {
      initialPromptSent.current = true;
      window.history.replaceState({}, "");
      sendMessage(prompt);
    }
  }, [workspace, loading, navState, sendMessage]);

  // Auto-attach research artifacts when arriving from ResearchView
  const focusQualiApplied = useRef(false);
  useEffect(() => {
    const focusQuali = navState?.focusQuali;
    if (focusQuali && workspace && !focusQualiApplied.current && !loading) {
      focusQualiApplied.current = true;
      window.history.replaceState({}, "");
      // Set focus and auto-attach all artifacts from this research
      const allArtifacts = artifactService.getAvailableArtifacts();
      const artifactIds = allArtifacts.map((a) => a.id);
      update({
        focus_quali_id: focusQuali.id,
        artifact_ids: [...new Set([...workspace.artifact_ids, ...artifactIds])],
      });
      setIsKnowledgePanelOpen(true);
      setIsChatPanelOpen(false);
    }
  }, [workspace, loading, navState, update]);

  // Auto-scroll on new messages
  useEffect(() => {
    if ((messages.length > 0 || streamingContent) && scrollRef.current) {
      const scrollContainer = scrollRef.current.querySelector(
        "[data-radix-scroll-area-viewport]"
      );
      if (scrollContainer) {
        scrollContainer.scrollTop = scrollContainer.scrollHeight;
      }
    }
  }, [messages, streamingContent]);

  /* Cliente pendente (MTFG-08) — precede carregando e erro.
   *
   * Decisão: a tela de detalhe TAMBÉM ganha o estado vazio, ainda que só se
   * chegue aqui pela lista (que, sem cliente, não oferece card nenhum). A rota
   * é alcançável sem passar pela lista — link direto, favorito, recarga de
   * página, ou o cliente sendo desmarcado com o espaço já aberto — e nesses
   * casos o hook devolve `workspace: null` sem erro, caindo em "Workspace não
   * encontrado": uma afirmação falsa (o espaço existe; falta o cliente para
   * lê-lo). O botão Voltar continua ali porque a lista é o caminho de saída
   * depois de escolher o cliente. */
  if (deferred) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 gap-3">
        <SelectCustomerState areaName="espaços" />
        <Button variant="outline" size="sm" onClick={() => navigate("/workspaces")}>
          Voltar
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center flex-1">
        <p className="text-sm text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 gap-3">
        <p className="text-sm text-muted-foreground">
          {error ?? "Workspace não encontrado"}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate("/workspaces")}
        >
          Voltar
        </Button>
      </div>
    );
  }

  const handleSendMessage = (text: string) => {
    sendMessage(text);
  };

  const handleConfirmDeleteSession = async () => {
    if (!deleteTargetId) return;
    await deleteSession(deleteTargetId);
    toast.success("Conversa excluída");
    setIsChatPanelOpen(false);
    selectSession(null);
  };

  const handleConfirmRename = async (newName: string) => {
    if (!renameTarget) return;
    await renameSession(renameTarget.id, newName);
    toast.success("Conversa renomeada");
  };

  const toggleKnowledgePanel = () => {
    setIsKnowledgePanelOpen((prev) => {
      if (!prev) setIsChatPanelOpen(false);
      return !prev;
    });
  };

  const toggleChatPanel = () => {
    setIsChatPanelOpen((prev) => {
      if (!prev) setIsKnowledgePanelOpen(false);
      return !prev;
    });
  };

  const addProjectGroupItem = (source: LockedSource) => {
    setProjectGroupItems((prev) => [...prev, source]);
  };

  const removeProjectGroupItem = (sourceId: string) => {
    setProjectGroupItems((prev) => prev.filter((s) => s.id !== sourceId));
  };

  // Focused research helpers
  const focusedResearch = findFocusedResearch(workspace.focus_quali_id);

  const handleSwitchResearch = async (researchId: string) => {
    const allArtifacts = artifactService.getAvailableArtifacts();
    const artifactIds = allArtifacts.map((a) => a.id);
    await update({
      focus_quali_id: researchId,
      artifact_ids: [...new Set([...workspace.artifact_ids, ...artifactIds])],
    });
  };

  const handleRemoveResearch = async () => {
    await update({ focus_quali_id: null });
  };

  // Sessões existem mas nenhuma escolhida: o chat vira uma lista de conversas
  // e o PromptBar fica travado até o usuário escolher uma.
  const mustPickSession = !selectedSessionId && sessions.length > 0;

  /* ── Renders por região ──
   * Funções (e não subcomponentes) de propósito: chamadas em `{renderX()}` a
   * árvore resultante é idêntica à do JSX inline, então nada remonta. */

  const renderSessionList = () => (
    <div className="flex flex-col items-center pt-16 gap-4">
      <div className="flex items-center gap-2 mb-2">
        <MessageSquare className="w-5 h-5 text-muted-foreground" />
        <h2 className="text-lg font-medium text-foreground">
          Suas conversas
        </h2>
      </div>
      <div className="w-full max-w-md flex flex-col gap-0">
        {sessions.map((session) => (
          <button
            key={session.id}
            type="button"
            className="group flex items-center gap-3 px-4 py-3 transition-colors text-left w-full hover:bg-accent/5"
            onClick={() => selectSession(session.id)}
          >
            <MessageSquare className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <span className="text-sm truncate">
              {formatSessionName(session.name, session.createdAt)}
            </span>
          </button>
        ))}
      </div>
      <Button
        variant="outline"
        size="sm"
        className="mt-4"
        onClick={() => createSession()}
      >
        <Plus className="w-4 h-4 mr-1" />
        Nova conversa
      </Button>
    </div>
  );

  const renderMessages = () => (
    <div className="flex flex-col gap-4 mt-8">
      {messages.map((message) => (
        <ChatMessage
          key={message.id}
          message={message}
        />
      ))}
      {streaming && (
        <ChatMessage
          message={{
            id: "streaming",
            role: "assistant",
            content: streamingContent,
            sources_used: [],
            created_at: new Date().toISOString(),
          }}
          isStreaming
        />
      )}
    </div>
  );

  const renderEmptyChat = () => (
    <div className="flex flex-col items-center justify-center pt-32 text-center">
      <p className="text-lg font-medium text-foreground mb-2">
        Olá! Como posso ajudar?
      </p>
      <p className="text-sm text-muted-foreground max-w-md">
        Pergunte sobre suas personas, entrevistas ou qualquer
        tema relacionado ao espaço.
      </p>
    </div>
  );

  const renderChatBody = () => {
    if (mustPickSession) return renderSessionList();
    if (messages.length > 0 || streaming) return renderMessages();
    return renderEmptyChat();
  };

  // Spaces MJV/AiraInsight: anexos entram como grupo do projeto.
  // - Tenant (default): grupo read-only, lista flat de extras.
  // - mjv-admin (isMJV): grupo editável, sem extras.
  // Outros Spaces: anexos mock (se houver) renderizam flat e editáveis.
  const buildLockedGroup = () => {
    const lockedTitle = getLockedProjectTitle(workspace.id);
    if (!lockedTitle) return undefined;
    const mockSources = WORKSPACE_MOCK_SOURCES[workspace.id];
    return {
      title: lockedTitle,
      items: isMJV ? projectGroupItems : mockSources ?? [],
      editable: isMJV,
      onAddItem: isMJV ? addProjectGroupItem : undefined,
      onRemoveItem: isMJV ? removeProjectGroupItem : undefined,
    };
  };

  const renderKnowledgePanel = () => {
    const lockedGroup = buildLockedGroup();
    const mockSources = WORKSPACE_MOCK_SOURCES[workspace.id];
    // Com grupo do projeto, os extras somem; senão vale o mock e, na falta
    // dele, os documentos vindos do backend — inclusive a lista vazia, para que
    // excluir o último documento também re-semeie o painel.
    let initialUploadedSources;
    if (!lockedGroup) {
      initialUploadedSources = mockSources ?? documents;
    }
    return (
      <KnowledgePanel
        onClose={() => setIsKnowledgePanelOpen(false)}
        workspaceId={workspace.id}
        artifacts={artifacts}
        allArtifactIds={workspace.artifact_ids}
        onAttach={attachArtifact}
        onDetach={detachArtifact}
        initialUploadedSources={initialUploadedSources}
        lockedGroup={lockedGroup}
        isRealTime={connected}
        onDocumentsChanged={refreshDocuments}
      />
    );
  };

  return (
    <div className="h-full bg-background flex flex-col font-sans overflow-hidden">
      <WorkspaceHeader
        name={workspace.name}
        icon={workspace.icon}
        color={workspace.color}
        isKnowledgePanelOpen={isKnowledgePanelOpen}
        onToggleKnowledgePanel={toggleKnowledgePanel}
        isChatPanelOpen={isChatPanelOpen}
        onToggleChatPanel={toggleChatPanel}
        onOpenSettings={isMJV ? () => setIsConfigOpen(true) : undefined}
        onPublish={isMJV ? handlePublish : undefined}
        isPublished={isPublished}
      />

      <div className="flex flex-1 overflow-hidden">
        {/* Main chat panel */}
        <div className="flex flex-col h-full flex-1 min-w-0 relative bg-background">
          <ScrollArea ref={scrollRef} className="h-full w-full">
            <div className="flex flex-col pb-40">
              <div className="w-full max-w-[780px] mx-auto flex flex-col gap-8 pb-32 pt-0 px-4">
                {/* Session list OR chat messages */}
                {renderChatBody()}
              </div>
            </div>
          </ScrollArea>

          {/* Error banner */}
          {chatError && (
            <div className="absolute top-0 left-0 right-0 px-4 py-2 bg-destructive/10 border-b border-destructive/20 z-10">
              <p className="text-xs text-destructive text-center">
                {chatError}
              </p>
            </div>
          )}

          {/* Floating PromptBar */}
          <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-background via-background/95 to-transparent pt-10 pb-6 px-4 z-10">
            <div className="max-w-3xl mx-auto flex flex-col gap-4">
              <PromptBar
                onSubmit={handleSendMessage}
                disabled={streaming || mustPickSession}
                placeholder={promptPlaceholder(streaming, mustPickSession)}
                focusedResearch={focusedResearch ? { id: focusedResearch.id, title: focusedResearch.title } : undefined}
                onSwitchResearch={handleSwitchResearch}
                onRemoveResearch={handleRemoveResearch}
              />
            </div>
          </div>
        </div>

        {/* Chat sessions panel — sidebar que empurra o chat */}
        <AnimatePresence initial={false}>
          {isChatPanelOpen && (
            <ChatSessionsPanel
              sessions={sessions}
              selectedSessionId={selectedSessionId}
              onSelectSession={selectSession}
              onCreateSession={() => createSession()}
              onRenameSession={(id, name) => setRenameTarget({ id, name })}
              onDeleteSession={(id) => setDeleteTargetId(id)}
              onClose={() => setIsChatPanelOpen(false)}
            />
          )}
        </AnimatePresence>

        {/* Knowledge panel — sidebar que empurra o chat */}
        <AnimatePresence initial={false}>
          {isKnowledgePanelOpen && renderKnowledgePanel()}
        </AnimatePresence>
      </div>

      {/* Config modal (reuses CreateWorkspaceModal in edit mode) */}
      <CreateWorkspaceModal
        open={isConfigOpen}
        onOpenChange={setIsConfigOpen}
        onCreate={async () => {
          // Edit mode (workspace presente): o modal usa onUpdate; onCreate nunca é chamado.
          throw new Error("onCreate não é suportado no modo de edição");
        }}
        workspace={workspace}
        artifacts={artifacts}
        onUpdate={update}
      />

      <RenameSessionDialog
        open={renameTarget !== null}
        onOpenChange={(v) => { if (!v) setRenameTarget(null); }}
        currentName={renameTarget?.name ?? ""}
        onConfirm={handleConfirmRename}
      />

      <DestructiveConfirmDialog
        open={deleteTargetId !== null}
        onOpenChange={(v) => { if (!v) setDeleteTargetId(null); }}
        onConfirm={handleConfirmDeleteSession}
        title="Excluir conversa"
        description="Essa ação é irreversível. Todas as mensagens dessa conversa serão perdidas."
        confirmLabel="Sim, excluir"
      />
    </div>
  );
}
