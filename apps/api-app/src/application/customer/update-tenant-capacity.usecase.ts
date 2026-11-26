import { Injectable, Inject } from '@nestjs/common';
import type { CustomerAccountProps } from '../../domain/customer/customer-account.entity';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import { InternalAuditRepository, INTERNAL_AUDIT_REPOSITORY } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import type { TenantCapacityLimits } from '../../domain/shared/tenant-capacity.types';

export interface UpdateTenantCapacityInput {
  customerId: string;
  capacityLimits: TenantCapacityLimits;
  actorName?: string;
  actorRole?: string;
}

const ROTULOS: Record<keyof TenantCapacityLimits, string> = {
  personas_grupos_max: 'Grupos de persona',
  personas_por_grupo_max: 'Personas por grupo',
  pesquisas_quali_max: 'Pesquisas quali',
};

/**
 * Grava os tetos de uso do cliente em `tenants.capacity_limits`, substituindo o
 * objeto inteiro. O front manda os três tetos, inclusive o de uma ferramenta
 * desligada — desligar a tool não apaga o teto dela.
 */
@Injectable()
export class UpdateTenantCapacityUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY)
    private readonly auditRepo: InternalAuditRepository,
  ) {}

  async execute(input: UpdateTenantCapacityInput): Promise<CustomerAccountProps> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    customer.updateCapacity({ ...input.capacityLimits });
    await this.customerRepo.save(customer);

    await this.recordAudit(input, customer.name);

    return customer.toProps();
  }

  // Auditoria silenciosa: falha aqui não deve reverter a atualização dos tetos
  private async recordAudit(input: UpdateTenantCapacityInput, customerName: string): Promise<void> {
    try {
      const event = InternalAudit.create({
        event: 'Capacidade do cliente atualizada',
        severity: 'info',
        actor: input.actorName ?? 'mjv-admin',
        actorRole: input.actorRole,
        detail: `${customerName} — ${describeLimits(input.capacityLimits)}`,
        timestamp: new Date(),
        tenantId: input.customerId,
      });
      await this.auditRepo.save(event);
    } catch {
      // silencioso
    }
  }
}

function describeLimits(limits: TenantCapacityLimits): string {
  return (Object.keys(ROTULOS) as (keyof TenantCapacityLimits)[])
    .map((key) => `${ROTULOS[key]}: ${limits[key] ?? 'ilimitado'}`)
    .join(', ');
}
