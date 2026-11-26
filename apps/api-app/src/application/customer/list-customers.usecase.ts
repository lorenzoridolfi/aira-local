import { Injectable, Inject } from '@nestjs/common';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import type { CustomerAccount, CustomerAccountProps } from '../../domain/customer/customer-account.entity';
import {
  MJV_ASSIGNMENT_REPOSITORY,
  type MjvAssignmentRepository,
} from '../../domain/mjv-assignment/mjv-assignment.repository';

/**
 * Um cliente da lista. O plano não carrega mais ferramenta (spec
 * `ferramentas-so-no-tenant`, FT-05): as tools do cliente são o `toolsEnabled`.
 */
export type CustomerListItem = CustomerAccountProps;

export interface ListCustomersInput {
  /** `req.user.roles`, derivadas do JWT pelo gateway. */
  roles?: readonly string[];
  /** `x-user-sub` = `public.users.id` (o api-auth assina `sub: user.id`). */
  userId?: string;
}

/**
 * `mjv-admin` vê todos os clientes; `mjv-member` só os de
 * `mjv_customer_assignments` (VMM-01, spec `sidebar-clientes-do-membro-mjv`).
 * Member sem `userId` recebe `[]` — fail-closed, nunca a lista global.
 */
@Injectable()
export class ListCustomersUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(MJV_ASSIGNMENT_REPOSITORY)
    private readonly assignmentRepo: MjvAssignmentRepository,
  ) {}

  async execute({ roles, userId }: ListCustomersInput = {}): Promise<CustomerListItem[]> {
    const customers = await this.visiveis(roles ?? [], userId?.trim());

    return customers.map((c) => c.toProps());
  }

  private async visiveis(roles: readonly string[], userId: string | undefined): Promise<CustomerAccount[]> {
    if (roles.includes('mjv-admin')) return this.customerRepo.findAll();
    if (!userId) return [];
    const assignments = await this.assignmentRepo.findAllByMjvUser(userId);
    if (assignments.length === 0) return [];
    const associados = new Set(assignments.map((a) => a.customerId));
    const customers = await this.customerRepo.findAll();
    return customers.filter((c) => associados.has(c.id));
  }
}
