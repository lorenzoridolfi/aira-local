import { describe, expect, it } from 'vitest';
import { Plan, type PlanProps } from '../plan.entity';
import { PlanNameRequiredError, PlanInvalidFieldError } from '../plan.errors';

function makeInput(overrides: Partial<Parameters<typeof Plan.create>[0]> = {}) {
  return { name: 'Pro', seats: 10, tokens: 1_000_000, storageGb: 50, ...overrides };
}

function makeProps(overrides: Partial<PlanProps> = {}): PlanProps {
  const now = new Date('2026-01-01T00:00:00Z');
  return {
    id: 'plan-1',
    name: 'Pro',
    seats: 10,
    tokens: 1_000_000,
    storageGb: 50,
    trialDays: null,
    monthlyPrice: 199,
    yearlyPrice: 1990,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Plan', () => {
  describe('create', () => {
    it('normaliza o nome e aplica os defaults dos campos opcionais', () => {
      const plan = Plan.create(makeInput({ name: '  Pro  ' }));

      expect(plan.name).toBe('Pro');
      expect(plan.toProps()).not.toHaveProperty('featureFlags');
      expect(plan.trialDays).toBeNull();
      expect(plan.monthlyPrice).toBeNull();
      expect(plan.yearlyPrice).toBeNull();
      expect(plan.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(plan.createdAt).toEqual(plan.updatedAt);
    });

    it('preserva os opcionais quando informados', () => {
      const plan = Plan.create(
        makeInput({ trialDays: 14, monthlyPrice: 0, yearlyPrice: 0 })
      );

      expect(plan.trialDays).toBe(14);
      // Zero é preço válido: o guard rejeita NEGATIVO, e `?? null` não pode confundir 0 com ausente.
      expect(plan.monthlyPrice).toBe(0);
      expect(plan.yearlyPrice).toBe(0);
    });

    it.each([
      ['nome vazio', { name: '' }, PlanNameRequiredError],
      ['nome só com espaços', { name: '   ' }, PlanNameRequiredError],
      ['seats zero', { seats: 0 }, PlanInvalidFieldError],
      ['seats negativo', { seats: -1 }, PlanInvalidFieldError],
      ['tokens zero', { tokens: 0 }, PlanInvalidFieldError],
      ['storageGb zero', { storageGb: 0 }, PlanInvalidFieldError],
      ['trialDays zero', { trialDays: 0 }, PlanInvalidFieldError],
      ['trialDays negativo', { trialDays: -5 }, PlanInvalidFieldError],
      ['monthlyPrice negativo', { monthlyPrice: -1 }, PlanInvalidFieldError],
      ['yearlyPrice negativo', { yearlyPrice: -1 }, PlanInvalidFieldError],
    ])('rejeita %s', (_caso, overrides, erro) => {
      expect(() => Plan.create(makeInput(overrides))).toThrow(erro);
    });
  });

  describe('isTrial', () => {
    it('é verdadeiro quando há trialDays e falso quando não há', () => {
      expect(Plan.create(makeInput({ trialDays: 7 })).isTrial).toBe(true);
      expect(Plan.create(makeInput()).isTrial).toBe(false);
    });
  });

  describe('update', () => {
    it('altera só o que foi informado e move o updatedAt', () => {
      const plan = Plan.reconstitute(makeProps());
      const antes = plan.updatedAt;

      plan.update({ name: '  Enterprise  ', seats: 50 });

      expect(plan.name).toBe('Enterprise');
      expect(plan.seats).toBe(50);
      expect(plan.tokens).toBe(1_000_000);
      expect(plan.storageGb).toBe(50);
      expect(plan.updatedAt.getTime()).toBeGreaterThanOrEqual(antes.getTime());
      expect(plan.createdAt).toEqual(makeProps().createdAt);
    });

    // Fecha o bug do `applyFeatureFlagField` (baseline de 30/09/2026): todo
    // `update` sem `featureFlags` gravava `[]` no plano. O campo saiu da
    // entidade (spec `ferramentas-so-no-tenant`, FT-02), e o update só toca o
    // que foi informado.
    it('update sem featureFlags não apaga nada', () => {
      const plan = Plan.reconstitute(makeProps());
      const antes = plan.toProps();

      plan.update({});

      const { updatedAt: _a, ...negocioAntes } = antes;
      const { updatedAt: _d, ...negocioDepois } = plan.toProps();
      expect(negocioDepois).toEqual(negocioAntes);
    });

    it('update vazio não altera nenhum campo de negócio', () => {
      const plan = Plan.reconstitute(makeProps());

      plan.update({});

      expect(plan.toProps()).toMatchObject({
        name: 'Pro',
        seats: 10,
        tokens: 1_000_000,
        storageGb: 50,
        trialDays: null,
        monthlyPrice: 199,
        yearlyPrice: 1990,
      });
    });

    it('aceita null nos campos de preço e trial — é como se apaga o valor', () => {
      const plan = Plan.reconstitute(makeProps({ trialDays: 30 }));

      plan.update({ trialDays: null, monthlyPrice: null, yearlyPrice: null });

      expect(plan.trialDays).toBeNull();
      expect(plan.monthlyPrice).toBeNull();
      expect(plan.yearlyPrice).toBeNull();
      expect(plan.isTrial).toBe(false);
    });

    it('aceita zero nos preços — zero não é o mesmo que apagar', () => {
      const plan = Plan.reconstitute(makeProps());

      plan.update({ monthlyPrice: 0, yearlyPrice: 0 });

      expect(plan.monthlyPrice).toBe(0);
      expect(plan.yearlyPrice).toBe(0);
    });

    // FT-02: payload antigo com `featureFlags` não é erro — é ignorado.
    it('featureFlags no update é ignorado e não entra nos props', () => {
      const plan = Plan.reconstitute(makeProps());

      plan.update({ name: 'Pro', featureFlags: ['ai_squad'] } as Parameters<Plan['update']>[0]);

      expect(plan.toProps()).not.toHaveProperty('featureFlags');
    });

    it.each([
      ['nome vazio', { name: '' }, PlanNameRequiredError],
      ['nome só com espaços', { name: '  ' }, PlanNameRequiredError],
      ['seats zero', { seats: 0 }, PlanInvalidFieldError],
      ['tokens negativo', { tokens: -1 }, PlanInvalidFieldError],
      ['storageGb zero', { storageGb: 0 }, PlanInvalidFieldError],
      ['trialDays zero', { trialDays: 0 }, PlanInvalidFieldError],
      ['monthlyPrice negativo', { monthlyPrice: -0.01 }, PlanInvalidFieldError],
      ['yearlyPrice negativo', { yearlyPrice: -1 }, PlanInvalidFieldError],
    ])('rejeita %s', (_caso, patch, erro) => {
      const plan = Plan.reconstitute(makeProps());
      expect(() => plan.update(patch)).toThrow(erro);
    });

    it('update que falha no meio não deixa o campo anterior alterado pela metade', () => {
      const plan = Plan.reconstitute(makeProps());

      // `seats` é aplicado em applyLimitFields, que roda DEPOIS de applyIdentityFields:
      // o nome já terá sido escrito quando o seats explodir. Este teste FIXA esse
      // comportamento (update não é atômico) para que uma mudança futura seja deliberada.
      expect(() => plan.update({ name: 'Novo', seats: 0 })).toThrow(PlanInvalidFieldError);
      expect(plan.name).toBe('Novo');
      expect(plan.seats).toBe(10);
    });
  });

  describe('encapsulamento', () => {
    it('toProps devolve cópia: mutar o retorno não altera a entidade', () => {
      const plan = Plan.reconstitute(makeProps());

      plan.toProps().name = 'injetado';

      expect(plan.name).toBe('Pro');
    });

    it('reconstitute preserva os props recebidos', () => {
      const props = makeProps({ id: 'plan-42', name: 'Legacy' });

      const plan = Plan.reconstitute(props);

      expect(plan.id).toBe('plan-42');
      expect(plan.name).toBe('Legacy');
      expect(plan.toProps()).toEqual(props);
    });
  });
});
