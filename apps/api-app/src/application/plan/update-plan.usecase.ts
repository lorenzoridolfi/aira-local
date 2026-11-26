import { Injectable, Inject } from '@nestjs/common';
import { PlanRepository, PLAN_REPOSITORY } from '../../domain/plan/plan.repository';
import { PlanNotFoundError } from '../../domain/plan/plan.errors';
import type { PlanProps } from '../../domain/plan/plan.entity';

export interface UpdatePlanInput {
  id: string;
  name?: string;
  seats?: number;
  tokens?: number;
  storageGb?: number;
  trialDays?: number | null;
  monthlyPrice?: number | null;
  yearlyPrice?: number | null;
  actorName?: string;
  actorRole?: string;
}

export type UpdatePlanResult = PlanProps & { isTrial: boolean };

/**
 * Edita os limites e preços de um plano. Só grava a linha do plano: desde a
 * spec `ferramentas-so-no-tenant` (30/09/2026) o plano não carrega ferramenta,
 * então não há teto nem propagação para tenants e usuários.
 *
 * `actorName`/`actorRole` seguem aceitos no input (o controller os repassa) e
 * não são usados aqui: eram da auditoria da propagação.
 */
@Injectable()
export class UpdatePlanUseCase {
  constructor(
    @Inject(PLAN_REPOSITORY) private readonly planRepo: PlanRepository,
  ) {}

  async execute(input: UpdatePlanInput): Promise<UpdatePlanResult> {
    const { id, actorName: _actorName, actorRole: _actorRole, ...fields } = input;
    const plan = await this.planRepo.findById(id);
    if (!plan) throw new PlanNotFoundError();

    plan.update(fields);

    await this.planRepo.save(plan);
    return { ...plan.toProps(), isTrial: plan.isTrial };
  }
}
