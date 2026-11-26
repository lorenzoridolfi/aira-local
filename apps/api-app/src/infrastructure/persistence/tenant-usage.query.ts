import type {
  PaginatedResult,
  TenantUsageQuery,
  TenantUsageRowProps,
} from '../../domain/tenant-usage';

/**
 * Helper PURO de paginação/ordenação/filtro do read model de uso por cliente.
 *
 * Assume que `rows` já vem filtrado por `status`/`search` (feito no SQL).
 * Aplica, nesta ordem: filtro `onlyIssues`, ordenação, total e slice de página.
 *
 * Não muta o array de entrada e não usa fontes não determinísticas
 * (`Date.now`, `Math.random`).
 */
export function applyUsageQuery(
  rows: TenantUsageRowProps[],
  query: TenantUsageQuery,
): PaginatedResult<TenantUsageRowProps> {
  // 1. onlyIssues — mantém apenas linhas "com problema".
  let list = query.onlyIssues ? rows.filter(isIssueRow) : rows.slice();

  // 2. Ordenação (cópia já garantida acima; não mutamos `rows`).
  list = sortRows(list, query);

  // 3. total = comprimento APÓS onlyIssues, antes do slice.
  const total = list.length;

  // 4. Paginação.
  const skip = (query.page - 1) * query.limit;
  const take = query.limit;
  const data = list.slice(skip, skip + take);

  return { data, total };
}

function isIssueRow(r: TenantUsageRowProps): boolean {
  const hasInadimplencia =
    r.status === 'pausado' && r.paused_reason === 'inadimplencia';
  const hasNegativeMargin = r.margin_brl < 0 && r.status !== 'trial';
  const hasFailedPayment =
    r.payment_status === 'overdue' || r.payment_status === 'card_declined';
  return hasInadimplencia || hasNegativeMargin || hasFailedPayment;
}

function sortRows(
  list: TenantUsageRowProps[],
  query: TenantUsageQuery,
): TenantUsageRowProps[] {
  // Decorate-sort-undecorate com índice como tie-break => ordenação ESTÁVEL,
  // independente da estabilidade do sort do engine.
  const indexed = list.map((row, index) => ({ row, index }));

  if (query.sort) {
    const key = query.sort;
    const factor = query.dir === 'asc' ? 1 : -1;
    indexed.sort((a, b) => {
      const diff = (a.row[key] - b.row[key]) * factor;
      return diff === 0 ? a.index - b.index : diff;
    });
  } else {
    // Sem sort explícito: created_at DESC.
    indexed.sort((a, b) => {
      const ta = new Date(a.row.created_at).getTime();
      const tb = new Date(b.row.created_at).getTime();
      const diff = tb - ta;
      return diff === 0 ? a.index - b.index : diff;
    });
  }

  return indexed.map((entry) => entry.row);
}
