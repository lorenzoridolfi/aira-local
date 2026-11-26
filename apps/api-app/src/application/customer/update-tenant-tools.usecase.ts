import { Injectable, Inject } from '@nestjs/common';
import type { CustomerAccountProps } from '../../domain/customer/customer-account.entity';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import { InternalAuditRepository, INTERNAL_AUDIT_REPOSITORY } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import type { TenantToolsSettings } from '../../domain/shared/tenant-tools.types';

export interface UpdateTenantToolsInput {
  customerId: string;
  toolsEnabled: TenantToolsSettings;
  actorName?: string;
  actorRole?: string;
}

/**
 * Grava as tools (e a Quali) do cliente em `tenants.tools_enabled` — e SÓ ali.
 *
 * Spec `ferramentas-so-no-tenant` (30/09/2026), FT-07: o tenant decide o menu e
 * a área; o usuário decide a ação; um nível não escreve no outro. Saíram o teto
 * do plano (o 422 de tool fora do plano — o plano não carrega mais ferramenta) e a
 * cascata que sobrescrevia as flags de todo membro e de toda atribuição MJV do
 * cliente.
 */
@Injectable()
export class UpdateTenantToolsUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY)
    private readonly auditRepo: InternalAuditRepository,
  ) {}

  async execute(input: UpdateTenantToolsInput): Promise<CustomerAccountProps> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    // A Quali é opcional no payload: quem não a manda (front anterior a ela)
    // não pode apagá-la do cliente, e o `updateTools` substitui o objeto inteiro.
    const prev = customer.toProps().toolsEnabled ?? null;
    const next: TenantToolsSettings = { ...input.toolsEnabled };
    const quali = input.toolsEnabled.pesquisa_quali ?? prev?.pesquisa_quali;
    if (quali === undefined) delete next.pesquisa_quali;
    else next.pesquisa_quali = quali;

    customer.updateTools(next);
    await this.customerRepo.save(customer);

    await this.recordAudit(input, customer.name);

    return customer.toProps();
  }

  // Auditoria silenciosa: falha aqui não deve reverter a atualização das tools
  private async recordAudit(input: UpdateTenantToolsInput, customerName: string): Promise<void> {
    try {
      const event = InternalAudit.create({
        event: 'Tools do cliente atualizadas',
        severity: 'info',
        actor: input.actorName ?? 'mjv-admin',
        actorRole: input.actorRole,
        detail: customerName,
        timestamp: new Date(),
        tenantId: input.customerId,
      });
      await this.auditRepo.save(event);
    } catch {
      // silencioso
    }
  }
}
