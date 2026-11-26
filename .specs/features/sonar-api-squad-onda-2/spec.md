# Onda 2 — os 13 HIGH do `api-ai-squad` no sonarlab — Especificação

**Feature:** `sonar-api-squad-onda-2`
**Projeto Sonar:** `Aira-Platform-Dev-API-Squad` (remoto, `sonarlab.mjv.com.br`) = `apps/api-ai-squad`
**Onda anterior:** [`sonar-api-squad-overall`](../sonar-api-squad-overall/spec.md) — fechou 3 das 5
condições e deixou `SQGATE-08` declarado como onda 2. **Esta spec é o `SQGATE-08`.**
**Retrato:** análise **2026-08-03T22:53:00 UTC** (`a1701bb7`), medida com User Token em 03/08
**Tamanho:** Large — 13 achados, 9 arquivos, refactor no caminho quente do motor
**Decisões:** D1–D4 fechadas em `context.md` **antes** desta spec ser escrita

---

## Problem Statement

O quality gate está em **ERROR** com **3 das 15 condições**. Duas delas são a mesma dívida contada
de dois jeitos:

- `software_quality_high_issues = 13` (limite 0)
- `new_software_quality_high_issues = 1` (limite 0) — **um subconjunto**: o `S2638` que a onda 1
  criou
- `security_hotspots_reviewed = 0,0%` (limite 100%) — **fora do escopo desta onda** (D1)

Os 13 são: **12 `python:S3776`** (complexidade cognitiva acima de 15) e **1 `python:S2638`**
(assinatura de override divergente da base). Todos de MAINTAINABILITY — zero impacto em
reliability ou security, que já estão em A.

**Isto não trava deploy.** O `sonar.qualitygate.wait` saiu do buildspec em 31/07 e o
`sonar-project.properties` traz um `⛔ NÃO ACRESCENTE` explícito. É dívida medida, não bloqueio —
o que significa margem para fazer certo, não pressa.

**O que mudou desde a onda 1** (comparando as análises de 16:32 e 22:53 UTC do mesmo dia):
`ncloc` 10.030 → **6.143** (o `catalog_seed.py` foi para junto das migrations), `medium_issues`
11 → **0**, `reliability_rating` B → **A**, `high_issues` 63 → **13**. Cobertura ficou em 86,2%,
como previsto.

---

## Retrato medido (não estimado)

```
alert_status                             ERROR        ncloc                     6.143
coverage / line_coverage                 86,2%        new_coverage              94,6%
cognitive_complexity                     1.090        duplicated_lines_density  0,0%
security_hotspots 1 · high 13 · medium 0 · bugs 0 · vulnerabilities 0
new_code_period                          PREVIOUS_VERSION (herdado da instância)
```

### As 3 condições em ERROR

| # | Condição | Limite | Atual | Sustentada por | Nesta onda |
| :-: | --- | :-: | ---: | --- | :-: |
| C5 | `software_quality_high_issues` | 0 | **13** | 12 `S3776` + 1 `S2638` | **→ 0** |
| C6 | `new_software_quality_high_issues` | 0 | **1** | o `S2638` — **⊂ C5** | **→ 0** |
| C4 | `security_hotspots_reviewed` | 100% | **0,0%** | 1 hotspot `S5247` | ❌ D1 |

⚠️ **C6 é regressão da onda 1, não dívida herdada.** A condição estava **verde** e passou a ERROR
quando a T1.3 removeu `retries` da assinatura da base. O `creationDate` do achado é `2026-08-03`,
contra `2026-07-29` dos outros doze — está no relatório, não é inferência.

As 12 condições verdes, que **não podem regredir**: `coverage` 86,2% · `new_coverage` 94,6% ·
duplicação 0,0% e `new_duplicated_lines_density` 0,0% · `new_software_quality_medium_issues` 0 ·
`software_quality_medium_issues` 0 · `software_quality_maintainability_rating` A ·
`software_quality_security_rating` A · `software_quality_reliability_rating` A ·
`new_reliability_rating` / `new_security_rating` / `new_maintainability_rating` A.

