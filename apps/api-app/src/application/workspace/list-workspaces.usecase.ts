import { Inject, Injectable } from '@nestjs/common';
import { WORKSPACE_REPOSITORY, type WorkspaceRepository, type WorkspaceProps } from '../../domain/workspace';

export interface ListWorkspacesInput {
  tenantId: string;
  page: number;
  limit: number;
}

export interface ListWorkspacesOutput {
  data: WorkspaceProps[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ListWorkspacesUseCase {
  constructor(
    @Inject(WORKSPACE_REPOSITORY) private readonly repo: WorkspaceRepository
  ) {}

  async execute(input: ListWorkspacesInput): Promise<ListWorkspacesOutput> {
    const result = await this.repo.findAllByTenant(input.tenantId, input.page, input.limit);

    return {
      data: result.data.map((w) => w.toProps()),
      total: result.total,
      page: input.page,
      limit: input.limit,
    };
  }
}
