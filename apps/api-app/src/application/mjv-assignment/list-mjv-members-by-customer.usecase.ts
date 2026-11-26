import { Inject, Injectable } from '@nestjs/common';
import { MJV_ASSIGNMENT_REPOSITORY, type MjvAssignmentRepository, type MjvAssignmentWithMember } from '../../domain/mjv-assignment/mjv-assignment.repository';
import { CUSTOMER_ACCOUNT_REPOSITORY, type CustomerAccountRepository } from '../../domain/customer/customer-account.repository';
import { CustomerForAssignmentNotFoundError } from '../../domain/mjv-assignment/mjv-assignment.errors';

export interface ListMjvMembersByCustomerInput {
  customerId: string;
}

@Injectable()
export class ListMjvMembersByCustomerUseCase {
  constructor(
    @Inject(MJV_ASSIGNMENT_REPOSITORY) private readonly assignmentRepo: MjvAssignmentRepository,
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY) private readonly customerRepo: CustomerAccountRepository,
  ) {}

  async execute(input: ListMjvMembersByCustomerInput): Promise<MjvAssignmentWithMember[]> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerForAssignmentNotFoundError();
    return this.assignmentRepo.findAllByCustomer(input.customerId);
  }
}
