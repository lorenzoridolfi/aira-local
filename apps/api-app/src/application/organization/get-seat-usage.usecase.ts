import { Inject, Injectable } from '@nestjs/common';
import {
  CUSTOMER_ACCOUNT_REPOSITORY,
  type CustomerAccountRepository,
} from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import {
  CUSTOMER_MEMBER_REPOSITORY,
  type CustomerMemberRepository,
} from '../../domain/customer-member/customer-member.repository';
import {
  INVITATION_REPOSITORY,
  type InvitationRepository,
} from '../../domain/invitation/invitation.repository';

export interface SeatUsage {
  /** Usuários ativos + convites pendentes dentro da validade. */
  used: number;
  /** `null` = plano sem teto. Nunca aplicar limite nesse caso. */
  limit: number | null;
}

/**
 * A conta de assentos, em UM lugar só.
 *
 * Antes ela vivia em dois: o cap do convite
 * (`invite-customer-members.usecase.ts`) e a Visão geral
 * (`get-organization-overview.usecase.ts`) chamavam `countActiveByTenant` cada um
 * por si. Com convites entrando na soma, duas cópias divergiriam na primeira
 * mudança — e divergir aqui significa a tela dizer que há vaga e o convite
 * recusar, ou o contrário.
 *
 * **A regra (RN-CLA-005):** um convite pendente e dentro da validade OCUPA
 * assento. É o que torna o aceite neutro: quando a pessoa aceita, o assento já
 * era dela. Convite expirado, revogado ou aceito não conta — o expirado libera o
 * assento no instante do vencimento, sem job (D3).
 */
@Injectable()
export class GetSeatUsageUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(CUSTOMER_MEMBER_REPOSITORY)
    private readonly memberRepo: CustomerMemberRepository,
    @Inject(INVITATION_REPOSITORY)
    private readonly invitationRepo: InvitationRepository,
  ) {}

  async execute(input: { tenantId: string; now?: Date }): Promise<SeatUsage> {
    const agora = input.now ?? new Date();

    const customer = await this.customerRepo.findById(input.tenantId);
    if (!customer) throw new CustomerNotFoundError();

    const [ativos, convites] = await Promise.all([
      this.memberRepo.countActiveByTenant(input.tenantId),
      this.invitationRepo.countUsableByTenant(input.tenantId, agora),
    ]);

    return {
      used: ativos + convites,
      limit: customer.toProps().seatsLimit ?? null,
    };
  }

  /**
   * Quantos convites novos ainda cabem. `null` = sem teto.
   *
   * Existe para o cap do lote não ter que refazer a subtração em cada chamador —
   * era justamente onde a regra se duplicava.
   */
  async remaining(input: { tenantId: string; now?: Date }): Promise<number | null> {
    const { used, limit } = await this.execute(input);
    if (limit === null) return null;
    return Math.max(0, limit - used);
  }
}
