import { Inject, Injectable } from '@nestjs/common';
import type { CustomerMemberProps } from '../../domain/customer-member/customer-member.entity';
import { CUSTOMER_MEMBER_REPOSITORY, type CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';

export interface ListCustomerMembersInput {
  customerId: string;
}

@Injectable()
export class ListCustomerMembersUseCase {
  constructor(
    @Inject(CUSTOMER_MEMBER_REPOSITORY) private readonly repo: CustomerMemberRepository,
  ) {}

  async execute(input: ListCustomerMembersInput): Promise<CustomerMemberProps[]> {
    const members = await this.repo.findAllByTenant(input.customerId);
    return members.map((m) => m.toProps());
  }
}
