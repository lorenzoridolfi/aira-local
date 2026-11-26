import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_USAGE_REPOSITORY,
  type TenantUsageRepository,
  type TenantUsageQuery,
  type TenantUsageListItem,
  toTenantUsageListItem,
} from '../../domain/tenant-usage';

export type ListTenantUsageInput = TenantUsageQuery;

export interface ListTenantUsageOutput {
  data: TenantUsageListItem[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ListTenantUsageUseCase {
  constructor(
    @Inject(TENANT_USAGE_REPOSITORY) private readonly repo: TenantUsageRepository
  ) {}

  async execute(input: ListTenantUsageInput): Promise<ListTenantUsageOutput> {
    const result = await this.repo.findUsage(input);

    return {
      // Projeta para o shape enxuto exposto: a tela de monitoramento só
      // consome estes campos; os demais (mock interno) não vazam pela API.
      data: result.data.map(toTenantUsageListItem),
      total: result.total,
      page: input.page,
      limit: input.limit,
    };
  }
}
