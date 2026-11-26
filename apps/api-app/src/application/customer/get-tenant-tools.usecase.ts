import { Inject, Injectable } from '@nestjs/common';
import {
  CUSTOMER_ACCOUNT_REPOSITORY,
  type CustomerAccountRepository,
} from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import type { TenantToolsSettings } from '../../domain/shared/tenant-tools.types';

/**
 * O `tenants.tools_enabled` CRU de um cliente — tools e recursos (Quali).
 *
 * É o que a sessão lê para montar `tenantTools` (via `resolveTenantTools`) e a
 * regra da Quali. `null` = nunca configurado; quem interpreta é o resolvedor
 * (NULL = tudo ligado, D-7). O plano não entra: ele não carrega ferramenta.
 *
 * Cliente inexistente é `CustomerNotFoundError`, não `null`: o chamador decide
 * o que "cliente que sumiu" significa (na sessão, as três tools `false`).
 */
@Injectable()
export class GetTenantToolsUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
  ) {}

  async execute(customerId: string): Promise<TenantToolsSettings | null> {
    const customer = await this.customerRepo.findById(customerId);
    if (!customer) throw new CustomerNotFoundError();
    return customer.toolsEnabled ?? null;
  }
}
