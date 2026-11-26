import { Inject, Injectable } from '@nestjs/common';
import type { CustomerMemberProps } from '../../domain/customer-member/customer-member.entity';
import { CUSTOMER_MEMBER_REPOSITORY, type CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';
import { MemberNotFoundError, MemberNotInTenantError } from '../../domain/customer-member/customer-member.errors';

export interface EnableCustomerMemberInput {
  customerId: string;
  memberId: string;
}

@Injectable()
export class EnableCustomerMemberUseCase {
  constructor(
    @Inject(CUSTOMER_MEMBER_REPOSITORY) private readonly repo: CustomerMemberRepository,
  ) {}

  async execute(input: EnableCustomerMemberInput): Promise<CustomerMemberProps> {
    const member = await this.repo.findById(input.memberId, input.customerId);
    if (!member) throw new MemberNotFoundError();
    if (member.tenantId !== input.customerId) throw new MemberNotInTenantError();

    if (member.status === 'disabled') {
      member.enable();
      await this.repo.save(member);
      // TODO(onda futura): disparar e-mail de reativação
      // `permissions.account.reactivated` (customer-*) / `.mjv_member` (MJV).
      // Decisão registrada (KNOWLEDGE aira-ux-writing 2026-05-15 + catálogo
      // docs/planning/email-templates-automaticos.md §4.2): reativar dispara
      // e-mail de sistema. O toast da UI já comunica isso; falta o disparo
      // aqui (envio é responsabilidade da camada de notificação/api-auth).
    }

    return member.toProps();
  }
}
