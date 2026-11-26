# Orquestração de personas rodando na ministack — Specification

**Antecessoras**: `.specs/features/personas-orquestracao-assincrona` (a cadeia) e
`.specs/features/personas-orquestracao-rollout` (o fechamento das lacunas).

## Problem Statement

A cadeia `POST /personas/orquestracao → SQS → aira-orchestration → aira-persona-orchestration →
N× aira-persona-generate → callback` não roda localmente de verdade. Hoje há duas afirmações no
repositório de que isso seria impossível — o relatório T19 da spec original e a docstring de
`scripts/dev/test-persona-orchestration-e2e.py` ("o ministack local não emula o data-plane de
Lambda nem VPC") — e, por causa delas, a única forma de exercitar o fluxo é um simulador que
encadeia os 3 handlers **em sequência, num processo só**. O paralelismo real do fan-out, o
disparo por fila e o event source mapping ficam sem cobertura local.

**Essas afirmações estão erradas** (medido em 2026-08-26, ministack 3.0.0.dev, edition `light`):

| Capacidade | Medição |
| --- | --- |
| `lambda:CreateFunction` + `Invoke` síncrono | ✅ handler executou, payload de volta |
| `Invoke` com `InvocationType=Event` (o fan-out) | ✅ 202 |
| `PublishLayerVersion` + layer anexado à função | ✅ módulo do layer importado dentro do handler |
| Event source mapping SQS → Lambda | ✅ `State: Enabled`; fila drenou em ~2 s |
| Variáveis de ambiente da função | ✅ |
| Rede: lambda → `host.docker.internal:6379` e `redis:6379` | ✅ (Redis do compose alcançável) |

O que **de fato** não existe: VPC de verdade (irrelevante localmente — a rede do Docker já
conecta tudo) e as libs do runtime (ver ORQL-03).

## Goals

- [ ] Um comando provisiona a cadeia inteira na ministack: 2 layers, 3 funções, fila + DLQ e o
      event source mapping.
- [ ] A `api-personas` rodando no host publica na fila local e o fluxo completa até o Postgres,
      sem nenhuma alteração no código de produção.
- [ ] O paralelismo do fan-out passa a ser observável localmente.
- [ ] As duas afirmações erradas no repositório são corrigidas onde estão escritas.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Deploy real na AWS (`sam deploy`) | É `personas-orquestracao-rollout`/T15; aqui é só local |
| Emular VPC/subnets/SG | A rede do Docker já conecta lambda ↔ Redis ↔ host |
| Aposentar `test-persona-orchestration-e2e.py` | Continua útil: roda sem Docker e permite debug em processo único |
| CloudFormation/SAM na ministack | Cobertura de tipos CFN é limitada (memória do projeto); o repo já provisiona por SDK em `provision-aws.mjs` |

---

## Requisitos

### ORQL-01 — Provisionamento por SDK, no padrão do repositório

WHEN o script de provisionamento roda THEN ele SHALL criar, de forma **idempotente**, na ministack:
fila `aira-orchestration-local` + `aira-orchestration-dlq-local` (redrive `maxReceiveCount=5`),
os layers `aira-deps-local` e `aira-persona-domain-local`, as funções
`aira-orchestration-local`, `aira-persona-orchestration-local`, `aira-persona-generate-local`, e o
event source mapping da fila para a primeira.
Rodar duas vezes SHALL produzir o mesmo estado, sem erro de recurso já existente.

### ORQL-02 — Zero mudança no código de produção

WHEN as funções são criadas THEN o código carregado SHALL ser exatamente `src/handler.py` de cada
lambda e o `python/` do domain layer, sem patch, sem stub e sem variante local.
Toda a adaptação SHALL caber em **variáveis de ambiente** e no conteúdo do layer de dependências.

### ORQL-03 — Dependências compatíveis com o runtime medido

WHEN o layer de dependências é montado THEN as wheels SHALL ser baixadas para o runtime **medido**
da ministack — Python **3.12**, Linux **x86_64** — e não para a máquina local.
O layer SHALL incluir `boto3`: o runtime da ministack **não traz boto3**, ao contrário do runtime
da AWS de verdade, e sem ele os 3 handlers morrem em `Runtime.HandlerError: No module named 'boto3'`.

### ORQL-04 — boto3 dentro da lambda aponta para a ministack

WHEN um handler chama `boto3.client("lambda")` ou `boto3.client("secretsmanager")` — ambos **sem**
`endpoint_url`, como em produção — THEN a chamada SHALL resolver para a ministack, via
`AWS_ENDPOINT_URL` (+ credenciais e região) nas variáveis de ambiente da função.
Nenhuma linha de produção SHALL ser alterada para isso.

### ORQL-05 — Rede: as lambdas alcançam Redis e a api-personas

WHEN as funções são configuradas THEN `REDIS_HOST` SHALL apontar para um host alcançável de dentro
do container da lambda (`host.docker.internal`), e `API_INTERNAL_BASE_URL` SHALL apontar para a
api-personas rodando **no host** (`http://host.docker.internal:5802`), porque os apps rodam no host
e não no compose.

### ORQL-06 — A api-personas publica na fila local

WHEN o provisionamento termina THEN `SQS_ORCHESTRATION_QUEUE_URL` e `INTERNAL_ORCHESTRATION_TOKEN`
SHALL estar gravados no secret `local/aira/app`, e `PERSONA_ORCHESTRATION_FUNCTION_NAME` no secret
`local/aira/orchestration-config`, de modo que `POST /personas/orquestracao` publique de verdade
em vez de responder 503.
O token SHALL ser **o mesmo valor** no secret e na env da `aira-persona-generate-local` — se
divergirem, o callback bate 401 e as personas nunca chegam ao Postgres.

### ORQL-07 — Verificação executada, não presumida

WHEN o provisionamento é validado THEN SHALL haver evidência de execução real: uma mensagem
publicada na fila produz **N invocações** da `aira-persona-generate-local` para N personas pedidas,
e o estado final do job no Redis mostra as N personas em `concluido`.
"Os testes unitários passam" NÃO SHALL contar como evidência.

### ORQL-08 — Corrigir as afirmações erradas no repositório

WHEN a documentação é atualizada THEN a docstring de `test-persona-orchestration-e2e.py`, o
relatório T19 de `personas-orquestracao-assincrona/tasks.md` e `docs/local-dev.md` SHALL refletir o
que foi medido: a ministack **executa** Lambda, layers e event source mapping de SQS.

---

## Edge Cases

- WHEN o Docker não está rodando THEN o script SHALL falhar com mensagem acionável, no mesmo estilo
  de `provision-aws.mjs` ("execute: docker compose up -d").
- WHEN o provisionamento roda de novo com o código do handler alterado THEN o código da função
  SHALL ser atualizado (`UpdateFunctionCode`), não ignorado por já existir.
- WHEN a LLM não está configurada THEN a `aira-persona-orchestration-local` falha na geração dos
  perfis e marca o job como `erro` — comportamento correto e igual ao de produção; o provisionamento
  SHALL aceitar `LLM_*` vindo do ambiente e documentar que sem chave o fluxo para aí.

## Rastreabilidade

| ID | Task |
| --- | --- |
| ORQL-01 | T1, T2 |
| ORQL-02 | T2 |
| ORQL-03 | T1 |
| ORQL-04 | T2 |
| ORQL-05 | T2 |
| ORQL-06 | T3 |
| ORQL-07 | T4 |
| ORQL-08 | T5 |
