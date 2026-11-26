/**
 * PersonaGruposProvider.tsx — Provider de stream SSE dos grupos de personas.
 *
 * Mantém uma única conexão EventSource por aba (tabId estável via
 * crypto.randomUUID()), autenticada por ticket de curta duração obtido em
 * `fetchGrupoStreamTicket`. Reconecta com backoff (1s/2s/5s, capado em 15s +
 * jitter) em caso de erro de rede/stream, tanto na obtenção do ticket quanto
 * na conexão SSE em si.
 *
 * Ref: task T8 (personas-grupos-sse-v2).
 */

import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  type ReactNode,
} from "react";
import { Outlet } from "react-router";
import { API_BASE, USE_MOCKS } from "@/lib/env";
import { resolveMock } from "@/lib/api-mocks";
import { randomUnitFloat } from "@/lib/random";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { fetchGrupoStreamTicket } from "@/features/synthetic-users/services/persona-grupos-ticket";
import type { PersonaGroup } from "@/features/synthetic-users/types";

interface PersonaGruposContextValue {
  grupos: PersonaGroup[];
  loading: boolean;
  error: string | null;
}

const PersonaGruposContext = createContext<PersonaGruposContextValue | null>(null);

/** Passos de backoff (ms) entre tentativas de reconexão sucessivas. */
const BACKOFF_STEPS_MS = [1000, 2000, 5000, 15000];
/** Jitter aleatório somado a cada tentativa, para evitar thundering herd. */
const BACKOFF_JITTER_MS = 500;

export function PersonaGruposProvider({ children }: { children: ReactNode }) {
  const { accessToken } = useAuth();
  const { deferred, customerHeaders, scopeKey } = useTenantScope();
  const [state, setState] = useState<PersonaGruposContextValue>({
    grupos: [],
    loading: true,
    error: null,
  });

  // tabId estável para a vida da aba — identifica a conexão junto ao backend.
  const tabIdRef = useRef<string>(crypto.randomUUID());
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptRef = useRef(0);
  // Guarda contra o double-invoke do StrictMode (mesmo padrão de useFetch/
  // useAdminDashboard: nenhum cleanup cancela o fetch em andamento, só evita
  // redisparar). Sem isso, a MESMA instância do Provider disparava
  // fetchGrupoStreamTicket duas vezes (mount → cleanup → remount do StrictMode),
  // abrindo duas conexões EventSource concorrentes com tickets diferentes —
  // a raiz tanto do "/ticket chamado 2x" quanto do 401 esporádico no /stream.
  // Não é limpo no cleanup — só muda quando a CHAVE (token + cliente) muda de
  // verdade ou numa remontagem real (nova instância = novo useRef = null de
  // novo).
  //
  // IMPORTANTE: diferente de uma tentativa anterior deste arquivo, o cleanup
  // NÃO usa mais uma flag tipo `mountedRef` para bloquear a criação do
  // EventSource após o fetch do ticket resolver. Sob StrictMode, o cleanup
  // "falso" do mount1 rodava ANTES do fetch do ticket resolver, e o mount2
  // (bloqueado por este mesmo guard) nunca chegava a religar essa flag —
  // resultado: o ticket era buscado com sucesso, mas o EventSource nunca
  // chegava a ser aberto (GET /stream nunca era chamado). O cleanup agora só
  // fecha recursos CONCRETOS já guardados nos refs (conexão/timer), nunca
  // cancela a promise do fetch em andamento — mesmo comportamento de
  // `useFetch`, que também não cancela nada no cleanup.
  const startedForRef = useRef<string | null>(null);

  useEffect(() => {
    // MTFG-02: `mjv-admin` sem cliente escolhido não tem escopo — nada de
    // ticket nem de EventSource, e a área fica vazia (não "carregando"). O
    // guard também é zerado para que a volta ao MESMO cliente reabra o stream.
    if (deferred) {
      startedForRef.current = null;
      setState({ grupos: [], loading: false, error: null });
      return;
    }
    // Dev local com VITE_USE_MOCKS=1: a lista vem da camada de mock, não do
    // stream. Sem isso a tela fica em esqueleto para sempre, porque o ticket
    // falha (o api-personas não sobe no local-stack) e o backoff só reconecta.
    // Mesma fonte do GET /personas/grupos, então o que o mock servir aqui é o
    // que a tela mostra.
    if (USE_MOCKS) {
      const mock = resolveMock("/personas/grupos", "GET");
      setState({
        grupos: (mock?.data as PersonaGroup[] | undefined) ?? [],
        loading: false,
        error: null,
      });
      return;
    }

    // Sem token ainda: aguarda o próximo run do efeito (accessToken como dep)
    // quando o AuthProvider terminar de autenticar.
    if (!accessToken) return;

    // MTFG-07: o guard tem de incluir o cliente. Guardar só o `accessToken`
    // fazia a troca de cliente A→B NÃO reabrir o stream — o token não muda.
    // Mesmo formato de chave do `use-entrevistas.ts`.
    const key = `${accessToken}::${scopeKey}`;
    if (startedForRef.current === key) return;
    startedForRef.current = key;

    // Escopo novo: o que veio do cliente anterior não vale mais.
    setState({ grupos: [], loading: true, error: null });

    const agendarReconexao = () => {
      const idx = Math.min(attemptRef.current, BACKOFF_STEPS_MS.length - 1);
      const delay = BACKOFF_STEPS_MS[idx] + randomUnitFloat() * BACKOFF_JITTER_MS;
      attemptRef.current += 1;
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        conectar();
      }, delay);
    };

    const conectar = async () => {
      try {
        const { ticket } = await fetchGrupoStreamTicket(
          tabIdRef.current,
          accessToken,
          customerHeaders,
        );

        const url = `${API_BASE}/personas/grupos/stream?ticket=${encodeURIComponent(ticket)}`;
        const eventSource = new EventSource(url);
        eventSourceRef.current = eventSource;

        eventSource.onmessage = (event) => {
          try {
            const grupos = JSON.parse(event.data) as PersonaGroup[];
            attemptRef.current = 0;
            setState({ grupos, loading: false, error: null });
          } catch {
            // Payload malformado — mantém o último estado válido, sem crashar.
          }
        };

        eventSource.onerror = () => {
          eventSource.close();
          if (eventSourceRef.current === eventSource) {
            eventSourceRef.current = null;
          }
          agendarReconexao();
        };
      } catch {
        // Falha ao obter o ticket (rede/backend indisponível) — mesmo
        // tratamento de backoff, sem propagar exceção para o componente.
        agendarReconexao();
      }
    };

    conectar();

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };
    // `customerHeaders` é memoizado no `useTenantScope` — só muda junto com
    // `scopeKey`, então não religa o efeito a cada render.
  }, [accessToken, deferred, scopeKey, customerHeaders]);

  return (
    <PersonaGruposContext.Provider value={state}>
      {children}
    </PersonaGruposContext.Provider>
  );
}

export function usePersonaGruposContext() {
  const ctx = useContext(PersonaGruposContext);
  if (!ctx) {
    throw new Error("usePersonaGruposContext must be used within PersonaGruposProvider");
  }
  return ctx;
}

/** Wrapper de rota — mesmo padrão de `RequirePhase` (ReviewGuard.tsx). */
export function PersonaGruposRouteProvider() {
  return (
    <PersonaGruposProvider>
      <Outlet />
    </PersonaGruposProvider>
  );
}
