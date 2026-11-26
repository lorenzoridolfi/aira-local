import { Inject, Injectable } from '@nestjs/common';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import {
  TENANT_USAGE_REPOSITORY,
  type TenantUsageMonth,
  type TenantUsageRepository,
} from '../../domain/tenant-usage';

export interface GetCustomerUsageHistoryOutput {
  items: TenantUsageMonth[];
}

/** A seção "Consumo" do drill-in mostra os 6 meses mais recentes (como a tela Internos). */
export const CUSTOMER_USAGE_MONTHS = 6;

/**
 * Consumo mensal REAL de um cliente: tokens e custo do ledger `llm_usage_events`
 * (preços de `llm_model_prices` × `USD_BRL_RATE`), personas e entrevistas criadas
 * no schema `personas`.
 */
@Injectable()
export class GetCustomerUsageHistoryUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(TENANT_USAGE_REPOSITORY)
    private readonly usageRepo: TenantUsageRepository,
  ) {}

  async execute(input: { customerId: string }): Promise<GetCustomerUsageHistoryOutput> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();
    const items = await this.usageRepo.findMonthlyUsage(input.customerId, CUSTOMER_USAGE_MONTHS);
    return { items };
  }
}
