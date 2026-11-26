import type { SystemError } from './system-error';

export interface PaginatedResult<T> {
  data: T[];
  total: number;
}

export interface SystemErrorQuery {
  page: number;
  limit: number;
}

export interface SystemErrorRepository {
  findErrors(query: SystemErrorQuery): Promise<PaginatedResult<SystemError>>;
}

export const SYSTEM_ERROR_REPOSITORY = Symbol('SystemErrorRepository');
