-- Backfill: adiciona { "name": "workspaces", "enable": true } para todos os usuários
-- que ainda não possuem essa flag explícita.

-- users com feature_flags NULL → inicializa o array com a flag
UPDATE "users"
SET "feature_flags" = '[{"name":"workspaces","enable":true}]'::jsonb
WHERE "feature_flags" IS NULL;

-- users com array existente mas sem entrada de 'workspaces' → concatena a flag
UPDATE "users"
SET "feature_flags" = "feature_flags" || '[{"name":"workspaces","enable":true}]'::jsonb
WHERE "feature_flags" IS NOT NULL
  AND NOT ("feature_flags" @> '[{"name":"workspaces"}]'::jsonb);

-- mjv_customer_assignments com feature_flags NULL
UPDATE "mjv_customer_assignments"
SET "feature_flags" = '[{"name":"workspaces","enable":true}]'::jsonb
WHERE "feature_flags" IS NULL;

-- mjv_customer_assignments com array existente mas sem entrada de 'workspaces'
UPDATE "mjv_customer_assignments"
SET "feature_flags" = "feature_flags" || '[{"name":"workspaces","enable":true}]'::jsonb
WHERE "feature_flags" IS NOT NULL
  AND NOT ("feature_flags" @> '[{"name":"workspaces"}]'::jsonb);
