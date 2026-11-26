import { Injectable, Inject } from '@nestjs/common';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CannotDeleteOwnCustomerError, CustomerNotFoundError } from '../../domain/customer/customer-account.errors';

export interface DeleteCustomerInput {
  customerId: string;
  /** `x-tenant-id` de quem pede: o mjv-admin não exclui o cliente em que mora. */
  actorTenantId?: string;
}

@Injectable()
export class DeleteCustomerUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
  ) {}

  async execute(input: DeleteCustomerInput): Promise<void> {
    if (input.actorTenantId && input.actorTenantId === input.customerId) {
      throw new CannotDeleteOwnCustomerError();
    }
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    await this.customerRepo.softDeleteWithUsers(input.customerId);
  }
}
