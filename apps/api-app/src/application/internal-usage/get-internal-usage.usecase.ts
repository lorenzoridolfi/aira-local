import { Inject, Injectable } from '@nestjs/common';
import {
  SUBSCRIPTION_CYCLE_REPOSITORY,
  type SubscriptionCycleRepository,
} from '../../domain/subscription-cycle/subscription-cycle.repository';
import type { InternalUsageMonth } from '../../domain/internal-usage/internal-usage';

export interface GetInternalUsageOutput {
  items: InternalUsageMonth[];
}

/** A seção Consumo da tela Internos mostra os 6 meses mais atuais. */
const RECENT_MONTHS = 6;

@Injectable()
export class GetInternalUsageUseCase {
  constructor(
    @Inject(SUBSCRIPTION_CYCLE_REPOSITORY)
    private readonly repo: SubscriptionCycleRepository,
  ) {}

  async execute(): Promise<GetInternalUsageOutput> {
    const items = await this.repo.findInternalUsageRecentMonths(RECENT_MONTHS);
    return { items };
  }
}
