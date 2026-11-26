# Spec — O ledger de `llm_usage` perde evento em silêncio

> Serviços: `apps/api-personas-sinteticas-quali` (sink + config), `apps/api-gateway` (tenant derivado)
> Escopo: **Large** (multi-componente: config, adapter de rede, observabilidade, gateway)
> Origem: investigação de 15/09/2026 a partir do relato "`/personas/briefing` → Continuar não
> persiste os tokens".

## Contexto

A cobertura de medição já foi resolvida em [`llm-usage-cobertura-total`](../llm-usage-cobertura-total/spec.md):
as 12 operações abrem escopo e o `OpenAILLMClient._publish_usage` extrai os tokens de toda
resposta do provedor. O que esta spec ataca é o degrau seguinte — **o evento é extraído
corretamente e mesmo assim não chega ao banco**, sem que ninguém fique sabendo.

### O que foi medido (15/09/2026)

| Medição | Resultado |
| --- | --- |
| `POST /personas/gerar-atributos` na instância local (porta 8000, headers de `mjv-admin`) | ✅ gravou — `azure:resp_0eff9d21…` às 14:32:32 |
| Idem numa 2ª instância limpa (porta 8010) | ✅ gravou — `azure:resp_000bedc6…` às 14:27:42 |
| `llm_usage_events` no RDS dev antes dessas duas chamadas | **9 linhas**, a mais recente de **03/09** |
| `personas.personas` no mesmo banco | **424 linhas**, com geração real em 08, 10, 11 e **14/09** |

Ou seja: entre 04/09 e 14/09 o sistema gerou 16 personas (tenants `dcd8469b` e `1f2176cb`),
queimou token do provedor em todas as 7 etapas de cada uma, e **registrou zero eventos**.
O caminho feliz funciona; o caminho de falha some com o dado.

## Causa raiz — três defeitos empilhados

### RC-1 — O sink aponta para `localhost` e ninguém configura o contrário

`config.py:153` declara `api_app_internal_url: str = "http://localhost:3001"`. Essa chave
**não existe em lugar nenhum**:

- não está no secret `local/aira/app` (132 chaves, conferidas uma a uma);
- não está na task ECS de dev — `aws ecs describe-task-definition` devolve
  `env = [AWS_DEFAULT_REGION, AWS_SECRET_NAME, SMTP_PORT]` e `secrets = [INTERNAL_ORCHESTRATION_TOKEN]`;
- não está no CDK (`infra/cdk/lib/ecs-construct.ts` injeta só `AWS_SECRET_NAME`, `AWS_REGION`, `NODE_ENV`);
- não está em nenhum `.env.example` do repo.

`AIRA-PERSONAS-SERVICE` e `AIRA-APP-SERVICE` são **FargateService separados**, cada um com sua
própria task. `localhost:3001` dentro do container de personas não é a api-app — não é ninguém.
O default de laptop virou o valor de produção, que é exatamente o padrão que a
[spec "nada default" do api-ai-squad](../api-ai-squad-sem-defaults/spec.md) já proibiu no outro serviço.

A chave certa **já existe e já é populada por ambiente**: `API_APP_URL`. É dela que o
`api-gateway` tira o upstream da api-app (`apps/api-gateway/src/config/env.ts:9`). Se o gateway
alcança a api-app em dev, `API_APP_URL` está correta em dev.

### RC-2 — Toda perda é *fail-open* e muda

`api_app_usage_client.py` tem seis saídas que descartam o evento — circuito aberto, erro de
rede após 3 tentativas, exceção genérica, 4xx do api-app, 5xx após 3 tentativas — e todas
terminam em `logger.error(...)` + `return`. Somado a isso, `_publish_usage` tem mais três
(`usage_context_missing`, `usage_missing`, `token_counts_missing`).

