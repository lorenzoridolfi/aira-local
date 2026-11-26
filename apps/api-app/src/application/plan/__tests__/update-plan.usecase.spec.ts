import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UpdatePlanUseCase } from '../update-plan.usecase';
import { Plan } from '../../../domain/plan/plan.entity';
import { PlanNotFoundError } from '../../../domain/plan/plan.errors';
import type { PlanRepository } from '../../../domain/plan/plan.repository';

const PLANO_ID = '00000000-0000-0000-0000-0000000000aa';

function plano() {
  return Plan.reconstitute({
    id: PLANO_ID,
    name: 'Essencial',
    seats: 10,
    tokens: 100,
    storageGb: 500,
    trialDays: null,
    monthlyPrice: null,
    yearlyPrice: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

// Spec `ferramentas-so-no-tenant` (30/09/2026): o plano não carrega mais
// ferramenta. Editar grava só a linha do plano — sai a propagação para os
// tenants e usuários que este spec cobria (`PropagatePlanToolsUseCase`, apagado).
describe('UpdatePlanUseCase', () => {
  let planRepo: {
    findById: ReturnType<typeof vi.fn>;
    findAll: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let useCase: UpdatePlanUseCase;

  beforeEach(() => {
    planRepo = { findById: vi.fn(), findAll: vi.fn(), save: vi.fn().mockResolvedValue(undefined) };
    planRepo.findById.mockResolvedValue(plano());
    useCase = new UpdatePlanUseCase(planRepo as unknown as PlanRepository);
  });

  it('grava o plano com os campos novos', async () => {
    const r = await useCase.execute({ id: PLANO_ID, name: 'Essencial Plus', seats: 20 });

    expect(planRepo.save).toHaveBeenCalledOnce();
    expect(r.name).toBe('Essencial Plus');
    expect(r.seats).toBe(20);
    expect(r.tokens).toBe(100);
  });

  it('a resposta não traz ferramentas nem resumo de propagação', async () => {
    const r = await useCase.execute({ id: PLANO_ID, monthlyPrice: 99 });

    expect(r).not.toHaveProperty('featureFlags');
    expect(r).not.toHaveProperty('propagacao');
    expect(r.isTrial).toBe(false);
  });

  // FT-02: payload antigo com `featureFlags` não é erro. O zod do controller já
  // o descarta; se chegar até aqui por outro caminho, também é ignorado.
  it('featureFlags que chegue no input é ignorado', async () => {
    const r = await useCase.execute({
      id: PLANO_ID,
      name: 'Essencial',
      featureFlags: ['ai_squad'],
    } as Parameters<UpdatePlanUseCase['execute']>[0]);

    expect(r).not.toHaveProperty('featureFlags');
    const salvo = planRepo.save.mock.calls[0]![0] as Plan;
    expect(salvo.toProps()).not.toHaveProperty('featureFlags');
  });

  it('`actorName`/`actorRole` não vazam para os campos do plano', async () => {
    const r = await useCase.execute({
      id: PLANO_ID,
      seats: 12,
      actorName: 'Fulana',
      actorRole: 'mjv-admin',
    });

    expect(r).not.toHaveProperty('actorName');
    expect(r).not.toHaveProperty('actorRole');
    expect(r.name).toBe('Essencial');
  });

  it('plano inexistente lança PlanNotFoundError', async () => {
    planRepo.findById.mockResolvedValue(null);

    await expect(useCase.execute({ id: PLANO_ID })).rejects.toBeInstanceOf(PlanNotFoundError);
    expect(planRepo.save).not.toHaveBeenCalled();
  });
});