### Os 13 achados, com complexidade real e contexto de cobertura

`effort` é a estimativa do próprio Sonar. `cov%` e `cogn` são do arquivo inteiro, não da função.

| # | Regra | Arquivo:linha | Função | De → 15 | effort | cov% arq | cogn arq | Fase |
| :-: | --- | --- | --- | :-: | ---: | ---: | ---: | :-: |
| 1 | `S2638` | `llm/provider.py:398` | `OpenAICompatProvider.structured` | — | 15min | 81,8 | 172 | A |
| 2 | `S3776` | `llm/provider.py:398` | `OpenAICompatProvider.structured` | **30** | 20min | 81,8 | 172 | A |
| 3 | `S3776` | `routes/sessions.py:456` | `stream_session` (o `gen()` do SSE) | **44** | 34min | **58,9** ⚠ | 82 | B |
| 4 | `S3776` | `engine/runner.py:243` | `CrewRunner.run` | 27 | 17min | 90,0 | 119 | C |
| 5 | `S3776` | `engine/runner.py:473` | `CrewRunner._run_phase` | 19 | 9min | 90,0 | 119 | C |
| 6 | `S3776` | `engine/runner.py:605` | `CrewRunner._run_round_robin` | 16 | 6min | 90,0 | 119 | C |
| 7 | `S3776` | `engine/loader.py:100` | `load_run_bundle` | 27 | 17min | 96,7 | 33 | C |
| 8 | `S3776` | `corpus/graph.py:98` | `CorpusGraph.validate` | 27 | 17min | 99,0 | 37 | C |
| 9 | `S3776` | `engine/deliverable.py:165` | `_coerce` | 21 | 11min | 91,8 | 104 | C |
| 10 | `S3776` | `engine/deliverable.py:495` | `build_deliverable` | 16 | 6min | 91,8 | 104 | C |
| 11 | `S3776` | `config.py:402` | `_provider_requirements` | 19 | 9min | 86,2 | 67 | C |
| 12 | `S3776` | `corpus_files.py:417` | `run_bundle_from_files` | 16 | 6min | 94,5 | 72 | C |
| 13 | `S3776` | `store.py:292` | `fetch_session` | 16 | 6min | **39,2** ⚠ | 40 | C |

**Total do `effort` do Sonar: 173 min.** Não é a estimativa desta spec — a Fase B sozinha tem uma
tarefa de teste que o Sonar não conta.

⚠️ **As duas linhas com cobertura baixa não são equivalentes.** `routes/sessions.py` tem 115 linhas
descobertas e o caminho do stream é justamente o que falta — daí a Fase B começar por teste (D4).
`store.py` mostra 39,2% porque a maior parte do arquivo só é exercida com Postgres (`-m pg`, fora
do gate default e fora da cobertura), **mas `fetch_session` especificamente é coberto sem banco**
por `tests/test_store_fetchers.py`, que roda no gate default. Verificar isso na T0.1 antes de
tratar a T3.7 como arriscada.

---

## Goals

- [ ] `software_quality_high_issues` **13 → 0**
- [ ] `new_software_quality_high_issues` **1 → 0** (a regressão da onda 1 desfeita)
- [ ] Nenhuma das 12 condições verdes regride — **com atenção especial a `new_coverage`**
      (ver *Riscos*, abaixo: é a que o refactor pode derrubar sem ninguém notar)
- [ ] Suíte no gate default (`pnpm --filter api-ai-squad test`, sem `-m pg`) com **zero falhas**
      ao fim de cada tarefa
- [ ] O protocolo SSE **byte a byte igual** antes e depois da Fase B, provado por teste que passa
      contra o código atual **antes** de qualquer extração

---

## Out of Scope

