# Tasks — O ledger de `llm_usage` perde evento em silêncio

Legenda: `[P]` = paralelizável (sem dependência entre si).

---

## T1 — Resolução e fail-loud do endpoint interno (R-01, R-02)

**Onde**: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/config.py`

**O quê**: `api_app_internal_url` passa a `Field("", validation_alias=AliasChoices("API_APP_INTERNAL_URL", "API_APP_URL"))`.
O default `"http://localhost:3001"` sai. Um `model_validator(mode="after")` levanta quando o
valor resolvido é vazio, nomeando **as duas** chaves.

**Reusa**: o padrão de `aws_secret_arn` (AliasChoices já importado) e o de
`_validate_database_backend` (validator que levanta com mensagem nomeando a chave).

**Done when**: `Settings` com só `API_APP_URL` resolve; com as duas, `API_APP_INTERNAL_URL` vence;
com nenhuma, levanta citando as duas.

**Tests**: `tests/unit/test_config_usage_sink.py` — `test_precedencia_api_app_url`,
`test_override_explicito_vence`, `test_sem_chave_nenhuma_falha_no_boot`.

**Gate**: `.venv/bin/pytest tests/unit/test_config_usage_sink.py -q`

---

## T2 — Contabilização única das perdas no sink (R-03, R-06) — depende de nada `[P]`

**Onde**: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/adapters/usage/api_app_usage_client.py`

**O quê**: contadores `publicados`, `deduplicados`, `perdidos: dict[motivo, int]`. Um único
`_perder(motivo, usage, context, detalhe)` que loga `usage_event_lost motivo=…` e contabiliza —
todas as cinco saídas de descarte passam por ele. `_registrar_falha` (breaker) continua separado:
conta falha de **transporte**, não perda de evento; quem perde chama os dois.

O status 200 vs 201 do api-app discrimina `publicados` de `deduplicados`.

**Done when**: nenhum `return` do `publish` descarta evento sem passar por `_perder`.

**Tests**: `tests/unit/test_usage_client_contadores.py` — um caso por motivo
(`circuito_aberto`, `erro_de_rede`, `rejeitado_4xx`, `erro_5xx`, `excecao`) + `deduplicados` no 200.

**Gate**: `.venv/bin/pytest tests/unit/test_usage_client_contadores.py -q`

---

## T3 — Descarte pré-sink também conta (R-04) — depende de T2

**Onde**: `adapters/llm/openai_client.py` (`_publish_usage`)

**O quê**: os três descartes anteriores ao sink (`usage_context_missing`, `usage_missing`,
`token_counts_missing`) chamam `self._usage_sink.registrar_descarte(motivo)`. Método novo no
`ApiAppUsageClient`; o port `UsageSink` ganha a assinatura com implementação default no-op para
não quebrar os dublês existentes.

**Done when**: contagem é do evento, não da camada — um descarte por contexto ausente aparece
em `perdidos["contexto_ausente"]`.

**Tests**: `test_usage_client_contadores.py::test_descarte_por_contexto` + a suíte de cobertura
existente segue verde (os dublês de sink não implementam o método novo).

**Gate**: `.venv/bin/pytest tests/unit -q -k "usage"`

---

## T4 — Rota de leitura dos contadores (R-05) — depende de T2, T3

**Onde**: `adapters/http/routes/interno.py`, `dependencies.py`

**O quê**: `GET /personas/interno/llm-usage/stats` com `Depends(verify_internal_token)`,
devolvendo `{destino, circuito_aberto, publicados, deduplicados, perdidos}`. `destino` é a URL
**sem credencial** (é uma URL interna, não tem; ainda assim passa por `urlparse` e volta só
`scheme://host:port/path`).

**Done when**: 200 com o header interno, 401 sem ele.

**Tests**: `tests/unit/test_rota_usage_stats.py`.

**Gate**: `.venv/bin/pytest tests/unit/test_rota_usage_stats.py -q`

---

## T5 — Gateway deixa de forjar tenant (R-07) — `[P]` com T1–T4

**Onde**: `apps/api-gateway/src/plugins/auth.helpers.ts`, `src/plugins/tenant-context.ts`,
`apps/api-app/src/config/constants.ts`

**O quê**: remover `DEFAULT_DEV_TENANT_ID` do gateway; `x-tenant-id` vira opcional em
`deriveAuthHeaders`; o `tenantContextPlugin` responde 401 em rota autenticada quando o claim não
veio. Remover a constante morta do `api-app` (nenhum consumidor).

**Done when**: claims sem `tenant_id` ⇒ 401, e nenhum `x-tenant-id` chega ao upstream.

**Tests**: `src/__tests__/auth.helpers.spec.ts:326` e `src/__tests__/tenant-context.spec.ts:133`
invertem a asserção (hoje afirmam o fallback).

**Gate**: `pnpm --filter @aira/api-gateway test` e `pnpm --filter @aira/api-app test`

---

## T6 — Documentação e runbook (G-A) — depende de T1

**Onde**: `docs/llm-token-usage.md`, `apps/api-personas-sinteticas-quali/.env.example`

**O quê**: a seção "Configuracao" passa a dizer que a resolução é `API_APP_INTERNAL_URL` →
`API_APP_URL` → **erro de boot**, e registra que em ECS cada serviço é uma task (logo
`localhost` nunca serve). Seção nova "Como ver perda de evento" apontando a rota do T4 e o
`usage_event_lost`.

**Done when**: a doc não descreve mais um default que não existe mais.

**Gate**: revisão manual.
