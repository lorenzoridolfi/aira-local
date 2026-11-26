import { Controller, Get, HttpCode, Query, UseGuards } from '@nestjs/common';

import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { ListSystemErrorsUseCase } from '../../../application/system-error/list-system-errors.usecase';
import { ListSystemErrorsSchema } from './dto/list-system-errors.dto';
import { ValidationError } from '../../../domain/errors';

@Controller('admin/system-errors')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class SystemErrorsController {
  constructor(private readonly listSystemErrors: ListSystemErrorsUseCase) {}

  @Get()
  @HttpCode(200)
  async list(@Query() query: Record<string, string>) {
    const parsed = ListSystemErrorsSchema.safeParse(query);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Parâmetros inválidos');
    }
    return this.listSystemErrors.execute(parsed.data);
  }
}
