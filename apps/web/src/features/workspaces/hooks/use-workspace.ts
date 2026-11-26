import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import type { Workspace, Artifact, CreateWorkspaceInput } from "../types";
import type { UploadedSource } from "./use-knowledge-uploads";
import { workspaceApiService } from "../services/workspace-api-service";
import { workspaceService } from "../services/workspace-service";
import { artifactService } from "../services/artifact-service";
import { documentToUploadedSource } from "../components/knowledge-panel-helpers";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { useIndexingPolling } from "./use-indexing-polling";
import { useWorkspaceWebSocket, type WsEvent } from "./use-workspace-websocket";
import { useDocumentSse } from "./use-document-sse";

export function useWorkspace(id: string | undefined) {
  const { accessToken } = useAuth();
  const { deferred, customerHeaders, scopeKey } = useTenantScope();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [documents, setDocuments] = useState<UploadedSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    // mjv-admin sem cliente escolhido: não há escopo para ler o espaço. Descarta o
    // que estiver em tela (dados do cliente anterior) e sai do carregando — sem
    // isto a tela giraria o spinner para sempre.
    if (deferred) {
      setWorkspace(null);
      setArtifacts([]);
      setDocuments([]);
      setError(null);
      setLoading(false);
      return;
    }
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const ws = await workspaceApiService.getWorkspace(accessToken, id, customerHeaders);
      setWorkspace(ws);
      setArtifacts([]);
      try {
        const docsRes = await workspaceApiService.getDocuments(
          accessToken,
          id,
          1,
          100,
          customerHeaders
        );
        setDocuments(docsRes.data.map(documentToUploadedSource));
      } catch {
        setDocuments([]);
      }
    } catch {
      try {
        const { workspace: ws, artifacts: arts } =
          await workspaceService.getWorkspaceWithArtifacts(id);
        setWorkspace(ws);
        setArtifacts(arts);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Erro desconhecido";
        setError(message);
        toast.error("Não foi possível carregar o espaço", {
          description: message,
        });
      }
    } finally {
      setLoading(false);
    }
    // `scopeKey` fecha a identidade da carga: trocar de cliente com a tela aberta
    // refaz as duas buscas no escopo novo.
  }, [id, accessToken, deferred, customerHeaders, scopeKey]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Recarrega SÓ os documentos, sem `loading`: o `refresh` troca a tela inteira
  // por "Carregando..." e desmontaria painel e chat a cada upload. Falha aqui
  // mantém a lista atual — a próxima carga completa corrige.
  const refreshDocuments = useCallback(async () => {
    if (deferred || !id) return;
    try {
      const docsRes = await workspaceApiService.getDocuments(
        accessToken,
        id,
        1,
        100,
        customerHeaders
      );
      setDocuments(docsRes.data.map(documentToUploadedSource));
    } catch {
      // mantém a lista atual
    }
  }, [id, accessToken, deferred, customerHeaders]);

  const handleDocumentStatusChange = useCallback(
    (documentId: string, status: UploadedSource["indexingStatus"]) => {
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === documentId ? { ...doc, indexingStatus: status } : doc
        )
      );
      // O evento só traz o status; a razão da falha vem com o documento.
      if (status === "FAILED") void refreshDocuments();
    },
    [refreshDocuments]
  );

  // Sem cliente escolhido não há espaço a acompanhar: SSE, WebSocket e polling
  // abririam conexão para um espaço que nem deveria ser lido.
  const workspaceIdNoEscopo = deferred ? undefined : id;

  const { sseConnected } = useDocumentSse({
    workspaceId: workspaceIdNoEscopo,
    documents,
    onStatusChange: handleDocumentStatusChange,
  });

  const handleWsMessage = useCallback((evt: WsEvent) => {
    if (evt.event === "document:status-changed") return;
  }, []);

  useWorkspaceWebSocket({
    workspaceId: workspaceIdNoEscopo,
    accessToken,
    onMessage: handleWsMessage,
    // `onReconnect` é `() => void`; `refresh` é async. O `refresh` já trata os próprios
    // erros de carga (toast + setError), mas o tratamento em si pode falhar — e aí a
    // promise rejeita sem dono. O `catch` fecha esse buraco reportando a falha
    // inesperada no mesmo formato usado pelo resto do arquivo.
    onReconnect: () => {
      refresh().catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Erro desconhecido");
      });
    },
  });

  const handlePollingUpdate = useCallback((updated: UploadedSource[]) => {
    setDocuments(updated);
  }, []);

  useIndexingPolling({
    workspaceId: workspaceIdNoEscopo,
    documents,
    onUpdate: handlePollingUpdate,
    enabled: !sseConnected,
  });

  const update = useCallback(
    async (input: Partial<CreateWorkspaceInput>) => {
      if (!id) return;
      try {
        await workspaceService.updateWorkspace(id, input);
        await refresh();
      } catch (err) {
        toast.error("Nao foi possivel atualizar o espaco", {
          description: err instanceof Error ? err.message : undefined,
        });
        throw err;
      }
    },
    [id, refresh]
  );

  const attachArtifact = useCallback(
    async (artifactId: string) => {
      if (!id) return;
      try {
        await artifactService.attachArtifact(id, artifactId);
        await refresh();
      } catch (err) {
        toast.error("Nao foi possivel anexar o artefato", {
          description: err instanceof Error ? err.message : undefined,
        });
        throw err;
      }
    },
    [id, refresh]
  );

  const detachArtifact = useCallback(
    async (artifactId: string) => {
      if (!id) return;
      try {
        await artifactService.detachArtifact(id, artifactId);
        await refresh();
      } catch (err) {
        toast.error("Nao foi possivel desanexar o artefato", {
          description: err instanceof Error ? err.message : undefined,
        });
        throw err;
      }
    },
    [id, refresh]
  );

  return { workspace, artifacts, documents, loading, error, refresh, refreshDocuments, update, attachArtifact, detachArtifact, connected: sseConnected };
}
