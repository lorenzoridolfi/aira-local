import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/providers/AuthProvider";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import type { QualiCardData } from "@/features/research/components/QualiCard";
import { fetchEntrevistas, entrevistaToQualiCard } from "../services/entrevistas-api";

export interface EntrevistasState {
  data: QualiCardData[] | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/**
 * Carrega a lista de pesquisas (entrevistas) do tenant atual.
 * Usa `fetchedKeyRef` para deduplicar disparos com a mesma chave
 * (token + tenant + reloadKey), evitando double-fire do StrictMode e race
 * conditions ao trocar de tenant. Mesmo padrão do `useEntrevistaResultados`.
 */
export function useEntrevistas(): EntrevistasState {
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  const { deferred } = useTenantScope();
  const [data, setData] = useState<QualiCardData[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const refetch = useCallback(() => setReloadKey((k) => k + 1), []);

  const fetchedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    // mjv-admin sem cliente escolhido: nada a buscar. Limpa o estado e sai do
    // loading — sem isso a tela ficaria em spinner eterno. O `fetchedKeyRef` volta
    // a `null` porque o estado foi descartado: ao escolher o cliente de novo, a
    // chave repetida não pode dedupar a busca que repõe os dados.
    if (deferred) {
      fetchedKeyRef.current = null;
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    if (!accessToken) return;

    const key = `${accessToken}::${currentTenantId ?? ""}::${reloadKey}`;
    if (fetchedKeyRef.current === key) return;
    fetchedKeyRef.current = key;

    setLoading(true);
    setError(null);

    fetchEntrevistas(accessToken, currentTenantId)
      .then((rows) => {
        if (fetchedKeyRef.current !== key) return;
        setData(rows.map(entrevistaToQualiCard));
        setLoading(false);
      })
      .catch(() => {
        if (fetchedKeyRef.current !== key) return;
        setError("Não foi possível carregar as pesquisas.");
        setLoading(false);
      });
  }, [deferred, accessToken, currentTenantId, reloadKey]);

  return { data, loading, error, refetch };
}
