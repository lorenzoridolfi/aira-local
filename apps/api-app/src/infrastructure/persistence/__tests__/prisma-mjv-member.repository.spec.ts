import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaMjvMemberRepository } from '../prisma-mjv-member.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ListInternalMembersFilter } from '../../../domain/mjv-assignment/mjv-member.repository';

const MJV_ROLES = ['mjv-admin', 'mjv-member'];

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'u-1',
    email: 'a@mjv.com',
    name: 'Ana',
    appRole: 'mjv-admin',
    createdAt: new Date('2024-01-01T00:00:00Z'),
    lastAccessAt: new Date('2024-02-01T00:00:00Z'),
    ...over,
  };
}

describe('PrismaMjvMemberRepository', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaMjvMemberRepository;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([]);
    count = vi.fn().mockResolvedValue(0);
    prisma = { user: { findMany, count } } as unknown as PrismaService;
    repo = new PrismaMjvMemberRepository(prisma);
  });

  const baseFilter: ListInternalMembersFilter = { page: 1, limit: 20 };

  const firstArg = (fn: ReturnType<typeof vi.fn>): Record<string, any> => fn.mock.calls[0]![0] as Record<string, any>;

  describe('findAll - filter by appRole', () => {
    it('usa o appRole informado como igualdade quando fornecido', async () => {
      await repo.findAll({ ...baseFilter, appRole: 'mjv-admin' });

      expect(findMany).toHaveBeenCalledTimes(1);
      const arg = firstArg(findMany);
      expect(arg.where.appRole).toBe('mjv-admin');
    });

    it('usa { in: MJV_ROLES } quando appRole ausente', async () => {
      await repo.findAll(baseFilter);

      const arg = firstArg(findMany);
      expect(arg.where.appRole).toEqual({ in: MJV_ROLES });
    });
  });

  describe('findAll - search', () => {
    it('aplica name contains insensitive quando search fornecido', async () => {
      await repo.findAll({ ...baseFilter, search: 'an' });

      const arg = firstArg(findMany);
      expect(arg.where.name).toEqual({ contains: 'an', mode: 'insensitive' });
    });

    it('nao inclui chave name quando search ausente', async () => {
      await repo.findAll(baseFilter);

      const arg = firstArg(findMany);
      expect(arg.where).not.toHaveProperty('name');
    });
  });

  describe('findAll - pagination', () => {
    it('passa skip = (page-1)*limit e take = limit ao findMany', async () => {
      await repo.findAll({ page: 3, limit: 10 });

      const arg = firstArg(findMany);
      expect(arg.skip).toBe(20);
      expect(arg.take).toBe(10);
    });

    it('ordena por name asc', async () => {
      await repo.findAll(baseFilter);

      const arg = firstArg(findMany);
      expect(arg.orderBy).toEqual({ name: 'asc' });
    });
  });

  describe('findAll - return shape and mapping', () => {
    it('retorna { data, total } mapeando os campos incluindo lastAccessAt', async () => {
      findMany.mockResolvedValue([makeRow()]);
      count.mockResolvedValue(1);

      const result = await repo.findAll(baseFilter);

      expect(result.total).toBe(1);
      expect(result.data).toEqual([
        {
          id: 'u-1',
          email: 'a@mjv.com',
          name: 'Ana',
          appRole: 'mjv-admin',
          createdAt: new Date('2024-01-01T00:00:00Z'),
          lastAccessAt: new Date('2024-02-01T00:00:00Z'),
        },
      ]);
    });

    it('mapeia lastAccessAt como null quando o valor do banco é null', async () => {
      findMany.mockResolvedValue([makeRow({ lastAccessAt: null })]);
      count.mockResolvedValue(1);

      const result = await repo.findAll(baseFilter);

      expect(result.data[0]!.lastAccessAt).toBeNull();
    });

    it('usa o mesmo where no findMany e no count', async () => {
      await repo.findAll({ ...baseFilter, appRole: 'mjv-member', search: 'x' });

      const findManyWhere = firstArg(findMany).where;
      const countWhere = firstArg(count).where;
      expect(countWhere).toEqual(findManyWhere);
    });
  });

  describe('updateRole', () => {
    it('chama user.update com id e appRole e retorna MjvMemberProps', async () => {
      const updated = makeRow({ appRole: 'mjv-member' });
      const update = vi.fn().mockResolvedValue(updated);
      prisma = { user: { findMany, count, update } } as unknown as PrismaService;
      repo = new PrismaMjvMemberRepository(prisma);

      const result = await repo.updateRole('u-1', 'mjv-member');

      expect(update).toHaveBeenCalledWith({ where: { id: 'u-1' }, data: { appRole: 'mjv-member' } });
      expect(result).toEqual({
        id: 'u-1',
        email: 'a@mjv.com',
        name: 'Ana',
        appRole: 'mjv-member',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        lastAccessAt: new Date('2024-02-01T00:00:00Z'),
      });
    });
  });

  describe('countByRole', () => {
    it('chama user.count com appRole e retorna o numero', async () => {
      count.mockResolvedValue(5);

      const result = await repo.countByRole('mjv-admin');

      expect(count).toHaveBeenCalledWith({ where: { appRole: 'mjv-admin' } });
      expect(result).toBe(5);
    });
  });

  describe('findById', () => {
    it('retorna o membro mapeado incluindo lastAccessAt', async () => {
      const findFirst = vi.fn().mockResolvedValue(makeRow({ lastAccessAt: null }));
      prisma = { user: { findMany, count, findFirst } } as unknown as PrismaService;
      repo = new PrismaMjvMemberRepository(prisma);

      const result = await repo.findById('u-1');

      expect(result).toEqual({
        id: 'u-1',
        email: 'a@mjv.com',
        name: 'Ana',
        appRole: 'mjv-admin',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        lastAccessAt: null,
      });
    });

    it('retorna null quando nao encontra', async () => {
      const findFirst = vi.fn().mockResolvedValue(null);
      prisma = { user: { findMany, count, findFirst } } as unknown as PrismaService;
      repo = new PrismaMjvMemberRepository(prisma);

      expect(await repo.findById('missing')).toBeNull();
    });
  });

  describe('findByEmail', () => {
    it('retorna MjvMemberProps mapeado quando e-mail encontrado com appRole mjv-admin', async () => {
      const findFirst = vi.fn().mockResolvedValue(makeRow({ appRole: 'mjv-admin' }));
      prisma = { user: { findMany, count, findFirst } } as unknown as PrismaService;
      repo = new PrismaMjvMemberRepository(prisma);

      const result = await repo.findByEmail('a@mjv.com');

      expect(findFirst).toHaveBeenCalledWith({
        where: { email: 'a@mjv.com', appRole: { in: MJV_ROLES } },
      });
      expect(result).toEqual({
        id: 'u-1',
        email: 'a@mjv.com',
        name: 'Ana',
        appRole: 'mjv-admin',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        lastAccessAt: new Date('2024-02-01T00:00:00Z'),
      });
    });

    it('retorna null quando e-mail nao encontrado', async () => {
      const findFirst = vi.fn().mockResolvedValue(null);
      prisma = { user: { findMany, count, findFirst } } as unknown as PrismaService;
      repo = new PrismaMjvMemberRepository(prisma);

      expect(await repo.findByEmail('naoexiste@mjv.com')).toBeNull();
    });

    it('retorna null quando Prisma nao encontra devido ao filtro de appRole (customer-member excluido)', async () => {
      const findFirst = vi.fn().mockResolvedValue(null);
      prisma = { user: { findMany, count, findFirst } } as unknown as PrismaService;
      repo = new PrismaMjvMemberRepository(prisma);

      const result = await repo.findByEmail('cliente@empresa.com');

      expect(findFirst).toHaveBeenCalledWith({
        where: { email: 'cliente@empresa.com', appRole: { in: MJV_ROLES } },
      });
      expect(result).toBeNull();
    });
  });
});
