import type { OverdueInvoice } from './overdue-invoice';

export interface PaginatedResult<T> {
  data: T[];
  total: number;
}

export interface OverdueInvoiceQuery {
  page: number;
  limit: number;
}

export interface OverdueInvoiceRepository {
  findInvoices(query: OverdueInvoiceQuery): Promise<PaginatedResult<OverdueInvoice>>;
}

export const OVERDUE_INVOICE_REPOSITORY = Symbol('OverdueInvoiceRepository');
