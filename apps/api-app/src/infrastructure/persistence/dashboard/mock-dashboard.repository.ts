import { Injectable } from '@nestjs/common';
import type {
  AiCostPoint,
  DashboardKpis,
  DashboardOverview,
  InfraCostPoint,
  MrrPoint,
} from '../../../domain/dashboard/dashboard-overview';
import type { DashboardRepository } from '../../../domain/dashboard/dashboard.repository';

// @mock — KPIs/consumo/billing globais ainda NÃO existem no Prisma (sem models de
// faturamento/uso agregado). Substituir por um PrismaDashboardRepository quando os
// models existirem; o contrato (getOverview → DashboardOverview) não muda.
// Porte de MOCK_DASHBOARD_KPIS/MOCK_MRR_SERIES/MOCK_AI_COST_SERIES/MOCK_INFRA_COST_SERIES
// (apps/web/src/mocks/dashboard-mock-data.ts), em camelCase.

const MOCK_KPIS: DashboardKpis = {
  activeClients: 2,
  trialClients: 1,
  pausedClients: 1,
  mrrBrl: 64_200,
  mrrChangePct: 12,
  aiCostBrl: 21_680,
  aiCostPctOfMrr: 33.8,
  marginBrl: 42_520,
  marginPct: 66.2,
};

const MOCK_MRR_SERIES: MrrPoint[] = [
  { month: 'mai/2025', value: 24_000 },
  { month: 'jun/2025', value: 28_500 },
  { month: 'jul/2025', value: 32_000 },
  { month: 'ago/2025', value: 36_400 },
  { month: 'set/2025', value: 41_200 },
  { month: 'out/2025', value: 45_800 },
  { month: 'nov/2025', value: 48_300 },
  { month: 'dez/2025', value: 51_700 },
  { month: 'jan/2026', value: 54_900 },
  { month: 'fev/2026', value: 57_400 },
  { month: 'mar/2026', value: 60_100 },
  { month: 'abr/2026', value: 64_200 },
];

// 6 meses fechados + mês corrente (boundary, com ambos os campos para emendar
// visualmente actual→forecast) + 2 meses projetados.
const MOCK_INFRA_COST_SERIES: InfraCostPoint[] = [
  { month: 'nov/2025', actual: 7_800 },
  { month: 'dez/2025', actual: 8_400 },
  { month: 'jan/2026', actual: 9_100 },
  { month: 'fev/2026', actual: 10_200 },
  { month: 'mar/2026', actual: 11_500 },
  { month: 'abr/2026', actual: 12_300, forecast: 12_300 },
  { month: 'mai/2026', forecast: 13_100 },
  { month: 'jun/2026', forecast: 14_000 },
  { month: 'jul/2026', forecast: 15_200 },
];

// Determinístico (sin), igual ao gerador do front — 28 dias do mês corrente.
const MOCK_AI_COST_SERIES: AiCostPoint[] = Array.from({ length: 28 }, (_, i) => {
  const day = String(i + 1).padStart(2, '0');
  const base = 600 + i * 12;
  const noise = Math.sin(i * 0.7) * 180;
  return { date: `2026-04-${day}`, value: Math.max(200, Math.round(base + noise)) };
});

const MOCK_OVERVIEW: DashboardOverview = {
  kpis: MOCK_KPIS,
  mrrSeries: MOCK_MRR_SERIES,
  aiCostSeries: MOCK_AI_COST_SERIES,
  infraCostSeries: MOCK_INFRA_COST_SERIES,
};

@Injectable()
export class MockDashboardRepository implements DashboardRepository {
  async getOverview(): Promise<DashboardOverview> {
    return MOCK_OVERVIEW;
  }
}
