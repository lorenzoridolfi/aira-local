import { Controller, Get, HttpCode, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';

import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { ValidationError } from '../../../domain/errors';
import { GetInternalUsageUseCase } from '../../../application/internal-usage/get-internal-usage.usecase';
import { GetInternalAuditUseCase } from '../../../application/internal-audit/get-internal-audit.usecase';

const AuditEventsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

@Controller('admin/internals')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class InternalsController {
  constructor(
    private readonly getInternalUsage: GetInternalUsageUseCase,
    private readonly getInternalAudit: GetInternalAuditUseCase,
  ) {}

  // Seção "Consumo" da tela Internos: 6 meses mais atuais de consumo interno MJV.
  @Get('usage')
  @HttpCode(200)
  async usage() {
    return this.getInternalUsage.execute();
  }

  // Seção "Auditoria" da tela Internos: eventos de atores mjv-*, paginados.
  @Get('audit-events')
  @HttpCode(200)
  async auditEvents(@Query() query: Record<string, string>) {
    const parsed = AuditEventsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }
    return this.getInternalAudit.execute(parsed.data);
  }
}
