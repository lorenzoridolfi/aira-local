import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import { useAuth, useIsMjvAdmin } from './AuthProvider';

const STORAGE_KEY = 'currentTenantId';

interface TenantContextValue {
  currentTenantId: string | null;
  setCurrentTenant: (id: string | null) => void;
  isCrossTenant: boolean;
}

const TenantContext = createContext<TenantContextValue | undefined>(undefined);

export function TenantProvider({ children }: { children: React.ReactNode }) {
  const { user, isLoading, refreshForTenant } = useAuth();

  // Backend hoje não retorna tenant_id no JWT — acting tenant vive só em sessionStorage.
  // Customer-* precisa setar via setCurrentTenant (ou via /me futuro). Limpa no logout.
  const initialId = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage.getItem(STORAGE_KEY);
  }, []);

  const [currentTenantId, setCurrentTenantId] = useState<string | null>(initialId);

  // mjv-member com scope: ID atual fora do scope é stale (sessionStorage carregado
  // de outra sessão / role anterior). Para os demais roles, qualquer ID é válido —
  // sem scope explícito, a checagem só roda no mjv-member.
  const isStaleForScope = (id: string): boolean => {
    if (user?.appRole !== 'mjv-member') return false;
    const scope = user.mjvScopeTenants;
    if (!scope) return false;
    return !scope.includes(id);
  };

  useEffect(() => {
    if (!user) {
      /* ⚠ `!user` é AMBÍGUO: é o estado de "deslogou" E o estado NORMAL do boot,
         enquanto o `/auth/refresh` de restauração da sessão está em voo. Limpar
         nos dois destruía o cliente escolhido em TODO mount do AuthProvider —
         F5, link direto e o remount do Fast Refresh em dev.

         E destruía cedo demais para haver recuperação: este efeito é de um
         componente FILHO, e efeito de filho roda ANTES do efeito do pai, então o
         boot do AuthProvider (`refreshForTenant(storedSelectedCustomer())`) lia
         um sessionStorage que esta linha acabara de apagar. O refresh saía sem
         `x-customer-id`, o backend devolvia a baseline do @mjv.com.br (as três
         tools `false`) e a sessão seguia viva, mas sem cliente: sidebar sem as
         tools e home na órbita, com a pessoa ainda logada.

         `isLoading` é o que desempata — ele só vira `false` quando o refresh do
         boot termina (ou imediatamente nas rotas públicas de auth). Logout de
         verdade tem `isLoading === false`, e segue limpando. */
      if (isLoading) return;
      setCurrentTenantId(null);
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(STORAGE_KEY);
      }
      return;
    }
    // Stale guard: se o ID atual está fora do scope (mjv-member trocou de role
    // ou perdeu permissão), limpa antes do bootstrap pra evitar UI travada
    // (TenantSwitcher silenciaria).
    if (currentTenantId && isStaleForScope(currentTenantId)) {
      setCurrentTenantId(null);
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(STORAGE_KEY);
      }
    }
  }, [user, isLoading, currentTenantId]);

  const setCurrentTenant = useCallback(
    (id: string | null) => {
      setCurrentTenantId(id);
      if (typeof window !== 'undefined') {
        if (id === null) {
          window.sessionStorage.removeItem(STORAGE_KEY);
        } else {
          window.sessionStorage.setItem(STORAGE_KEY, id);
        }
      }
      // Re-resolve as feature flags efetivas do cliente selecionado (mjv-*).
      // Força um /auth/refresh com x-customer-id; `null` ⇒ flags vazias.
      // `refreshForTenant` nunca rejeita (401/rede já limpam a sessão lá dentro,
      // sem erro ruidoso); o catch é só a rede contra unhandled rejection.
      refreshForTenant(id).catch(() => {});
    },
    [refreshForTenant],
  );

  const value = useMemo<TenantContextValue>(
    () => ({
      currentTenantId,
      setCurrentTenant,
      isCrossTenant: currentTenantId === null,
    }),
    [currentTenantId, setCurrentTenant],
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenant() {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error('useTenant must be used within a TenantProvider');
  return ctx;
}

export interface TenantScope {
  /**
   * `true` só enquanto o cliente ainda não foi escolhido por quem PRECISA
   * escolher — o `mjv-admin`, que não tem tenant próprio. Consumidores usam
   * isto para adiar o fetch em vez de disparar uma busca sem escopo.
   */
  deferred: boolean;
  /** Headers do cliente atual, ou `undefined` quando não há cliente. */
  customerHeaders: Record<string, string> | undefined;
  /** Chave estável do escopo, para deps de efeito e chaves de deduplicação. */
  scopeKey: string;
}

/**
 * Fonte única de verdade do front sobre o cliente selecionado.
 *
 * ⚠ `deferred` é DELIBERADAMENTE mais estreito que a regra de
 * `useCanUseFeature` (que nega `workspaces` para todo `startsWith('mjv-')` sem
 * cliente): aqui só o `mjv-admin` adia. O `mjv-member` tem escopo de tenants
 * atribuído e os `customer-*` têm tenant próprio — para todos eles a busca sem
 * cliente é legítima e adiar deixaria a tela vazia para sempre. Não amplie.
 *
 * ⚠ `customerHeaders` é AUSENTE (nunca `{ 'x-customer-id': '' }`) quando não há
 * cliente: um `x-customer-id: ""` faz o serviço entrar no ramo "customer
 * selecionado" e resolver o customer DEFAULT em vez de nenhum
 * (ver `features/aira-squad/lib/squad-engine.ts`, ~617). O formato do header é
 * idêntico ao dos helpers de `entrevistas-api.ts` e `squad-engine.ts`.
 */
export function useTenantScope(): TenantScope {
  const { currentTenantId } = useTenant();
  const isMjvAdmin = useIsMjvAdmin();

  // Memoizado: o valor entra em deps de efeito dos consumidores — um objeto
  // novo a cada render os faria refazer fetch em loop.
  return useMemo<TenantScope>(
    () => ({
      deferred: isMjvAdmin && currentTenantId === null,
      customerHeaders: currentTenantId ? { 'x-customer-id': currentTenantId } : undefined,
      scopeKey: currentTenantId ?? '',
    }),
    [isMjvAdmin, currentTenantId],
  );
}
