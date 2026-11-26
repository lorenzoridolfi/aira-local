# Auditoria de sessão — seleção do dossiê, `logs.md` e régua de fonte

> **Documento histórico, trazido do repositório `aira-demo-febraban-squad`.**
>
> Os caminhos de arquivo citados abaixo são os **daquele** repositório e não existem aqui. A
> correspondência com este monorepo é:
>
> | No relatório | Aqui |
> | --- | --- |
> | `backend/engine/*.py` | `apps/api-ai-squad/src/v2/engine/*.py` |
> | `backend/crew_data/` | `apps/api-ai-squad/crew_data/` |
> | `backend/crew.db` | não existe — a persistência é Postgres/RDS, schema `ai_squad` |
> | `backend/sync_crew_data.py` | não existe — a ingestão é `scripts/ingest_crew_data.py` |
>
> A seção "Como reproduzir" no fim **não roda como está**: pressupõe o layout e o banco SQLite do
> repositório de origem. As medições seguem válidas como evidência do que motivou as correções; os
> comandos, não.

2026-08-04 · branch `logs-crew-data` · motor local Ollama `qwen3.5:9b` · gate `full` · `CREW_SPAWN_WORD_CAP=250`
Medições A/B: sessões `ab-legacy` e `ab-declared`, mesma pergunta, executadas em série (GPU sem disputa)
Nota de contaminação: a régua de fonte (item 3) foi implementada por uma sessão paralela e estava **não commitada** na working tree durante as duas rodadas do A/B; os números dela vêm dessa versão, hoje commitada em `7b88203`

---

## 1. Resumo executivo

O designer que autora as skills não conseguia auditar uma sessão: a UI mostra só o texto
consolidado de cada fase, e o dado que explicaria o comportamento não era exposto em lugar
nenhum. Três entregas fecham isso — corrigir a seleção do dossiê, capturar e exportar um
`logs.md` por sessão, e endurecer a régua contra fonte fabricada.

O achado que motivou tudo foi confirmado e é **pior do que o briefing dizia**. O corte de
6.000 chars era a segunda trava; a primeira era o filtro `if m.dossier` em
`backend/engine/runner.py`, e só **2 manifestos no repo inteiro** têm essa chave, cada um
bindando **1 único membro**. No Comitê de Oportunidades, 4 dos 6 membros não recebiam dossiê
nenhum, apesar de declararem 6, 7 e 8 slices nos próprios cards.

A correção saiu **de graça em tempo — e mais rápida**. Contra a expectativa de que um prompt
maior custaria wall-time, `declared` rodou em 464,3s contra 501,1s do `legacy`, com a
**mediana de spawn caindo pela metade** (9,6s → 4,9s). A causa está medida: com dossiê real
para ancorar, o modelo gera **36% menos texto** (35.747 → 22.715 chars somados). O volume
gerado domina o wall-time deste pipeline, e ancoragem melhor produz resposta mais curta.

Em grounding, contando **arquivos distintos** citados no entregável: `legacy` citou 8 slices,
das quais **1 tinha sido injetada e 7 eram fabricadas**; `declared` citou 5, das quais **3
injetadas, 1 fabricada e 1 inventada**. A régua nova reprovou as duas sessões nominalmente,
e o que ela apontou bate exatamente com a análise independente feita aqui.

---

## 2. Diagnóstico (verificado, não suposto)

### 2.1 A seleção descartava 97% do dossiê

`backend/engine/loader.py:149-169` (`load_dossier`) concatenava **todas** as slices da pasta
em ordem alfabética com `INDEX.md` primeiro, capava cada arquivo em
`config.DOSSIER_FILE_MAX_CHARS = 2500` e cortava o total em `config.DOSSIER_MAX_CHARS = 6000`.

Rodando o loader real contra o `CREW_SKILL_DIR` de produção
(`frontend/docs/_Testes_V1.8_Times_Agentes_Claude_Code`):

