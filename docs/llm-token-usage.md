# Persistencia de consumo LLM na geracao de personas

## Visao geral

O fluxo direto de geracao de personas registra no PostgreSQL o consumo informado
pelo provedor para cada resposta LLM. A medicao acontece entre os servicos e nao
altera o contrato do frontend.

```text
Frontend
  -> api-personas-sinteticas-quali
       -> Azure OpenAI
       -> POST /internal/llm-usage
            -> api-app
                 -> llm_usage_events
```

Esta entrega cobre apenas o fluxo FastAPI/SSE de geracao direta. Lambdas, o fluxo
de orquestracao, calculo financeiro e bloqueio por limite de plano nao fazem parte
do escopo.

## Identidade da geracao

O endpoint que emite o ticket SSE resolve o tenant autenticado e grava no ticket:

- `tenant_id`
- `user_id`
- `jti`, usado como `correlation_id`
- payload da geracao

Ao consumir o ticket, o async generator abre um `generation_usage_scope` antes de
criar os workers. Um `ContextVar` imutavel transporta tenant, usuario e correlacao
entre as tasks concorrentes. Outro `ContextVar` identifica a operacao LLM atual.
Os dois contextos usam os tokens de `set()` e `reset()` para restaurar o estado em
sucesso, falha ou cancelamento.

Operacoes registradas:

- `persona_profiles`
- `persona_narrative`
- `persona_personality_axioms`
- `persona_knowledge_ignorance`
- `persona_anchors_media`
- `persona_summary`

## Captura do consumo

`OpenAILLMClient` captura `response.usage` imediatamente depois da resposta e
antes do parse. Assim, uma resposta faturada continua contabilizada mesmo se o
conteudo retornado falhar na validacao.

Mapeamento suportado:

| Destino | Chat Completions | Responses API |
| --- | --- | --- |
| `input_tokens` | `prompt_tokens` | `input_tokens` |
| `output_tokens` | `completion_tokens` | `output_tokens` |
| `total_tokens` | `total_tokens` | `total_tokens` |
| `cached_tokens` | `prompt_tokens_details.cached_tokens` | `input_tokens_details.cached_tokens` |
| `cache_write_tokens` | `prompt_tokens_details.cache_write_tokens` | `input_tokens_details.cache_write_tokens` |
| `reasoning_tokens` | `completion_tokens_details.reasoning_tokens` | `output_tokens_details.reasoning_tokens` |

O modelo e obtido da resposta ou do snapshot usado na chamada. O identificador do
evento e `<provider>:<response_id>` quando o provedor retorna um ID. Sem ID, o
cliente cria uma chave unica para aquela resposta.

## Publicacao interna

O cliente da API de personas envia o evento para:

```http
POST /internal/llm-usage
Content-Type: application/json
```

Exemplo de payload:

```json
{
  "event_key": "azure:resp_123",
  "provider_response_id": "resp_123",
  "tenant_id": "00000000-0000-0000-0000-000000000001",
  "user_id": "11111111-0000-0000-0000-000000000001",
  "correlation_id": "ticket-jti",
  "operation": "persona_narrative",
  "provider": "azure",
  "model": "deployment-personas",
  "input_tokens": 1200,
  "output_tokens": 450,
  "cached_tokens": 0,
  "cache_write_tokens": null,
  "reasoning_tokens": 120,
  "total_tokens": 1650,
  "occurred_at": "2026-08-10T12:00:00Z"
}
```

Respostas do endpoint:

- `201`: evento criado.
- `200`: evento ja existente, sem nova linha.
- `404`: tenant inexistente.
- `422`: payload invalido.

A publicacao e `fail-open`: timeout, indisponibilidade ou rejeicao pelo `api-app`
sao registrados em log, mas nao interrompem o SSE e nao repetem a chamada LLM.

## Persistencia e idempotencia

`llm_usage_events` e um ledger append-only com:

- chave unica em `event_key`;
- chave estrangeira para `tenants`;
- indices por tenant/data e por correlacao;
- checks de tokens nao negativos;
- check de `total_tokens = input_tokens + output_tokens`;
- RLS baseada em `app.tenant_id`.

A restricao unica no PostgreSQL e a garantia final de idempotencia. Uma violacao
de unicidade e tratada como sucesso deduplicado. Uma nova resposta causada por
retry possui outro response ID e, por isso, gera outro evento contabilizavel.

## Configuracao

O destino do ledger e resolvido nesta ordem, e **nao tem default**:

1. `API_APP_INTERNAL_URL` — override explicito, para o dia em que a rota interna
   divergir da que o gateway usa;
