ALTER TABLE "llm_usage_events"
    ALTER COLUMN "cached_tokens" DROP DEFAULT,
    ALTER COLUMN "cached_tokens" DROP NOT NULL,
    ADD COLUMN "cache_write_tokens" INTEGER,
    ADD COLUMN "reasoning_tokens" INTEGER;

ALTER TABLE "llm_usage_events"
    ADD CONSTRAINT "llm_usage_events_cache_write_tokens_check"
        CHECK ("cache_write_tokens" IS NULL OR "cache_write_tokens" >= 0),
    ADD CONSTRAINT "llm_usage_events_reasoning_tokens_check"
        CHECK ("reasoning_tokens" IS NULL OR "reasoning_tokens" >= 0);
