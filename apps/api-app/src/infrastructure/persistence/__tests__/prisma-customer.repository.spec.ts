import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { PrismaCustomerRepository } from '../prisma-customer.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import type { TenantToolsEnabled } from '../../../domain/shared/tenant-tools.types';

const now = new Date('2024-01-01T00:00:00Z');

const tools: TenantToolsEnabled = {
  personas_sinteticas: true,
  pesquisa_quali: false,
  workspaces: true,
  ai_squad: false,
};

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 't-1',
    name: 'Acme',
    slug: 'acme',
    status: 'active',
    planId: null,
    disabledAt: null,
    createdAt: now,
    updatedAt: now,
    legalName: null,
    tradeName: null,
    cnpj: null,
    contactEmail: null,
    phone: null,
    website: null,
    address: null,
    toolsEnabled: null,
    plan: null,
    ...over,
  };
}

describe('PrismaCustomerRepository', () => {
  let findFirst: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaCustomerRepository;

  beforeEach(() => {
    findFirst = vi.fn().mockResolvedValue(null);
    upsert = vi.fn().mockResolvedValue({});
    prisma = {
      tenant: { findFirst, upsert },
    } as unknown as PrismaService;
    repo = new PrismaCustomerRepository(prisma);
  });

  describe('findById', () => {
    it('mapeia toolsEnabled do row Prisma quando preenchido', async () => {
      findFirst.mockResolvedValue(makeRow({ toolsEnabled: tools }));

      const result = await repo.findById('t-1');

      expect(result).not.toBeNull();
      expect(result!.toolsEnabled).toEqual(tools);
    });

    it('mapeia toolsEnabled como null quando o banco retorna null', async () => {
      findFirst.mockResolvedValue(makeRow({ toolsEnabled: null }));

      const result = await repo.findById('t-1');

      expect(result).not.toBeNull();
      expect(result!.toolsEnabled).toBeNull();
    });

    it('não acha o cliente excluído: o where pede deletedAt nulo', async () => {
      await repo.findById('t-1');

      expect(findFirst.mock.calls[0]![0].where).toEqual({ id: 't-1', deletedAt: null });
    });

    it('retorna null quando tenant nao encontrado', async () => {
      findFirst.mockResolvedValue(null);

      const result = await repo.findById('missing');

      expect(result).toBeNull();
    });
  });

  describe('save', () => {
    it('inclui toolsEnabled no update do upsert quando ha valor', async () => {
      findFirst.mockResolvedValue(makeRow({ toolsEnabled: tools }));
      const customer = await repo.findById('t-1');
      expect(customer).not.toBeNull();

      await repo.save(customer!);

      const upsertArg = upsert.mock.calls[0]![0] as Record<string, any>;
      expect(upsertArg.update).toHaveProperty('toolsEnabled', tools);
    });

    it('usa Prisma.JsonNull no update quando toolsEnabled e null', async () => {
      findFirst.mockResolvedValue(makeRow({ toolsEnabled: null }));
      const customer = await repo.findById('t-1');

      await repo.save(customer!);

      const upsertArg = upsert.mock.calls[0]![0] as Record<string, any>;
      expect(upsertArg.update.toolsEnabled).toBe(Prisma.JsonNull);
    });
  });
});
