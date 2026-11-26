import { Injectable, Inject } from '@nestjs/common';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import type { CustomerAccountProps } from '../../domain/customer/customer-account.entity';

export interface EnableCustomerInput {
  customerId: string;
}

@Injectable()
export class EnableCustomerUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
  ) {}

  async execute(input: EnableCustomerInput): Promise<CustomerAccountProps> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    // Idempotente, como o disable: só o pausado tem o que reativar.
    if (customer.status !== 'disabled') {
      return customer.toProps();
    }

    customer.enable();
    await this.customerRepo.enableWithUsers(input.customerId, customer.status);
    return customer.toProps();
  }
}
