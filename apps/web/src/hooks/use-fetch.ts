import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import { useEffect, useRef, useState } from 'react';
import type { MockResourceState } from '@/hooks/use-mock-resource';

export default function useFetch<TDataState, TResponseData>(
  url: string | null,
  mapperFn: (res: TResponseData) => TDataState,
  // Chave de invalidação opcional: mude seu valor para forçar re-fetch sem
  // alterar a URL (ex.: após uma mutação que deve re-buscar a lista).
  invalidateKey?: number | string,
  // Headers extras — hoje o `x-customer-id` do cliente selecionado, que rotas
  // escopadas por tenant exigem para responder o balde certo. Entra na CHAVE de
  // deduplicação: sem isso, trocar de cliente manteria a resposta do anterior em
  // cache e a tela mostraria a sessão do customer errado (ou um 404 teimoso).
  headers?: Record<string, string>,
): MockResourceState<TDataState> {
  const { accessToken } = useAuth();
  const [data, setData] = useState<TDataState | null>(null);
  const [loading, setLoading] = useState(url !== null);
  const [error, setError] = useState<string | null>(null);

  // Evita disparo duplicado para a MESMA (url, token, invalidateKey) — ex.:
  // double-invoke do StrictMode ou re-render sem mudança real. A chave muda
  // (nova url, novo token, ou invalidateKey incrementado) => refetch. A
  // comparação `=== key` nas callbacks descarta respostas obsoletas (guarda
  // de race), dispensando flag `alive`.
  const fetchedKeyRef = useRef<string | null>(null);
  const prevUrlRef = useRef<string | null>(url);

  // Forma ESTÁVEL dos headers para as deps do efeito. O chamador passa um objeto
  // literal, que é novo a cada render — usá-lo direto nas deps dispararia o efeito
  // sem parar. As chaves são ordenadas para que a mesma requisição não mude de
  // identidade por ordem de propriedade.
  const headersKey = headers
    ? JSON.stringify(Object.entries(headers).sort())
    : '';

  useEffect(() => {
    if (!url) {
      if (prevUrlRef.current !== null) {
        setData(null);
        setLoading(false);
        setError(null);
        prevUrlRef.current = null;
        fetchedKeyRef.current = null;
      }
      return;
    }
    if (!accessToken) return;
    const key = `${url}::${accessToken}::${invalidateKey ?? 0}::${headersKey}`;
    if (fetchedKeyRef.current === key) return;
    fetchedKeyRef.current = key;

    if (prevUrlRef.current !== url) {
      setData(null);
      prevUrlRef.current = url;
    }

    setLoading(true);
    setError(null);
    apiFetch<TResponseData>(url, { token: accessToken, headers })
      .then((res) => {
        if (fetchedKeyRef.current === key) setData(mapperFn(res));
      })
      .catch((err) => {
        if (fetchedKeyRef.current === key) {
          setError(err instanceof Error ? err.message : 'Erro desconhecido');
        }
      })
      .finally(() => {
        if (fetchedKeyRef.current === key) setLoading(false);
      });
    // `headersKey` (string estável), não `headers` (objeto novo a cada render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, accessToken, invalidateKey, headersKey]);

  return { data, loading, error };
}

