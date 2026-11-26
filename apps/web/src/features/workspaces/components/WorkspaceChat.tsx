import { useState, useCallback, useRef, useEffect } from 'react';
import { Loader2, WifiOff } from 'lucide-react';
import { useAuth } from '@/providers/AuthProvider';
import { useTenantScope } from '@/providers/TenantProvider';
import { apiFetch } from '@/lib/api';
import { useChatSessions } from '../hooks/use-chat-sessions';
import {
  useChatWebSocket,
  type ChatMessageEvent,
  type ChatChunkEvent,
  type ChatErrorEvent,
} from '../hooks/use-chat-websocket';
import { ChatSessionList } from './ChatSessionList';
import { ChatMessage } from './ChatMessage';
import { PromptBar } from './PromptBar';
import type { Message } from '../types';

interface WorkspaceChatProps {
  workspaceId: string;
}

function mapBackendMessage(msg: ChatMessageEvent): Message {
  return {
    id: msg.id,
    role: msg.role === 'agent' ? 'assistant' : 'user',
    content: msg.content,
    sources_used: (msg.sourcesUsed as any) ?? [],
    created_at: msg.createdAt,
  };
}

export function WorkspaceChat({ workspaceId }: WorkspaceChatProps) {
  const { accessToken } = useAuth();
  const { customerHeaders, scopeKey } = useTenantScope();
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const {
    sessions,
    selectedSessionId,
    createSession,
    renameSession,
    deleteSession,
    selectSession,
  } = useChatSessions(workspaceId);

  const handleUserMessage = useCallback((msg: ChatMessageEvent) => {
    setMessages((prev) => [...prev, mapBackendMessage(msg)]);
  }, []);

  const handleTyping = useCallback(() => {
    setIsStreaming(true);
    setStreamingContent('');
  }, []);

  const handleChunk = useCallback((event: ChatChunkEvent) => {
    setStreamingContent((prev) => prev + event.text);
  }, []);

  const handleDone = useCallback((msg: ChatMessageEvent) => {
    setIsStreaming(false);
    setStreamingContent('');
    setMessages((prev) => [...prev, mapBackendMessage(msg)]);
  }, []);

  const handleError = useCallback((event: ChatErrorEvent) => {
    setIsStreaming(false);
    setStreamingContent('');
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Erro: ${event.message}`,
        sources_used: [],
        status: 'error',
        created_at: new Date().toISOString(),
      },
    ]);
  }, []);

  const { connected, sendMessage } = useChatWebSocket({
    workspaceId,
    accessToken,
    customerId: scopeKey || undefined,
    onUserMessage: handleUserMessage,
    onTyping: handleTyping,
    onChunk: handleChunk,
    onDone: handleDone,
    onError: handleError,
  });

  useEffect(() => {
    if (!selectedSessionId || !accessToken) {
      setMessages([]);
      return;
    }
    setIsLoadingMessages(true);
    apiFetch<{ messages: ChatMessageEvent[]; nextCursor: string | null }>(
      `/app/workspaces/${workspaceId}/chat/sessions/${selectedSessionId}/messages`,
      // Mesmo escopo do POST que criou a sessão (`useChatSessions`).
      { token: accessToken, headers: customerHeaders },
    )
      .then((data) => {
        setMessages(data.messages.map(mapBackendMessage));
      })
      .catch(() => setMessages([]))
      .finally(() => setIsLoadingMessages(false));
  }, [selectedSessionId, workspaceId, accessToken, customerHeaders]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  const handleSend = useCallback(
    async (content: string) => {
      if (!content.trim()) return;

      let sessionId = selectedSessionId;
      if (!sessionId) {
        const session = await createSession();
        if (!session) return;
        sessionId = session.id;
      }

      sendMessage(sessionId, content.trim());
    },
    [selectedSessionId, createSession, sendMessage],
  );

  const handleSessionCreate = useCallback(() => {
    createSession();
  }, [createSession]);

  return (
    <div className="flex h-full">
      <aside className="w-64 border-r flex-shrink-0 hidden md:flex flex-col">
        <ChatSessionList
          sessions={sessions}
          selectedId={selectedSessionId}
          onSelect={selectSession}
          onCreate={handleSessionCreate}
          onRename={renameSession}
          onDelete={deleteSession}
        />
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        {!connected && (
          <div className="flex items-center gap-2 px-4 py-2 bg-yellow-50 dark:bg-yellow-900/20 border-b text-sm text-yellow-700 dark:text-yellow-300">
            <WifiOff className="w-4 h-4" />
            Reconectando...
          </div>
        )}

        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-4 space-y-4">
          {isLoadingMessages && (
            <div className="flex justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          )}

          {!isLoadingMessages && messages.length === 0 && !selectedSessionId && (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              Selecione ou crie uma conversa para começar
            </div>
          )}

          {messages.map((msg) => (
            <ChatMessage key={msg.id} message={msg} />
          ))}

          {isStreaming && streamingContent && (
            <ChatMessage
              message={{
                id: 'streaming',
                role: 'assistant',
                content: streamingContent,
                sources_used: [],
                created_at: new Date().toISOString(),
              }}
              isStreaming
            />
          )}

          {isStreaming && !streamingContent && (
            <ChatMessage
              message={{
                id: 'thinking',
                role: 'assistant',
                content: '',
                sources_used: [],
                created_at: new Date().toISOString(),
              }}
              isStreaming
            />
          )}

          <div ref={messagesEndRef} />
        </div>

        <div className="border-t p-4">
          <PromptBar
            onSubmit={handleSend}
            disabled={!connected}
            placeholder="Pergunte sobre o conteúdo deste espaço..."
          />
        </div>
      </main>
    </div>
  );
}
