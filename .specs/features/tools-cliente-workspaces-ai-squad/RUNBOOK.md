# Runbook — backfill do vocabulário das tools

**Features:** `tools-cliente-workspaces-ai-squad` · `tool-revogada-some-e-barra-rota` · `flag-unica-personas-quali`
**Estado:** 🔴 **NÃO EXECUTADO** em ambiente nenhum
**Reescrito em:** 2026-09-18

> ⚠ **Este runbook foi reescrito.** A versão anterior mirava um vocabulário
> intermediário, com `personas_sinteticas` e `pesquisa_quali` como tools
> separadas. Como ela **não rodou em ambiente nenhum**, não há estado
> intermediário a considerar: esta versão vai direto ao vocabulário final, numa
> passada só. Se por algum motivo a versão anterior tiver sido executada em
> algum banco, **pare** e refaça o levantamento antes de seguir.

---

## Por que existe

Três entregas mudaram o vocabulário das feature flags:

1. A chave da tool passou a ser o nome da flag (antes era o **rótulo**: `'Personas'`).
2. `aira_insights` / `radar_trends` saíram; `workspaces` / `ai_squad` entraram.
3. **Personas e Pesquisa Quali viraram UMA tool**, `personas_sinteticas`.

O código **lê** todos os nomes antigos (as pontes em
`api-app/src/domain/shared/feature-flags.ts` e
`web/src/features/tenants/feature-flag-alias.ts`), então **nada quebra sem este
backfill** — mas as pontes só saem depois que ele rodar nos três ambientes.

## A regra: OR, não substituição

A área de Personas já foi gravada com **quatro** nomes:

```
'Personas'        ─┐
'Pesquisa Quali'  ─┼─►  personas_sinteticas   (OR dos presentes)
'pesquisa_quali'  ─┤
personas_sinteticas ┘
```

**A tool fica ligada se QUALQUER um deles estiver ligado.** Não é detalhe de
implementação: quem tinha só a Quali não pode perder acesso na fusão. O UPDATE
tem de **agregar e deixar UMA entrada**, nunca simplesmente renomear — renomear
deixaria duas entradas para a mesma tool, e o OR da leitura faria uma revogação
nova conviver com um `true` velho.

## O que este runbook NÃO faz

- **Não toca no audit log.** `internal_audit` e os eventos de membro são
  histórico: o `feature_key` de um evento antigo é o nome de então. O
  `MemberAuditPanel` traduz as chaves antigas de propósito, e para sempre.
- **Não toca em `tenant_usage.ai_tokens_breakdown`.** Personas e Quali seguem
  medidas em contadores **separados** — consumo é outro eixo, e unificar a tool
  não unifica a medição.

## As quatro gravações

| # | Tabela | Coluna | Tipo | O que muda |
|---|---|---|---|---|
| 1 | `users` | `feature_flags` | `JSONB` (array) | os 4 nomes da área → **uma** entrada `personas_sinteticas` (OR) |
| 2 | `mjv_customer_assignments` | `feature_flags` | `JSONB` (array) | idem |
| 3 | `tenants` | `tools_enabled` | `JSONB` (objeto) | `pesquisa_quali`/`aira_insights`/`radar_trends` saem; `personas_sinteticas` recebe o OR; `workspaces`/`ai_squad` garantidos |
| 4 | `plans` | `feature_flags` | `TEXT[]` | idem, na forma de lista |

O membro do cliente mora em `users` — não há tabela `customer_member`.

## Ordem

**dev → homolog → prod.** Em cada ambiente: contagem → dry-run → UPDATE →
conferência. Só passa adiante depois de conferir.

Acesso: `DATABASE_URL` do secret `dev/aira/app` (o `PG_HOST` de lá é `localhost`
— usar a `DATABASE_URL` inteira, não os campos soltos).

---

## Passo 1 — Contagem (antes)

```sql
SELECT 'users: nome antigo da área' AS alvo, count(*) FROM users
  WHERE feature_flags @> '[{"name":"Personas"}]'::jsonb
     OR feature_flags @> '[{"name":"Pesquisa Quali"}]'::jsonb
     OR feature_flags @> '[{"name":"pesquisa_quali"}]'::jsonb
UNION ALL SELECT 'assignments: nome antigo da área', count(*) FROM mjv_customer_assignments
  WHERE feature_flags @> '[{"name":"Personas"}]'::jsonb
     OR feature_flags @> '[{"name":"Pesquisa Quali"}]'::jsonb
     OR feature_flags @> '[{"name":"pesquisa_quali"}]'::jsonb
UNION ALL SELECT 'tenants: chave antiga', count(*) FROM tenants
  WHERE tools_enabled ?| array['pesquisa_quali','aira_insights','radar_trends']
UNION ALL SELECT 'plans: chave antiga', count(*) FROM plans
  WHERE feature_flags && ARRAY['pesquisa_quali','aira_insights','radar_trends'];
```