```
dossiê setor-financeiro no disco: 226.218 chars em 25 slices
dossiê efetivamente injetado:       6.050 chars
slices que entram:                  3 — INDEX.md, baas-embedded-finance-provedores.md,
                                        bnpl-pix-parcelado.md
slices que NUNCA chegam a agente:  22
```

Ordenação alfabética e determinística: eram **sempre as mesmas 3**.

### 2.2 O filtro do manifesto era a trava anterior, e mais severa

As duas únicas chaves `dossier:` do repo:

| Manifesto | Linha | Papel → agente |
|---|---|---|
| `backend/crew_data/squads/opportunity-committee.yaml` | `:38` | `sector-specialist` → `especialista-de-setor-financeiro` |
| `backend/crew_data/squads/simulacao-de-impactos.yaml` | `:40` | `panelist` → `especialista-de-setor-financeiro` |

Os outros quatro membros do Comitê (`opportunity-committee.yaml:39-48`) recebiam bloco vazio.

### 2.3 O grounding fabricado, medido no histórico

Varredura dos 92 `deliverable_data` de `backend/crew.db`, extraindo `\[fonte:\s*([^\]]*)\]`:

| Medida | Valor |
|---|---:|
| tags `[fonte: X]` totais (25 sessões) | 347 |
| com forma de dossiê (`arquivo.md` ou `slug/arquivo.md`) | 205 |
| prosa livre (`texto da norma`, `projeção de estresse interna`…) | 142 |
| dossiê-shaped que existem no disco | 189 |
| **destas, de fato injetadas em `legacy`** | **11** |
| **fabricadas — existem, nunca chegaram ao agente** | **178 (94%)** |
| apontam para arquivo inexistente | 16 |

**Mecanismo.** O `INDEX.md` (7.079 chars) entrava inteiro e primeiro, listando o nome das 25
slices. O modelo lia os nomes, entendia que eram as fontes disponíveis, e citava como se
tivesse lido o conteúdo. O próprio `INDEX.md` traz um comentário dizendo que *não é lido por
agentes em runtime — leia diretamente os arquivos declarados*, mas o agente **não tem
ferramenta de leitura**: recebe um bloco de texto pronto montado no spawn. A instrução era
impossível de cumprir.

### 2.4 O que o card declara, medido contra o disco

Parser da tabela `## Seus dossiês` (`backend/engine/dossier.py`), 11 dos 24 cards têm a seção:

| Agente | Slices declaradas |
|---|---:|
| `especialista-de-setor-financeiro` | 11 |
| `analista-de-mercado` | 8 |
| `especialista-em-parcerias-e-ecossistema` | 7 |
| `pesquisador-de-design` | 6 |
| `gestora-de-risco-e-compliance` · `expert-em-tecnologia` · `estrategista-de-negocio` | 5 cada |
| `arquiteto-de-dados-ia` | 2 |
| `especialista-de-viabilidade` | 1 |
| `design-thinker` · `especialista-de-setor-telecom` | 0 (seção só com prosa) |

Total: **50 slices declaradas em 9 agentes**. Os números batem com a tabela do briefing,
incluindo `especialista-em-parcerias-e-ecossistema` em 7 — o card tem duas rows coladas por
`||` na mesma linha (`especialista-em-parcerias-e-ecossistema.md:62`), e o parser as recupera.

As duas divergências são deliberadas: `especialista-de-setor-telecom` e `design-thinker` têm
a seção **só com prosa** ("Nenhum dossiê ingerido ainda. Pendente: `setor-telecom`…"), e
`setor-telecom` não existe no disco. Parsear essa prosa injetaria referência a dossiê
inexistente — exatamente a alucinação que este trabalho existe para matar.

---

## 3. A correção: `CREW_DOSSIER_MODE`

Dois flags independentes, para que as quatro combinações sejam mensuráveis:

