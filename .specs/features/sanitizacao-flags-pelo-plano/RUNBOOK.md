# Runbook — sanitização das feature flags pelo teto do plano

**Migration:** `apps/api-app/prisma/migrations/20260922000000_backfill_sanitize_flags_by_plan/`
**Dry-run:** `scripts/dev/sanitizar-flags-pelo-plano-dry-run.py`
**Estado:** 🟡 **validado em dev (no-op) · NÃO EXECUTADO em homolog**
**Data:** 2026-09-22

---

## O que ela faz

Desliga, no dado persistido, toda tool que o plano do cliente não cobre — nas três
colunas: `users.feature_flags`, `mjv_customer_assignments.feature_flags` e
`tenants.tools_enabled`. **Só desliga.** Nunca liga nada (D-1/G2).

Não é mudança de comportamento: o `resolveUserFeatureFlags` já capa isso na leitura
desde 21/09/2026. É o dado alcançando o produto.

## Pré-condições

1. **Credencial de homolog.** Na sessão de 22/09 o perfil `286776650372_Acesso_DEVS`
   estava expirado (`InvalidClientTokenId`) — renove antes.
2. **Rota até o banco de homolog** (VPN, como em dev).
3. Ter em mãos a `DATABASE_URL` de homolog. **Não** reaproveite a de dev: o script
   imprime `host`/`db` no começo justamente para você conferir o alvo antes de seguir.

## Passo 1 — dry-run (obrigatório)

```bash
cd <raiz>
DATABASE_URL='postgresql://...homolog...' \
  apps/api-personas-sinteticas-quali/.venv/bin/python \
  scripts/dev/sanitizar-flags-pelo-plano-dry-run.py
```

O script abre transação, roda a **migration de verdade**, imprime o diff e termina em
`ROLLBACK`. Nada persiste.

**Confira, nesta ordem:**

| O quê | Esperado |
|---|---|
| `# ALVO: host=…` | é homolog, não dev |
| `INVARIANTE 'só desliga'` | `0 flag(s) seriam ligadas ✅` — se der ❌, **pare**: há defeito na regra |
| lista por cliente | os clientes e as tools batem com o contrato de cada um |

O diff por usuário é a lista de quem perde o quê. **Ela é a mesma coisa que o
`scripts/dev/quem-perde-acesso-pelo-plano.sql` reporta** — se as duas divergirem,
pare e entenda antes de escrever (a divergência conhecida está em *Riscos #3* da spec:
plano com `feature_flags` NULL).

## Passo 2 — execução

A migration entra pelo `prisma migrate deploy` do pipeline de homolog, como qualquer
outra. Não há passo manual de SQL.

Se for preciso rodar fora do pipeline, é o mesmo arquivo, numa transação:

```bash
psql "$DATABASE_URL" --single-transaction \
  -f apps/api-app/prisma/migrations/20260922000000_backfill_sanitize_flags_by_plan/migration.sql
```

## Passo 3 — verificação

1. Rode o dry-run **de novo**. Deve acusar `0` nas três tabelas — é a prova de
   idempotência (S2/G3) no dado real.
2. Rode o diagnóstico `scripts/dev/quem-perde-acesso-pelo-plano.sql`. Deve voltar
   **vazio**: não sobra ninguém com tool acima do plano.
3. Login de um usuário afetado: a sidebar já estava sem a tool (a leitura capava);
   o que muda é só o dado. **Se algo sumiu que não devia, o culpado é o teto de
   leitura de 21/09, não este backfill** — ele não removeu nada que a leitura já
   não escondesse.

## Reversão

Não há `down`. O estado anterior não é reconstruível a partir do posterior: o backfill
grava `false` onde havia `true` **e** onde não havia chave, e as duas origens ficam
indistinguíveis depois.

Quem precisar voltar, volta pelo produto: o admin religa a tool para o cliente — e só
consegue dentro do plano, porque o `assertToolsWithinPlan` é o teto de escrita.

**Consequência prática:** o `snapshot`/backup do banco de homolog antes do deploy é a
única reversão real. Tire um.

## Interação com o outro backfill

`tools-cliente-workspaces-ai-squad/RUNBOOK.md` (vocabulário, também não executado) toca
as **mesmas** colunas. Os dois são comutativos (G5): este desliga a chave da tool **e**
todos os aliases presentes de uma vez, então o OR que o outro aplica agrega `false`.

Ordem recomendada: **vocabulário primeiro**, este depois — assim este último escreve
menos linhas, porque os aliases já terão sido fundidos.
