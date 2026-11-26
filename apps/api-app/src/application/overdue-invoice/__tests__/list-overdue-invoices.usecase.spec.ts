import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ListOverdueInvoicesUseCase } from '../list-overdue-invoices.usecase';
import type {
  OverdueInvoiceQuery,
  OverdueInvoiceRepository,
  PaginatedResult,
} from '../../../domain/overdue-invoice/overdue-invoice.repository';
import type { OverdueInvoice } from '../../../domain/overdue-invoice/overdue-invoice';

describe('ListOverdueInvoicesUseCase', () => {
  let useCase: ListOverdueInvoicesUseCase;
  let findInvoices: ReturnType<typeof vi.fn>;
  let repo: OverdueInvoiceRepository;

  beforeEach(() => {
    findInvoices = vi.fn();
    repo = { findInvoices } as OverdueInvoiceRepository;
    useCase = new ListOverdueInvoicesUseCase(repo);
  });

  it('deve repassar a query para repo.findInvoices', async () => {
    const query: OverdueInvoiceQuery = { page: 2, limit: 5 };
    const result: PaginatedResult<OverdueInvoice> = { data: [], total: 0 };
    findInvoices.mockResolvedValue(result);

    await useCase.execute(query);

    expect(findInvoices).toHaveBeenCalledTimes(1);
    expect(findInvoices).toHaveBeenCalledWith(query);
  });

  it('deve ecoar page/limit do input e propagar data/total do repo', async () => {
    const invoices = [
      {
        id: 'INV-2026-04-ML',
        tenantId: 'tenant-mundo-livre',
        tenantName: 'Mundo Livre',
        amountBrl: 1200,
        dueDate: '2026-04-15',
        daysOverdue: 14,
      },
    ] as OverdueInvoice[];
    findInvoices.mockResolvedValue({ data: invoices, total: 14 });

    const output = await useCase.execute({ page: 1, limit: 10 });

    expect(output.data).toBe(invoices);
    expect(output.total).toBe(14);
    expect(output.page).toBe(1);
    expect(output.limit).toBe(10);
  });

  it('caso vazio: data [] e total 0', async () => {
    findInvoices.mockResolvedValue({ data: [], total: 0 });

    const output = await useCase.execute({ page: 1, limit: 10 });

    expect(output.data).toEqual([]);
    expect(output.total).toBe(0);
  });
});
