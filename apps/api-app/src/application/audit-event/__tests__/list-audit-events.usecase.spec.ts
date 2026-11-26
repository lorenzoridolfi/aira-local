import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ListAuditEventsUseCase } from '../list-audit-events.usecase';
import type {
  AuditEventQuery,
  AuditEventRepository,
  PaginatedResult,
} from '../../../domain/audit-event/audit-event.repository';
import type { AuditEvent } from '../../../domain/audit-event/audit-event';

describe('ListAuditEventsUseCase', () => {
  let useCase: ListAuditEventsUseCase;
  let findEvents: ReturnType<typeof vi.fn>;
  let repo: AuditEventRepository;

  beforeEach(() => {
    findEvents = vi.fn();
    repo = { findEvents } as AuditEventRepository;
    useCase = new ListAuditEventsUseCase(repo);
  });

  it('deve repassar a query para repo.findEvents', async () => {
    const query: AuditEventQuery = { page: 2, limit: 5 };
    const result: PaginatedResult<AuditEvent> = { data: [], total: 0 };
    findEvents.mockResolvedValue(result);

    await useCase.execute(query);

    expect(findEvents).toHaveBeenCalledTimes(1);
    expect(findEvents).toHaveBeenCalledWith(query);
  });

  it('deve ecoar page/limit do input e propagar data/total do repo', async () => {
    const events = [
      { id: 'a', actor: 'x', action: 'plan_changed', createdAt: '2026-01-01T00:00:00.000Z' },
    ] as AuditEvent[];
    findEvents.mockResolvedValue({ data: events, total: 15 });

    const output = await useCase.execute({ page: 1, limit: 10 });

    expect(output.data).toBe(events);
    expect(output.total).toBe(15);
    expect(output.page).toBe(1);
    expect(output.limit).toBe(10);
  });

  it('caso vazio: data [] e total 0', async () => {
    findEvents.mockResolvedValue({ data: [], total: 0 });

    const output = await useCase.execute({ page: 1, limit: 10 });

    expect(output.data).toEqual([]);
    expect(output.total).toBe(0);
  });
});
