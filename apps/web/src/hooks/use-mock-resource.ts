// Hook genérico pra simular um GET de API com mock estático.
// Usado por todos os hooks de painéis mjv-admin enquanto não há backend.
//
// Quando o backend integrar, swap por `useApiResource(endpoint)` com mesmo
// shape de retorno — consumers (`useDashboardKpis`, `useTenantsUsage`, etc.)
// não precisam mudar.

import { useEffect, useState } from 'react';

const FAKE_DELAY_MS = 200;

export interface MockResourceState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

/**
 * Retorna `value` após `FAKE_DELAY_MS` ms num shape canônico
 * `{ data, loading, error }`. `error` fica reservado pro swap pra API
 * (sempre `null` no mock — preserva tipagem).
 *
 * Cuidado: o effect re-roda quando `value` muda de referência. Pra
 * mocks estáticos importados de `MOCK_*`, a referência é estável.
 * Pra slices computadas (ex: `array.slice(0, limit)`), memoize antes
 * ou passe a array completa e fatie no consumer.
 */
export function useMockResource<T>(value: T): MockResourceState<T> {
  const [state, setState] = useState<MockResourceState<T>>({
    data: null,
    loading: true,
    error: null,
  });

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      if (alive) setState({ data: value, loading: false, error: null });
    }, FAKE_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [value]);

  return state;
}
