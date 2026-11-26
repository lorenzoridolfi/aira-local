# Consumo de tokens real no drill-in do cliente

**Escopo:** Medium (bug) · **Data:** 23/11/2026

## Problema

Settings → Dashboard → selecionar um cliente na lateral abre o drill-in
(`/settings/tenant/:id`). O painel "Uso geral de tokens" lê
`GET /app/admin/customers/:id/overview` → `kpis.aiTokensConsumed/Limit/Breakdown`.

No api-app esses campos NÃO vinham do consumo real:
- `ai_tokens_consumed` e `ai_tokens_breakdown` saíam de `buildMockUsageFields`
  (hash do tenantId), ignorando `llm_usage_events` — que tem o consumo real
  publicado pela v4 (squad) e pela api-personas (ex. local: Febraban2026 = 5,7M).
- `ai_tokens_limit` era `plan.tokens` cru (100), mas a cota do plano é em MILHÕES.

## Requisitos

- **TOK-01** `ai_tokens_consumed` = `SUM(total_tokens)` de `llm_usage_events` do tenant
  com `occurred_at` no mês corrente (UTC). Sem eventos → 0.
- **TOK-02** `ai_tokens_limit` = `plan.tokens × 1_000_000`. Sem plano → 0.
- **TOK-03** Breakdown por prefixo de `operation`: `chat*` → chat, `persona_*` →
  personas_sinteticas, `quali_*` → pesquisa_quali, `squad_*` → ai_squad (chave nova).
  `aira_insights`/`radar_trends` ficam 0 (sem produtor).
- **TOK-04** Vale para `findOneByTenantId` (overview) e `findUsage` (Uso global).
- **TOK-05** Front mostra a linha "AI Squad" no detalhamento do painel.

## Fora de escopo

Custo de IA, MRR, margem, health score etc. seguem mock (`tenant-usage.mock.ts`).

## Extensão (23/11) — Custo de IA real

Pedido: o KPI "Custo IA" do drill-in (e a coluna "Custo IA" do Uso global) também era mock.

- **COST-01** `ai_cost_brl` = Σ custo por modelo do ledger no mês corrente (UTC) × `USD_BRL_RATE`,
  arredondado a centavos. `margin_brl` = `mrr_brl` (mock) − `ai_cost_brl` (real).
- **COST-02** Preço por modelo na TABELA `llm_model_prices` (USD/1M: input, cached_input,
  cache_write, output; `provider`, `source`), migration `20261123000000_add_llm_model_prices`
  com a carga inicial (19 modelos). Decisão do usuário (23/11): banco, NÃO constante no domínio.
  Fontes: Azure Retail Prices API (GPT-5.4, Global Standard, < 272k, vigência 01/03/2026) e
  platform.claude.com/docs/en/about-claude/pricing. O api-app resolve o nome do ledger por
  exato → sem alias (`aira-`, `us.anthropic.`) → sem sufixo de versão
  (`infrastructure/persistence/llm-model-price.ts`).
- **COST-03** Convenção do ledger: `cached_tokens` e `cache_write_tokens` ⊂ `input_tokens`.
- **COST-04** Modelo sem linha na tabela custa 0 e loga `llm_price_missing` uma vez; `USD_BRL_RATE`
  ausente/vazio → custo R$ 0 + aviso (sem default de câmbio: seria custo inventado).

Limitações: Haiku 5.5 cobrado na faixa base (o preço por faixa depende do tamanho de cada
request, e o cálculo é sobre somas); SKU do Azure assumido Global (Data Zone = +10%).

Deploy: migration `20261123000000_add_llm_model_prices` ANTES do api-app (o repositório lê a
tabela) + `USD_BRL_RATE` no secret. Local: aplicada em 23/11 no `aira_app`.

## Extensão (23/11) — Seção "Consumo" do drill-in

Problema: no drill-in do cliente, a seção "Consumo" (Mês · Tokens · Custo · Personas ·
Entrevistas, "Últimos 6 meses") chamava `GET /app/admin/internals/usage` — o consumo INTERNO
da MJV — e não o do cliente aberto; sem dado, caía no exemplo `MOCK_USAGE_ROWS`.

- **USE-01** `GET /admin/customers/:customerId/usage-history` (mjv-admin): os 6 meses mais
  recentes (corrente incluso, UTC), do mais novo ao mais antigo, com zero nos meses vazios.
  Shape = o da rota interna (`month` "nov/2026", `tokens`, `costBrl`, `personas`, `interviews`).
- **USE-02** Tokens e custo do ledger `llm_usage_events` × `llm_model_prices` × `USD_BRL_RATE`.
- **USE-03** Personas = `personas.personas`, Entrevistas = `personas.entrevistas` (schema da
  api-personas no mesmo banco), por `tenant_id` e mês de `criado_em`. Entrevista com
  `deletado_em` CONTA (os tokens dela já foram gastos). Schema indisponível → 0 + warn no log.
- **USE-04** Front: com `tenantId` (drill-in do cliente) a seção usa a rota nova e mostra erro
  como erro (sem fallback de exemplo). Sem `tenantId` (tela Internos) segue como antes.
