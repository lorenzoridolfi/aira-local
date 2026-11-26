import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/providers/AuthProvider";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import type { EntrevistaResultado } from "@/features/users/types";
import { fetchResultados, mapResultados } from "../services/entrevistas-api";

export interface EntrevistaResultadosState {
  /** Resultado real (mapeado) ou `null` (sem `entrevistaId` ou ainda carregando/erro). */
  data: EntrevistaResultado | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

/**
 * Carrega os resultados reais de uma entrevista por id (`GET /resultados` →
 * `mapResultados`). Sem `entrevistaId`, fica inerte (`data=null`, sem loading).
 *
 * Usa `fetchedKeyRef` para deduplicar disparos com a mesma chave
 * (entrevistaId + token + tenant + reloadKey), evitando o double-fire do
 * StrictMode em dev. Mesmo padrão do `useFetch` canônico.
 */
export function useEntrevistaResultados(entrevistaId: string | undefined): EntrevistaResultadosState {
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  const { deferred } = useTenantScope();
  const [data, setData] = useState<EntrevistaResultado | null>(null);
  const [loading, setLoading] = useState<boolean>(!!entrevistaId);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const refetch = useCallback(() => setReloadKey((k) => k + 1), []);

  const fetchedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    // mjv-admin sem cliente escolhido: nada a buscar, nem com `entrevistaId`.
    // Limpa o estado e sai do loading para a tela não ficar em spinner eterno. O
    // `fetchedKeyRef` volta a `null` porque o estado foi descartado: ao escolher o
    // cliente de novo, a chave repetida não pode dedupar a busca que o repõe.
    if (deferred) {
      fetchedKeyRef.current = null;
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    if (!entrevistaId) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }

    const key = `${entrevistaId}::${accessToken}::${currentTenantId ?? ""}::${reloadKey}`;
    if (fetchedKeyRef.current === key) return;
    fetchedKeyRef.current = key;

    setLoading(true);
    setError(null);

    fetchResultados(entrevistaId, accessToken, currentTenantId)
      .then((api) => {
        if (fetchedKeyRef.current !== key) return;
        setData(mapResultados(api));
        setLoading(false);
      })
      .catch(() => {
        if (fetchedKeyRef.current !== key) return;
        setError("Não foi possível carregar os resultados.");
        setLoading(false);
      });
  }, [deferred, entrevistaId, accessToken, currentTenantId, reloadKey]);

  return { data, loading, error, refetch };
}
