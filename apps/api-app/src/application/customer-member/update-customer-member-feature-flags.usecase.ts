import { Inject, Injectable } from '@nestjs/common';
import type { CustomerMemberProps } from '../../domain/customer-member/customer-member.entity';
import { CUSTOMER_MEMBER_REPOSITORY, type CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';
import { MemberNotFoundError, MemberNotInTenantError } from '../../domain/customer-member/customer-member.errors';
import type { FeatureFlag } from '../../domain/shared/feature-flag.types';

export interface UpdateCustomerMemberFeatureFlagsInput {
  customerId: string;
  memberId: string;
  flags: FeatureFlag[];
}

/**
 * Grava as flags pessoais de um membro do cliente. Sem teto: nem o plano (que
 * não carrega mais ferramenta) nem o `tools_enabled` do cliente barram — ligar
 * no membro uma tool que o tenant desligou é aceito, e o menu segue oculto pelo
 * tenant (spec `ferramentas-so-no-tenant`, FT-09).
 */
@Injectable()
export class UpdateCustomerMemberFeatureFlagsUseCase {
  constructor(
    @Inject(CUSTOMER_MEMBER_REPOSITORY) private readonly repo: CustomerMemberRepository,
  ) {}

  async execute(input: UpdateCustomerMemberFeatureFlagsInput): Promise<CustomerMemberProps> {
    const member = await this.repo.findById(input.memberId, input.customerId);
    if (!member) throw new MemberNotFoundError();
    if (member.tenantId !== input.customerId) throw new MemberNotInTenantError();

    member.updateFeatureFlags(input.flags);
    await this.repo.save(member);
    return member.toProps();
  }
}
