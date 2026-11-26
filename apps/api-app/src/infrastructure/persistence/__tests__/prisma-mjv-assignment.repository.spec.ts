import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaMjvAssignmentRepository } from '../prisma-mjv-assignment.repository';
import type { PrismaService } from '../../prisma/prisma.service';

function makeAssignmentRow(overrides = {}) {
  return {
    id: 'assign-1',
    mjvUserId: 'mjv-1',
    customerId: 'cust-1',
    assignedAt: new Date('2024-01-01'),
    featureFlags: null,
    mjvUser: {
      id: 'mjv-1',
      email: 'ana@mjv.com',
      name: 'Ana',
      appRole: 'mjv-admin',
      status: 'active',
      createdAt: new Date('2024-01-01'),
      lastAccessAt: null,
    },
    ...overrides,
  };
}

describe('PrismaMjvAssignmentRepository', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let deleteMany: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaMjvAssignmentRepository;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([]);
    findFirst = vi.fn().mockResolvedValue(null);
    upsert = vi.fn().mockResolvedValue(undefined);
    count = vi.fn().mockResolvedValue(0);
    deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    prisma = {
      mjvCustomerAssignment: { findMany, findFirst, upsert, count, deleteMany },
    } as unknown as PrismaService;
    repo = new PrismaMjvAssignmentRepository(prisma);
  });

  describe('findAllByCustomer', () => {
    it('mapeia featureFlags do resultado quando presente', async () => {
      const flags = [{ name: 'Personas', enable: true }];
      findMany.mockResolvedValue([makeAssignmentRow({ featureFlags: flags })]);

      const result = await repo.findAllByCustomer('cust-1');

      expect(result).toHaveLength(1);
      expect(result[0]!.featureFlags).toEqual(flags);
    });

    it('trata featureFlags null retornando null', async () => {
      findMany.mockResolvedValue([makeAssignmentRow({ featureFlags: null })]);

      const result = await repo.findAllByCustomer('cust-1');

      expect(result[0]!.featureFlags).toBeNull();
    });
  });

  describe('save', () => {
    it('inclui featureFlags no update do upsert', async () => {
      const { MjvAssignment } = await import('../../../domain/mjv-assignment/mjv-assignment.entity');
      const assignment = MjvAssignment.reconstitute({
        id: 'assign-1',
        mjvUserId: 'mjv-1',
        customerId: 'cust-1',
        assignedAt: new Date('2024-01-01'),
        featureFlags: [{ name: 'Personas', enable: true }],
      });

      await repo.save(assignment);

      const arg = upsert.mock.calls[0]![0] as Record<string, any>;
      expect(arg.update).toHaveProperty('featureFlags');
      expect(arg.update.featureFlags).toEqual([{ name: 'Personas', enable: true }]);
    });
  });

  describe('findAllByMjvUser', () => {
    it('retorna N assignments com featureFlags para o usuario', async () => {
      const flags = [{ name: 'Personas', enable: true }];
      findMany.mockResolvedValue([
        {
          id: 'assign-1',
          mjvUserId: 'mjv-1',
          customerId: 'cust-1',
          assignedAt: new Date('2024-01-01'),
          featureFlags: flags,
        },
        {
          id: 'assign-2',
          mjvUserId: 'mjv-1',
          customerId: 'cust-2',
          assignedAt: new Date('2024-02-01'),
          featureFlags: null,
        },
      ]);

      const result = await repo.findAllByMjvUser('mjv-1');

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { mjvUserId: 'mjv-1' } }),
      );
      expect(result).toHaveLength(2);
      expect(result[0]!.id).toBe('assign-1');
      expect(result[0]!.featureFlags).toEqual(flags);
      expect(result[1]!.id).toBe('assign-2');
      expect(result[1]!.featureFlags).toBeNull();
    });

    it('retorna lista vazia quando usuario nao tem assignment', async () => {
      findMany.mockResolvedValue([]);

      const result = await repo.findAllByMjvUser('mjv-sem-assign');

      expect(result).toEqual([]);
    });
  });

  describe('findByUserAndCustomer', () => {
    it('retorna MjvAssignment com featureFlags quando encontrado', async () => {
      const flags = [{ name: 'Personas', enable: false }];
      findFirst.mockResolvedValue({
        id: 'assign-1',
        mjvUserId: 'mjv-1',
        customerId: 'cust-1',
        assignedAt: new Date('2024-01-01'),
        featureFlags: flags,
      });

      const result = await repo.findByUserAndCustomer('mjv-1', 'cust-1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('assign-1');
      expect(result!.featureFlags).toEqual(flags);
    });

    it('retorna null quando nao encontrado', async () => {
      findFirst.mockResolvedValue(null);

      const result = await repo.findByUserAndCustomer('mjv-1', 'cust-1');

      expect(result).toBeNull();
    });
  });

  describe('deleteByUserAndCustomer', () => {
    it('apaga pelo par (usuário, cliente) e devolve true quando havia linha', async () => {
      deleteMany.mockResolvedValue({ count: 1 });

      await expect(repo.deleteByUserAndCustomer('mjv-1', 'cust-1')).resolves.toBe(true);
      expect(deleteMany).toHaveBeenCalledWith({ where: { mjvUserId: 'mjv-1', customerId: 'cust-1' } });
    });

    it('devolve false, sem lançar, quando não havia atribuição', async () => {
      await expect(repo.deleteByUserAndCustomer('mjv-1', 'cust-1')).resolves.toBe(false);
    });
  });
});
