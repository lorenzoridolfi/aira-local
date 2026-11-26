# Tenant de dev sem linha em `tenants` — o ledger de custo do AI Squad grava zero

**Pedido**: uma sessão inteira do AI Squad rodou e não gravou NENHUM evento em
`llm_usage_events`. Descobrir por quê e corrigir.

## Problema

A cadeia de coleta do `api-ai-squad` está íntegra ponta a ponta. O que falha é o
destino, e o sintoma é silencioso.

A sessão `618344bc5657` (2026-09-02 16:45) rodou com
`tenant_id = 00000000-0000-0000-0000-000000000000` — o tenant de FALLBACK DE DEV
(`api-ai-squad/tenant.py:60`). Essa linha **não existe** em `tenants`: o seed do
`api-app` cria o tenant MJV interno (`…0001`), nunca o balde de dev.

`POST /internal/llm-usage` checa o tenant antes de gravar
(`record-llm-usage.usecase.ts:25`) e devolve **404 `Tenant não encontrado`**.
Confirmado por probe:

```
POST http://localhost:3001/internal/llm-usage  (tenant 00000000-…-000000000000)
→ HTTP 404 {"code":"NOT_FOUND","message":"Tenant não encontrado"}
```

O sink do squad classifica 4xx como contrato quebrado (`llm/usage.py:_post_com_retry`):
descarta sem retry, e na 5ª recusa abre o circuit breaker por 30 s — o resto da sessão
não chega nem a fazer POST. Resultado: geração perfeita, 33 blocos `kind="usage"` em
`data/timing.jsonl`, **0 linhas** no ledger. As 247 linhas da tabela são todas do quali
(`persona_*`/`quali_*`).

## Por que caiu no balde de dev

O usuário é `mjv-member`. Em `tenant.py:110-127`, sem `x-customer-id` o ramo MJV chama
`customer_default_mjv(sub)`, que lê `public.mjv_customer_assignments` — tabela **vazia**
(0 linhas). Sem atribuição, cai no `DEFAULT_DEV_TENANT_ID` (decisão C-5).

As duas saídas estavam fechadas:

| Caminho | Antes |
| --- | --- |
| sem cliente selecionado | `customer_default_mjv` → null → tenant de dev → 404 no ledger |
| com cliente selecionado (`x-customer-id`, `CanvasView.tsx:913`) | `mjv_atribuido` → false → **403** para todo `mjv-member` |

## Solução

Duas correções, ambas no seed do `api-app` (`prisma/seed.ts`):

1. **Atribuição na origem** — semear `mjv_customer_assignments` para os usuários MJV,
   cada um atribuído ao PRÓPRIO tenant. É a semântica que o `api-personas` já aplica em
   código ("sem cliente selecionado e sem atribuição, o MJV opera no próprio tenant",
   `auth.py:129`), e é a única determinística: tenants de cliente não são semeados.
   A consulta vai ao banco em vez de iterar `MJV_USERS` porque o usuário que de fato
   loga no lab nasce no primeiro login, com `keycloak_id` — e é ele que
   `customer_default_mjv` resolve pelo `sub`.

2. **Linha do tenant de dev em `tenants`** — a constante é a mesma em quatro serviços
   (`api-gateway/auth.helpers.ts:6`, `api-personas/models.py:26`,
   `api-ai-squad/tenant.py:60` e `models.py:66`), mas nenhum seed criava a linha. Com
   ela, o balde de dev passa a ser destino válido: custo de laboratório visível em vez
   de descartado em silêncio.

Fora de escopo (registrado abaixo como pendência): o fallback do `tenant.py` para o
tenant de dev é uma DIVERGÊNCIA do `api-personas`, que nessa situação usa o próprio
tenant do usuário. Isso é um buraco em produção, não só no lab.
