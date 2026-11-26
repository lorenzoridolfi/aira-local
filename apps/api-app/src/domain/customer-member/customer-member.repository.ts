import type { CustomerMember } from './customer-member.entity';

export const CUSTOMER_MEMBER_REPOSITORY = Symbol('CustomerMemberRepository');

export interface CustomerMemberRepository {
  findAllByTenant(tenantId: string): Promise<CustomerMember[]>;
  findById(id: string, tenantId: string): Promise<CustomerMember | null>;
  existsByEmail(email: string, tenantId: string): Promise<boolean>;
  findByEmailGlobally(email: string): Promise<{ id: string; tenantId: string } | null>;
  save(member: CustomerMember): Promise<void>;
  /**
   * Usuários `active` da organização. NÃO é o consumo de assentos: desde que o
   * convite virou entidade (11/09/2026), a parcela dos convites pendentes vem de
   * `InvitationRepository.countUsableByTenant`, e quem soma as duas é o
   * `GetSeatUsageUseCase`. Chamar este método sozinho para decidir cap subconta.
   *
   * `disabled` fica de fora — comportamento preexistente, não revisado aqui.
   */
  countActiveByTenant(tenantId: string): Promise<number>;
  /**
   * Admins que efetivamente conseguem entrar e gerir a organização. A diferença
   * para `countActiveByTenant` é só o filtro por `appRole`: as duas contam
   * apenas `active`. (Até 11/09/2026 a diferença também era o `pending`, que
   * `countActiveByTenant` somava — não soma mais, porque nenhum `User` nasce
   * pendente desde que o convite virou entidade própria.)
   */
  countActiveAdminsByTenant(tenantId: string): Promise<number>;
}
