import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { PrismaCustomerMemberRepository } from '../prisma-customer-member.repository';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import type { PrismaService } from '../../prisma/prisma.service';

const now = new Date('2024-01-01T00:00:00Z');

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'u-1',
    tenantId: 't-1',
    email: 'a@company.com',
    name: 'Ana',
    appRole: 'customer-member',
    status: 'active',
    keycloakId: null,
    disabledAt: null,
    featureFlags: null,
    createdAt: now,
    updatedAt: now,
    lastAccessAt: null,
    ...over,
  };
}

describe('PrismaCustomerMemberRepository', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaCustomerMemberRepository;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([]);
    findFirst = vi.fn().mockResolvedValue(null);
    upsert = vi.fn().mockResolvedValue({});
    prisma = {
      user: { findMany, findFirst, upsert, count: vi.fn().mockResolvedValue(0) },
    } as unknown as PrismaService;
    repo = new PrismaCustomerMemberRepository(prisma);
  });

  describe('findAllByTenant', () => {
    it('mapeia featureFlags do resultado Prisma quando preenchido', async () => {
      const flags = [{ name: 'Personas', enable: true }];
      findMany.mockResolvedValue([makeRow({ featureFlags: flags })]);

      const result = await repo.findAllByTenant('t-1');

      expect(result).toHaveLength(1);
      expect(result[0]!.featureFlags).toEqual(flags);
    });

    it('mapeia featureFlags como null quando o banco retorna null', async () => {
      findMany.mockResolvedValue([makeRow({ featureFlags: null })]);

      const result = await repo.findAllByTenant('t-1');

      expect(result[0]!.featureFlags).toBeNull();
    });

    // A coluna existe no banco desde 06/2024, mas nunca subia até o domínio — e
    // era por isso que `GetCustomerOverviewUseCase` devolvia `null` cravado para
    // todo membro de cliente, fazendo a Visão geral exibir "convite pendente"
    // para a organização inteira.
    it('mapeia lastAccessAt quando o banco tem a data', async () => {
      const acesso = new Date('2026-09-15T10:30:00Z');
      findMany.mockResolvedValue([makeRow({ lastAccessAt: acesso })]);

      const result = await repo.findAllByTenant('t-1');

      expect(result[0]!.lastAccessAt).toEqual(acesso);
    });

    it('mapeia lastAccessAt como null quando o valor do banco é null', async () => {
      findMany.mockResolvedValue([makeRow({ lastAccessAt: null })]);

      const result = await repo.findAllByTenant('t-1');

      expect(result[0]!.lastAccessAt).toBeNull();
    });
  });

  describe('findById', () => {
    it('mapeia featureFlags do resultado Prisma', async () => {
      const flags = [{ name: 'Pesquisa Quali', enable: false }];
      findFirst.mockResolvedValue(makeRow({ featureFlags: flags }));

      const result = await repo.findById('u-1', 't-1');

      expect(result).not.toBeNull();
      expect(result!.featureFlags).toEqual(flags);
    });

    it('retorna null quando membro nao encontrado', async () => {
      findFirst.mockResolvedValue(null);

      const result = await repo.findById('missing', 't-1');

      expect(result).toBeNull();
    });

    it('mapeia lastAccessAt', async () => {
      const acesso = new Date('2026-09-15T10:30:00Z');
      findFirst.mockResolvedValue(makeRow({ lastAccessAt: acesso }));

      const result = await repo.findById('u-1', 't-1');

      expect(result!.lastAccessAt).toEqual(acesso);
    });
  });

  // ⚠️ Este bloco existe para IMPEDIR uma regressão fácil de introduzir: se
  // alguém "completar" o `save()` incluindo `lastAccessAt`, toda troca de papel
  // ou desativação passaria a sobrescrever o carimbo do login com o valor que a
  // entidade carrega em memória — apagando o último acesso da pessoa a cada
  // edição administrativa. Quem grava esse campo é `UserRepository.touchLastAccess`.
  describe('save', () => {
    it('NÃO persiste lastAccessAt — nem em create, nem em update', async () => {
      const member = CustomerMember.reconstitute({
        id: 'u-9',
        tenantId: 't-1',
        email: 'ana@company.com',
        name: 'Ana',
        appRole: 'customer-member',
        status: 'active',
        keycloakId: null,
        disabledAt: null,
        featureFlags: null,
        createdAt: now,
        updatedAt: now,
        lastAccessAt: new Date('2026-09-15T10:30:00Z'),
      });

      await repo.save(member);

      const arg = upsert.mock.calls[0]![0];
      expect(arg.create).not.toHaveProperty('lastAccessAt');
      expect(arg.update).not.toHaveProperty('lastAccessAt');
    });
  });

  describe('countActiveAdminsByTenant', () => {
    it('conta apenas customer-admin com status active', async () => {
      const count = vi.fn().mockResolvedValue(2);
      prisma = { user: { findMany, findFirst, upsert, count } } as unknown as PrismaService;
      repo = new PrismaCustomerMemberRepository(prisma);

      const total = await repo.countActiveAdminsByTenant('t-1');

      expect(total).toBe(2);
      expect(count).toHaveBeenCalledWith({
        where: { tenantId: 't-1', appRole: 'customer-admin', status: 'active' },
      });
    });

    it.each([0, 1])('devolve a contagem crua do banco (%i)', async (esperado) => {
      const count = vi.fn().mockResolvedValue(esperado);
      prisma = { user: { findMany, findFirst, upsert, count } } as unknown as PrismaService;
      repo = new PrismaCustomerMemberRepository(prisma);

      await expect(repo.countActiveAdminsByTenant('t-1')).resolves.toBe(esperado);
    });

    // ⚠️ ASSERCAO MUDADA EM 11/09/2026, de proposito — nao e regressao.
    //
    // Ate aqui este caso provava que countActiveByTenant somava `pending` e
    // countActiveAdminsByTenant nao. Com o convite virando entidade propria,
    // NENHUM User nasce mais `pending`: o convite e uma linha em `invitations`, e
    // o aceite cria o usuario ja `active`. A migration de backfill converteu os
    // pendentes legados. O `{ in: [...] }` passou a casar um valor que nao existe.
    //
    // O que sobra de diferenca entre os dois metodos e SO o filtro por appRole.
    it('as duas contagens olham so para active; a diferenca e o filtro de role', async () => {
      const count = vi.fn().mockResolvedValue(0);
      prisma = { user: { findMany, findFirst, upsert, count } } as unknown as PrismaService;
      repo = new PrismaCustomerMemberRepository(prisma);

      await repo.countActiveAdminsByTenant('t-1');
      await repo.countActiveByTenant('t-1');

      const [adminsArg] = count.mock.calls[0] as [Record<string, any>];
      const [ativosArg] = count.mock.calls[1] as [Record<string, any>];
      expect(adminsArg.where.status).toBe('active');
      expect(ativosArg.where.status).toBe('active');
      expect(adminsArg.where.appRole).toBe('customer-admin');
      expect(ativosArg.where.appRole).toBeUndefined();
    });

    it('countActiveByTenant NAO conta pending — nenhum User nasce pendente desde o convite-entidade', async () => {
      const count = vi.fn().mockResolvedValue(0);
      prisma = { user: { findMany, findFirst, upsert, count } } as unknown as PrismaService;
      repo = new PrismaCustomerMemberRepository(prisma);

      await repo.countActiveByTenant('t-1');

      const [arg] = count.mock.calls[0] as [Record<string, any>];
      expect(arg.where.status).not.toEqual({ in: ['active', 'pending'] });
      // A parcela dos convites vem de InvitationRepository.countUsableByTenant,
      // e quem soma as duas e o GetSeatUsageUseCase (T11).
      expect(arg.where.status).toBe('active');
    });
  });

  describe('save', () => {
    it('inclui featureFlags no update do upsert', async () => {
      const flags = [{ name: 'Personas', enable: true }];
      findFirst.mockResolvedValue(makeRow({ featureFlags: flags }));
      const member = await repo.findById('u-1', 't-1');
      expect(member).not.toBeNull();

      await repo.save(member!);

      const upsertArg = upsert.mock.calls[0]![0] as Record<string, any>;
      expect(upsertArg.update).toHaveProperty('featureFlags', flags);
    });

    it('usa Prisma.JsonNull no update quando nao ha flags', async () => {
      findFirst.mockResolvedValue(makeRow({ featureFlags: null }));
      const member = await repo.findById('u-1', 't-1');

      await repo.save(member!);

      const upsertArg = upsert.mock.calls[0]![0] as Record<string, any>;
      expect(upsertArg.update).toHaveProperty('featureFlags', Prisma.JsonNull);
    });
  });
});
