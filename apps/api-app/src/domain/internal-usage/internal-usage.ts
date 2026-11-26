/**
 * Linha de consumo interno da MJV por mês, exibida na seção "Consumo" da tela
 * Internos (UsageSection em apps/web/src/features/tenants/components/OperationsPanel.tsx).
 * Espelha o `UsageRow` do frontend (apps/web/src/mocks/tenant-detail-mock-data.ts),
 * em camelCase (convenção Nest).
 */
export interface InternalUsageMonth {
  month: string; // ex.: "abr/2026"
  tokens: number;
  costBrl: number;
  personas: number;
  interviews: number;
}
