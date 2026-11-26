-- Backfill: sanitiza as feature flags persistidas pelo TETO DO PLANO.
-- ===================================================================
--
-- Desde 21/09/2026 o `resolveUserFeatureFlags` intersecta as flags efetivas com
-- a allowlist do plano. Isso é teto de LEITURA: o dado gravado segue dizendo que
-- o usuário tem a tool. Esta migration alinha o dado ao que a leitura já aplica.
--
-- Spec: .specs/features/sanitizacao-flags-pelo-plano/spec.md
--
-- DUAS INVARIANTES, e as duas são deliberadas:
--
--   1. SÓ DESLIGA. Nenhum UPDATE aqui liga uma flag. O teto barra ganhar acesso,
--      não perder (`plan-tools.ts`), e ligar apagaria override individual.
--   2. GRAVA `false` EXPLÍCITO, nunca remove a chave. Chave ausente vale LIGADA
--      (`DEFAULT_ON` do `toEffectiveFeatureFlags` e do `useCanUseFeature`):
--      remover seria liberar.
--
-- A regra do plano abaixo DUPLICA `apps/api-app/src/domain/shared/plan-tools.ts`.
-- É a segunda duplicação dela no repo (a outra é o script de diagnóstico
-- `scripts/dev/quem-perde-acesso-pelo-plano.sql`). Se `resolvePlanTools` mudar,
-- este arquivo passa a mentir — mas ele roda uma vez e congela no histórico.
--
-- Cliente SEM plano não é tocado: sem plano é SEM TETO, não teto zero. Isso
-- inclui `plan_id` NULL, `plan_id` órfão e `plans.feature_flags` NULL.

-- ---------------------------------------------------------------------------
-- O teto de cada tenant. Só entram tenants que TÊM teto.
-- ---------------------------------------------------------------------------
CREATE TEMPORARY VIEW _teto_do_plano AS
SELECT
  t.id AS tenant_id,
  -- Plano legado: gravado antes de Espaços e AI Squads virarem tools. A ausência
  -- das duas ali é vocabulário antigo, não escolha do admin.
  (p.feature_flags @> ARRAY['aira_insights']::text[]
    OR p.feature_flags @> ARRAY['radar_trends']::text[])                     AS legado,
  (p.feature_flags && ARRAY['personas_sinteticas','Personas',
                            'Pesquisa Quali','pesquisa_quali']::text[])      AS cobre_personas,
  (p.feature_flags @> ARRAY['aira_insights']::text[]
    OR p.feature_flags @> ARRAY['radar_trends']::text[]
    OR p.feature_flags @> ARRAY['workspaces']::text[])                       AS cobre_workspaces,
  (p.feature_flags @> ARRAY['aira_insights']::text[]
    OR p.feature_flags @> ARRAY['radar_trends']::text[]
    OR p.feature_flags @> ARRAY['ai_squad']::text[])                         AS cobre_ai_squad
FROM tenants t
JOIN plans p ON p.id = t.plan_id
WHERE p.feature_flags IS NOT NULL;

-- Derivado: o que capar em cada tenant.
--   `chaves`   → as chaves de tool que precisam existir com enable=false.
--   `desligar` → tudo que precisa sair false SE estiver presente (chaves + aliases).
CREATE TEMPORARY VIEW _capar AS
SELECT
  tenant_id,
  ARRAY_REMOVE(ARRAY[
    CASE WHEN NOT cobre_personas   THEN 'personas_sinteticas' END,
    CASE WHEN NOT cobre_workspaces THEN 'workspaces'          END,
    CASE WHEN NOT cobre_ai_squad   THEN 'ai_squad'            END
  ], NULL) AS chaves,
  ARRAY_REMOVE(ARRAY[
    CASE WHEN NOT cobre_personas   THEN 'personas_sinteticas' END,
    -- Os aliases entram no "desligar" mas NÃO no "chaves": o front agrega a área
    -- de Personas por OR, então um `pesquisa_quali: true` sobrevivente
    -- ressuscitaria a tool. Criar o alias que não existe, por outro lado, seria
    -- repovoar o vocabulário que o backfill de vocabulário existe para apagar.
    CASE WHEN NOT cobre_personas   THEN 'Personas'            END,
    CASE WHEN NOT cobre_personas   THEN 'Pesquisa Quali'      END,
    CASE WHEN NOT cobre_personas   THEN 'pesquisa_quali'      END,
    CASE WHEN NOT cobre_workspaces THEN 'workspaces'          END,
    CASE WHEN NOT cobre_ai_squad   THEN 'ai_squad'            END
  ], NULL) AS desligar,
  cobre_personas,
  cobre_workspaces,
  cobre_ai_squad
