# Deploy destravado + suíte do squad — Specification

**Escopo:** Large
**Apps:** `apps/api-ai-squad` (código) + os 6 pipelines CodePipeline (infra)
**Branch:** `fix/deploy-destravado-e-suite-squad` (worktree `Plataform-squad-corpus-financeiro`, base `origin/develop` @ `7b1e2e0b`)
**Decisões:** `context.md` (D-1, D-2) · **Evidência de campo:** `evidencia.txt`
**Origem:** investigação pedida sobre "erro no CodeBuild API-SQUAD" (2026-08-04)

**Design:** dispensado. Nenhum componente ou padrão novo — a entrega reabre um portão de
pipeline e realinha asserções de teste à forma nova do corpus.

---

## Problem Statement

**O CodeBuild do API-SQUAD não está com erro.** Os builds terminam `SUCCEEDED`, publicam
imagem no ECR, rodam o Sonar com `ANALYSIS SUCCESSFUL` e reportam 87% de cobertura. As
duas únicas falhas recentes são de 31/07 e já foram resolvidas.

O que existe são dois problemas diferentes, que juntos produzem o sintoma:

**O deploy nunca acontece.** A transição de entrada do stage `deploy` está desabilitada
manualmente nos **6** pipelines desde 03/08, com o motivo "resolvação sonar". Cada
execução faz Source ✅ → Build ✅ → para no portão → fica `InProgress` indefinidamente.
Nenhum serviço trocou de container desde 03/08 14:55; três estão parados desde 27/07.

O efeito é visível no ar: `GET /squad/catalog/library-squads` ainda devolve
`comite-de-crise-comportamento-do-consumidor`, um dos 4 squads **deletados** do corpus na
MR !297. A imagem nova está no ECR desde 04/08 16:09 — o container em execução é de 03/08.

**A suíte do serviço está vermelha e ninguém é avisado.** A MR !297 entregou só dados, por
decisão de escopo, e deixou 65 falhas. O passo de teste do buildspec é não-bloqueante por
design, então o build fica verde. Enquanto isso durar, **uma regressão real é
indistinguível do estado atual** — 65 falhas ou 66, o pipeline não muda de cor.

Esta spec destrava o deploy e devolve a suíte a zero.

---

## Mapa da situação atual

### O portão fechado

```
get-pipeline-state API-SQUAD → stage "deploy"

  inboundExecution        83883485-…  InProgress   ← execução de HOJE, parada aqui
  latestExecution         5e0ee626-…  Succeeded    ← execução ANTERIOR, de 03/08
  inboundTransitionState
      enabled             false
      lastChangedBy       …/diogo.miranda@mjv.com.br
      lastChangedAt       2026-08-03T15:51:41-03:00
      disabledReason      "resolvação sonar"
```

Nos 6 pipelines, todos entre 03/08 14:46 e 15:52:

| Pipeline | Desabilitado em | Motivo | Presas |
|---|---|---|---|
| API-SQUAD | 15:51:41 | resolvação sonar | 1 |
| API-PERSONAS | 15:51:49 | resolvação sonar | 2 |
| API-APP | 15:51:59 | resolvação sonar | 0 |
| API-AUTH | 15:52:07 | resolvação sonar | 0 |
| API-GATEWAY | 15:52:14 | resolvação sonar | 0 |
| FRONTEND | 14:46:30 | execucao do sonar | 3 |

### A defasagem que isso produziu

| Serviço | Container de |
|---|---|
| `AIRA-APP-SERVICE` | 27/07 18:24 |
| `AIRA-AUTH-SERVICE` | 27/07 18:28 |
| `AIRA-GATEWAY-SERVICE` | 28/07 17:15 |
| `AIRA-SQUAD-SERVICE` | 03/08 14:18 |
| `AIRA-FRONT-SERVICE` | 03/08 14:18 |
| `AIRA-PERSONAS-SERVICE` | 03/08 14:55 |

No api-squad a prova é direta: a task roda o digest `8b7c2893…` de 03/08, enquanto o ECR
tem `49e6fe3d…` publicado em 04/08 16:09. A taskdef parou na `:14`, que é também a revisão
mais alta da família — nenhuma nova foi registrada.

### A suíte

| | passed | falhas |
|---|---|---|
| develop antes da MR !297 | 776 | **0** |
| develop hoje (`7b1e2e0b`) | 711 | **65** |
| mesmo número no CI | 711 | **65** |

