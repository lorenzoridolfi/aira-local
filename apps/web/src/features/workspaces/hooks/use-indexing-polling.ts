import { useEffect, useRef, useCallback } from "react";
import type { UploadedSource } from "./use-knowledge-uploads";
import { workspaceApiService } from "../services/workspace-api-service";
import { documentToUploadedSource } from "../components/knowledge-panel-helpers";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";

const POLL_INTERVAL_MS = 10000;

function hasActiveIndexing(docs: UploadedSource[]): boolean {
  return docs.some(
    (d) => d.indexingStatus === "PENDING" || d.indexingStatus === "PROCESSING"
  );
}

interface UseIndexingPollingOptions {
  workspaceId: string | undefined;
  documents: UploadedSource[];
  onUpdate: (docs: UploadedSource[]) => void;
  enabled?: boolean;
}

export function useIndexingPolling({
  workspaceId,
  documents,
  onUpdate,
  enabled = true,
}: UseIndexingPollingOptions) {
  const { accessToken } = useAuth();
  // MTFG-05: o escopo vem do HOOK, não de prop. O `useWorkspace` (único
  // consumidor) já é o dono do `workspaceId` e do gate `deferred`; passar o
  // escopo por prop duplicaria a fonte de verdade e deixaria o polling lendo o
  // tenant de origem do token se algum consumidor futuro esquecesse a prop.
  // `customerHeaders` é memoizado no provider — entra em deps sem rearmar o
  // intervalo a cada render.
  const { customerHeaders } = useTenantScope();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const documentsRef = useRef(documents);
  documentsRef.current = documents;

  const poll = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const res = await workspaceApiService.getDocuments(
        accessToken,
        workspaceId,
        1,
        100,
        customerHeaders
      );
      onUpdate(res.data.map(documentToUploadedSource));
    } catch {
      // silently ignore polling errors
    }
  }, [workspaceId, accessToken, customerHeaders, onUpdate]);

  useEffect(() => {
    if (!enabled || !hasActiveIndexing(documents)) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    if (!intervalRef.current) {
      intervalRef.current = setInterval(poll, POLL_INTERVAL_MS);
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [documents, poll, enabled]);
}
