import { Injectable, Inject } from '@nestjs/common';
import type { CustomerAccountProps, CustomerAddress } from '../../domain/customer/customer-account.entity';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import { InternalAuditRepository, INTERNAL_AUDIT_REPOSITORY } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';

export interface UpdateCustomerInput {
  customerId: string;
  actorName?: string;
  actorRole?: string;
  name?: string;
  legalName?: string | null;
  tradeName?: string | null;
  cnpj?: string | null;
  contactEmail?: string | null;
  phone?: string | null;
  website?: string | null;
  address?: CustomerAddress | null;
}

@Injectable()
export class UpdateCustomerUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY)
    private readonly auditRepo: InternalAuditRepository,
  ) {}

  async execute(input: UpdateCustomerInput): Promise<CustomerAccountProps> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    customer.updateDetails(input);
    await this.customerRepo.save(customer);

    try {
      const event = InternalAudit.create({
        event: 'Cliente atualizado',
        severity: 'info',
        actor: input.actorName ?? 'mjv-admin',
        actorRole: input.actorRole,
        detail: customer.name,
        timestamp: new Date(),
        tenantId: input.customerId,
      });
      await this.auditRepo.save(event);
    } catch {
      // silencioso
    }

    return customer.toProps();
  }
}
