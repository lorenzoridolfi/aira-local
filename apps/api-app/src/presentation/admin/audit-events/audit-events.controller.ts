import { Controller, Get, HttpCode, Query, UseGuards } from '@nestjs/common';

import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { ListAuditEventsUseCase } from '../../../application/audit-event/list-audit-events.usecase';
import { ListAuditEventsSchema } from './dto/list-audit-events.dto';
import { ValidationError } from '../../../domain/errors';

@Controller('admin/audit-events')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class AuditEventsController {
  constructor(private readonly listAuditEvents: ListAuditEventsUseCase) {}

  @Get()
  @HttpCode(200)
  async list(@Query() query: Record<string, string>) {
    const parsed = ListAuditEventsSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }
    return this.listAuditEvents.execute(parsed.data);
  }
}
