import { describe, expect, it } from 'vitest';
import { costUsd, resolveModelPrice, type ModelPrice, type PriceTable } from './llm-model-price';

const GPT: ModelPrice = { input: 2.5, cachedInput: 0.25, cacheWrite: 2.5, output: 15 };
const SONNET: ModelPrice = { input: 3, cachedInput: 0.3, cacheWrite: 3.75, output: 15 };
const HAIKU: ModelPrice = { input: 1, cachedInput: 0.1, cacheWrite: 1.25, output: 5 };
const OPUS: ModelPrice = { input: 4, cachedInput: 0.2, cacheWrite: 5, output: 20 };

const PRICES: PriceTable = new Map([
  ['gpt-5.4', GPT],
  ['claude-sonnet-4-5', SONNET],
  ['claude-haiku-4-5', HAIKU],
  ['claude-opus-5-5', OPUS],
]);

describe('llm-model-price', () => {
  it.each([
    ['gpt-5.4', GPT],
    ['gpt-5.4-2026-03-05', GPT],
    ['aira-gpt-5.4', GPT],
    ['GPT-5.4', GPT],
    ['claude-sonnet-4-5-20250929', SONNET],
    ['us.anthropic.claude-haiku-4-5-20251001-v1:0', HAIKU],
    ['modelo-desconhecido', null],
  ])('resolve %s', (model, expected) => {
    expect(resolveModelPrice(PRICES, model)).toBe(expected);
  });

  it('gpt: cache é subconjunto da entrada', () => {
    // 800k×2.5 + 200k×0.25 + 100k×15 = 2.0 + 0.05 + 1.5 = 3.55 USD
    expect(
      costUsd(GPT, { inputTokens: 1_000_000, cachedTokens: 200_000, cacheWriteTokens: 0, outputTokens: 100_000 }),
    ).toBeCloseTo(3.55, 10);
  });

  it('claude: escrita de cache tem preço próprio', () => {
    // 500k×4 + 300k×0.2 + 200k×5 = 2.0 + 0.06 + 1.0 = 3.06
    expect(
      costUsd(OPUS, { inputTokens: 1_000_000, cachedTokens: 300_000, cacheWriteTokens: 200_000, outputTokens: 0 }),
    ).toBeCloseTo(3.06, 10);
  });

  it('sem preço → 0; cache maior que a entrada é limitado', () => {
    expect(costUsd(null, { inputTokens: 10, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 10 })).toBe(0);
    expect(
      costUsd(GPT, { inputTokens: 1_000_000, cachedTokens: 5_000_000, cacheWriteTokens: 0, outputTokens: 0 }),
    ).toBeCloseTo(0.25, 10);
  });
});
