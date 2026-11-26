import { Module } from '@nestjs/common';
import { OverdueInvoicesController } from './overdue-invoices.controller';
import { ListOverdueInvoicesUseCase } from '../../../application/overdue-invoice/list-overdue-invoices.usecase';
import { OVERDUE_INVOICE_REPOSITORY } from '../../../domain/overdue-invoice/overdue-invoice.repository';
import { MockOverdueInvoiceRepository } from '../../../infrastructure/persistence/overdue-invoice/mock-overdue-invoice.repository';

@Module({
  controllers: [OverdueInvoicesController],
  providers: [
    ListOverdueInvoicesUseCase,
    // @mock — trocar useClass por PrismaOverdueInvoiceRepository quando o model existir.
    { provide: OVERDUE_INVOICE_REPOSITORY, useClass: MockOverdueInvoiceRepository },
  ],
})
export class OverdueInvoicesModule {}
