import { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback, type ReactNode } from 'react';
import { useAuth, useIsMJV } from '@/providers/AuthProvider';
import type { Plan } from '@/features/settings/lib/plans-services-storage';
import { DEFAULT_BILLING_SETTINGS, type BillingSettings } from '@/features/settings/lib/plans-services-storage';

export interface CreatePlanInput {
  name: string;
  seats: number;
  tokens: number;
  storageGb: number;
  trialDays?: number;
  monthlyPrice?: number;
  yearlyPrice?: number;
}

export interface UpdatePlanInput {
  name?: string;
  seats?: number;
  tokens?: number;
  storageGb?: number;
  trialDays?: number | null;
  monthlyPrice?: number;
  yearlyPrice?: number;
}

const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const adminBase = `${apiBase}/app`;

interface ApiPlan {
  id: string;
  name: string;
  seats: number;
  tokens: number;
  storageGb: number;
  trialDays: number | null;
  isTrial: boolean;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A mensagem que o backend mandou, ou uma genérica com o status.
 *
 * O `DomainExceptionFilter` do api-app responde `{ code, message }`; erro de
 * infraestrutura não responde JSON nenhum. O `catch` cobre o segundo caso sem
 * esconder o primeiro — e nunca devolve string vazia, que viraria um toast mudo.
 */
async function mensagemDeErro(res: Response): Promise<string> {
  try {
    const corpo = (await res.json()) as { message?: string };
    if (corpo?.message) return corpo.message;
  } catch {
    // Resposta sem JSON — cai na mensagem genérica.
  }
  return `A operação falhou (HTTP ${res.status}). Tente novamente.`;
}

function apiPlanToLocal(p: ApiPlan): Plan {
  return {
    id: p.id as Plan['id'],
    title: p.name,
    assentos: p.seats,
    tokens: p.tokens,
    storage: p.storageGb,
    monthlyPrice: p.monthlyPrice ?? 0,
    yearlyPrice: p.yearlyPrice ?? 0,
    active: true,
  };
}

export interface UsePlans {
  plans: Plan[];
  billing: BillingSettings;
  loading: boolean;
  /**
   * Carrega o catálogo de planos sob demanda (uma vez por sessão). Telas que
   * dependem de `plans`/`billing` devem chamar isso quando aparecem, em vez de
   * o provider buscar no login. Idempotente: chamadas concorrentes não geram
   * fetches duplicados. No-op para usuários não-MJV.
   */
  ensureLoaded: () => void;
  createPlan: (input: CreatePlanInput) => Promise<{ id: string } | undefined>;
  /**
   * ⚠️ **Lança** quando o servidor recusa. Antes engolia a falha em silêncio, e
   * a tela fechava dizendo que deu certo. Quem chama precisa tratar.
   */
  updatePlan: (id: string, data: UpdatePlanInput) => Promise<void>;
  reload: () => void;
}

type PlansContextValue = UsePlans;

const PlansContext = createContext<PlansContextValue | null>(null);

export function PlansProvider({ children }: { children: ReactNode }) {
  const { accessToken } = useAuth();
  // Catálogo de planos é endpoint admin: só staff MJV (mjv-admin/mjv-member)
  // pode buscá-lo. customer-* nunca atinge `/app/admin/plans`.
  const isMjv = useIsMJV();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(false);
  // Garante uma única busca por sessão e evita fetches concorrentes quando
  // várias telas pedem o catálogo ao mesmo tempo (ex.: aba + modal).
  const loadedRef = useRef(false);
  const inflightRef = useRef(false);

  const authHeaders = useCallback(
    () => ({ Authorization: `Bearer ${accessToken ?? ''}` }),
    [accessToken],
  );

  const load = useCallback(async () => {
    if (!accessToken || !isMjv) return;
    inflightRef.current = true;
    setLoading(true);
    try {
      const res = await fetch(`${adminBase}/admin/plans`, { headers: authHeaders() });
      if (res.ok) {
        const data = (await res.json()) as ApiPlan[];
        setPlans(data.map(apiPlanToLocal));
        loadedRef.current = true;
      }
    } catch {
      // Mantém estado anterior em caso de falha de rede.
    } finally {
      inflightRef.current = false;
      setLoading(false);
    }
  }, [accessToken, isMjv, authHeaders]);

  // Dispara `load` sem esperar o resultado. A rejeição é tratada aqui porque os
  // chamadores são callbacks sync (ou não devem bloquear no reload): `load` já
  // absorve falhas de rede no próprio catch, então o catch abaixo só existe para
  // que uma rejeição residual não vire unhandled rejection.
  const startLoad = useCallback(() => {
    load().catch(() => {
      // Falha já tratada dentro de `load`; nada a propagar.
    });
  }, [load]);

  // Carregamento sob demanda: dispara o fetch só na primeira vez que uma tela
  // que precisa do catálogo aparece. Sem auto-load no login.
  const ensureLoaded = useCallback(() => {
    if (loadedRef.current || inflightRef.current) return;
    startLoad();
  }, [startLoad]);

  // Troca de sessão (logout/login) invalida o catálogo carregado para que a
  // próxima tela que precise de planos refaça o fetch com o token corrente.
  useEffect(() => {
    loadedRef.current = false;
    setPlans([]);
  }, [accessToken]);

  const createPlan = useCallback(
    async (input: CreatePlanInput): Promise<{ id: string } | undefined> => {
      const res = await fetch(`${adminBase}/admin/plans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const created = (await res.json()) as { id: string };
        startLoad();
        return created;
      }
      return undefined;
    },
    [authHeaders, startLoad],
  );

  const updatePlan = useCallback(
    async (id: string, data: UpdatePlanInput): Promise<void> => {
      const res = await fetch(`${adminBase}/admin/plans/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await mensagemDeErro(res));
      startLoad();
    },
    [authHeaders, startLoad],
  );

  const reload = startLoad;

  // Deps = os 2 estados (`plans`, `loading`) + as 3 funções já memoizadas.
  // `billing` é a constante de módulo DEFAULT_BILLING_SETTINGS, fora das deps.
  // `reload` é alias de `startLoad`, mas entra na lista porque é o que o value
  // expõe.
  const value = useMemo(
    () => ({
      plans,
      billing: DEFAULT_BILLING_SETTINGS,
      loading,
      ensureLoaded,
      createPlan,
      updatePlan,
      reload,
    }),
    [plans, loading, ensureLoaded, createPlan, updatePlan, reload],
  );

  return (
    <PlansContext.Provider value={value}>
      {children}
    </PlansContext.Provider>
  );
}

export function usePlansContext(): PlansContextValue {
  const ctx = useContext(PlansContext);
  if (!ctx) throw new Error('usePlansContext must be used within PlansProvider');
  return ctx;
}
