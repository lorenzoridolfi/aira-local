import { Inject, Injectable } from '@nestjs/common';
import { CUSTOMER_MEMBER_REPOSITORY, type CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';
import { LastActiveAdminError, MemberNotFoundError } from '../../domain/customer-member/customer-member.errors';

export interface RemoveCustomerMemberInput {
  customerId: string;
  memberId: string;
  /** Role primária de quem chama (`primaryAdminRole`). Só `mjv-admin` passa
      pela guarda de último admin ativo — ausente, a guarda vale. */
  callerRole?: string;
}

@Injectable()
export class RemoveCustomerMemberUseCase {
  constructor(
    @Inject(CUSTOMER_MEMBER_REPOSITORY) private readonly repo: CustomerMemberRepository,
  ) {}

  async execute(input: RemoveCustomerMemberInput): Promise<void> {
    const member = await this.repo.findById(input.memberId, input.customerId);
    if (!member) throw new MemberNotFoundError();

    if (member.status === 'removed') return; // idempotente

    // RN-OAM-007 — remover o único admin ativo deixaria a organização sem gestão.
    // A contagem só é consultada quando o alvo é um admin ativo: um membro comum,
    // ou um admin já desabilitado, não muda o número de admins ativos.
    // O mjv-admin passa por cima (D1 de `mjv-admin-gerencia-membros-do-cliente`),
    // como já fazia no rebaixamento de role — a confirmação fica na tela.
    const guardaUltimoAdmin = input.callerRole !== 'mjv-admin';
    if (guardaUltimoAdmin && member.appRole === 'customer-admin' && member.status === 'active') {
      const adminsAtivos = await this.repo.countActiveAdminsByTenant(input.customerId);
      if (adminsAtivos <= 1) throw new LastActiveAdminError();
    }

    member.remove();
    await this.repo.save(member);
  }
}
