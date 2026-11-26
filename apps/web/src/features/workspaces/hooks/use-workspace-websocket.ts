import { useEffect, useRef, useState, useCallback } from "react";
import { WEBSOCKET_URL } from "@/lib/env";

export interface WsEvent {
  channel: string;
  event: string;
  data: Record<string, unknown>;
}

interface UseWorkspaceWebSocketOptions {
  workspaceId: string | undefined;
  accessToken: string;
  onMessage: (event: WsEvent) => void;
  onReconnect?: () => void;
}

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;

export function useWorkspaceWebSocket({
  workspaceId,
  accessToken,
  onMessage,
  onReconnect,
}: UseWorkspaceWebSocketOptions) {
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hadConnectionRef = useRef(false);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;
  const onReconnectRef = useRef(onReconnect);
  onReconnectRef.current = onReconnect;

  const cleanup = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    setConnected(false);
  }, []);

  const connect = useCallback(() => {
    if (!WEBSOCKET_URL || !workspaceId || !accessToken) return;

    cleanup();

    const url = `${WEBSOCKET_URL}?token=${encodeURIComponent(accessToken)}&workspace=${encodeURIComponent(workspaceId)}`;
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      const isReconnect = hadConnectionRef.current;
      setConnected(true);
      reconnectAttemptRef.current = 0;
      hadConnectionRef.current = true;

      if (isReconnect && onReconnectRef.current) {
        onReconnectRef.current();
      }
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as WsEvent;
        onMessageRef.current(parsed);
      } catch {
        // ignore malformed messages
      }
    };

    ws.onclose = () => {
      setConnected(false);
      scheduleReconnect();
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [workspaceId, accessToken, cleanup]);

  const scheduleReconnect = useCallback(() => {
    const attempt = reconnectAttemptRef.current;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
    reconnectAttemptRef.current = attempt + 1;

    reconnectTimerRef.current = setTimeout(() => {
      connect();
    }, delay);
  }, [connect]);

  useEffect(() => {
    connect();
    return cleanup;
  }, [connect, cleanup]);

  return { connected };
}
