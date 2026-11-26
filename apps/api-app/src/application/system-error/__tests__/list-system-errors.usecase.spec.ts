import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ListSystemErrorsUseCase } from '../list-system-errors.usecase';
import type {
  SystemErrorQuery,
  SystemErrorRepository,
  PaginatedResult,
} from '../../../domain/system-error/system-error.repository';
import type { SystemError } from '../../../domain/system-error/system-error';

describe('ListSystemErrorsUseCase', () => {
  let useCase: ListSystemErrorsUseCase;
  let findErrors: ReturnType<typeof vi.fn>;
  let repo: SystemErrorRepository;

  beforeEach(() => {
    findErrors = vi.fn();
    repo = { findErrors } as SystemErrorRepository;
    useCase = new ListSystemErrorsUseCase(repo);
  });

  it('deve repassar a query para repo.findErrors', async () => {
    const query: SystemErrorQuery = { page: 2, limit: 5 };
    const result: PaginatedResult<SystemError> = { data: [], total: 0 };
    findErrors.mockResolvedValue(result);

    await useCase.execute(query);

    expect(findErrors).toHaveBeenCalledTimes(1);
    expect(findErrors).toHaveBeenCalledWith(query);
  });

  it('deve ecoar page/limit do input e propagar data/total do repo', async () => {
    const errors = [
      {
        id: 'export-personas-2347',
        tenantId: 'tenant-itau',
        tenantName: 'Itaú',
        jobType: 'Export',
        errorMessage: 'Timeout',
        failedAt: '2026-04-29T11:50:00.000Z',
      },
    ] as SystemError[];
    findErrors.mockResolvedValue({ data: errors, total: 14 });

    const output = await useCase.execute({ page: 1, limit: 10 });

    expect(output.data).toBe(errors);
    expect(output.total).toBe(14);
    expect(output.page).toBe(1);
    expect(output.limit).toBe(10);
  });

  it('caso vazio: data [] e total 0', async () => {
    findErrors.mockResolvedValue({ data: [], total: 0 });

    const output = await useCase.execute({ page: 1, limit: 10 });

    expect(output.data).toEqual([]);
    expect(output.total).toBe(0);
  });
});
