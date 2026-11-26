import { Inject, Injectable } from '@nestjs/common';
import {
  CUSTOMER_ACCOUNT_REPOSITORY,
  type CustomerAccountRepository,
} from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import { GetCustomerOverviewUseCase } from '../customer/get-customer-overview.usecase';
import { GetSeatUsageUseCase } from './get-seat-usage.usecase';
import type { OrganizationOverviewDto } from '../../presentation/admin/organization/dto/organization-overview.dto';

export interface GetOrganizationOverviewInput {
  /** Sempre o tenant do token — a rota não aceita identificador do cliente. */
  organizationId: string;
}

/**
 * Leitura self-scoped da própria organização, para o Customer Admin.
 *
 * Compõe o `GetCustomerOverviewUseCase` (inalterado) e recorta o payload:
 *
 * - fora os KPIs financeiros, que pertencem ao painel MJV;
 * - fora os consultores MJV (`source: 'mjv'`), sobre os quais o Customer Admin
 *   não tem ação nenhuma — listá-los produziria linhas inertes (D8);
 * - `seats` vem do `GetSeatUsageUseCase`, a MESMA conta que decide se o convite
 *   passa, e NÃO do `kpis.membersUsed`, que é `_count.users` cru. Desde que o
 *   convite virou entidade, essa conta inclui os convites pendentes não
 *   expirados (RN-CLA-005) — se esta tela e o cap do convite divergissem, a
 *   organização veria vaga livre e o convite recusaria.
 */
@Injectable()
export class GetOrganizationOverviewUseCase {
  constructor(
    private readonly getCustomerOverview: GetCustomerOverviewUseCase,
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    private readonly getSeatUsage: GetSeatUsageUseCase,
  ) {}

  async execute(input: GetOrganizationOverviewInput): Promise<OrganizationOverviewDto> {
    const organization = await this.customerRepo.findById(input.organizationId);
    if (!organization) throw new CustomerNotFoundError();

    const [overview, seats] = await Promise.all([
      this.getCustomerOverview.execute({ customerId: input.organizationId }),
      this.getSeatUsage.execute({ tenantId: input.organizationId }),
    ]);

    return {
      organization: {
        id: organization.id,
        name: organization.name,
        status: organization.status,
      },
      seats: {
        used: seats.used,
        // O `null` atravessa INTACTO. Ele significa "plano sem teto", e é o
        // mesmo valor que decide o cap do convite (`GetSeatUsageUseCase`) — que
        // não aplica limite nenhum quando é nulo. Achatar para `0` aqui fazia a
        // tela ler "zero assentos" e bloquear o convite que o backend aceitaria:
        // toda organização SEM PLANO ficava impedida de convidar. Ver o comentário
        // do DTO para a medição.
        limit: seats.limit,
      },
      // Só o nome: o plano não carrega mais ferramenta (spec
      // `ferramentas-so-no-tenant`, FT-05), e a matriz do membro lista todas.
      plan: overview.plan ? { name: overview.plan.name } : null,
      members: overview.members
        .filter((m) => m.source === 'customer')
        .map((m) => ({
          id: m.id,
          name: m.name,
          email: m.email,
          role: m.role,
          status: m.status,
          lastAccessAt: m.lastAccessAt,
          featureFlags: m.featureFlags ?? null,
        })),
    };
  }
}
