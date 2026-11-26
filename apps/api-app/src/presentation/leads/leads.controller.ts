import { Controller, Headers, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { ValidationError } from '../../domain/errors/domain-error';
import { CreateLeadUseCase } from '../../application/lead/create-lead.usecase';
import { CreateLeadSchema } from './dto/create-lead.dto';

@Controller('leads')
@UseGuards(RolesGuard)
@Roles('mjv-admin', 'mjv-member', 'customer-admin', 'customer-member')
export class LeadsController {
  constructor(private readonly createLead: CreateLeadUseCase) {}

  @Post()
  @HttpCode(201)
  async create(
    @Req() req: Request,
    @Headers('x-tenant-id') tenantId: string,
    @Headers('x-user-sub') userSub: string,
  ) {
    const parsed = CreateLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }

    return this.createLead.execute({
      tenantId,
      name: parsed.data.name,
      email: parsed.data.email,
      sessionId: parsed.data.sessionId,
      sourceType: parsed.data.sourceType,
      createdBySub: userSub ?? null,
    });
  }
}
