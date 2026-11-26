import { describe, it, expect } from 'vitest';
import { MockDashboardRepository } from '../mock-dashboard.repository';

// Este repositório é mock declarado — os KPIs globais ainda não existem no Prisma. O que
// vale testar não é o valor de cada número (é dado de vitrine, muda quando o produto
// quiser), e sim o FORMATO que o front consome e as invariantes que a tela pressupõe:
// séries não vazias, a emenda actual→forecast no mês corrente e o total de dias da série
// diária. Quando o PrismaDashboardRepository substituir este, o contrato aqui é o que a
// implementação real tem de continuar honrando.

describe('MockDashboardRepository', () => {
  const repo = new MockDashboardRepository();

  it('devolve as quatro seções do overview', async () => {
    const overview = await repo.getOverview();

    expect(Object.keys(overview).sort()).toEqual([
      'aiCostSeries',
      'infraCostSeries',
      'kpis',
      'mrrSeries',
    ]);
  });

  it('devolve a MESMA referência a cada chamada (é constante de módulo)', async () => {
    const [a, b] = await Promise.all([repo.getOverview(), repo.getOverview()]);

    expect(a).toBe(b);
  });

  describe('kpis', () => {
    it('traz todos os indicadores que a tela renderiza', async () => {
      const { kpis } = await repo.getOverview();

      expect(Object.keys(kpis).sort()).toEqual([
        'activeClients',
        'aiCostBrl',
        'aiCostPctOfMrr',
        'marginBrl',
        'marginPct',
        'mrrBrl',
        'mrrChangePct',
        'pausedClients',
        'trialClients',
      ]);
    });

    it('margem e custo de IA fecham contra o MRR', async () => {
      const { kpis } = await repo.getOverview();

      expect(kpis.marginBrl).toBe(kpis.mrrBrl - kpis.aiCostBrl);
      expect(kpis.aiCostPctOfMrr + kpis.marginPct).toBeCloseTo(100, 1);
    });
  });

  describe('mrrSeries', () => {
    it('tem 12 meses e nenhum ponto sem valor', async () => {
      const { mrrSeries } = await repo.getOverview();

      expect(mrrSeries).toHaveLength(12);
      for (const ponto of mrrSeries) {
        expect(typeof ponto.month).toBe('string');
        expect(ponto.value).toBeGreaterThan(0);
      }
    });

    it('o último mês da série casa com o MRR do KPI', async () => {
      const { mrrSeries, kpis } = await repo.getOverview();

      expect(mrrSeries.at(-1)!.value).toBe(kpis.mrrBrl);
    });
  });

  describe('infraCostSeries', () => {
    it('tem exatamente um mês de fronteira com actual E forecast', async () => {
      // É esse ponto que emenda visualmente a linha cheia na tracejada. Sem ele o
      // gráfico abre um vão entre realizado e projetado.
      const { infraCostSeries } = await repo.getOverview();
      const fronteira = infraCostSeries.filter(
        (p) => p.actual !== undefined && p.forecast !== undefined
      );

      expect(fronteira).toHaveLength(1);
      expect(fronteira[0]!.actual).toBe(fronteira[0]!.forecast);
    });

    it('todo ponto tem pelo menos um dos dois valores', async () => {
      const { infraCostSeries } = await repo.getOverview();

      for (const ponto of infraCostSeries) {
        expect(ponto.actual !== undefined || ponto.forecast !== undefined).toBe(true);
      }
    });

    it('os realizados vêm antes dos projetados', async () => {
      // `findLastIndex` é ES2023 e o tsconfig do serviço fixa `lib: ES2022` — daí a busca
      // reversa à mão em vez do método.
      const { infraCostSeries } = await repo.getOverview();
      const indices = infraCostSeries
        .map((p, i) => (p.actual !== undefined ? i : -1))
        .filter((i) => i >= 0);
      const ultimoRealizado = indices[indices.length - 1]!;
      const primeiroSoProjetado = infraCostSeries.findIndex(
        (p) => p.actual === undefined && p.forecast !== undefined
      );

      expect(ultimoRealizado).toBeLessThan(primeiroSoProjetado);
    });
  });

  describe('aiCostSeries', () => {
    it('tem 28 dias, em datas ISO crescentes', async () => {
      const { aiCostSeries } = await repo.getOverview();

      expect(aiCostSeries).toHaveLength(28);
      const datas = aiCostSeries.map((p) => p.date);
      expect(datas).toEqual([...datas].sort());
      expect(datas[0]).toBe('2026-04-01');
      expect(datas.at(-1)).toBe('2026-04-28');
    });

    it('nenhum valor cai abaixo do piso de 200', async () => {
      const { aiCostSeries } = await repo.getOverview();

      for (const ponto of aiCostSeries) {
        expect(ponto.value).toBeGreaterThanOrEqual(200);
        expect(Number.isInteger(ponto.value)).toBe(true);
      }
    });
  });
});