| Item | Razão |
| --- | --- |
| **O hotspot `S5247`** (C4, `security_hotspots_reviewed` 0%) | D1. Ligar `autoescape` no `Environment` que renderiza **todo** entregável, sem `\|safe` nos pontos legítimos, quebra a renderização em silêncio. Misturado a um refactor de motor, a causa de um entregável quebrado fica ambígua. Spec própria. |
| Marcar o hotspot como revisado no painel | **Medido em 03/08:** `hotspots/show` responde `canChangeStatus: false` para o User Token do usuário, cujas permissões globais são `provisioning` e `scan`. Exige *Administer Security Hotspots* — pedido à infra, não commit. |
| Reduzir `cognitive_complexity` total (1.090) como métrica | Não há condição de gate sobre ela. O alvo é o achado `S3776`, não o agregado. `llm/provider.py` seguirá alto (172) mesmo com o achado fechado. |
| Os 16 achados LOW | Nenhuma condição incide sobre LOW. Mesma decisão da onda 1. |
| Subir cobertura como objetivo | `coverage` está verde a 86,2%. A Fase B sobe a cobertura do SSE, mas como **meio** (rede de segurança do refactor), não como meta. |
| Reintroduzir `sonar.qualitygate.wait` | O buildspec traz `⛔ NÃO ACRESCENTE`. Fechar o gate não é motivo para rearmar a mina. |
| `alembic/`, `scripts/`, `crew_data/` em `sonar.sources` | Diferido desde 30/07. Ampliar o escopo da análise no meio de uma onda de correção mistura duas medições. |

---

## User Stories

### P1-A: A regressão que a onda 1 criou ⭐ MVP

**User Story:** Como responsável pela qualidade do Crew Engine, quero que `structured` volte a ter
a mesma assinatura na base e no override, para que `new_software_quality_high_issues` volte a zero
e a API do provider pare de mentir sobre o que aceita.

**Why P1:** é **1 achado que sozinho sustenta uma condição inteira** (C6) — a melhor razão/esforço
da onda. E é dívida que esta casa criou há horas: consertar agora custa um commit; daqui a um mês
custa arqueologia.

**Acceptance Criteria:**

1. WHEN a análise seguinte rodar THEN `new_software_quality_high_issues` SHALL ser **0**
2. WHEN `LLMProvider.structured` receber `retries=N` THEN SHALL tentar até N vezes de verdade —
   não aceitar o parâmetro e ignorá-lo (era exatamente o no-op silencioso que a T1.3 recusou)
3. WHEN a base ganhar o laço THEN `AnthropicProvider` e `StubProvider` SHALL passar a se beneficiar
   dele sem alteração própria (herdam o default)
4. WHEN o laço existir THEN SHALL haver **teste novo** que prova o retry no caminho da base — com
   o sono neutralizado, para não somar segundos ao gate
5. WHEN `python:S3776` for reavaliado em `provider.py` THEN a complexidade de `structured` SHALL
   ficar **≤ 15**
6. WHEN a suíte default rodar THEN SHALL haver **zero falhas**

**⚠ A armadilha desta fase:** `provider.py:398` carrega **os dois achados** — `S2638` e `S3776`.
Tratá-los como tarefas independentes faz duas pessoas editarem a mesma função. A ordem é
obrigatória e está nas tarefas.

**Abordagem proposta (a validar na execução, não é decisão fechada):** subir o laço para a base
como *template method* — a base faz o laço e o fallback, e cada provider implementa uma tentativa
(`_structured_once`). Isso fecharia `S2638` e `S3776` no mesmo diff, porque a maior parte da
complexidade 30 do override é o próprio laço com o `try/except` aninhado. **Plano B**, se o
template method não couber: laço na base + extração local de helpers no override, dois commits.

---

### P1-B: O gerador do SSE — 44 de complexidade com 58,9% de cobertura

**User Story:** Como quem opera o Crew Engine, quero o gerador do stream decomposto **sem que o
protocolo mude**, para que o pior achado do serviço feche sem tocar num caminho que já tem
incidente aberto.

**Why P1:** é o maior número (44) e o maior risco. O `gen()` acumula catch-up de progresso,
catch-up de fases, encerramento por status, gate pendente, laço ao vivo, watchdog do `Empty` e
despacho por tipo de evento — sete responsabilidades num gerador só. E há um chamado aberto de
queda do SSE após ~2 min **sem diagnóstico** (a MR !244 foi endurecimento, não causa-raiz): mexer
aqui sem rede embaixo é refatorar no escuro.