### 1.1 — Quem GANHA acesso no deploy

O OR amplia acesso para quem tinha as duas tools em estados **diferentes**. Estes
números dizem quantos são — levante-os **antes** de deployar, não depois:

```sql
-- Clientes com a área meio-ligada
SELECT id, name, tools_enabled->'personas_sinteticas' AS personas,
                 tools_enabled->'pesquisa_quali'      AS quali
FROM tenants
WHERE (tools_enabled->>'personas_sinteticas')::boolean
   IS DISTINCT FROM (tools_enabled->>'pesquisa_quali')::boolean
  AND tools_enabled ? 'pesquisa_quali';

-- Membros idem (qualquer par de nomes da área divergindo)
SELECT u.id, u.email, u.feature_flags
FROM users u
WHERE u.feature_flags @> '[{"name":"pesquisa_quali","enable":true}]'::jsonb
   OR u.feature_flags @> '[{"name":"Pesquisa Quali","enable":true}]'::jsonb
   OR u.feature_flags @> '[{"name":"Personas","enable":true}]'::jsonb;
```

O segundo SELECT é amplo de propósito: liste e confira à mão. Quem aparece nele
com `personas_sinteticas: false` vai **ganhar** a área depois do backfill.

## Passo 2 — Dry-run

### 2.1 / 2.2 — `users` e `mjv_customer_assignments`

Mesma regra nas duas tabelas; trocar o nome.

```sql
WITH area AS (
  SELECT
    u.id,
    u.feature_flags AS antes,
    -- OR entre todos os nomes da área presentes no array
    bool_or((f->>'enable')::boolean) FILTER (
      WHERE f->>'name' IN ('Personas','Pesquisa Quali','pesquisa_quali','personas_sinteticas')
    ) AS area_ligada,
    -- tudo que NÃO é da área, preservado como está
    jsonb_agg(f) FILTER (
      WHERE f->>'name' NOT IN ('Personas','Pesquisa Quali','pesquisa_quali','personas_sinteticas')
    ) AS resto
  FROM users u, jsonb_array_elements(u.feature_flags) AS f
  GROUP BY u.id, u.feature_flags
)
SELECT
  id,
  antes,
  COALESCE(resto, '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('name','personas_sinteticas','enable', area_ligada))
    AS depois
FROM area
WHERE area_ligada IS NOT NULL;
```

⚠ **Conferir no resultado:** `depois` tem de ter **uma só** entrada
`personas_sinteticas`, e o `resto` tem de trazer `demo_febraban`, `workspaces`,
`ai_squad` e o que mais existir, intactos.

### 2.3 — `tenants.tools_enabled`

Tool ausente vale **ligada** (mesma regra do `resolveToolsEnabled`).

```sql
SELECT
  id,
  tools_enabled AS antes,
  (tools_enabled - 'pesquisa_quali' - 'aira_insights' - 'radar_trends')
    || jsonb_build_object(
         'personas_sinteticas',
           to_jsonb(
             COALESCE((tools_enabled->>'personas_sinteticas')::boolean, false)
             OR COALESCE((tools_enabled->>'pesquisa_quali')::boolean, false)
             OR NOT (tools_enabled ? 'personas_sinteticas' OR tools_enabled ? 'pesquisa_quali')
           ),
         'workspaces', COALESCE(tools_enabled->'workspaces', 'true'::jsonb),
         'ai_squad',   COALESCE(tools_enabled->'ai_squad',   'true'::jsonb)
       ) AS depois
FROM tenants
WHERE tools_enabled IS NOT NULL;
```

O terceiro termo do OR cobre o cliente que não tinha **nenhuma** das duas chaves:
ausência vale ligada.

### 2.4 — `plans.feature_flags`

```sql
SELECT
  id, name,
  feature_flags AS antes,
  (
    SELECT array_agg(DISTINCT x)
    FROM unnest(
      array_remove(array_remove(array_remove(array_remove(
        feature_flags, 'pesquisa_quali'), 'aira_insights'), 'radar_trends'), 'Pesquisa Quali')
      || CASE WHEN feature_flags && ARRAY['personas_sinteticas','pesquisa_quali','Personas','Pesquisa Quali']
              THEN ARRAY['personas_sinteticas'] ELSE ARRAY[]::text[] END
      || CASE WHEN feature_flags && ARRAY['aira_insights','radar_trends']
              THEN ARRAY['workspaces','ai_squad'] ELSE ARRAY[]::text[] END
    ) AS x
  ) AS depois
FROM plans;
```

⚠ Isto **liga** Espaços e AI Squads em todo plano legado — a mesma decisão dos
`DEFAULT_PLANS` e do `planoLegado()` que o código aplica na leitura. E os planos
P e M passam a ter a área de Personas ligada nos dois: **o P perde o
diferenciador que tinha** (ver `flag-unica-personas-quali/context.md`, D-2). Se
isso não for aceitável para algum plano, é aqui que se decide.

