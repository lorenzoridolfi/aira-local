import { Controller, Get, HttpCode, Query, UseGuards } from '@nestjs/common';

import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { ListOverdueInvoicesUseCase } from '../../../application/overdue-invoice/list-overdue-invoices.usecase';
import { ListOverdueInvoicesSchema } from './dto/list-overdue-invoices.dto';
import { ValidationError } from '../../../domain/errors';

@Controller('admin/overdue-invoices')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class OverdueInvoicesController {
  constructor(private readonly listOverdueInvoices: ListOverdueInvoicesUseCase) {}

  @Get()
  @HttpCode(200)
  async list(@Query() query: Record<string, string>) {
    const parsed = ListOverdueInvoicesSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }
    return this.listOverdueInvoices.execute(parsed.data);
  }
}
