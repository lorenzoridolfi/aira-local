import { Inject, Injectable } from '@nestjs/common';
import { MjvAssignment } from '../../domain/mjv-assignment/mjv-assignment.entity';
import type { MjvAssignmentProps } from '../../domain/mjv-assignment/mjv-assignment.entity';
import { MJV_ASSIGNMENT_REPOSITORY, type MjvAssignmentRepository } from '../../domain/mjv-assignment/mjv-assignment.repository';
import { MJV_MEMBER_REPOSITORY, type MjvMemberRepository } from '../../domain/mjv-assignment/mjv-member.repository';
import { CUSTOMER_ACCOUNT_REPOSITORY, type CustomerAccountRepository } from '../../domain/customer/customer-account.repository';
import { MjvMemberNotFoundError, CustomerForAssignmentNotFoundError } from '../../domain/mjv-assignment/mjv-assignment.errors';

export interface AddMjvMemberToCustomerInput {
  customerId: string;
  mjvUserId: string;
}

@Injectable()
export class AddMjvMemberToCustomerUseCase {
  constructor(
    @Inject(MJV_ASSIGNMENT_REPOSITORY) private readonly assignmentRepo: MjvAssignmentRepository,
    @Inject(MJV_MEMBER_REPOSITORY) private readonly memberRepo: MjvMemberRepository,
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY) private readonly customerRepo: CustomerAccountRepository,
  ) {}

  async execute(input: AddMjvMemberToCustomerInput): Promise<MjvAssignmentProps> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerForAssignmentNotFoundError();

    const mjvMember = await this.memberRepo.findById(input.mjvUserId);
    if (!mjvMember) throw new MjvMemberNotFoundError();

    const already = await this.assignmentRepo.existsAssignment(input.mjvUserId, input.customerId);
    if (already) {
      // idempotente — retorna assignment existente sem criar novo
      const existing = await this.assignmentRepo.findAllByCustomer(input.customerId);
      const found = existing.find((a) => a.mjvUserId === input.mjvUserId);
      if (found) {
        const { mjvUser: _, ...props } = found;
        return props;
      }
    }

    const assignment = MjvAssignment.create({ mjvUserId: input.mjvUserId, customerId: input.customerId });
    await this.assignmentRepo.save(assignment);
    return assignment.toProps();
  }
}