Nove caminhos de perda, nenhum contador, nenhuma superfície de leitura. Num container ECS
esse `logger.error` vai para um log group que ninguém abre — a prova é que o defeito
sobreviveu onze dias e só apareceu porque alguém foi olhar a tabela.

**O fail-open em si está certo e não muda**: medir custo não pode derrubar geração (D-03 da
spec anterior). O que muda é a perda deixar de ser invisível.

### RC-3 — O gateway forja um tenant que não existe

`apps/api-gateway/src/plugins/auth.helpers.ts:181`:

```ts
'x-tenant-id': claims.tenant_id ?? DEFAULT_DEV_TENANT_ID,   // '00000000-…-000000000000'
```

`select count(*) from public.tenants where id = '00000000-0000-0000-0000-000000000000'` → **0**.

Token sem `tenant_id` ⇒ o gateway inventa um tenant inexistente ⇒ a geração roda inteira
(personas não valida tenant contra a api-app) ⇒ a publicação bate em `RecordLlmUsageUseCase`,
que responde **404 "Tenant não encontrado"** ⇒ RC-2 engole o 404. O usuário vê sucesso; o
ledger vê nada.

Hoje o claim está vindo (`select tenant_id, count(*) from personas.personas` não tem nenhuma
linha em `0000…0000`), então RC-3 não está disparando — mas é a mesma classe de defeito do
`or DEFAULT_DEV_TENANT_ID` que o commit `7f6c6028` removeu da persistência de personas, e
sobreviveu no gateway. A api-app também tem a constante (`config/constants.ts:20`), lá já
morta (nenhum consumidor).

## Goals

- [ ] **G-A** — Fora de um laptop, o sink resolve a api-app real. Nenhum ambiente publica em `localhost` por omissão.
- [ ] **G-B** — Configuração ausente falha **no boot**, com mensagem que nomeia a chave — não na 1ª geração, em silêncio.
- [ ] **G-C** — Toda perda de evento é contável e legível de fora do processo, com o motivo discriminado.
- [ ] **G-D** — O gateway não forja tenant. Sem `tenant_id` no token, a requisição é recusada, não redirecionada para um tenant fantasma.
- [ ] **G-E** — Regressão barrada por teste em cada um dos três pontos.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Buffer/DLQ do evento perdido | D-03 da spec anterior já decidiu: retry + breaker, sem fila. Contar a perda é o degrau desta onda. |
| Backfill dos eventos de 04–14/09 | Os tokens não são recuperáveis: o provedor já respondeu e a resposta foi descartada. Não se inventa consumo. |
| Ligar `ai_tokens_consumed` da tela "Uso global" ao ledger | Hoje é mock determinístico por decisão de produto (`usage-monitoramento-clientes`, RN-USG-006). Onda própria. |
| Escrever `API_APP_INTERNAL_URL` nos secrets de dev/homolog/prod | Ação de ops, fora do repo. RC-1 é resolvido usando `API_APP_URL`, que já está lá — o runbook fica documentado mesmo assim. |
| Medição das lambdas de orquestração | Já estava fora da spec anterior. |

## Requisitos

### R-01 — Resolução do endpoint interno (G-A)

`api_app_internal_url` aceita, nesta ordem de precedência:

1. `API_APP_INTERNAL_URL` — override explícito, quando a api-app interna não for a mesma do gateway;
2. `API_APP_URL` — a chave que a plataforma já popula por ambiente.

**Critério**: um `Settings` construído só com `API_APP_URL=http://api-app.interno:3001` resolve
`api_app_internal_url == "http://api-app.interno:3001"`; com as duas presentes, vence
`API_APP_INTERNAL_URL`. Teste: `tests/unit/test_config_usage_sink.py::test_precedencia_api_app_url`.

### R-02 — Sem default de laptop (G-B)

Nenhuma das duas chaves presentes ⇒ `Settings` **levanta** no boot, com mensagem que nomeia
as duas chaves. O default `"http://localhost:3001"` deixa de existir.

