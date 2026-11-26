import type { MockResourceState } from '@/hooks/use-mock-resource';
import type {
  DashboardKpis,
  MrrPoint,
  AiCostPoint,
  InfraCostPoint,
} from '@/mocks/dashboard-mock-data';
import useFetch from '@/hooks/use-fetch';

// Tela de dashboard global (tab=dashboard, mjv-admin). Consome o endpoint agregador
// real `GET /app/admin/dashboard` numa única chamada e devolve o shape canônico
// `{ data, loading, error }` que o `AdminDashboard` já espera.
//
// O backend responde em camelCase (convenção Nest). As séries têm campos neutros
// (month/value/date/actual/forecast) — consumidas direto. Só `kpis` é remapeado
// para snake_case na borda (mapKpis), mesmo padrão de mapOverdueInvoice.

const DASHBOARD_PATH = '/app/admin/dashboard';

interface DashboardKpisApi {
  activeClients: number;
  trialClients: number;
  pausedClients: number;
  mrrBrl: number;
  mrrChangePct: number;
  aiCostBrl: number;
  aiCostPctOfMrr: number;
  marginBrl: number;
  marginPct: number;
}

interface DashboardOverviewApi {
  kpis: DashboardKpisApi;
  mrrSeries: MrrPoint[];
  aiCostSeries: AiCostPoint[];
  infraCostSeries: InfraCostPoint[];
}

export interface AdminDashboardData {
  kpis: DashboardKpis;
  mrr: MrrPoint[];
  ai: AiCostPoint[];
  infra: InfraCostPoint[];
}

/** Mapeia os KPIs da API (camelCase) para o `DashboardKpis` da UI (snake_case). */
export function mapKpis(k: DashboardKpisApi): DashboardKpis {
  return {
    active_clients: k.activeClients,
    trial_clients: k.trialClients,
    paused_clients: k.pausedClients,
    mrr_brl: k.mrrBrl,
    mrr_change_pct: k.mrrChangePct,
    ai_cost_brl: k.aiCostBrl,
    ai_cost_pct_of_mrr: k.aiCostPctOfMrr,
    margin_brl: k.marginBrl,
    margin_pct: k.marginPct,
  };
}

export function useAdminDashboard(): { useData(): MockResourceState<AdminDashboardData> } {
  const mapperFn = (res: DashboardOverviewApi): AdminDashboardData => ({
    kpis: mapKpis(res.kpis),
    mrr: res.mrrSeries,
    ai: res.aiCostSeries,
    infra: res.infraCostSeries,
  });

  const useData = () =>
    useFetch<AdminDashboardData, DashboardOverviewApi>(DASHBOARD_PATH, mapperFn);

  return { useData };
}