| Var | Default | Governa |
|---|---|---|
| `CREW_DOSSIER_MODE` | `legacy` | comportamento da sessão |
| `CREW_DOSSIER_AGENT_MAX_CHARS` | `12000` | cap por agente em `declared` |
| `CREW_DOSSIER_FILE_MAX_CHARS` | `2500` | cap por slice, nos dois modos |
| `CREW_AUDIT_LOG` | `0` | captura + endpoint de export |
| `VITE_AUDIT_EXPORT` | `0` | item de menu no front |

**O card manda; o manifesto restringe.** Todo membro cujo card declara slices recebe; com
`dossier: X` no manifesto, só entram slices do dossiê X — preserva o grounding-protocol sem
ser o portão de entrada.

**O `INDEX.md` não entra em `declared`.** No lugar vai um cabeçalho gerado que enumera só as
slices injetadas e declara que são as únicas citáveis em `[fonte:]`. É o que torna a régua
justa: o agente é informado do conjunto exato contra o qual será medido.

Efeito medido no manifesto real do Comitê (`backend/engine/dossier.py` + `runner._build_dossiers`):

| | `legacy` | `declared` |
|---|---:|---:|
| membros com dossiê | **1 de 6** | **4 de 6** |
| slices injetadas (soma) | 3 | **16** |
| slices distintas na sessão | 3 | **9** |

Os dois membros que seguem sem dossiê (`avaliador-critico`, `analisador-de-padroes`) não têm
seção `## Seus dossiês` — são papéis meta, e é o comportamento correto.

### Origem do cap de 12.000

Orçamento da janela de 8.192 tokens com que o Ollama compat carrega o `qwen3.5:9b`: ~600 tok
de saída (`CREW_SPAWN_WORD_CAP=250`) + ~800 de persona + `ORCH_CONTEXT_MAX_CHARS` de prior
(~3,4k) deixam ~3,4k tokens ≈ 12.000 chars. Com esse valor, cada agente recebe 4 slices e
nenhum estoura o cap. **O `especialista-de-setor-financeiro` perde 7 das 11 declaradas** — é
o preço atual, e o cap é variável de ambiente justamente para ser retunado.

---

## 4. Medição A/B

