-- Plano sem ferramentas (FT-01 de .specs/features/ferramentas-so-no-tenant).
--
-- ⚠️ IRREVERSÍVEL (D-1): o conteúdo de `plans.feature_flags` some. Antes de aplicar
-- em dev/homolog/prod, registre o `SELECT id, name, feature_flags FROM plans` do
-- RUNBOOK.md da spec.
--
-- As demais colunas de `plans` ficam intactas. As migrations antigas que leem a
-- coluna (ex.: 20260922000000_backfill_sanitize_flags_by_plan) são histórico e já
-- rodaram antes desta.

-- AlterTable
ALTER TABLE "plans" DROP COLUMN "feature_flags";