**Critério**: `Settings(...)` sem nenhuma das duas levanta `ValidationError` cuja mensagem contém
`API_APP_INTERNAL_URL` e `API_APP_URL`. Teste: `test_config_usage_sink.py::test_sem_chave_nenhuma_falha_no_boot`.

### R-03 — Contador de perdas por motivo (G-C)

`ApiAppUsageClient` mantém contadores em memória: `publicados`, `deduplicados` e
`perdidos[motivo]`, com motivos discriminados — `circuito_aberto`, `erro_de_rede`,
`rejeitado_4xx`, `erro_5xx`, `excecao`. Toda saída que descarta evento passa por **um único**
ponto de contabilização, para que um `return` novo não escape do contador.

**Critério**: publicação que leva 404 incrementa `perdidos["rejeitado_4xx"]` e nada mais;
publicação com o circuito aberto incrementa `perdidos["circuito_aberto"]`. Teste:
`tests/unit/test_usage_client_contadores.py`.

### R-04 — Perda de contexto também conta (G-C)

`OpenAILLMClient._publish_usage` descarta evento em três pontos anteriores ao sink
(`usage_context_missing`, `usage_missing`, `token_counts_missing`). Os três incrementam o mesmo
contador, por um port no sink (`registrar_descarte(motivo)`), para que a contagem seja do
**evento**, não da camada.

**Critério**: chamada sem `llm_operation_scope` e com `strict_usage=False` incrementa
`perdidos["contexto_ausente"]`. Teste: `tests/unit/test_usage_client_contadores.py::test_descarte_por_contexto`.

### R-05 — Superfície de leitura (G-C)

`GET /personas/interno/llm-usage/stats`, protegido por `verify_internal_token` (mesmo esquema do
callback da lambda), devolve os contadores + o estado do circuito + a URL de destino **sem
credencial**. Não vai no `/health`: aquele path é o health-check do target group e não deve
crescer.

**Critério**: a rota devolve 200 com `{"destino", "circuito_aberto", "publicados",
"deduplicados", "perdidos": {...}}` e 401 sem o header. Teste: `tests/unit/test_rota_usage_stats.py`.

### R-06 — Log estruturado com motivo (G-C)

Cada perda loga uma linha única `usage_event_lost motivo=<motivo> event_key=… correlation_id=…
operation=… detalhe=…`. Um nome de evento, um campo `motivo` — o operador filtra por
`usage_event_lost` e agrupa por motivo, em vez de conhecer cinco strings diferentes.

**Critério**: as cinco saídas de perda logam `usage_event_lost` com `motivo` distinto.

### R-07 — Gateway não forja tenant (G-D)

`deriveAuthHeaders` deixa de ter fallback. Sem `claims.tenant_id`, `x-tenant-id` não é emitido,
e o `tenantContextPlugin` responde **401** em rota autenticada, em vez de propagar um tenant
inexistente. `DEFAULT_DEV_TENANT_ID` é removida do gateway e do `api-app` (lá já sem consumidor).

**Critério**: claims sem `tenant_id` ⇒ 401 e nenhum `x-tenant-id` no upstream. Testes:
`auth.helpers.spec.ts` e `tenant-context.spec.ts` (os dois casos que hoje afirmam o contrário
passam a afirmar a recusa).

## Riscos

| Risco | Mitigação |
| --- | --- |
| R-02 derruba o boot de quem roda sem secret | O secret local **já traz** `API_APP_URL`. Quem roda por `.env` puro recebe a mensagem nomeando a chave. `.env.example` documenta. |
| R-07 derruba login de token legado sem `tenant_id` | A api-auth sempre assina `tenant_id` (`login-local`, `login-google`, `refresh-token`). Nenhuma persona no banco está em `0000…0000`, o que confirma que o fallback não está em uso. |
| Contador em memória zera no restart | Aceito: o objetivo é detectar perda em curso, não auditar histórico. Auditoria é a própria tabela. |
