import { Controller, Get, Post, Patch, HttpCode, Req, UseGuards, Param } from '@nestjs/common';
import type { Request } from 'express';
import { Roles, RolesGuard } from '../../../common/guards/roles.guard';
import { CreatePlanUseCase } from '../../../application/plan/create-plan.usecase';
import { ListPlansUseCase } from '../../../application/plan/list-plans.usecase';
import { UpdatePlanUseCase } from '../../../application/plan/update-plan.usecase';
import { CreatePlanSchema } from './dto/create-plan.dto';
import { UpdatePlanSchema } from './dto/update-plan.dto';
import { ValidationError } from '../../../domain/errors';

@Controller('admin/plans')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class PlansController {
  constructor(
    private readonly createPlan: CreatePlanUseCase,
    private readonly listPlans: ListPlansUseCase,
    private readonly updatePlan: UpdatePlanUseCase,
  ) {}

  @Get()
  @HttpCode(200)
  async list() {
    return this.listPlans.execute();
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: Request) {
    const parsed = CreatePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    return this.createPlan.execute(parsed.data);
  }

  /**
   * Grava só a linha do plano: o plano não carrega ferramenta (spec
   * `ferramentas-so-no-tenant`, 30/09/2026), e editar não propaga nada para
   * tenants nem usuários. Um `featureFlags` que chegue no corpo é descartado
   * pelo zod.
   */
  @Patch(':id')
  @HttpCode(200)
  async update(@Param('id') id: string, @Req() req: Request) {
    const parsed = UpdatePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
    }
    const user = (req as Request & { user?: { name?: string; roles?: string[] } }).user;
    return this.updatePlan.execute({
      id,
      ...parsed.data,
      actorName: user?.name,
      actorRole: user?.roles?.find((r) => r.startsWith('mjv-')),
    });
  }
}
