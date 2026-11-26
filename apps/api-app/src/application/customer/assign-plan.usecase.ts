import { Injectable, Inject } from '@nestjs/common';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import type { CustomerAccountProps } from '../../domain/customer/customer-account.entity';
import { PlanRepository, PLAN_REPOSITORY } from '../../domain/plan/plan.repository';
import { PlanNotFoundError } from '../../domain/plan/plan.errors';

export interface AssignPlanInput {
  customerId: string;
  planId: string;
}

@Injectable()
export class AssignPlanUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(PLAN_REPOSITORY)
    private readonly planRepo: PlanRepository,
  ) {}

  /**
   * Troca o plano do cliente — e só isso (spec `ferramentas-so-no-tenant`,
   * FT-08). O plano não carrega ferramenta: trocar de plano não escreve no
   * `tools_enabled` do cliente nem nas flags dos membros e das atribuições MJV.
   * Até 30/09/2026 a troca capava os três pelo plano novo (`capTenantMembers`).
   */
  async execute(input: AssignPlanInput): Promise<CustomerAccountProps> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    const plan = await this.planRepo.findById(input.planId);
    if (!plan) throw new PlanNotFoundError();

    customer.assignPlan(input.planId);
    await this.customerRepo.save(customer);

    return customer.toProps();
  }
}
