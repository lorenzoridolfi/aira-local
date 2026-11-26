import { useEffect, useRef, useState, useCallback } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_BASE } from '@/lib/env';

export interface ChatMessageEvent {
  id: string;
  role: string;
  content: string;
  sourcesUsed?: unknown;
  llmModel?: string;
  tokensSpent?: number;
  createdAt: string;
}

export interface ChatChunkEvent {
  sessionId: string;
  text: string;
}

export interface ChatErrorEvent {
  sessionId: string;
  code: string;
  message: string;
}

interface UseChatWebSocketOptions {
  workspaceId: string | undefined;
  accessToken: string | null;
  /**
   * Cliente selecionado (`scopeKey` do `useTenantScope`). Vai no handshake como
   * `customer` — o espelho do `x-customer-id` do HTTP — para o servidor achar a
   * sessão no MESMO tenant em que o POST a criou. Só o `mjv-admin` é honrado.
   */
  customerId?: string;
  onUserMessage?: (msg: ChatMessageEvent) => void;
  onTyping?: (sessionId: string) => void;
  onChunk?: (event: ChatChunkEvent) => void;
  onDone?: (msg: ChatMessageEvent) => void;
  onError?: (event: ChatErrorEvent) => void;
}

export function useChatWebSocket({
  workspaceId,
  accessToken,
  customerId,
  onUserMessage,
  onTyping,
  onChunk,
  onDone,
  onError,
}: UseChatWebSocketOptions) {
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const pendingQueue = useRef<Array<{ sessionId: string; content: string }>>([]);

  const onUserMessageRef = useRef(onUserMessage);
  onUserMessageRef.current = onUserMessage;
  const onTypingRef = useRef(onTyping);
  onTypingRef.current = onTyping;
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!workspaceId || !accessToken) return;

    const baseUrl = API_BASE.replace(/\/api$/, '');
    const socket = io(`${baseUrl}/chat`, {
      // `customer` AUSENTE (nunca vazio) sem cliente — mesma regra do `customerHeaders`.
      query: {
        token: accessToken,
        workspace: workspaceId,
        ...(customerId ? { customer: customerId } : {}),
      },
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
      reconnectionAttempts: Infinity,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      while (pendingQueue.current.length > 0) {
        const msg = pendingQueue.current.shift()!;
        socket.emit('chat:send', msg);
      }
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('chat:user_message', (data: { message: ChatMessageEvent }) => {
      onUserMessageRef.current?.(data.message);
    });

    socket.on('chat:typing', (data: { sessionId: string }) => {
      onTypingRef.current?.(data.sessionId);
    });

    socket.on('chat:chunk', (data: ChatChunkEvent) => {
      onChunkRef.current?.(data);
    });

    socket.on('chat:done', (data: { message: ChatMessageEvent }) => {
      onDoneRef.current?.(data.message);
    });

    socket.on('chat:error', (data: ChatErrorEvent) => {
      onErrorRef.current?.(data);
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
    };
    // Trocar de cliente reconecta: o escopo é fixado no handshake.
  }, [workspaceId, accessToken, customerId]);

  const sendMessage = useCallback((sessionId: string, content: string) => {
    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit('chat:send', { sessionId, content });
    } else {
      pendingQueue.current.push({ sessionId, content });
    }
  }, []);

  const cancelGeneration = useCallback((sessionId: string) => {
    socketRef.current?.emit('chat:cancel', { sessionId });
  }, []);

  return { connected, sendMessage, cancelGeneration };
}
