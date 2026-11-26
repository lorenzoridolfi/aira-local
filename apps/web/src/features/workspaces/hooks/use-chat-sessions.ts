import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import { useTenantScope } from '@/providers/TenantProvider';

export interface ChatSession {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export function useChatSessions(workspaceId: string | undefined) {
  const { accessToken } = useAuth();
  // MTFG-01/05: escopo do cliente selecionado. `deferred` (mjv-admin sem
  // cliente) adia todas as chamadas; `customerHeaders` carimba as que saem.
  const { deferred, customerHeaders, scopeKey } = useTenantScope();
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  const fetchSessions = useCallback(async () => {
    // Sem cliente escolhido não há balde de sessões a listar — e o que sobrou do
    // cliente anterior não vale mais. Descarta a lista e sai do loading para a
    // tela não ficar em spinner eterno (mesmo padrão do PersonaGruposProvider).
    if (deferred) {
      setSessions([]);
      setIsLoading(false);
      return;
    }
    if (!workspaceId || !accessToken) return;
    setIsLoading(true);
    try {
      const data = await apiFetch<ChatSession[]>(
        `/app/workspaces/${workspaceId}/chat/sessions`,
        { token: accessToken, headers: customerHeaders },
      );
      setSessions(data);
    } catch {
      setSessions([]);
    } finally {
      setIsLoading(false);
    }
    // MTFG-07: `scopeKey` nas deps é o que faz a troca de cliente A→B refazer a
    // listagem — nem o token nem o workspace mudam nessa transição.
  }, [workspaceId, accessToken, deferred, customerHeaders, scopeKey]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const createSession = useCallback(
    async (name?: string) => {
      if (!workspaceId || !accessToken || deferred) return null;
      const session = await apiFetch<ChatSession>(
        `/app/workspaces/${workspaceId}/chat/sessions`,
        {
          method: 'POST',
          body: JSON.stringify(name ? { name } : {}),
          token: accessToken,
          headers: customerHeaders,
        },
      );
      setSessions((prev) => [session, ...prev]);
      setSelectedSessionId(session.id);
      return session;
    },
    [workspaceId, accessToken, deferred, customerHeaders],
  );

  const renameSession = useCallback(
    async (sessionId: string, name: string) => {
      if (!workspaceId || !accessToken || deferred) return;
      const updated = await apiFetch<ChatSession>(
        `/app/workspaces/${workspaceId}/chat/sessions/${sessionId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ name }),
          token: accessToken,
          headers: customerHeaders,
        },
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? updated : s)),
      );
    },
    [workspaceId, accessToken, deferred, customerHeaders],
  );

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (!workspaceId || !accessToken || deferred) return;
      await apiFetch<void>(
        `/app/workspaces/${workspaceId}/chat/sessions/${sessionId}`,
        { method: 'DELETE', token: accessToken, headers: customerHeaders },
      );
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (selectedSessionId === sessionId) {
        setSelectedSessionId(null);
      }
    },
    [workspaceId, accessToken, deferred, customerHeaders, selectedSessionId],
  );

  const selectSession = useCallback((sessionId: string | null) => {
    setSelectedSessionId(sessionId);
  }, []);

  return {
    sessions,
    isLoading,
    selectedSessionId,
    createSession,
    renameSession,
    deleteSession,
    selectSession,
    refetch: fetchSessions,
  };
}
