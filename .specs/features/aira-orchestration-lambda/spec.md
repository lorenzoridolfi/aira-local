# aira-orchestration Lambda (Python 3.13, SQS-triggered) — Specification

## Problem Statement

Precisamos de um novo microsserviço serverless, `aira-orchestration`, isolado da estrutura
de lambdas já existente no projeto. Ele será uma função AWS Lambda em **Python 3.13**,
disparada por mensagens de uma fila **SQS**, servindo como ponto de entrada para orquestração
assíncrona. O scaffold deve ser autocontido e moderno, **sem herdar nenhuma convenção** das
lambdas atuais (`apps/rag-pipeline-aws`, `infra/lambdas/`).

## Goals

- [ ] Criar `apps/microservices/aira-orchestration/` como projeto Lambda independente e autocontido.
- [ ] Handler Python 3.13 que processa eventos de SQS em lote, com tratamento de falha parcial.
- [ ] Infra como código (SAM) declarando a Lambda (runtime `python3.13`), a fila SQS de origem,
      a DLQ e o event source mapping.
- [ ] Suite de testes mínima rodando localmente (pytest).

## Out of Scope

| Item                                          | Motivo                                                            |
| --------------------------------------------- | ---------------------------------------------------------------- |
| Reuso de qualquer código/estrutura de lambda existente | Requisito explícito do usuário: projeto greenfield isolado |
| Lógica de negócio real de orquestração        | Scaffold entrega o esqueleto + processamento de mensagem genérico |
| Deploy real na AWS / pipeline CI/CD           | Foco é o projeto local; deploy é etapa posterior                 |
| Wiring com produtores reais da fila SQS       | A fila é criada; quem publica nela fica fora deste escopo         |

---

## User Stories

### P1: Scaffold do projeto Lambda isolado ⭐ MVP

**User Story**: Como desenvolvedor da plataforma Aira, quero um projeto Lambda novo e isolado
em `apps/microservices/aira-orchestration` para começar a orquestração assíncrona sem tocar
nas lambdas existentes.

**Why P1**: É a fundação; sem a estrutura nada mais existe.

**Acceptance Criteria**:

1. WHEN o projeto é criado THEN a estrutura SHALL residir exatamente em
   `apps/microservices/aira-orchestration/` (pasta `microservices` criada dentro de `apps/`).
2. WHEN o projeto é inspecionado THEN ele SHALL ser autocontido (handler, dependências, IaC,
   testes, README) e NÃO SHALL importar nem referenciar código das lambdas existentes.
3. WHEN o runtime é declarado THEN ele SHALL ser `python3.13`.

**Independent Test**: Listar a árvore de `apps/microservices/aira-orchestration` e confirmar
os arquivos do scaffold e o runtime `python3.13` no IaC.

---

### P1: Handler disparado por SQS ⭐ MVP

**User Story**: Como consumidor da fila, quero que a Lambda receba e processe cada mensagem
SQS do lote, reportando quais falharam, para que mensagens com erro sejam reprocessadas/
enviadas à DLQ sem perder o lote inteiro.

**Why P1**: É o comportamento central pedido ("trigada por um SQS").

**Acceptance Criteria**:

1. WHEN a Lambda recebe um evento SQS THEN ela SHALL iterar sobre `event["Records"]` e
   processar cada mensagem individualmente.
2. WHEN uma mensagem é processada com sucesso THEN o sistema SHALL não incluí-la na resposta de falha.
3. WHEN o processamento de uma mensagem lança erro THEN o sistema SHALL incluir o `messageId`
   em `batchItemFailures` (resposta `ReportBatchItemFailures`), sem abortar as demais.
4. WHEN o corpo da mensagem não é JSON válido THEN o sistema SHALL tratar como falha daquela
   mensagem (logada), sem derrubar o lote.

**Independent Test**: `pytest` com um evento SQS sintético (mistura de mensagens válidas e
inválidas) e assert no `{"batchItemFailures": [...]}` retornado.

---

### P2: Infra SQS + DLQ + event source mapping

**User Story**: Como responsável pela infra, quero a fila SQS, sua DLQ e o vínculo com a Lambda
declarados em IaC para provisionar o microsserviço de forma reproduzível.

**Why P2**: Necessário para funcionar na nuvem, mas o handler/teste já demonstram o MVP localmente.

**Acceptance Criteria**:

1. WHEN o template é sintetizado THEN ele SHALL declarar uma fila SQS de origem e uma DLQ
   (com `RedrivePolicy` apontando para a DLQ).
2. WHEN a Lambda é declarada THEN ela SHALL ter um event source mapping da fila SQS com
   `FunctionResponseTypes: [ReportBatchItemFailures]`.
3. WHEN o template é validado THEN `sam validate` (ou equivalente) SHALL passar.

**Independent Test**: Rodar a validação do template e inspecionar fila + DLQ + event mapping.

---

## Edge Cases

- WHEN o lote SQS chega vazio (`Records: []`) THEN o handler SHALL retornar
  `{"batchItemFailures": []}` sem erro.
- WHEN uma mensagem falha repetidamente THEN o `RedrivePolicy` (maxReceiveCount) SHALL encaminhá-la
  à DLQ — comportamento garantido pela infra, não pelo código.

---

## Requirement Traceability

| Requirement ID | Story                          | Phase   | Status  |
| -------------- | ------------------------------ | ------- | ------- |
| ORCH-01        | P1: Scaffold isolado           | Execute | Verified |
| ORCH-02        | P1: Runtime python3.13         | Execute | Verified (declarado no template.yaml) |
| ORCH-03        | P1: Handler itera Records SQS  | Execute | Verified (pytest) |
| ORCH-04        | P1: Falha parcial (batchItemFailures) | Execute | Verified (pytest) |
| ORCH-05        | P2: SQS + DLQ + RedrivePolicy  | Execute | Implementado (revisão manual; `sam validate` não rodado — CLI ausente) |
| ORCH-06        | P2: Event source mapping + ReportBatchItemFailures | Execute | Implementado (revisão manual; `sam validate` não rodado — CLI ausente) |

**Coverage:** 6 total, 6 mapeados para execução, 0 não mapeados.

**Gate check:** `pytest` → 5 passed (lote vazio, sem Records, sucesso, JSON inválido, falha parcial).
`sam validate` não executado: SAM CLI não instalada nesta máquina. Validação completa do
template fica pendente de um ambiente com `sam` (ou pyyaml) disponível.

---

## Success Criteria

- [ ] `apps/microservices/aira-orchestration/` existe, autocontido, sem dependências das lambdas atuais.
- [ ] `pytest` passa localmente cobrindo sucesso, falha parcial e JSON inválido.
- [ ] Template IaC declara runtime `python3.13`, fila SQS, DLQ e event source mapping; validação passa.
</content>
</invoke>
