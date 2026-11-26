import { Injectable } from '@nestjs/common';
import type { OverdueInvoice } from '../../../domain/overdue-invoice/overdue-invoice';
import type {
  OverdueInvoiceQuery,
  OverdueInvoiceRepository,
  PaginatedResult,
} from '../../../domain/overdue-invoice/overdue-invoice.repository';

// @mock — faturas vencidas ainda NÃO existem no Prisma (não há model).
// Substituir por um PrismaOverdueInvoiceRepository quando o model existir; o contrato
// (findInvoices → { data, total }) é idêntico ao de uma query skip/take + count.
// Porte de MOCK_OVERDUE_INVOICES (apps/web/src/mocks/dashboard-mock-data.ts), camelCase.
const MOCK_OVERDUE_INVOICES: OverdueInvoice[] = [
  { id: 'INV-2026-04-ML', tenantId: 'tenant-mundo-livre', tenantName: 'Mundo Livre', amountBrl: 1200, dueDate: '2026-04-15', daysOverdue: 14 },
  { id: 'INV-2026-03-ML', tenantId: 'tenant-mundo-livre', tenantName: 'Mundo Livre', amountBrl: 1200, dueDate: '2026-03-15', daysOverdue: 45 },
  { id: 'INV-2026-04-VIBRA', tenantId: 'tenant-vibra', tenantName: 'Vibra', amountBrl: 4500, dueDate: '2026-04-26', daysOverdue: 3 },
  { id: 'INV-2026-04-MGLU', tenantId: 'tenant-magalu', tenantName: 'Magalu', amountBrl: 18000, dueDate: '2026-04-12', daysOverdue: 17 },
  { id: 'INV-2026-04-LOCZ', tenantId: 'tenant-localiza', tenantName: 'Localiza', amountBrl: 9800, dueDate: '2026-04-20', daysOverdue: 9 },
  { id: 'INV-2026-04-GLBO', tenantId: 'tenant-globo', tenantName: 'Globo', amountBrl: 32000, dueDate: '2026-04-25', daysOverdue: 4 },
  { id: 'INV-2026-04-NTRA', tenantId: 'tenant-natura', tenantName: 'Natura', amountBrl: 6400, dueDate: '2026-04-22', daysOverdue: 7 },
  { id: 'INV-2026-04-BB', tenantId: 'tenant-bb', tenantName: 'Banco do Brasil', amountBrl: 24500, dueDate: '2026-04-10', daysOverdue: 19 },
  { id: 'INV-2026-04-CA', tenantId: 'tenant-ca', tenantName: 'C&A', amountBrl: 5200, dueDate: '2026-04-27', daysOverdue: 2 },
  { id: 'INV-2026-04-NUBK', tenantId: 'tenant-nubank', tenantName: 'Nubank', amountBrl: 22000, dueDate: '2026-04-18', daysOverdue: 11 },
  { id: 'INV-2026-04-RNNR', tenantId: 'tenant-renner', tenantName: 'Renner', amountBrl: 8700, dueDate: '2026-04-23', daysOverdue: 6 },
  { id: 'INV-2026-03-NTRA', tenantId: 'tenant-natura', tenantName: 'Natura', amountBrl: 6400, dueDate: '2026-03-22', daysOverdue: 38 },
  { id: 'INV-2026-04-AMBV', tenantId: 'tenant-ambev', tenantName: 'Ambev', amountBrl: 41300, dueDate: '2026-04-08', daysOverdue: 21 },
  { id: 'INV-2026-04-IGUI', tenantId: 'tenant-iguatemi', tenantName: 'Iguatemi', amountBrl: 7900, dueDate: '2026-04-26', daysOverdue: 3 },
];

// Ordenação por daysOverdue desc (mais vencida primeiro).
const SORTED_INVOICES = [...MOCK_OVERDUE_INVOICES].sort(
  (a, b) => b.daysOverdue - a.daysOverdue,
);

@Injectable()
export class MockOverdueInvoiceRepository implements OverdueInvoiceRepository {
  async findInvoices({ page, limit }: OverdueInvoiceQuery): Promise<PaginatedResult<OverdueInvoice>> {
    const start = (page - 1) * limit;
    const data = SORTED_INVOICES.slice(start, start + limit);
    return { data, total: SORTED_INVOICES.length };
  }
}
