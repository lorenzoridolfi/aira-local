import { Inject, Injectable } from '@nestjs/common';
import {
  SYSTEM_ERROR_REPOSITORY,
  type SystemErrorRepository,
  type SystemErrorQuery,
} from '../../domain/system-error/system-error.repository';
import type { SystemError } from '../../domain/system-error/system-error';

export type ListSystemErrorsInput = SystemErrorQuery;

export interface ListSystemErrorsOutput {
  data: SystemError[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ListSystemErrorsUseCase {
  constructor(
    @Inject(SYSTEM_ERROR_REPOSITORY) private readonly repo: SystemErrorRepository,
  ) {}

  async execute(input: ListSystemErrorsInput): Promise<ListSystemErrorsOutput> {
    const result = await this.repo.findErrors(input);

    return {
      data: result.data,
      total: result.total,
      page: input.page,
      limit: input.limit,
    };
  }
}
