import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrismaInternalAuditRepository } from '../persistence/prisma-internal-audit.repository';
import type { PrismaService } from '../prisma/prisma.service';

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'audit-1',
    event: 'USER_LOGIN',
    actor: 'user@example.com',
    actorRole: 'mjv-admin',
    detail: null,
    severity: 'info',
    timestamp: new Date('2024-01-01T00:00:00Z'),
    createdAt: new Date('2024-01-01T00:00:00Z'),
    ...over,
  };
}

describe('PrismaInternalAuditRepository.findByActors', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaInternalAuditRepository;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([]);
    count = vi.fn().mockResolvedValue(0);
    prisma = { internalAudit: { findMany, count } } as unknown as PrismaService;
    repo = new PrismaInternalAuditRepository(prisma);
  });

  const firstArg = (fn: ReturnType<typeof vi.fn>): Record<string, any> =>
    fn.mock.calls[0]![0] as Record<string, any>;

  it('chama findMany com where actor in actors e retorna items mapeados', async () => {
    const actors = ['user@example.com', 'admin@example.com'];
    const row = makeRow({ actor: 'user@example.com' });
    findMany.mockResolvedValue([row]);
    count.mockResolvedValue(1);

    const result = await repo.findByActors(actors, 1, 10);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(firstArg(findMany).where).toEqual({ actor: { in: actors } });
    expect(result.total).toBe(1);
    expect(result.page).toBe(1);
    expect(result.limit).toBe(10);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]!.actor).toBe('user@example.com');
  });

  it('retorna items vazio, total 0 quando actors eh lista vazia', async () => {
    const result = await repo.findByActors([], 1, 10);

    expect(result).toEqual({ items: [], total: 0, page: 1, limit: 10 });
  });

  it('passa skip=5 e take=5 ao findMany quando page=2 e limit=5', async () => {
    await repo.findByActors(['user@example.com'], 2, 5);

    const arg = firstArg(findMany);
    expect(arg.skip).toBe(5);
    expect(arg.take).toBe(5);
  });
});