O CI reproduz o local exatamente — o ambiente não introduz diferença. 17 arquivos, com a
distribuição em `evidencia.txt`. São contadores e fixtures presos à forma antiga do corpus
(`assert 2 == 6` para squads, `assert 7 == 9` para receitas, `isfile()` de artefato
deletado).

---

## Goals

- [ ] Os 6 pipelines voltam a deployar; as execuções represadas drenam
- [ ] A vitrine no ar reflete o corpus atual (2 squads, não 6)
- [ ] Gate default do `api-ai-squad` volta a **zero falhas**
- [ ] Uma suíte quebrada deixa de ser silenciosa — quem lê o build percebe

## Out of Scope

| Item | Razão |
|---|---|
| Re-ingestão do corpus no RDS dev | `CREW_CORPUS_SOURCE = files` no ambiente: o motor lê o corpus do disco da imagem. A vitrine fica correta com o deploy, sem ingestão. O banco segue defasado para quem rodar em modo `db` — outra entrega. |
| Tornar o passo de teste **bloqueante** | Reverteria a decisão D4 do design, que foi o que destravou este pipeline em 31/07. A spec ataca a *visibilidade*, não a política. |
| Corrigir o gate remoto do Sonar (condições em ERROR) | Frente própria, já rastreada. Esta spec não mexe em `sonar-project.properties` nem em condições de gate. |
| `alembic/catalog_seed.py` e o catálogo legado | Superfície separada; medido como não afetado pelo corpus novo. |
| Restaurar os 4 squads removidos | O corte é intencional (MR !297). |
| UAT completo da vitrine | O critério aqui é o endpoint devolver 2 squads. UAT de fluxo é outra entrega. |

---

## User Stories

### P1: O deploy volta a acontecer ⭐ MVP

**User Story:** Como responsável pela plataforma, quero que o código aprovado chegue ao
ambiente, para que o que está em `homolog` seja o que está no ar.

**Why P1:** é o problema de verdade. Sem isso, tudo o mais é teatro — inclusive a MR !297,
que está mergeada e não chegou a lugar nenhum.

**Acceptance Criteria:**

1. WHEN a transição de entrada do stage `deploy` é consultada THEN ela SHALL estar
   `enabled: true` nos 6 pipelines
2. WHEN uma execução represada é liberada THEN ela SHALL sair de `InProgress` e concluir
3. WHEN o deploy do API-SQUAD conclui THEN o serviço `AIRA-SQUAD-SERVICE` SHALL rodar uma
   task cujo `imageDigest` seja o da última imagem no ECR
4. WHEN `GET /squad/catalog/library-squads` é chamado THEN SHALL devolver **2** squads
   (`opportunity-committee`, `simulacao-de-impactos`) e **nenhum** `comite-de-crise-*`
5. WHEN os outros 5 serviços deployam THEN cada um SHALL manter `runningCount` igual ao
   `desiredCount` e `rolloutState: COMPLETED`

**Independent Test:** `describe-services` mostra deployment novo em cada serviço, e o
endpoint do catálogo devolve os 2 squads do corpus atual.

⚠️ **Risco a vigiar:** três serviços estão parados desde 27/07. Reabrir os 6 de uma vez
faz **seis** deploys simultâneos, com salto de mais de uma semana em `api-app`,
`api-auth` e `api-gateway`. Um deles falhar não é hipótese remota.

---

### P1: A suíte volta a zero ⭐ MVP

**User Story:** Como responsável pelo serviço, quero o gate default verde, para que uma
falha nova signifique alguma coisa.

**Why P1:** com 65 falhas de base, o build não distingue "o de sempre" de "quebrou agora".
Destravar o deploy sem isso é implantar sem rede.

**Acceptance Criteria:**

1. WHEN o gate default roda THEN SHALL reportar **0 failed e 0 errors**
2. WHEN um teste afirma uma contagem do corpus THEN ele SHALL afirmar a contagem nova
   (2 squads, 7 receitas, 22 agentes, 39 artefatos), derivada do corpus onde houver helper
3. WHEN um teste existe **só** para uma entidade removida THEN ele SHALL ser removido junto
   com ela, com a razão no commit — nunca marcado `skip` para maquiar o gate
