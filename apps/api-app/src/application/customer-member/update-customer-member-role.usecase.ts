import { Inject, Injectable } from '@nestjs/common';
import type { CustomerMemberProps } from '../../domain/customer-member/customer-member.entity';
import { CUSTOMER_MEMBER_REPOSITORY, type CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';
import {
  LastActiveAdminError,
  MemberNotFoundError,
  MemberNotInTenantError,
  MemberRoleForbiddenError,
} from '../../domain/customer-member/customer-member.errors';

const isMjvRole = (role: string): boolean => role.startsWith('mjv-');

export interface UpdateCustomerMemberRoleInput {
  customerId: string;
  memberId: string;
  role: string;
  callerRole: string;
}

@Injectable()
export class UpdateCustomerMemberRoleUseCase {
  constructor(
    @Inject(CUSTOMER_MEMBER_REPOSITORY) private readonly repo: CustomerMemberRepository,
  ) {}

  async execute(input: UpdateCustomerMemberRoleInput): Promise<CustomerMemberProps> {
    const member = await this.repo.findById(input.memberId, input.customerId);
    if (!member) throw new MemberNotFoundError();
    if (member.tenantId !== input.customerId) throw new MemberNotInTenantError();

    if (input.callerRole === 'customer-admin') {
      // RN-OAM-008 — roles internas da MJV seguem fechadas para o caller de cliente.
      if (isMjvRole(input.role)) throw new MemberRoleForbiddenError();
      // RN-OAM-011 — nem rebaixa consultor MJV vinculado à organização.
      if (isMjvRole(member.appRole)) throw new MemberRoleForbiddenError();

      // RN-OAM-007 — a contagem só é consultada quando a operação é de fato um
      // rebaixamento. Promover, ou repetir a role que o membro já tem, não pode
      // deixar a organização sem admin, e não paga o custo da query.
      const rebaixamento = member.appRole === 'customer-admin' && input.role !== 'customer-admin';
      if (rebaixamento) {
        const adminsAtivos = await this.repo.countActiveAdminsByTenant(input.customerId);
        if (adminsAtivos <= 1) throw new LastActiveAdminError();
      }
    }

    member.updateRole(input.role);
    await this.repo.save(member);
    return member.toProps();
  }
}
