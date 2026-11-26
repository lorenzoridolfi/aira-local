/**
 * Erro de sistema (job que falhou) exibido no feed "Erros de sistema" da tela de
 * monitoramento (tab=usage). Espelha o `FailingJobGlobal` do frontend
 * (apps/web/src/mocks/dashboard-mock-data.ts), em camelCase.
 */
export interface SystemError {
  id: string;
  tenantId: string;
  tenantName: string;
  jobType: string;
  errorMessage: string;
  failedAt: string; // ISO 8601
}
