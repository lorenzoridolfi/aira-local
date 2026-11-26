import { Injectable } from '@nestjs/common';
import { ProvisionCustomerAdminUseCase } from './provision-customer-admin.usecase';

export interface BackfillResult {
  total: number;
  provisioned: number;
  skipped: number;
  existing: number;
  errors: Array<{ tenantId: string; tenantName: string; email: string; reason: string }>;
}

/**
 * @deprecated Os campos de admin foram removidos do modelo Tenant.
 * Este use case não tem mais dados para migrar e retorna resultado vazio.
 */
@Injectable()
export class BackfillTenantAdminsUseCase {
  constructor(
    private readonly provision: ProvisionCustomerAdminUseCase,
  ) {}

  async execute(): Promise<BackfillResult> {
    return {
      total: 0,
      provisioned: 0,
      skipped: 0,
      existing: 0,
      errors: [],
    };
  }
}
