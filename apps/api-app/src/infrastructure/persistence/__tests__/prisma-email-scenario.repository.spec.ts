import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaEmailScenarioRepository } from '../prisma-email-scenario.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { EmailScenario } from '../../../domain/email-template/email-scenario.entity';

// Este repositório mistura DOIS regimes de exclusão, e a mistura é a parte que só se
// enxerga aqui:
//
//  - `findAll` filtra `deletedAt: null` (soft delete);
//  - `findById` e `existsById` NÃO filtram — enxergam o cenário apagado;
//  - `delete` é `delete` de verdade (hard delete), não marcação.
//
// A assimetria é proposital: `existsById` guarda a criação contra colisão de id com um
// cenário apagado. Os testes registram cada um dos três comportamentos separadamente,
// porque uniformizá-los "por consistência" quebraria a guarda sem nenhum teste reclamar.

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'convite.membro',
    label: 'Convite de membro',
    section: 'notifications',
    applicableProfiles: ['customer-admin'],
    paused: false,
    isCustom: false,
    deletedAt: null,
    ...over,
  };
}

function makeScenario(over: Partial<Record<string, unknown>> = {}) {
  return EmailScenario.reconstitute({ ...makeRow(), ...over } as never);
}

describe('PrismaEmailScenarioRepository', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let findUnique: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;
  let del: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaEmailScenarioRepository;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([]);
    findUnique = vi.fn().mockResolvedValue(null);
    findFirst = vi.fn().mockResolvedValue(null);
    upsert = vi.fn().mockResolvedValue({});
    del = vi.fn().mockResolvedValue({});
    prisma = {
      emailScenario: { findMany, findUnique, findFirst, upsert, delete: del },
    } as unknown as PrismaService;
    repo = new PrismaEmailScenarioRepository(prisma);
  });

  describe('findAll', () => {
    it('esconde cenários apagados e ordena por seção e id', async () => {
      await repo.findAll();

      expect(findMany).toHaveBeenCalledWith({
        where: { deletedAt: null },
        orderBy: [{ section: 'asc' }, { id: 'asc' }],
      });
    });

    it('mapeia cada linha para entidade', async () => {
      findMany.mockResolvedValue([makeRow(), makeRow({ id: 'senha.reset', paused: true })]);

      const cenarios = await repo.findAll();

      expect(cenarios).toHaveLength(2);
      expect(cenarios[0]).toBeInstanceOf(EmailScenario);
      expect(cenarios[1]!.id).toBe('senha.reset');
      expect(cenarios[1]!.toProps().paused).toBe(true);
    });

    it('preserva a lista de perfis aplicáveis', async () => {
      findMany.mockResolvedValue([
        makeRow({ applicableProfiles: ['mjv-admin', 'customer-admin'] }),
      ]);

      const [cenario] = await repo.findAll();

      expect(cenario!.toProps().applicableProfiles).toEqual(['mjv-admin', 'customer-admin']);
    });

    it('devolve lista vazia quando não há cenário', async () => {
      await expect(repo.findAll()).resolves.toEqual([]);
    });
  });

  describe('findById', () => {
    it('busca pela chave primária SEM filtrar deletedAt', async () => {
      await repo.findById('convite.membro');

      expect(findUnique).toHaveBeenCalledWith({ where: { id: 'convite.membro' } });
    });

    it('devolve null quando não existe', async () => {
      await expect(repo.findById('inexistente')).resolves.toBeNull();
    });

    it('enxerga o cenário apagado e preserva o deletedAt', async () => {
      const apagadoEm = new Date('2026-02-01T00:00:00Z');
      findUnique.mockResolvedValue(makeRow({ deletedAt: apagadoEm }));

      const cenario = await repo.findById('convite.membro');

      expect(cenario!.toProps().deletedAt).toBe(apagadoEm);
    });

    it('preserva a marca isCustom', async () => {
      findUnique.mockResolvedValue(makeRow({ isCustom: true }));

      const cenario = await repo.findById('convite.membro');

      expect(cenario!.toProps().isCustom).toBe(true);
    });
  });

  describe('existsById', () => {
    it('seleciona só o id — não carrega a linha inteira', async () => {
      await repo.existsById('convite.membro');

      expect(findFirst).toHaveBeenCalledWith({
        where: { id: 'convite.membro' },
        select: { id: true },
      });
    });

    it('devolve false quando não há linha', async () => {
      await expect(repo.existsById('inexistente')).resolves.toBe(false);
    });

    it('devolve true para cenário existente', async () => {
      findFirst.mockResolvedValue({ id: 'convite.membro' });

      await expect(repo.existsById('convite.membro')).resolves.toBe(true);
    });

    it('devolve true para cenário APAGADO — é a guarda contra reuso de id', async () => {
      // Sem `deletedAt: null` no where de propósito: criar um cenário com o id de um
      // apagado colidiria na chave primária.
      findFirst.mockResolvedValue({ id: 'convite.membro' });

      await expect(repo.existsById('convite.membro')).resolves.toBe(true);
    });
  });

  describe('save', () => {
    it('faz upsert endereçado pelo id', async () => {
      await repo.save(makeScenario());

      expect(upsert.mock.calls[0]![0].where).toEqual({ id: 'convite.membro' });
    });

    it('o bloco create carrega id e isCustom', async () => {
      await repo.save(makeScenario({ isCustom: true }));

      expect(upsert.mock.calls[0]![0].create).toMatchObject({
        id: 'convite.membro',
        isCustom: true,
      });
    });

    it('o bloco update NÃO reescreve id nem isCustom', async () => {
      // `isCustom` distingue cenário de catálogo de cenário criado pelo cliente; um
      // update não pode converter um no outro.
      await repo.save(makeScenario());

      const u = upsert.mock.calls[0]![0].update;
      expect(u).not.toHaveProperty('id');
      expect(u).not.toHaveProperty('isCustom');
    });

    it('propaga paused e deletedAt no update', async () => {
      const apagadoEm = new Date('2026-02-01T00:00:00Z');

      await repo.save(makeScenario({ paused: true, deletedAt: apagadoEm }));

      expect(upsert.mock.calls[0]![0].update).toMatchObject({
        paused: true,
        deletedAt: apagadoEm,
      });
    });
  });

  describe('delete', () => {
    it('apaga de verdade pela chave primária', async () => {
      await repo.delete('convite.membro');

      expect(del).toHaveBeenCalledWith({ where: { id: 'convite.membro' } });
    });

    it('propaga a falha do Prisma quando o registro não existe', async () => {
      del.mockRejectedValue(new Error('Record to delete does not exist'));

      await expect(repo.delete('inexistente')).rejects.toThrow('Record to delete does not exist');
    });
  });
});
