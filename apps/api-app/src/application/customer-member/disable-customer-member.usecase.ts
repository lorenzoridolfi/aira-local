import { Inject, Injectable } from '@nestjs/common';
import type { CustomerMemberProps } from '../../domain/customer-member/customer-member.entity';
import { CUSTOMER_MEMBER_REPOSITORY, type CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';
import { MemberNotFoundError, MemberNotInTenantError } from '../../domain/customer-member/customer-member.errors';

export interface DisableCustomerMemberInput {
  customerId: string;
  memberId: string;
}

@Injectable()
export class DisableCustomerMemberUseCase {
  constructor(
    @Inject(CUSTOMER_MEMBER_REPOSITORY) private readonly repo: CustomerMemberRepository,
  ) {}

  async execute(input: DisableCustomerMemberInput): Promise<CustomerMemberProps> {
    const member = await this.repo.findById(input.memberId, input.customerId);
    if (!member) throw new MemberNotFoundError();
    if (member.tenantId !== input.customerId) throw new MemberNotInTenantError();

    if (member.status !== 'disabled') {
      member.disable();
      await this.repo.save(member);
    }

    return member.toProps();
  }
}