4. WHEN o total de `passed` cair contra os 776 de referência THEN a queda SHALL ser
   explicada por teste removido, item a item

**Independent Test:** `AWS_SECRET_ARN= pytest -q` → `0 failed, 0 errors`, com o delta de
`passed` contra 776 justificado.

---

### P2: Suíte quebrada deixa de ser silenciosa

**User Story:** Como quem abre o log de um build, quero perceber que a suíte falhou sem
ler 3 mil linhas.

**Why P2:** o passo é não-bloqueante por decisão, e continua sendo. O problema não é a
política — é que a falha some no meio do log. O próprio buildspec já registra isso:
*"O CUSTO: a falha fica visível só no log, sem alarme."*

**Acceptance Criteria:**

1. WHEN a suíte falha THEN o script SHALL emitir um bloco final destacado com a contagem
   de falhas, no fim da saída, depois do resumo do pytest
2. WHEN a mensagem cita uma baseline THEN ela SHALL citar o número **corrente**, não um
   número histórico
3. WHEN a suíte passa THEN a saída SHALL seguir enxuta, sem alarme falso

**Estado atual, que é pior que ausência de mensagem:** `scripts/test-coverage.mjs:42` e
`:49` mandam "conferir as falhas acima contra a baseline conhecida (22)". Essa baseline de
22 falhas ambientais foi **removida em 31/07**. Hoje o script imprime "(22)" ao lado de 65
falhas — quem lê rápido conclui que está tudo normal.

---

## Edge Cases

- WHEN a role SSO não puder reabrir a transição THEN a T1 SHALL parar e virar pedido à
  infra, sem tentativa de contorno por outro caminho
- WHEN um dos 6 deploys falhar THEN os demais SHALL seguir, e a falha SHALL ser reportada
  com o serviço nomeado — não se reabre e se abandona
- WHEN o deploy do API-SQUAD concluir mas o endpoint ainda devolver 6 squads THEN a
  hipótese `files` está errada e a ingestão volta ao escopo
- WHEN um teste for consertado de um jeito que o faz passar sem provar nada (fixture
  trocada por uma que não passa pelo mesmo código) THEN isso SHALL contar como falha da
  task, não como sucesso — vale sobretudo para `test_nao_vaza_llm` e `test_trace_no_leak`

---

## Requirement Traceability

| ID | História | Task | Status |
|---|---|---|---|
| DEPLOY-01 | P1: reabrir as 6 transições | T1 | ✅ 6/6 |
| DEPLOY-02 | P1: drenar as execuções represadas | T2 | ✅ 0 presas |
| DEPLOY-03 | P1: api-squad rodando a imagem nova | T3 | ✅ digest bate |
| DEPLOY-04 | P1: vitrine devolve 2 squads | T3 | ✅ 2 squads, 22 perfis |
| DEPLOY-05 | P1: os outros 5 serviços saudáveis | T4 | ⚠️ 3 travados no Build |
| SUITE-01 | P1: contadores do corpus | T5 + T5a | ✅ `6d419425`, `0946f0aa` |
| SUITE-02 | P1: fixtures de entidade removida | T6 | ✅ `c87d5c99` |
| SUITE-03 | P1: testes de receita removida | T7 | ✅ `d8b3085a` |
| SUITE-04 | P1: trace / não-vazamento | T8 | ✅ `d8b3085a` |
| SUITE-05 | P2: falha de suíte visível + baseline corrente | T9 | ✅ `479b32cb` |

**Cobertura:** 10 requisitos, 10 mapeados, 0 sem mapeamento.

---

## Success Criteria

- [ ] `enabled: true` na transição de `deploy` dos 6 pipelines
- [ ] 0 execuções em `InProgress` nos 6 pipelines
- [ ] `AIRA-SQUAD-SERVICE` rodando o digest da última imagem do ECR
- [ ] `GET /squad/catalog/library-squads` → 2 squads, nenhum `comite-de-crise-*`
- [ ] 6 serviços com `runningCount == desiredCount` e `rolloutState: COMPLETED`
- [ ] `AWS_SECRET_ARN= pytest -q` → **0 failed, 0 errors** (hoje: 65)
- [ ] Delta de `passed` contra 776 justificado teste a teste
- [ ] Log de um build com suíte quebrada mostra a falha em bloco destacado, com o número
      corrente
