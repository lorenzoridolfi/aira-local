import { Injectable, Inject } from '@nestjs/common';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import type { CustomerAccountProps } from '../../domain/customer/customer-account.entity';

export interface DisableCustomerInput {
  customerId: string;
}

@Injectable()
export class DisableCustomerUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
  ) {}

  async execute(input: DisableCustomerInput): Promise<CustomerAccountProps> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    // Idempotent: if already disabled, just return current state
    if (customer.status === 'disabled') {
      return customer.toProps();
    }

    customer.disable();
    await this.customerRepo.disableWithUsers(input.customerId);
    return customer.toProps();
  }
}
