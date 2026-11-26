import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { mapKpis, useAdminDashboard } from './use-admin-dashboard';
import { apiFetch } from '@/lib/api';

// Mocka o módulo de API: queremos inspecionar/controlar a chamada do apiFetch.
vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));

// O token nasce null (como no AuthProvider real) e só é preenchido async;
// usamos uma var mutável p/ simular esse preenchimento entre rerenders.
let token: string | null = null;
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: token }),
}));

const apiFetchMock = vi.mocked(apiFetch);

function overviewEnvelope() {
  return {
    kpis: {
      activeClients: 2,
      trialClients: 1,
      pausedClients: 1,
      mrrBrl: 64_200,
      mrrChangePct: 12,
      aiCostBrl: 21_680,
      aiCostPctOfMrr: 33.8,
      marginBrl: 42_520,
      marginPct: 66.2,
    },
    mrrSeries: [{ month: 'jan', value: 1000 }],
    aiCostSeries: [{ date: '2026-01-01', value: 200 }],
    infraCostSeries: [{ date: '2026-01-01', value: 50 }],
  };
}

describe('mapKpis', () => {
  it('mapeia os KPIs camelCase (API) para snake_case (DashboardKpis)', () => {
    const mapped = mapKpis({
      activeClients: 2,
      trialClients: 1,
      pausedClients: 1,
      mrrBrl: 64_200,
      mrrChangePct: 12,
      aiCostBrl: 21_680,
      aiCostPctOfMrr: 33.8,
      marginBrl: 42_520,
      marginPct: 66.2,
    });

    expect(mapped).toEqual({
      active_clients: 2,
      trial_clients: 1,
      paused_clients: 1,
      mrr_brl: 64_200,
      mrr_change_pct: 12,
      ai_cost_brl: 21_680,
      ai_cost_pct_of_mrr: 33.8,
      margin_brl: 42_520,
      margin_pct: 66.2,
    });
  });
});

describe('useAdminDashboard', () => {
  beforeEach(() => {
    token = null;
    apiFetchMock.mockReset();
    apiFetchMock.mockResolvedValue(overviewEnvelope());
  });

  it('nao chama apiFetch enquanto o accessToken e null', () => {
    renderHook(() => useAdminDashboard().useData());

    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('busca apos o token chegar (rerender), preenche data em snake_case e zera loading', async () => {
    const { result, rerender } = renderHook(() => useAdminDashboard().useData());

    // token ainda null: sem chamada, loading inicial true
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeNull();

    // o token chega async e forcamos o rerender (efeito reroda por accessToken nas deps)
    token = 'fake-token';
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));

    // url e token corretos
    expect(apiFetchMock.mock.calls[0][0]).toBe('/app/admin/dashboard');
    expect(apiFetchMock.mock.calls[0][1]).toEqual({ token: 'fake-token' });

    await waitFor(() => expect(result.current.data).not.toBeNull());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // kpis remapeados para snake_case via mapKpis
    expect(result.current.data?.kpis).toEqual({
      active_clients: 2,
      trial_clients: 1,
      paused_clients: 1,
      mrr_brl: 64_200,
      mrr_change_pct: 12,
      ai_cost_brl: 21_680,
      ai_cost_pct_of_mrr: 33.8,
      margin_brl: 42_520,
      margin_pct: 66.2,
    });

    // series mapeadas para as chaves da UI (mrr/ai/infra)
    expect(result.current.data?.mrr).toEqual([{ month: 'jan', value: 1000 }]);
    expect(result.current.data?.ai).toEqual([{ date: '2026-01-01', value: 200 }]);
    expect(result.current.data?.infra).toEqual([{ date: '2026-01-01', value: 50 }]);

    expect(result.current.error).toBeNull();
  });
});