**Acceptance Criteria:**

1. WHEN o teste de caracterização for escrito THEN SHALL passar **contra o código atual, sem
   nenhuma alteração de produção** — se precisar mudar produção para passar, não é caracterização,
   é mudança de comportamento disfarçada
2. WHEN o teste cobrir o stream THEN SHALL exercer, no mínimo: catch-up de `plan`/`progress`,
   catch-up de `phase`, `ended` por status terminal, `gate` pendente que **não** encerra o stream,
   watchdog do `Empty` que emite `ended` a partir do store, keepalive, e dedup de `phase` já enviada
3. WHEN o refactor terminar THEN o **texto SSE emitido** SHALL ser idêntico ao anterior — mesmos
   nomes de evento, mesma ordem, mesmo JSON
4. WHEN a análise seguinte rodar THEN o `S3776` de `routes/sessions.py` SHALL desaparecer
5. WHEN o refactor terminar THEN `broker.unsubscribe` SHALL continuar no `finally` — o `subscribe`
   antes da leitura do store e o `unsubscribe` garantido são o que evita perder evento e vazar
   assinatura; nenhuma extração pode mover essa borda
6. WHEN a análise seguinte rodar THEN `new_coverage` SHALL continuar **≥ 80%**

---

### P2-C: Os nove `S3776` restantes

**User Story:** Como mantenedor, quero as nove funções restantes abaixo de 15, cada uma no seu
commit, para que a condição feche por correção real e o diff continue auditável.

**Why P2:** são independentes entre si, cada uma cabe num commit e nenhuma toca no protocolo. É o
bloco que pode correr em paralelo.

**Acceptance Criteria:**

1. WHEN cada tarefa terminar THEN o `S3776` daquele arquivo SHALL sair do inventário
2. WHEN uma extração deixar o código **pior de ler** THEN a tarefa SHALL parar e virar decisão
   registrada — **não** vira `NOSONAR` por conveniência (D2)
3. WHEN a suíte default rodar ao fim de cada tarefa THEN SHALL haver **zero falhas**
4. WHEN `corpus/graph.py:98` for tocado THEN as mensagens de violação SHALL permanecer
   **idênticas** — `test_corpus_graph.py` casa texto de erro, e a mensagem é o contrato de
   diagnóstico de quem edita o corpus
5. WHEN `engine/loader.py:100` for tocado THEN SHALL continuar **uma única travessia de banco**
   (`db.read` com uma sessão) — `test_run_session_db_once.py` existe justamente para isso, e
   extrair helper que receba a sessão é seguro; extrair helper que **abra** sessão não é
6. WHEN `engine/deliverable.py:165` (`_coerce`) for tocado THEN o comportamento de eco do hint,
   de listas numéricas posicionais e de coerção de bool SHALL ficar preservado — é a função que
   decide o que vira `_MISSING`, ou seja, o que a UI mostra como degradado

---

## Riscos

| # | Risco | Por que é real | Mitigação |
| :-: | --- | --- | --- |
| R1 | **`new_coverage` cair abaixo de 80% e criar uma condição em ERROR nova** | O New Code period é `PREVIOUS_VERSION`: **todo código refatorado conta como novo**. Extrair helpers de um trecho descoberto (`sessions.py` tem 115 linhas sem cobertura) transforma linha velha descoberta em **linha nova descoberta**. Hoje há 14,6 pontos de folga (94,6%), mas ninguém mediu quanto o refactor consome. | A Fase B escreve teste **antes**. A T4.1 confere `new_coverage` explicitamente — não só `coverage`. |
| R2 | Refactor mudar o protocolo SSE em silêncio | O `gen()` é o único ponto onde o front e o motor se falam ao vivo. Um `yield` a menos no catch-up não quebra teste nenhum hoje. | Teste de caracterização como pré-requisito (D4), casando o **texto** dos eventos. |
| R3 | Um refactor criar achado HIGH novo, como a onda 1 fez | Já aconteceu neste mesmo serviço, nesta mesma semana, e passou despercebido até a Fase C. | A T4.1 compara o inventário **por regra**, não só o total. Um `S3776` que vira dois `S1142` não é vitória. |
| R4 | Suprimir em vez de corrigir | O repo acabou de corrigir uma supressão malformada (`S7632`, onda 1). Supressão que não suprime fica no código com cara de decisão tomada. | D2 fechou: refatorar os 12. Supressão só como decisão registrada, com o porquê no código. |
| R5 | Mudança de comportamento na Fase A atingir Anthropic/Stub | O laço na base muda o que esses dois fazem hoje (chamada única). | AC 3 e 4 de P1-A: o benefício é intencional e tem teste. |

