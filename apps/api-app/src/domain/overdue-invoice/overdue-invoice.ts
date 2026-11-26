/**
 * Fatura vencida exibida no feed "Pagamento (faturas vencidas)" da tela de
 * monitoramento (tab=usage). Espelha o `OverdueInvoiceGlobal` do frontend
 * (apps/web/src/mocks/dashboard-mock-data.ts), em camelCase.
 */
export interface OverdueInvoice {
  id: string;
  tenantId: string;
  tenantName: string;
  amountBrl: number;
  dueDate: string; // ISO 8601 (YYYY-MM-DD)
  daysOverdue: number;
}
