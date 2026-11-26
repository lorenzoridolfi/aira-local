import { Injectable, Inject } from '@nestjs/common';
import { CustomerAccount } from '../../domain/customer/customer-account.entity';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { InternalAuditRepository, INTERNAL_AUDIT_REPOSITORY } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';

export interface CreateCustomerInput {
  name: string;
  actorName?: string;
  actorRole?: string;
}

export interface CreateCustomerOutput {
  id: string;
  slug: string;
}

@Injectable()
export class CreateCustomerUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY)
    private readonly auditRepo: InternalAuditRepository,
  ) {}

  async execute(input: CreateCustomerInput): Promise<CreateCustomerOutput> {
    let customer = CustomerAccount.create({ name: input.name });

    // Ensure unique slug
    let suffix = 2;
    while (await this.customerRepo.existsBySlug(customer.slug)) {
      customer = customer.withSlugSuffix(suffix++);
    }

    await this.customerRepo.save(customer);

    try {
      const event = InternalAudit.create({
        event: 'Cliente criado',
        severity: 'info',
        actor: input.actorName ?? 'mjv-admin',
        actorRole: input.actorRole,
        detail: customer.name,
        timestamp: new Date(),
        tenantId: customer.id,
      });
      await this.auditRepo.save(event);
    } catch {
      // silencioso
    }

    return { id: customer.id, slug: customer.slug };
  }
}