---

## Critérios de sucesso da onda

1. `software_quality_high_issues = 0` e `new_software_quality_high_issues = 0` na análise seguinte
2. `security_hotspots_reviewed` **continua 0,0% e o gate continua em ERROR** — **isto é resultado
   esperado**, não falha da execução (D1). Quem executar não deve tratar o gate vermelho como
   regressão
3. As 12 condições verdes seguem verdes, com `new_coverage ≥ 80` conferido explicitamente
4. Um commit por tarefa, cada um com a suíte verde

---

## Rastreabilidade

| ID | Requisito | Condição do gate | Fase |
| --- | --- | --- | :-: |
| SQ2-01 | `S2638` de `provider.py` fechado | C6 (e −1 de C5) | A |
| SQ2-02 | `S3776` de `provider.py` (30) fechado | C5 | A |
| SQ2-03 | Teste de caracterização do SSE passa contra o código atual | pré-requisito de SQ2-04 | B |
| SQ2-04 | `S3776` de `routes/sessions.py` (44) fechado | C5 | B |
| SQ2-05 | 3 `S3776` de `engine/runner.py` fechados | C5 | C |
| SQ2-06 | 2 `S3776` de `engine/deliverable.py` fechados | C5 | C |
| SQ2-07 | `S3776` de `engine/loader.py` fechado | C5 | C |
| SQ2-08 | `S3776` de `corpus/graph.py` fechado | C5 | C |
| SQ2-09 | `S3776` de `config.py` fechado | C5 | C |
| SQ2-10 | `S3776` de `corpus_files.py` fechado | C5 | C |
| SQ2-11 | `S3776` de `store.py` fechado | C5 | C |
| SQ2-12 | As 12 verdes não regridem (`new_coverage` incluída) | todas | D |
| SQ2-13 | Hotspot `S5247` / C4 | C4 | **fora — D1** |

---

## Como medir (o comando, sem o segredo)

O token é **User Token** (`squ_`) e **não** entra em arquivo nenhum desta spec. Token de análise
(`sqa_`/`sqp_`) dá 403 nas rotas de hotspot.

```bash
T=<User Token squ_…>; B=https://sonarlab.mjv.com.br; P=Aira-Platform-Dev-API-Squad
curl -s -u "$T:" "$B/api/qualitygates/project_status?projectKey=$P"
curl -s -u "$T:" "$B/api/issues/search?componentKeys=$P&impactSeverities=HIGH&resolved=false&ps=100"
curl -s -u "$T:" "$B/api/measures/component?component=$P&metricKeys=coverage,new_coverage,ncloc"
```

⚠️ **`resolved=false` é obrigatório** em `issues/search` — sem ele a contagem inclui resolvidos e
devolve um retrato antigo com cara de atual.
⚠️ **Confirmar qual branch git alimenta o CodeBuild `API-SQUAD`** antes de esperar número novo. A
análise remota chega na branch que o Sonar chama `main`; no front, quem a alimenta é `homolog`, não
`develop`. Merge em `develop` pode não produzir análise nenhuma.
⚠️ **Conferir `coverage` mesmo não sendo alvo.** O passo de cobertura do buildspec é não
bloqueante: se a suíte falhar no CI, o `coverage.xml` não é gerado, a cobertura publicada cai para
0,0% e duas condições verdes viram ERROR em silêncio.
