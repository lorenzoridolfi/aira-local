# Runbook: drop de `plans.feature_flags`

**Migration:** `apps/api-app/prisma/migrations/20260930000000_drop_plan_feature_flags/`
**SQL:** `ALTER TABLE "plans" DROP COLUMN "feature_flags";`
**Requisito:** FT-01 · **Decisão:** D-1 (irreversível)
**Estado:** ✅ aplicada no Postgres LOCAL de teste (`localhost:5432/aira_app_test`) · ✅ dev (RDS `aira-postgres-dev`/`airadb`, 30/09/2026 19:56 UTC, junto com a `20260922000000_backfill_sanitize_flags_by_plan`, que em dev não alterou nenhum `tools_enabled`) · ⏳ homolog · ⏳ prod

---

## Antes de migrar, em CADA ambiente

A migration apaga o conteúdo da coluna, e não há como voltar. Rode e **guarde a saída**
(anexe no ticket do deploy ou cole abaixo):

```sql
SELECT id, name, feature_flags FROM plans ORDER BY name;
```

| Ambiente | Data | Quem | Saída guardada em |
|---|---|---|---|
| dev | 30/09/2026 | dmstole (`prisma migrate deploy` local, `.env` → RDS dev) | `backup-plans-feature-flags-dev.json` (2 planos: Padrão, Teste Diogo) |
| homolog | | | |
| prod | | | |

> ⚠️ Local e dev compartilham o MESMO RDS. "Rodar local" com o `.env` do api-app aponta
> para dev. Só o banco do docker (`localhost:5432`) é descartável.

## Ordem de deploy

`api-app → api-auth → web` (spec, "Riscos"). A migration sobe com o api-app. O código
novo não lê nem escreve a coluna, e por isso ela pode ser dropada no mesmo deploy.
Se o código precisar voltar antes da migration, nada se perde.

## ⚠️ Atenção em homolog: a migration de 22/09 roda antes desta

`20260922000000_backfill_sanitize_flags_by_plan` está marcada como **NÃO EXECUTADA em
homolog** (`.specs/features/sanitizacao-flags-pelo-plano/RUNBOOK.md`). Um
`prisma migrate deploy` em homolog aplica as duas em sequência: primeiro a de 22/09
desliga nas flags dos usuários e no `tools_enabled` as tools que o plano não cobre, e
depois esta dropa a coluna do plano.

Com a feature nova isso tem efeito visível:

- o `tools_enabled` do tenant volta a decidir o menu, então um tenant capado pela
  migration de 22/09 perde o menu;
- as flags pessoais capadas não voltam sozinhas (fora de escopo na spec).

Decida antes do deploy em homolog se isso é aceitável. Se não for, trate a migration de
22/09 à parte, por exemplo marcando-a como aplicada com `prisma migrate resolve --applied`
depois de avaliar. Esse passo é decisão de produto e não foi tomado aqui.

## Verificação depois de migrar

```sql
-- deve voltar 0 linhas
SELECT column_name FROM information_schema.columns
WHERE table_name = 'plans' AND column_name = 'feature_flags';
```

Nenhuma outra coluna de `plans` muda (critério de aceite 2).

## Local (feito em 30/09/2026)

- `prisma migrate deploy` no `aira_app_test` local aplicou `20260930000000_drop_plan_feature_flags`.
- `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma` saiu sem
  diferença em `plans`. Só apareceram `_vector_migrations`/`vector_store`, que o
  `pgvector:migrate` gerencia fora do Prisma e que já existiam antes.
- `prisma migrate dev` **não** foi rodado. O diff acima mostra tabelas fora do schema, e o
  `migrate dev` trata isso como drift e pode propor reset do banco de teste. Por isso a
  aplicação foi por `deploy` e a conferência por `diff`.
