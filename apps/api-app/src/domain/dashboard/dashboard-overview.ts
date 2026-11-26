/**
 * Agregado exibido na tela de dashboard admin (tab=dashboard, mjv-admin).
 * Espelha os tipos do frontend (apps/web/src/mocks/dashboard-mock-data.ts),
 * em camelCase (convenção Nest). As séries usam campos neutros (month/value/
 * date/actual/forecast), idênticos nas duas pontas; só `kpis` é renomeado
 * para snake_case na borda do front (DashboardKpis).
 */

export interface DashboardKpis {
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

export interface MrrPoint {
  month: string;
  value: number;
}

export interface AiCostPoint {
  date: string; // ISO 8601 (YYYY-MM-DD)
  value: number;
}

export interface InfraCostPoint {
  month: string;
  /** Valor real do mês fechado. `undefined` em meses ainda não realizados. */
  actual?: number;
  /** Projeção. `undefined` em meses passados (sem necessidade de projetar). */
  forecast?: number;
}

export interface DashboardOverview {
  kpis: DashboardKpis;
  mrrSeries: MrrPoint[];
  aiCostSeries: AiCostPoint[];
  infraCostSeries: InfraCostPoint[];
}
