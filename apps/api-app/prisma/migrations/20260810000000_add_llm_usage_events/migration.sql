CREATE TABLE "llm_usage_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_key" TEXT NOT NULL,
    "provider_response_id" TEXT,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "correlation_id" TEXT,
    "operation" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "cached_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT "llm_usage_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "llm_usage_events_input_tokens_check" CHECK ("input_tokens" >= 0),
    CONSTRAINT "llm_usage_events_output_tokens_check" CHECK ("output_tokens" >= 0),
    CONSTRAINT "llm_usage_events_cached_tokens_check" CHECK ("cached_tokens" >= 0),
    CONSTRAINT "llm_usage_events_total_tokens_check" CHECK ("total_tokens" >= 0),
    CONSTRAINT "llm_usage_events_total_consistency_check" CHECK ("total_tokens" = "input_tokens" + "output_tokens")
);

CREATE UNIQUE INDEX "llm_usage_events_event_key_key" ON "llm_usage_events"("event_key");
CREATE INDEX "llm_usage_events_tenant_id_occurred_at_idx" ON "llm_usage_events"("tenant_id", "occurred_at");
CREATE INDEX "llm_usage_events_correlation_id_idx" ON "llm_usage_events"("correlation_id");

ALTER TABLE "llm_usage_events" ADD CONSTRAINT "llm_usage_events_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "llm_usage_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "llm_usage_events_tenant_isolation" ON "llm_usage_events"
    USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
    WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);