## Passo 3 — UPDATE

Um por vez, em transação, conferindo o `UPDATE n` contra o passo 1.

```sql
BEGIN;

-- 3.1 users
WITH area AS (
  SELECT u.id,
    bool_or((f->>'enable')::boolean) FILTER (
      WHERE f->>'name' IN ('Personas','Pesquisa Quali','pesquisa_quali','personas_sinteticas')
    ) AS area_ligada,
    jsonb_agg(f) FILTER (
      WHERE f->>'name' NOT IN ('Personas','Pesquisa Quali','pesquisa_quali','personas_sinteticas')
    ) AS resto
  FROM users u, jsonb_array_elements(u.feature_flags) AS f
  GROUP BY u.id
)
UPDATE users u
SET feature_flags = COALESCE(area.resto, '[]'::jsonb)
  || jsonb_build_array(jsonb_build_object('name','personas_sinteticas','enable', area.area_ligada))
FROM area
WHERE u.id = area.id AND area.area_ligada IS NOT NULL;

-- 3.2 mjv_customer_assignments — MESMA regra, trocando a tabela
WITH area AS (
  SELECT a.id,
    bool_or((f->>'enable')::boolean) FILTER (
      WHERE f->>'name' IN ('Personas','Pesquisa Quali','pesquisa_quali','personas_sinteticas')
    ) AS area_ligada,
    jsonb_agg(f) FILTER (
      WHERE f->>'name' NOT IN ('Personas','Pesquisa Quali','pesquisa_quali','personas_sinteticas')
    ) AS resto
  FROM mjv_customer_assignments a, jsonb_array_elements(a.feature_flags) AS f
  GROUP BY a.id
)
UPDATE mjv_customer_assignments a
SET feature_flags = COALESCE(area.resto, '[]'::jsonb)
  || jsonb_build_array(jsonb_build_object('name','personas_sinteticas','enable', area.area_ligada))
FROM area
WHERE a.id = area.id AND area.area_ligada IS NOT NULL;

-- 3.3 tenants
UPDATE tenants
SET tools_enabled = (tools_enabled - 'pesquisa_quali' - 'aira_insights' - 'radar_trends')
  || jsonb_build_object(
       'personas_sinteticas',
         to_jsonb(
           COALESCE((tools_enabled->>'personas_sinteticas')::boolean, false)
           OR COALESCE((tools_enabled->>'pesquisa_quali')::boolean, false)
           OR NOT (tools_enabled ? 'personas_sinteticas' OR tools_enabled ? 'pesquisa_quali')
         ),
       'workspaces', COALESCE(tools_enabled->'workspaces', 'true'::jsonb),
       'ai_squad',   COALESCE(tools_enabled->'ai_squad',   'true'::jsonb)
     )
WHERE tools_enabled IS NOT NULL;

-- 3.4 plans — usar o SELECT do 2.4 como fonte do valor

-- Conferir os contadores ANTES de confirmar.
COMMIT;  -- ou ROLLBACK
```

## Passo 4 — Conferência

```sql
-- Os contadores do passo 1 têm de dar 0.

-- E nenhum array pode ter DUAS entradas da área:
SELECT id, feature_flags FROM users
WHERE (SELECT count(*) FROM jsonb_array_elements(feature_flags) f
       WHERE f->>'name' IN ('Personas','Pesquisa Quali','pesquisa_quali','personas_sinteticas')) > 1;
-- Esperado: 0 linhas. Idem para mjv_customer_assignments.
```

## Passo 5 — Tirar as pontes (só depois dos TRÊS ambientes)

1. `api-app/src/domain/shared/feature-flags.ts` — apagar `LEGACY_FLAG_ALIAS`,
   `legacyNamesFor` e o bloco de agregação em `toEffectiveFeatureFlags`.
2. `api-app/src/application/customer/update-tenant-tools.usecase.ts` — apagar o
   laço de `removeFeatureFlag` (e o método nas duas entidades, se ninguém mais usar).
3. `api-app/src/application/customer/get-customer-overview.usecase.ts` — apagar
   `planoLegado()` e o `legacyNamesFor` do `personasSinteticas`.
4. `web/src/features/tenants/feature-flag-alias.ts` — apagar o arquivo e seus usos
   (`FeatureToggleMatrix.isEnabled`, `useCanUseFeature`, `resolveToolsEnabled`,
   `normalizeTools`, `PlansProvider.planoParaTools`).
5. Os testes marcados com "vocabulário antigo" / "nome legado" saem junto.

**O que NÃO sai:** as chaves antigas do `FEATURE_LABEL` em `MemberAuditPanel.tsx`
(histórico) e os contadores separados de `ai_tokens_breakdown` (consumo).
