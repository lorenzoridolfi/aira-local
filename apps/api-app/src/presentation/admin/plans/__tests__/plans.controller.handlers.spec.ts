import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { PlansController } from '../plans.controller';
import { CreatePlanUseCase } from '../../../../application/plan/create-plan.usecase';
import { ListPlansUseCase } from '../../../../application/plan/list-plans.usecase';
import { UpdatePlanUseCase } from '../../../../application/plan/update-plan.usecase';
import { ValidationError } from '../../../../domain/errors';

// Arquivo separado de `plans.controller.spec.ts` de propósito: aquele verifica a
// AUTORIZAÇÃO declarada (RolesGuard + Reflector) e não chama nenhum handler; este
// verifica o COMPORTAMENTO dos handlers. Manter os dois assuntos em arquivos distintos
// evita que uma edição em um conflite com a outra.

// Test doubles: o `any` é deliberado. `vi.fn(async () => x)` infere assinatura VAZIA e
// tipar com a classe real obrigaria a implementar dependências que o teste não usa.
/* eslint-disable @typescript-eslint/no-explicit-any */

function planoValido() {
  return { name: 'Enterprise', seats: 50, tokens: 1_000_000, storageGb: 100 };
}

describe('PlansController — handlers', () => {
  let controller: PlansController;
  let createPlan: any;
  let listPlans: any;
  let updatePlan: any;

  beforeEach(async () => {
    createPlan = { execute: vi.fn().mockResolvedValue({ id: 'plan-1' }) };
    listPlans = { execute: vi.fn().mockResolvedValue([]) };
    updatePlan = { execute: vi.fn().mockResolvedValue({ id: 'plan-1' }) };

    const module = await Test.createTestingModule({
      controllers: [PlansController],
      providers: [
        { provide: CreatePlanUseCase, useValue: createPlan },
        { provide: ListPlansUseCase, useValue: listPlans },
        { provide: UpdatePlanUseCase, useValue: updatePlan },
      ],
    }).compile();

    controller = module.get(PlansController);
  });

  describe('list', () => {
    it('devolve o que o caso de uso retorna', async () => {
      const planos = [{ id: 'plan-1', name: 'Enterprise' }];
      listPlans.execute.mockResolvedValue(planos);

      await expect(controller.list()).resolves.toBe(planos);
    });
  });

  describe('create', () => {
    it('repassa só os campos do plano ao caso de uso', async () => {
      await controller.create({ body: planoValido() } as any);

      expect(createPlan.execute).toHaveBeenCalledWith(planoValido());
    });

    // FT-02 (spec `ferramentas-so-no-tenant`): o plano não tem ferramentas. O
    // front antigo ainda pode mandar `featureFlags`; o zod não é `.strict()`,
    // então o campo é descartado em silêncio, sem 422.
    it('POST /admin/plans com featureFlags no corpo cria o plano e ignora o campo', async () => {
      const body = { ...planoValido(), featureFlags: ['personas_sinteticas', 'ai_squad'] };

      await expect(controller.create({ body } as any)).resolves.toEqual({ id: 'plan-1' });

      expect(createPlan.execute).toHaveBeenCalledWith(planoValido());
      expect(createPlan.execute.mock.calls[0][0]).not.toHaveProperty('featureFlags');
    });

    it('aceita os campos opcionais de preço e trial', async () => {
      const body = { ...planoValido(), trialDays: 14, monthlyPrice: 0, yearlyPrice: 1200 };

      await controller.create({ body } as any);

      expect(createPlan.execute).toHaveBeenCalledWith(
        expect.objectContaining({ trialDays: 14, monthlyPrice: 0, yearlyPrice: 1200 })
      );
    });

    it('devolve o resultado do caso de uso', async () => {
      const criado = { id: 'plan-1', name: 'Enterprise' };
      createPlan.execute.mockResolvedValue(criado);

      await expect(controller.create({ body: planoValido() } as any)).resolves.toBe(criado);
    });

    it('rejeita seats zero com a mensagem do schema e NÃO chama o caso de uso', async () => {
      const body = { ...planoValido(), seats: 0 };

      await expect(controller.create({ body } as any)).rejects.toThrow(
        'seats deve ser maior que zero'
      );
      expect(createPlan.execute).not.toHaveBeenCalled();
    });

    it('rejeita seats negativo', async () => {
      await expect(
        controller.create({ body: { ...planoValido(), seats: -1 } } as any)
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('rejeita nome vazio', async () => {
      await expect(
        controller.create({ body: { ...planoValido(), name: '' } } as any)
      ).rejects.toThrow('Nome é obrigatório');
    });

    it('rejeita seats fracionário (o schema exige inteiro)', async () => {
      await expect(
        controller.create({ body: { ...planoValido(), seats: 1.5 } } as any)
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('rejeita corpo ausente', async () => {
      await expect(controller.create({ body: undefined } as any)).rejects.toBeInstanceOf(
        ValidationError
      );
      expect(createPlan.execute).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('funde o id da rota com os campos enviados', async () => {
      await controller.update('plan-1', { body: { seats: 80 } } as any);

      expect(updatePlan.execute).toHaveBeenCalledWith({ id: 'plan-1', seats: 80 });
    });

    it('aceita corpo vazio: nenhum campo é obrigatório no update', async () => {
      await controller.update('plan-1', { body: {} } as any);

      expect(updatePlan.execute).toHaveBeenCalledWith({ id: 'plan-1' });
    });

    it('aceita trialDays nulo (o schema permite null para remover o trial)', async () => {
      await controller.update('plan-1', { body: { trialDays: null } } as any);

      expect(updatePlan.execute).toHaveBeenCalledWith({ id: 'plan-1', trialDays: null });
    });

    it('devolve o resultado do caso de uso', async () => {
      const atualizado = { id: 'plan-1', seats: 80 };
      updatePlan.execute.mockResolvedValue(atualizado);

      await expect(controller.update('plan-1', { body: { seats: 80 } } as any)).resolves.toBe(
        atualizado
      );
    });

    it('rejeita seats zero sem chamar o caso de uso', async () => {
      await expect(
        controller.update('plan-1', { body: { seats: 0 } } as any)
      ).rejects.toBeInstanceOf(ValidationError);
      expect(updatePlan.execute).not.toHaveBeenCalled();
    });

    it('rejeita monthlyPrice negativo', async () => {
      await expect(
        controller.update('plan-1', { body: { monthlyPrice: -1 } } as any)
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('PATCH com featureFlags no corpo ignora o campo', async () => {
      await controller.update('plan-1', { body: { seats: 80, featureFlags: ['ai_squad'] } } as any);

      expect(updatePlan.execute).toHaveBeenCalledWith({ id: 'plan-1', seats: 80 });
    });

    it('repassa o ator do request para o caso de uso', async () => {
      await controller.update('plan-1', {
        body: { seats: 80 },
        user: { name: 'Fulana', roles: ['customer-admin', 'mjv-admin'] },
      } as any);

      expect(updatePlan.execute).toHaveBeenCalledWith(
        expect.objectContaining({ actorName: 'Fulana', actorRole: 'mjv-admin' })
      );
    });

    it('sem req.user, o ator vai indefinido em vez de estourar', async () => {
      await controller.update('plan-1', { body: { seats: 80 } } as any);

      expect(updatePlan.execute).toHaveBeenCalledWith(
        expect.objectContaining({ actorName: undefined, actorRole: undefined })
      );
    });
  });
});
