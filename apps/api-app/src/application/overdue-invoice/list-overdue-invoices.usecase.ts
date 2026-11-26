import { Inject, Injectable } from '@nestjs/common';
import {
  OVERDUE_INVOICE_REPOSITORY,
  type OverdueInvoiceRepository,
  type OverdueInvoiceQuery,
} from '../../domain/overdue-invoice/overdue-invoice.repository';
import type { OverdueInvoice } from '../../domain/overdue-invoice/overdue-invoice';

export type ListOverdueInvoicesInput = OverdueInvoiceQuery;

export interface ListOverdueInvoicesOutput {
  data: OverdueInvoice[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ListOverdueInvoicesUseCase {
  constructor(
    @Inject(OVERDUE_INVOICE_REPOSITORY) private readonly repo: OverdueInvoiceRepository,
  ) {}

  async execute(input: ListOverdueInvoicesInput): Promise<ListOverdueInvoicesOutput> {
    const result = await this.repo.findInvoices(input);

    return {
      data: result.data,
      total: result.total,
      page: input.page,
      limit: input.limit,
    };
  }
}
