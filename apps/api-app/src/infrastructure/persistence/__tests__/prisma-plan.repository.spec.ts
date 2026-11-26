import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaPlanRepository } from '../prisma-plan.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { Plan } from '../../../domain/plan/plan.entity';

// Plano é catálogo global — não tem tenant. O que este repositório decide, e o que os
// testes travam:
//
//  1. `save` é UPSERT, e os blocos `create` e `update` não são iguais: o `update` NÃO
//     reescreve o id. Um upsert que mandasse o id no update trocaria a chave de um plano
//     já contratado.
//  2. os campos anuláveis (`trialDays`, `monthlyPrice`, `yearlyPrice`) têm de chegar como
//     `null`, não sumir — `undefined` no Prisma significa "não mexer", e um plano nunca
//     perderia o trial.

const now = new Date('2026-01-01T00:00:00Z');

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'plan-1',
    name: 'Enterprise',
    seats: 50,
    tokens: 1_000_000,
    storageGb: 100,
    trialDays: 14,
    monthlyPrice: 990,
    yearlyPrice: 9900,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

function makePlan(over: Partial<Record<string, unknown>> = {}) {
  return Plan.reconstitute({ ...makeRow(), ...over } as never);
}

describe('PrismaPlanRepository', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let findUnique: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaPlanRepository;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([]);
    findUnique = vi.fn().mockResolvedValue(null);
    upsert = vi.fn().mockResolvedValue({});
    prisma = { plan: { findMany, findUnique, upsert } } as unknown as PrismaService;
    repo = new PrismaPlanRepository(prisma);
  });

  describe('findAll', () => {
    it('lista do mais recente para o mais antigo, sem filtro de tenant', async () => {
      await repo.findAll();

      expect(findMany).toHaveBeenCalledWith({ orderBy: { createdAt: 'desc' } });
    });

    it('mapeia cada linha para a entidade', async () => {
      findMany.mockResolvedValue([makeRow(), makeRow({ id: 'plan-2', name: 'Starter' })]);

      const planos = await repo.findAll();

      expect(planos).toHaveLength(2);
      expect(planos[0]).toBeInstanceOf(Plan);
      expect(planos[1]!.name).toBe('Starter');
    });

    it('devolve lista vazia quando não há plano', async () => {
      await expect(repo.findAll()).resolves.toEqual([]);
    });
  });

  describe('findById', () => {
    it('busca pela chave primária', async () => {
      await repo.findById('plan-1');

      expect(findUnique).toHaveBeenCalledWith({ where: { id: 'plan-1' } });
    });

    it('devolve null quando o plano não existe', async () => {
      await expect(repo.findById('plan-inexistente')).resolves.toBeNull();
    });

    it('mapeia todos os campos da linha', async () => {
      findUnique.mockResolvedValue(makeRow());

      const plano = await repo.findById('plan-1');

      expect(plano).toBeInstanceOf(Plan);
      expect(plano!.name).toBe('Enterprise');
      expect(plano!.seats).toBe(50);
      expect(plano!.toProps()).not.toHaveProperty('featureFlags');
      expect(plano!.trialDays).toBe(14);
      expect(plano!.monthlyPrice).toBe(990);
    });

    it('preserva os anuláveis vindos como null', async () => {
      findUnique.mockResolvedValue(
        makeRow({ trialDays: null, monthlyPrice: null, yearlyPrice: null })
      );

      const plano = await repo.findById('plan-1');

      expect(plano!.trialDays).toBeNull();
      expect(plano!.monthlyPrice).toBeNull();
      expect(plano!.yearlyPrice).toBeNull();
    });
  });

  describe('save', () => {
    it('faz upsert endereçado pelo id', async () => {
      await repo.save(makePlan());

      expect(upsert).toHaveBeenCalledTimes(1);
      expect(upsert.mock.calls[0]![0].where).toEqual({ id: 'plan-1' });
    });

    it('o bloco create carrega o id', async () => {
      await repo.save(makePlan());

      expect(upsert.mock.calls[0]![0].create).toMatchObject({ id: 'plan-1', name: 'Enterprise' });
    });

    it('o bloco update NÃO carrega o id — plano não troca de chave', async () => {
      await repo.save(makePlan());

      expect(upsert.mock.calls[0]![0].update).not.toHaveProperty('id');
    });

    it('grava os mesmos campos de negócio nos dois blocos', async () => {
      await repo.save(makePlan());

      const { create, update } = upsert.mock.calls[0]![0];
      const negocio = ({ id: _id, ...resto }: Record<string, unknown>) => resto;
      expect(negocio(update)).toEqual(negocio(create));
    });

    it('manda null (não undefined) nos anuláveis, para conseguir REMOVER o trial', async () => {
      await repo.save(makePlan({ trialDays: null, monthlyPrice: null, yearlyPrice: null }));

      const { update } = upsert.mock.calls[0]![0];
      expect(update.trialDays).toBeNull();
      expect(update.monthlyPrice).toBeNull();
      expect(update.yearlyPrice).toBeNull();
    });

    // FT-01/FT-02 (spec `ferramentas-so-no-tenant`): o plano não tem mais
    // ferramentas, e a coluna `plans.feature_flags` sai do banco.
    it('não grava featureFlags em nenhum dos blocos', async () => {
      await repo.save(makePlan());

      const { create, update } = upsert.mock.calls[0]![0];
      expect(create).not.toHaveProperty('featureFlags');
      expect(update).not.toHaveProperty('featureFlags');
    });
  });
});