Sessões `ab-legacy` e `ab-declared`, mesma pergunta ("Que oportunidades de receita o Open
Finance abre para PMEs brasileiras nos próximos 18 meses?"), squad `opportunity-committee`,
executadas **em série** pelo harness `.tasks/qualidade-v18/run_session.py`. Artefatos em
`.tasks/qualidade-v18/ab-*.{summary.json,data.json,artifacts.md,html}`.

### 4.1 Tempo

| | `legacy` | `declared` | Δ |
|---|---:|---:|---:|
| wall-time | 501,1s | **464,3s** | **−7,3%** |
| spawns | 16 | 16 | — |
| **mediana de spawn** | 9,6s | **4,9s** | **−49%** |
| média de spawn | 11,3s | 4,8s | −58% |
| máximo de spawn | 25,4s | 9,3s | −63% |
| mediana de `chars_in` (prompt) | 12.498 | 19.788 | +58% |

A correção **não custou tempo — devolveu**. Medir só o wall-time teria escondido o tamanho do
efeito: a mediana de spawn caiu pela metade.

### 4.2 Por que ficou mais rápido com prompt 58% maior

| | `legacy` | `declared` | Δ |
|---|---:|---:|---:|
| mediana de `chars_out` por spawn | 2.134 | 1.600 | −25% |
| soma de `chars_out` | 35.747 | **22.715** | **−36%** |

O wall-time deste pipeline é dominado pelo volume gerado, não pelo prompt. Com dossiê real
para ancorar, o modelo escreve mais curto e mais específico em vez de encher linguiça sobre
o que não sabe. Isso é consistente com a medição-8 anterior, que já apontava o volume como o
gargalo real.

### 4.3 Grounding do entregável

Contando **arquivos distintos** citados em `[fonte:]` na análise estruturada (`ab-*.data.json`),
cruzados com o inventário do que foi realmente injetado (`crew_data/logs/ab-*.jsonl`):

| | `legacy` | `declared` |
|---|---:|---:|
| ocorrências de tag dossiê-shaped | 77 | 10 |
| arquivos distintos **com lastro** | **1** | **3** |
| arquivos distintos **fabricados** (existem, não injetados) | **7** | **1** |
| arquivos distintos **inexistentes** | 0 | 1 |
| razão de citação legítima | **1/8 = 12%** | **3/5 = 60%** |

Os 7 fabricados do `legacy` são exatamente as slices que o `INDEX.md` anunciava e o motor
nunca entregava: `white-spaces-e-tensoes.md`, `estrutura-e-regulacao.md`,
`comportamento-pme.md`, `comportamento-consumidor-open-finance.md`, `pme-mercado-2026.md`,
`cx-benchmarking-nps-prism.md`, `sociologia-do-consumo-financeiro.md`. Três delas são
literalmente as citadas no briefing como evidência do problema.

O único "inexistente" do `declared` é `estrategia-de-investimento.md`, citado 6 vezes — nome
inventado, que não existe em dossiê nenhum. A régua o pega.

---

## 5. O `logs.md`

Captura em `backend/engine/audit.py` (JSONL append-only por sessão, em `crew_data/logs/`),
renderização em `backend/engine/audit_render.py`, entrega por
`GET /api/sessions/{sid}/logs.md`.

Sete tipos de evento, pendurados ao lado de cada `timing.record` que já existia:
`session_start`, `dossier`, `spawn`, `round_robin`, `orch`, `quality_gate`, `session_end`.
O `orch` é funil único de cinco caminhos (frame, síntese, consolidação sem agentes,
consolidação de debate e `_consolidate`).

O `logs.md` da sessão real `ab-declared` tem **4.020 linhas**. Cabeçalho:

```
# Log de auditoria — sessão `ab-declared`

**Data:** 2026-08-04 · **Hora:** 14:27:51 · **Modelo(s) do disparo:** qwen3.5:9b

- **Squad:** Comitê de Oportunidades (`opportunity-committee`)
- **Modo do gate:** full · **modo da sessão:** autônomo
- **CREW_DOSSIER_MODE:** `declared` · **cap por agente:** 12000 chars · **cap por slice:** 2500 chars
```

E a tabela que responde à pergunta do designer — o que eu declarei versus o que o modelo
recebeu:

| Agente | Declaradas | Injetadas | Cortadas pelo cap | Chars |
|---|---:|---:|---:|---:|
| `especialista-de-setor-financeiro` | 11 | 4 | 7 | 10.575 |
| `pesquisador-de-design` | 6 | 4 | 2 | 10.598 |
| `analista-de-mercado` | 8 | 4 | 4 | 10.568 |
| `especialista-em-parcerias-e-ecossistema` | 7 | 4 | 3 | 10.562 |

**Modelo por disparo** sai de `_provider_for` com `getattr(provider, "model", …)`. Isso
resolve o requisito **sem depender da coluna `sessions.models`**, que só é escrita quando o
cliente manda `body.models` no POST e está preenchida em **3 de 99 sessões**.

O `logs.md` entrega o que o zip de fases (`SquadFilesView.downloadAll`) não tem: prompt
efetivo por disparo, inventário de dossiê, modelo e duração por disparo, veredito por
dimensão. Não repete o texto consolidado das fases.

---

## 6. A régua de fonte

Implementada em `backend/engine/deliverable.py` (`_fonte_defect`), no molde de
`_matrix_integrity_defect`, e — o passo que a faz existir — ligada à condição que define
`gate_fail_reason`. Precedente no próprio arquivo: `_conceitos_parity_defect` é computado e
**não** aparece nessa condição, e por isso nunca degrada sozinho.

**Escopo deliberadamente estreito.** Das 347 tags reais, **142 são prosa** (`texto da norma`,
`projeção de estresse interna`) — é o caminho de premissa declarada que o card manda usar
quando o dossiê não cobre o dado, e não é defeito. Só entra na régua tag com forma de
dossiê: termina em `.md` e não tem espaço.

Duas classes: `fonte_nao_injetada` (existe, não estava naquele spawn) e `fonte_inexistente`
(não existe em dossiê nenhum). Sem inventário (`fontes_injetadas=None`), a régua fica calada.

**Validação cruzada.** O que a régua reportou nas duas sessões bate exatamente com a análise
independente da §4.3:

| Sessão | Régua reportou | Análise independente |
|---|---|---|
| `ab-legacy` | 7 arquivos "não injetada" | 7 fabricados distintos |
| `ab-declared` | 1 "não injetada" + 1 "inexistente" | 1 fabricado + 1 inexistente |

---

## 7. Estado da entrega

| # | Entrega | Estado |
|---|---|---|
| 0 | Sync do espelho `crew_data` + gitignore de `logs/` | commit `87409f2` |
| 1 | Parser de `## Seus dossiês` | commit `2098224` |
| 2 | `resolve()` com cap + paridade byte-a-byte do legacy | commits `1cd2bde`, `e0c6473` |
| 3 | Runner resolve por card | commits `377f4b5`, `227b839` |
| 4 | Captura de auditoria | commits `f2e5a7a`, `75d0292` |
| 5 | Eventos nos 7 pontos de prompt | commits `bdda78b`, `9530afe` |
| 6 | Renderizador + endpoint | commits `894f43b`, `5909a2d` |
| 8 | Front (flag, fetch, item de menu) | commit `935a3d9` |
| 7 | Régua de fonte | commit `7b88203` (implementada em sessão paralela; fixture do teste e seção de reparo corrigidas aqui) |
| 9 | Medição A/B + este relatório | este documento |

Testes ao fim da rodada: `pytest -q` = **314 passed, 0 failed** (baseline de entrada: 233).
Os 6 arquivos de teste escritos aqui somam **60 passed** isolados.
`npx vitest run src/features/aira-squad` = **231 passed**, com o flake pré-existente do P8
aparecendo em ~1 de 3 execuções (baseline 229).
`backend/sync_crew_data.py --check` exit 0.

---

## 8. Defeitos e pendências

**P1 — RESOLVIDO. Um teste da régua asseria uma premissa que a própria fixture não criava.**
Campo: `backend/tests/test_deliverable.py::test_repair_event_recorded_once_in_fast_mode`.
Sintoma: esperava 1 evento `repair` e recebia 0.
Causa: o docstring dizia "matriz quebrada dispara o reparo direcionado", mas a matriz da
fixture era **válida** — `celulas: [5]`, `total: 50`, com 1 critério de `peso: 10` → 5 × 10 =
50, exatamente a fórmula ponderada que `_matrix_integrity_defect` aceita. Nenhum defeito
disparava, nenhum reparo rodava, e 0 eventos era o comportamento correto.
Correção aplicada: a fixture devolve célula 9 (fora da escala 1-5) na primeira rodada e
célula 5 na segunda — prova que o reparo aconteceu **e** que o ciclo é único.

**P2 — RESOLVIDO. Os eventos `repair` não apareciam no `logs.md`.**
Campo: `backend/engine/audit_render.py`.
Sintoma: a seção "Ciclos de reparo" tinha sido removida quando nenhum evento `repair`
existia; com a régua emitindo-os, eles caíam no JSONL e sumiam do documento — o passe 1 e o
passe 2 do gate apareciam sem nada explicando o que houve entre eles.
Correção aplicada: seção reintroduzida, com o motivo do disparo e os fragmentos regerados.
Mais de um ciclo por sessão é sinalizado como bug, porque o motor faz um só.

**P8 — Os testes de readout do front falham de forma intermitente.**
Campo: `frontend/src/features/aira-squad/components/` — visto em `DeliverableReadout.test.tsx`,
`readout-print.test.tsx` e `readouts-other.test.tsx`, um arquivo diferente a cada vez.
Sintoma: `findByText` estoura o timeout com `<body><div /></body>` — o componente não montou.
Frequência medida: ~1 em 3 execuções da suíte do feature; cada arquivo passa isolado.
Causa provável: corrida de render nos readouts pesados (Radix + jsdom), sensível a carga da
máquina. **Pré-existente e não relacionado às entregas desta rodada** — medido em 3 execuções
com e 3 sem o arquivo de teste novo (`SquadSessionAuditExport.test.tsx`), e o flake aparece
nas duas condições.
Correção sugerida: investigar o `findByText` desses três arquivos; provavelmente falta
`await` num efeito assíncrono do readout, ou o timeout padrão é curto demais para eles.

**P3 — O cap corta 7 das 11 slices do especialista de setor.**
Campo: `CREW_DOSSIER_AGENT_MAX_CHARS=12000`.
Sintoma: com `file_cap=2500`, todo agente recebe exatamente 4 slices; quem declara 11 perde 7.
Causa provável: a trava real é a janela de 8.192 tokens com que o Ollama compat carrega o
modelo — o `qwen3.5:9b` suporta 262.144 de contexto nativo, mas o endpoint compatível ignora
`num_ctx`.
Correção sugerida: medir `OLLAMA_CONTEXT_LENGTH` maior no servidor Ollama e retunar o cap.
É o único caminho para o agente receber tudo que declara. Não foi tentado aqui (risco de VRAM
na GPU de 12 GB, e fora do escopo desta rodada).

**P4 — `Runner.answer()` (o chat) roda sem telemetria e sem `session_id`.**
Campo: `backend/engine/runner.py`, método `answer`.
Sintoma: chama `self.provider.complete` direto, sem `_provider_for`, sem `timing.record` e
sem auditoria; a captura o ignora de propósito para não criar arquivo anônimo.
Correção sugerida: passar o `session_id` da rota de chat e instrumentar como os demais.

**P5 — Colisão de chave por agente em `_dossiers`.**
Campo: `backend/engine/runner.py`, `_build_dossiers` grava por `m.agent` e `_spawn` lê por
`agent.slug`. Dois papéis apontando para o mesmo agente com dossiês diferentes colidem — o
último vence. Pré-existente, não piorado; registrado.

**P6 — O round-robin não recebe dossiê.**
Campo: `backend/engine/runner.py`, `_run_round_robin`. O debate nunca recebeu dossiê, e isso
não mudou. O log grava `dossier_injected=None` nesses disparos, de propósito, para a régua
não punir tag nascida ali. Decidir se o debate deve passar a receber.

**P7 — Ordem de teste suja em dois arquivos.**
Campo: `backend/tests/test_api_flow.py` e `backend/tests/test_create_idempotency.py` mutam
`config.DB_PATH` e não restauram. Causa conhecida de falhas intermitentes na suíte completa.
Pré-existente; `backend/tests/test_audit_export.py` restaura o que muta, como contraexemplo.

---

## 9. Como reproduzir

```bash
# de dentro de backend/, sem tocar no .env nem reiniciar o motor:
CREW_AUDIT_LOG=1 CREW_DOSSIER_MODE=legacy ./.venv/Scripts/python.exe \
  ../.tasks/qualidade-v18/run_session.py --slug opportunity-committee \
  --session ab-legacy --challenge "<a mesma pergunta>"

CREW_AUDIT_LOG=1 CREW_DOSSIER_MODE=declared ./.venv/Scripts/python.exe \
  ../.tasks/qualidade-v18/run_session.py --slug opportunity-committee \
  --session ab-declared --challenge "<a mesma pergunta>"
```

Rodar **em série** — a medição anterior de 18 min foi GPU sob carga concorrente, não
regressão. O `logs.md` de cada uma sai por `engine.audit_render.render_markdown`, ou pelo
endpoint com o motor no ar e `CREW_AUDIT_LOG=1`.
