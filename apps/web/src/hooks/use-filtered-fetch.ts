import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';

// Primitivo único de GET para listas paginadas autenticadas. Irmão do `useFetch`
// (página única simples). Hook global — consumido por `admin` e `workspaces`. A `url` já carrega a querystring completa (page/limit/
// filtros/sort) — o consumidor gerencia a página — e cada mudança de `url` dispara
// um fetch. Cobre dois modos de paginação via `accumulate`:
//   - `accumulate: false` (default): page-replace. Cada fetch SUBSTITUI a lista.
//     Usado por tabelas filtradas com prev/next (ex.: `useTenantsUsage`).
//   - `accumulate: true`: incremental. Cada nova `url` (próxima página) ANEXA à
//     lista; `resetKey` zera o acumulado (ex.: reabrir um drawer "ver todos").
//     Os wrappers `*Paginated` gerenciam a página e expõem `loadMore`/`hasMore`.
//
// Recursos que a família de listas precisa além do `useFetch`:
//   - `enabled`: gate adicional ao `accessToken` (ex.: `open` do drawer, `isMjvAdmin`
//     da tabela). Gated → estado vazio, sem request.
//   - `onError`: callback de falha (ex.: `toast.error`) — esses fetches são por ação
//     do usuário (filtro/busca/paginação), ao contrário do `useFetch` (load silencioso, D3).

/** Envelope paginado padrão da API (camelCase, convenção Nest). */
export interface PaginatedResponse<TApi> {
  data: TApi[];
  total: number;
  page: number;
  limit: number;
}

export interface FilteredFetchState<TItem> {
  data: TItem[];
  total: number;
  loading: boolean;
  error: string | null;
  /** `data.length < total` — útil no modo incremental (`accumulate`). */
  hasMore: boolean;
}

/** Shape canônico dos wrappers `*Paginated` (drawer "ver todos" com `loadMore`). */
export interface PaginatedFetch<TItem> {
  items: TItem[];
  total: number;
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
}

export interface FilteredFetchOptions {
  /** Gate adicional ao `accessToken`. `false` → estado vazio, sem request. Default `true`. */
  enabled?: boolean;
  /** `true` → anexa cada página à lista (incremental); `false` → substitui. Default `false`. */
  accumulate?: boolean;
  /** Quando muda, a próxima resposta substitui e zera o acumulado (ex.: reabrir drawer). */
  resetKey?: unknown;
  /** Chamado com a mensagem em caso de falha (ex.: `toast.error`). */
  onError?: (message: string) => void;
  /**
   * Headers que também identificam o contexto da lista (ex.: cliente
   * selecionado, via `x-customer-id`). Entram na chave do efeito: sem isso,
   * trocar de cliente manteria a resposta do anterior na tela.
   */
  headers?: Record<string, string>;
}

export default function useFilteredFetch<TItem, TApi>(
  url: string,
  mapItem: (e: TApi) => TItem,
  options: FilteredFetchOptions = {},
): FilteredFetchState<TItem> {
  const { enabled = true, accumulate = false, resetKey, onError, headers } = options;
  const { accessToken } = useAuth();
  const [data, setData] = useState<TItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  // Guarda de race por contador: só a resposta do último request aplica state
  // (descarta páginas obsoletas no `accumulate` e respostas de url/token antigos).
  const reqIdRef = useRef(0);
  // `true` → a próxima resposta SUBSTITUI (não acumula): primeiro fetch e pós-reset.
  const freshRef = useRef(true);
  // Guarda contra o double-invoke do StrictMode (`src/main.tsx`), no mesmo molde
  // do `fetchedKeyRef` do `useFetch` e do `startedForRef` do PersonaGruposProvider.
  // O `reqIdRef` acima resolve a RACE (descarta a resposta obsoleta), não o
  // DISPARO: sem esta guarda saíam dois GETs idênticos por instância — o
  // segundo já nascia sendo para jogar fora.
  //
  // ⚠ A guarda tem de retornar ANTES de `++reqIdRef`: um invoke bloqueado que
  // incrementasse o contador invalidaria a resposta em voo do invoke anterior,
  // e a lista nunca chegaria à tela.
  //
  // A chave espelha as deps do efeito (url, token, headers, accumulate). Não é
  // limpa em cleanup nenhum — só muda quando a requisição muda de verdade, ou
  // volta a `null` no ramo do gate (para que reabilitar volte a buscar) e numa
  // remontagem real (instância nova = `useRef` novo).
  const fetchedKeyRef = useRef<string | null>(null);
  // `mapItem`/`onError` fora das deps do effect (funções inline mudam de referência
  // a cada render). Refs mantêm a versão atual sem desestabilizar o effect.
  const mapItemRef = useRef(mapItem);
  mapItemRef.current = mapItem;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // Forma ESTÁVEL dos headers para as deps do efeito. O chamador passa um objeto
  // literal, que é novo a cada render — usá-lo direto nas deps dispararia o efeito
  // sem parar. As chaves são ordenadas para que a mesma requisição não mude de
  // identidade por ordem de propriedade.
  const headersKey = headers
    ? JSON.stringify(Object.entries(headers).sort())
    : '';

  // `resetKey` muda → próxima resposta substitui e zera o acumulado.
  useEffect(() => {
    freshRef.current = true;
    setData([]);
  }, [resetKey]);

  useEffect(() => {
    // Gate: sem token ou desabilitado → não chama o endpoint; estado vazio.
    if (!accessToken || !enabled) {
      reqIdRef.current++;
      setData([]);
      setTotal(0);
      setError(null);
      setLoading(false);
      freshRef.current = true;
      fetchedKeyRef.current = null;
      return;
    }
    // Mesma requisição já disparada por este hook (double-invoke do StrictMode)
    // → não repete. Antes do `++reqIdRef`, de propósito: ver o comentário da ref.
    const key = `${url}::${accessToken}::${headersKey}::${accumulate}`;
    if (fetchedKeyRef.current === key) return;
    fetchedKeyRef.current = key;

    const reqId = ++reqIdRef.current;
    const replace = !accumulate || freshRef.current;
    setLoading(true);
    setError(null);
    apiFetch<PaginatedResponse<TApi>>(url, { token: accessToken, headers })
      .then((res) => {
        if (reqId !== reqIdRef.current) return;
        // Callback explícito de propósito: `.map` passa (item, index, array), e
        // passar a função direto entregaria o índice como 2º argumento se algum
        // `mapItem` vier a aceitar mais de um parâmetro (typescript:S7727).
        const mapped = res.data.map((item) => mapItemRef.current(item));
        setTotal(res.total);
        setData((prev) => (replace ? mapped : [...prev, ...mapped]));
        freshRef.current = false;
      })
      .catch((err) => {
        if (reqId !== reqIdRef.current) return;
        const message = err instanceof Error ? err.message : 'Erro desconhecido';
        setError(message);
        onErrorRef.current?.(message);
      })
      .finally(() => {
        if (reqId === reqIdRef.current) setLoading(false);
      });
    // `headersKey` (string estável), não `headers` (objeto novo a cada render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, accessToken, enabled, accumulate, headersKey]);

  return { data, total, loading, error, hasMore: data.length < total };
}
