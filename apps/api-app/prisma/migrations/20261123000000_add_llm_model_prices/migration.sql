-- Preço de LLM por modelo (USD / 1M tokens) para o KPI "Custo de IA" do
-- Settings. O ledger `llm_usage_events` só guarda tokens; o custo é
-- tokens × preço desta tabela × câmbio (env USD_BRL_RATE do api-app).
--
-- Preço muda: atualizar com UPDATE (ou nova migration) quando o provedor
-- mudar a tabela ou um modelo novo passar a ser usado. Modelo sem linha aqui
-- custa 0 e o api-app loga `llm_price_missing`.

CREATE TABLE "llm_model_prices" (
    "id" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "input_per_million" DECIMAL(12,6) NOT NULL,
    "cached_input_per_million" DECIMAL(12,6) NOT NULL,
    "cache_write_per_million" DECIMAL(12,6) NOT NULL,
    "output_per_million" DECIMAL(12,6) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "source" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "llm_model_prices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "llm_model_prices_model_key" ON "llm_model_prices"("model");

-- Carga inicial. cache_write = input para OpenAI (não cobra escrita de cache);
-- Anthropic = escrita de 5 minutos.
INSERT INTO "llm_model_prices"
  ("id", "model", "provider", "input_per_million", "cached_input_per_million",
   "cache_write_per_million", "output_per_million", "source")
SELECT gen_random_uuid(), v.* FROM (VALUES
  ('gpt-5.4', 'azure', 2.5, 0.25, 2.5, 15, 'Azure Retail Prices API (Foundry Models, Global Standard, <272k), consultada em 23/11/2026'),
  ('gpt-5.4-mini', 'azure', 0.75, 0.075, 0.75, 4.5, 'Azure Retail Prices API (Foundry Models, Global Standard, <272k), consultada em 23/11/2026'),
  ('gpt-5.4-nano', 'azure', 0.2, 0.02, 0.2, 1.25, 'Azure Retail Prices API (Foundry Models, Global Standard, <272k), consultada em 23/11/2026'),
  ('gpt-5.4-pro', 'azure', 30, 30, 30, 180, 'Azure Retail Prices API (Foundry Models, Global Standard, <272k), consultada em 23/11/2026'),
  ('claude-fable-5-2', 'anthropic', 8, 0.2, 10, 40, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-fable-5-1', 'anthropic', 10, 0.25, 12.5, 50, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-fable-5', 'anthropic', 10, 1, 12.5, 50, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-opus-5-5', 'anthropic', 4, 0.2, 5, 20, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-opus-5', 'anthropic', 5, 0.5, 6.25, 25, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-opus-4-8', 'anthropic', 5, 0.5, 6.25, 25, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-opus-4-7', 'anthropic', 5, 0.5, 6.25, 25, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-opus-4-6', 'anthropic', 5, 0.5, 6.25, 25, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-opus-4-5', 'anthropic', 5, 0.5, 6.25, 25, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-sonnet-5-5', 'anthropic', 2, 0.1, 2.5, 10, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-sonnet-5', 'anthropic', 2, 0.2, 2.5, 10, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-sonnet-4-6', 'anthropic', 3, 0.3, 3.75, 15, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-sonnet-4-5', 'anthropic', 3, 0.3, 3.75, 15, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026'),
  ('claude-haiku-5-5', 'anthropic', 0.1, 0.01, 0.125, 0.5, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026 (faixa base, prompt <= 100k)'),
  ('claude-haiku-4-5', 'anthropic', 1, 0.1, 1.25, 5, 'platform.claude.com/docs/en/about-claude/pricing, consultada em 23/11/2026')
) AS v(model, provider, input_per_million, cached_input_per_million,
       cache_write_per_million, output_per_million, source)
ON CONFLICT ("model") DO NOTHING;