2. `API_APP_URL` — a chave que a plataforma ja popula por ambiente (e dela que o
   `api-gateway` tira o mesmo upstream);
3. nenhuma das duas ⇒ o servico **nao sobe**, com erro nomeando as duas chaves.

Falhar no boot e deliberado. Ate 15/09/2026 o campo tinha default
`http://localhost:3001` e a chave nao existia em secret, task ECS nem CDK. Em ECS
**cada servico e uma FargateService propria** (`AIRA-PERSONAS-SERVICE` e
`AIRA-APP-SERVICE` sao tasks separadas), entao `localhost:3001` dentro do container
de personas nao e a api-app — nao e ninguem. Como a publicacao e fail-open, o
sintoma era nenhum: o ledger ficou de 04 a 14/09/2026 sem receber evento enquanto
16 personas eram geradas no mesmo banco.

A contabilizacao permanece sempre ativa no fluxo de geracao direta.

## Como ver perda de evento

A publicacao e fail-open — por desenho, medir custo nao pode derrubar uma geracao
ja paga. O preco e que nenhuma falha aparece para o usuario. Duas superficies:

**Contadores do processo**, por uma rota interna (mesmo `X-Internal-Token` do
callback da lambda):

```bash
curl -H "X-Internal-Token: $INTERNAL_ORCHESTRATION_TOKEN" \
  http://<personas>/personas/interno/llm-usage/stats
```

```json
{
  "destino": "http://api-app:3001/internal/llm-usage",
  "circuito_aberto": false,
  "falhas_consecutivas": 0,
  "publicados": 42,
  "deduplicados": 3,
  "perdidos": { "rejeitado_4xx": 7 },
  "perdidos_total": 7
}
```

Os contadores zeram no restart de proposito: servem para detectar perda **em
curso**. Auditoria historica e a propria tabela.

**Log**: toda perda emite uma linha `usage_event_lost` com o campo `motivo`. Um
nome de evento so, para filtrar; o motivo discrimina:

| `motivo` | O que aconteceu |
| --- | --- |
| `contexto_ausente` | Chamada LLM fora de `generation_usage_scope`/`llm_operation_scope` |
| `usage_ausente` | O provedor respondeu sem bloco `usage` |
| `contagem_de_tokens_ausente` | Veio `usage`, faltou `prompt_tokens`/`completion_tokens` |
| `circuito_aberto` | O breaker estava aberto; o evento nem saiu da maquina |
| `erro_de_rede` | 3 tentativas esgotadas em timeout/conexao |
| `rejeitado_4xx` | O api-app recusou o payload (ex.: 404 tenant inexistente) |
| `erro_5xx` | 3 tentativas esgotadas em erro do api-app |
| `excecao` | Falha inesperada no sink |

`rejeitado_4xx` **nao** abre o circuito: um 4xx prova que o api-app esta de pe, e
abrir o breaker por um tenant ruim derrubaria a medicao dos outros por 30 s.

## Validacao sem consumo de LLM

Em 10 de agosto de 2026 foi executado um smoke test com payload totalmente
sintetico, sem inicializar nem chamar Azure OpenAI:

```text
primeiro POST:  {"created":true}  HTTP 201
segundo POST:   {"created":false} HTTP 200
consulta SQL:   COUNT(*)=1, SUM(total_tokens)=10
```

O evento usou `provider=synthetic`, `model=none`, 7 tokens de entrada e 3 de
saida. Esses numeros testam somente o contrato e a persistencia; nao representam
consumo faturado.

## Smoke reproduzivel de uma persona completa

O script `apps/api-personas-sinteticas-quali/scripts/smoke_persona_token_usage.py`
executa uma unica geracao real, consome o SSE e valida as seis operacoes no ledger.
Ele nao registra prompts, respostas ou credenciais.

O script ja contem a configuracao fixa do ambiente remoto de teste: API local,
`aira_app_test`, usuario seed, tenant seed, provider Azure e modelo `gpt-5.4`.

Execucao:

```bash
uv run python scripts/smoke_persona_token_usage.py
```

Consulta operacional:

```sql
SELECT
  correlation_id,
  COUNT(*) AS chamadas,
  SUM(input_tokens) AS input_tokens,
  SUM(output_tokens) AS output_tokens,
  SUM(total_tokens) AS total_tokens
FROM llm_usage_events
GROUP BY correlation_id
ORDER BY MAX(occurred_at) DESC;
```

## Observabilidade

Os logs de medicao podem conter IDs, operacao, provedor, modelo e contagens de
tokens. Nao devem conter prompts, respostas, chaves Azure ou headers completos.
