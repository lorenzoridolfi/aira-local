import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaEmailMessageRepository } from '../prisma-email-message.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { EmailMessage } from '../../../domain/email-template/email-message.entity';

// Mensagem de e-mail é OVERRIDE: quando não existe linha, o produto cai no template
// padrão. Por isso as três decisões deste arquivo importam:
//
//  1. a chave é o par composto `scenarioId_locale` — a mesma mensagem existe por idioma;
//  2. `hasAnyOverride` pergunta por CENÁRIO, sem locale: é o que a UI usa para mostrar
//     "personalizado" mesmo que só um idioma tenha sido editado;
//  3. `delete` é `deleteMany`, então resetar uma mensagem que nunca foi editada é
//     silencioso — não é erro. É o comportamento que o botão "restaurar padrão" espera.

const now = new Date('2026-01-01T00:00:00Z');

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    scenarioId: 'convite.membro',
    locale: 'pt-BR',
    subject: 'Você foi convidado',
    bodyHtml: '<p>Olá</p>',
    ctaLabel: 'Aceitar convite',
    updatedAt: now,
    ...over,
  };
}

function makeMessage(over: Partial<Record<string, unknown>> = {}) {
  return EmailMessage.reconstitute({ ...makeRow(), ...over } as never);
}

describe('PrismaEmailMessageRepository', () => {
  let findUnique: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;
  let deleteMany: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaEmailMessageRepository;

  beforeEach(() => {
    findUnique = vi.fn().mockResolvedValue(null);
    findFirst = vi.fn().mockResolvedValue(null);
    upsert = vi.fn().mockResolvedValue({});
    deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    prisma = {
      emailMessage: { findUnique, findFirst, upsert, deleteMany },
    } as unknown as PrismaService;
    repo = new PrismaEmailMessageRepository(prisma);
  });

  describe('findByScenarioAndLocale', () => {
    it('busca pela chave composta cenário+idioma', async () => {
      await repo.findByScenarioAndLocale('convite.membro', 'pt-BR');

      expect(findUnique).toHaveBeenCalledWith({
        where: { scenarioId_locale: { scenarioId: 'convite.membro', locale: 'pt-BR' } },
      });
    });

    it('devolve null quando não há override — o produto cai no template padrão', async () => {
      await expect(repo.findByScenarioAndLocale('convite.membro', 'pt-BR')).resolves.toBeNull();
    });

    it('mapeia a linha inteira para a entidade', async () => {
      findUnique.mockResolvedValue(makeRow());

      const msg = await repo.findByScenarioAndLocale('convite.membro', 'pt-BR');

      expect(msg).toBeInstanceOf(EmailMessage);
      expect(msg!.toProps()).toEqual({
        scenarioId: 'convite.membro',
        locale: 'pt-BR',
        subject: 'Você foi convidado',
        bodyHtml: '<p>Olá</p>',
        ctaLabel: 'Aceitar convite',
        updatedAt: now,
      });
    });

    it('não confunde idiomas: o locale pedido é o que vai no where', async () => {
      await repo.findByScenarioAndLocale('convite.membro', 'en-US');

      expect(findUnique.mock.calls[0]![0].where.scenarioId_locale.locale).toBe('en-US');
    });
  });

  describe('hasAnyOverride', () => {
    it('pergunta pelo cenário SEM locale e seleciona só a chave', async () => {
      await repo.hasAnyOverride('convite.membro');

      expect(findFirst).toHaveBeenCalledWith({
        where: { scenarioId: 'convite.membro' },
        select: { scenarioId: true },
      });
    });

    it('devolve false quando nenhum idioma foi personalizado', async () => {
      await expect(repo.hasAnyOverride('convite.membro')).resolves.toBe(false);
    });

    it('devolve true quando existe override em QUALQUER idioma', async () => {
      findFirst.mockResolvedValue({ scenarioId: 'convite.membro' });

      await expect(repo.hasAnyOverride('convite.membro')).resolves.toBe(true);
    });
  });

  describe('save', () => {
    it('faz upsert pela chave composta', async () => {
      await repo.save(makeMessage());

      expect(upsert.mock.calls[0]![0].where).toEqual({
        scenarioId_locale: { scenarioId: 'convite.membro', locale: 'pt-BR' },
      });
    });

    it('o bloco create carrega cenário e idioma', async () => {
      await repo.save(makeMessage());

      expect(upsert.mock.calls[0]![0].create).toMatchObject({
        scenarioId: 'convite.membro',
        locale: 'pt-BR',
        subject: 'Você foi convidado',
      });
    });

    it('o bloco update NÃO reescreve cenário nem idioma', async () => {
      await repo.save(makeMessage());

      const u = upsert.mock.calls[0]![0].update;
      expect(u).not.toHaveProperty('scenarioId');
      expect(u).not.toHaveProperty('locale');
      expect(u).toEqual({
        subject: 'Você foi convidado',
        bodyHtml: '<p>Olá</p>',
        ctaLabel: 'Aceitar convite',
      });
    });

    it('não grava o updatedAt à mão — quem carimba é o banco', async () => {
      await repo.save(makeMessage());

      expect(upsert.mock.calls[0]![0].create).not.toHaveProperty('updatedAt');
      expect(upsert.mock.calls[0]![0].update).not.toHaveProperty('updatedAt');
    });

    it('aceita ctaLabel vazio', async () => {
      await repo.save(makeMessage({ ctaLabel: '' }));

      expect(upsert.mock.calls[0]![0].update.ctaLabel).toBe('');
    });
  });

  describe('delete', () => {
    it('apaga o override do par cenário+idioma', async () => {
      await repo.delete('convite.membro', 'pt-BR');

      expect(deleteMany).toHaveBeenCalledWith({
        where: { scenarioId: 'convite.membro', locale: 'pt-BR' },
      });
    });

    it('resetar mensagem nunca editada é silencioso, não erro', async () => {
      deleteMany.mockResolvedValue({ count: 0 });

      await expect(repo.delete('convite.membro', 'en-US')).resolves.toBeUndefined();
    });
  });
});
