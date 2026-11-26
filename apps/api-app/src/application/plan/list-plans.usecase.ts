import { Injectable, Inject } from '@nestjs/common';
import { PlanRepository, PLAN_REPOSITORY } from '../../domain/plan/plan.repository';
import type { PlanProps } from '../../domain/plan/plan.entity';

@Injectable()
export class ListPlansUseCase {
  constructor(
    @Inject(PLAN_REPOSITORY) private readonly planRepo: PlanRepository,
  ) {}

  async execute(): Promise<(PlanProps & { isTrial: boolean })[]> {
    const plans = await this.planRepo.findAll();
    return plans.map((p) => ({ ...p.toProps(), isTrial: p.isTrial }));
  }
}
