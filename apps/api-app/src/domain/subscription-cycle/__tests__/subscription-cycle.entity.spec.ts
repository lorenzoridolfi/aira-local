import { SubscriptionCycle } from '../subscription-cycle.entity';
import type { SubscriptionCycleProps } from '../subscription-cycle.entity';

const entrada = {
  tenantId: 'ten-1',
  planId: 'plan-1',
  totalMembers: 10,
  totalTokens: 100_000,
  storage: 5_368_709_120,
  renewalDate: new Date('2027-01-01T00:00:00Z'),
  paymentType: 'boleto',
  totalPersonas: 25,
  totalInterviews: 50,
};

describe('SubscriptionCycle', () => {
  describe('create', () => {
    it('gera id proprio e carimba createdAt/updatedAt', () => {
      const ciclo = SubscriptionCycle.create(entrada);

      expect(ciclo.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(ciclo.createdAt).toBeInstanceOf(Date);
      expect(ciclo.updatedAt.getTime()).toBe(ciclo.createdAt.getTime());
    });

    it('preserva as quotas contratadas sem transformar nada', () => {
      const ciclo = SubscriptionCycle.create(entrada);

      expect({
        tenantId: ciclo.tenantId,
        planId: ciclo.planId,
        totalMembers: ciclo.totalMembers,
        totalTokens: ciclo.totalTokens,
        storage: ciclo.storage,
        renewalDate: ciclo.renewalDate,
        paymentType: ciclo.paymentType,
        totalPersonas: ciclo.totalPersonas,
        totalInterviews: ciclo.totalInterviews,
      }).toEqual(entrada);
    });

    it.each([
      ['omitido', undefined],
      ['null explicito', null],
    ])('normaliza createdById %s para null', (_caso, valor) => {
      const ciclo = SubscriptionCycle.create({ ...entrada, createdById: valor });

      expect(ciclo.createdById).toBeNull();
    });

    it('mantem o createdById quando informado', () => {
      const ciclo = SubscriptionCycle.create({ ...entrada, createdById: 'user-7' });

      expect(ciclo.createdById).toBe('user-7');
    });

    it('gera ids distintos para ciclos diferentes', () => {
      expect(SubscriptionCycle.create(entrada).id).not.toBe(
        SubscriptionCycle.create(entrada).id
      );
    });
  });

  describe('reconstitute', () => {
    const props: SubscriptionCycleProps = {
      id: 'cyc-1',
      createdById: 'user-1',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-02-01T00:00:00Z'),
      ...entrada,
    };

    it('devolve exatamente as props recebidas, sem regerar id nem datas', () => {
      const ciclo = SubscriptionCycle.reconstitute(props);

      expect(ciclo.toProps()).toEqual(props);
      expect(ciclo.id).toBe('cyc-1');
      expect(ciclo.updatedAt).toEqual(new Date('2026-02-01T00:00:00Z'));
    });

    it('toProps devolve uma copia — mexer no retorno nao altera a entidade', () => {
      const ciclo = SubscriptionCycle.reconstitute(props);

      const copia = ciclo.toProps();
      copia.totalMembers = 999;

      expect(ciclo.totalMembers).toBe(10);
    });
  });
});
