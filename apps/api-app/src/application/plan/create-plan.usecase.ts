import { Injectable, Inject } from '@nestjs/common';
import { Plan } from '../../domain/plan/plan.entity';
import { PlanRepository, PLAN_REPOSITORY } from '../../domain/plan/plan.repository';

export interface CreatePlanInput {
  name: string;
  seats: number;
  tokens: number;
  storageGb: number;
  trialDays?: number;
  monthlyPrice?: number;
  yearlyPrice?: number;
}

export interface CreatePlanOutput {
  id: string;
}

@Injectable()
export class CreatePlanUseCase {
  constructor(
    @Inject(PLAN_REPOSITORY) private readonly planRepo: PlanRepository,
  ) {}

  async execute(input: CreatePlanInput): Promise<CreatePlanOutput> {
    const plan = Plan.create(input);
    await this.planRepo.save(plan);
    return { id: plan.id };
  }
}
