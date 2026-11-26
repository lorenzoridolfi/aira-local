import { describe, expect, it } from 'vitest';
import {
  PLAN_TOKENS_UNIT,
  aggregateTokenUsage,
  breakdownKeyForOperation,
  startOfCurrentMonthUtc,
  toBrl,
  buildMonthlyUsage,
  monthLabel,
  recentMonthKeys,
  type TokenUsageGroupRow,
} from './tenant-token-usage';
import type { PriceTable } from './llm-model-price';

const PRICES: PriceTable = new Map([
  ['gpt-5.4', { input: 2.5, cachedInput: 0.25, cacheWrite: 2.5, output: 15 }],
]);

const row = (tenantId: string, operation: string, totalTokens: number, model = 'gpt-5.4'): TokenUsageGroupRow => ({
  tenantId,
  operation,
  model,
  totalTokens,
  inputTokens: totalTokens,
  cachedTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
});

describe('tenant-token-usage', () => {
  it('a cota do plano é em milhões', () => {
    expect(100 * PLAN_TOKENS_UNIT).toBe(100_000_000);
  });

  it('janela do mês começa no dia 1 às 00:00 UTC', () => {
    expect(startOfCurrentMonthUtc(new Date('2026-11-23T15:04:05Z')).toISOString()).toBe(
      '2026-11-01T00:00:00.000Z',
    );
  });

  it.each([
    ['squad_spawn', 'ai_squad'],
    ['persona_summary', 'personas_sinteticas'],
    ['quali_synthesis_block', 'pesquisa_quali'],
    ['chat', 'chat'],
    ['algo_novo', null],
  ])('operation %s → %s', (operation, key) => {
    expect(breakdownKeyForOperation(operation)).toBe(key);
  });

  it('soma por tenant; operação desconhecida entra só no total', () => {
    const { byTenant: usage } = aggregateTokenUsage([
      row('a', 'squad_spawn', 100),
      row('a', 'squad_chat', 50),
      row('a', 'persona_summary', 30),
      row('a', 'algo_novo', 7),
      row('b', 'quali_questionnaire', 9),
    ], PRICES);
    expect(usage.get('a')).toMatchObject({
      consumed: 187,
      breakdown: {
        chat: 0,
        personas_sinteticas: 30,
        pesquisa_quali: 0,
        aira_insights: 0,
        radar_trends: 0,
        ai_squad: 150,
      },
    });
    expect(usage.get('b')?.consumed).toBe(9);
    expect(usage.has('c')).toBe(false);
  });

  it('custo soma por modelo e lista os modelos sem preço', () => {
    const { byTenant, unpricedModels } = aggregateTokenUsage([
      { ...row('a', 'squad_spawn', 1_100_000), inputTokens: 1_000_000, outputTokens: 100_000 },
      { ...row('a', 'persona_summary', 1_000_000, 'aira-gpt-5.4') },
      row('a', 'persona_summary', 500, 'modelo-x'),
    ], PRICES);
    // gpt-5.4: (1M×2.5 + 100k×15)/1M = 4.0 ; aira-gpt-5.4: 1M×2.5 = 2.5 ; modelo-x: 0
    expect(byTenant.get('a')?.costUsd).toBeCloseTo(6.5, 10);
    expect([...unpricedModels]).toEqual(['modelo-x']);
  });

  it('toBrl converte e arredonda a centavos; sem câmbio é 0', () => {
    expect(toBrl(6.5, 5.4)).toBe(35.1);
    expect(toBrl(1.234567, 5)).toBe(6.17);
    expect(toBrl(6.5, undefined)).toBe(0);
  });
});

describe('histórico mensal', () => {
  it('recentMonthKeys: 6 meses até o corrente, atravessando a virada de ano', () => {
    expect(recentMonthKeys(new Date('2026-02-15T12:00:00Z'), 6)).toEqual([
      '2026-02', '2026-01', '2025-12', '2025-11', '2025-10', '2025-09',
    ]);
  });

  it('monthLabel no formato da tela Internos', () => {
    expect(monthLabel('2026-11')).toBe('nov/2026');
    expect(monthLabel('2026-03')).toBe('mar/2026');
  });

  it('buildMonthlyUsage: zero nos meses vazios, custo por modelo, personas e entrevistas', () => {
    const { months, unpricedModels } = buildMonthlyUsage({
      monthKeys: ['2026-11', '2026-10', '2026-09'],
      ledger: [
        { month: '2026-11', model: 'gpt-5.4', totalTokens: 1_100_000, inputTokens: 1_000_000, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 100_000 },
        { month: '2026-11', model: 'aira-gpt-5.4', totalTokens: 1_000_000, inputTokens: 1_000_000, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
        { month: '2026-09', model: 'modelo-x', totalTokens: 50, inputTokens: 50, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
      ],
      prices: PRICES,
      usdBrlRate: 5.4,
      personasByMonth: new Map([['2026-11', 4]]),
      interviewsByMonth: new Map([['2026-10', 2]]),
    });
    // nov: (4.0 + 2.5) USD × 5.4 = 35.10
    expect(months).toEqual([
      { month: 'nov/2026', tokens: 2_100_000, costBrl: 35.1, personas: 4, interviews: 0 },
      { month: 'out/2026', tokens: 0, costBrl: 0, personas: 0, interviews: 2 },
      { month: 'set/2026', tokens: 50, costBrl: 0, personas: 0, interviews: 0 },
    ]);
    expect([...unpricedModels]).toEqual(['modelo-x']);
  });
});
