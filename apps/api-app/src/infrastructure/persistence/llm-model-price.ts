/**
 * Cálculo de custo de LLM a partir dos preços da tabela `llm_model_prices`
 * (USD por 1 milhão de tokens). Funções PURAS: quem lê a tabela é o
 * `PrismaTenantUsageRepository`, que passa o mapa de preços para cá.
 */

export interface ModelPrice {
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
}

/** Preços indexados pelo nome canônico do modelo (`llm_model_prices.model`, minúsculo). */
export type PriceTable = ReadonlyMap<string, ModelPrice>;

/** Prefixos de alias que não mudam o modelo: o LiteLLM publica `aira-gpt-5.4`. */
const ALIAS_PREFIXES = ['aira-', 'us.anthropic.', 'anthropic.'];

/**
 * Preço de um nome de modelo como o ledger o grava. Tenta, nesta ordem: o nome
 * exato; sem prefixo de alias; sem sufixo de versão (`-2026-03-05`, `-20250929`,
 * `-v1:0`). `null` quando nenhum bate.
 */
export function resolveModelPrice(prices: PriceTable, model: string): ModelPrice | null {
  let name = model.trim().toLowerCase();
  const exact = prices.get(name);
  if (exact) return exact;
  for (const prefix of ALIAS_PREFIXES) {
    if (name.startsWith(prefix)) name = name.slice(prefix.length);
  }
  name = name
    .replace(/-v\d+(:\d+)?$/, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-\d{8}$/, '');
  return prices.get(name) ?? null;
}

export interface TokenCounts {
  inputTokens: number;
  /** Subconjunto de `inputTokens` (mesma convenção do `pricing.py` do squad). */
  cachedTokens: number;
  /** Subconjunto de `inputTokens`. */
  cacheWriteTokens: number;
  outputTokens: number;
}

/** Custo em USD; modelo sem preço → 0 (o chamador decide se avisa). */
export function costUsd(price: ModelPrice | null, t: TokenCounts): number {
  if (!price) return 0;
  const cached = Math.min(t.cachedTokens, t.inputTokens);
  const cacheWrite = Math.min(t.cacheWriteTokens, t.inputTokens - cached);
  const uncached = t.inputTokens - cached - cacheWrite;
  return (
    (uncached * price.input +
      cached * price.cachedInput +
      cacheWrite * price.cacheWrite +
      t.outputTokens * price.output) /
    1_000_000
  );
}