FROM _teto_do_plano;

-- ---------------------------------------------------------------------------
-- 1. users.feature_flags
--    `mjv-*` fica de fora: as flags próprias do consultor não respondem ao plano
--    de cliente nenhum — a leitura dele usa as flags da ATRIBUIÇÃO.
-- ---------------------------------------------------------------------------
WITH alvo AS (
  SELECT
    u.id,
    u.feature_flags AS antes,
    -- `jsonb_typeof` e não COALESCE: além do NULL de SQL existe o JSON `null`,
    -- que é escalar e faria `jsonb_array_elements` abortar a migration inteira.
    CASE WHEN jsonb_typeof(u.feature_flags) = 'array'
         THEN u.feature_flags ELSE '[]'::jsonb END AS ff,
    c.chaves,
    c.desligar
  FROM users u
  JOIN _capar c ON c.tenant_id = u.tenant_id
  WHERE u.app_role NOT LIKE 'mjv-%'
    AND cardinality(c.chaves) > 0
),
novo AS (
  SELECT
    a.id,
    a.antes,
    (
      SELECT COALESCE(jsonb_agg(
        CASE WHEN e ->> 'name' = ANY (a.desligar)
             THEN jsonb_build_object('name', e ->> 'name', 'enable', false)
             ELSE e END
      ), '[]'::jsonb)
      FROM jsonb_array_elements(a.ff) AS e
    ) || (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('name', k, 'enable', false)), '[]'::jsonb)
      FROM unnest(a.chaves) AS k
      WHERE NOT a.ff @> jsonb_build_array(jsonb_build_object('name', k))
    ) AS depois
  FROM alvo a
)
UPDATE users u
SET feature_flags = n.depois
FROM novo n
WHERE u.id = n.id
  AND n.depois IS DISTINCT FROM n.antes;

-- ---------------------------------------------------------------------------
-- 2. mjv_customer_assignments.feature_flags — mesma transformação, por cliente.
-- ---------------------------------------------------------------------------
WITH alvo AS (
  SELECT
    a.id,
    a.feature_flags AS antes,
    CASE WHEN jsonb_typeof(a.feature_flags) = 'array'
         THEN a.feature_flags ELSE '[]'::jsonb END AS ff,
    c.chaves,
    c.desligar
  FROM mjv_customer_assignments a
  JOIN _capar c ON c.tenant_id = a.customer_id
  WHERE cardinality(c.chaves) > 0
),
novo AS (
  SELECT
    a.id,
    a.antes,
    (
      SELECT COALESCE(jsonb_agg(
        CASE WHEN e ->> 'name' = ANY (a.desligar)
             THEN jsonb_build_object('name', e ->> 'name', 'enable', false)
             ELSE e END
      ), '[]'::jsonb)
      FROM jsonb_array_elements(a.ff) AS e
    ) || (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('name', k, 'enable', false)), '[]'::jsonb)
      FROM unnest(a.chaves) AS k
      WHERE NOT a.ff @> jsonb_build_array(jsonb_build_object('name', k))
    ) AS depois
  FROM alvo a
)
UPDATE mjv_customer_assignments m
SET feature_flags = n.depois
FROM novo n
WHERE m.id = n.id
  AND n.depois IS DISTINCT FROM n.antes;

-- ---------------------------------------------------------------------------
-- 3. tenants.tools_enabled
--    NULL = "nunca configurado, logo sem teto" (`GetPlanToolsUseCase.caps`).
--    Quando há algo a capar, o objeto é MATERIALIZADO com as três chaves: gravar
--    objeto parcial desligaria as ausentes para `mjv-*`, porque `aplicarTeto` lê
--    `undefined` como negativa. Quando não há nada a capar, segue NULL — não se
--    inventa teto.
-- ---------------------------------------------------------------------------
WITH novo AS (
  SELECT
    t.id,
    t.tools_enabled AS antes,
    (
      CASE WHEN jsonb_typeof(t.tools_enabled) = 'object'
           THEN t.tools_enabled
           ELSE jsonb_build_object(
                  'personas_sinteticas', true,
                  'workspaces',          true,
                  'ai_squad',            true)
      END
      ||
      COALESCE((
        SELECT jsonb_object_agg(k, false) FROM unnest(c.chaves) AS k
      ), '{}'::jsonb)
    ) AS depois
  FROM tenants t
  JOIN _capar c ON c.tenant_id = t.id
  WHERE cardinality(c.chaves) > 0
)
UPDATE tenants t
SET tools_enabled = n.depois
FROM novo n
WHERE t.id = n.id
  AND n.depois IS DISTINCT FROM n.antes;

DROP VIEW _capar;
DROP VIEW _teto_do_plano;
