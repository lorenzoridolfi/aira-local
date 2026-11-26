# Corpus do setor financeiro (briefing Febraban 2026) — Tasks

**Spec:** `.specs/features/squad-corpus-setor-financeiro/spec.md`
**Decisões:** `context.md` (**D-4** = fronteira) · **Medições:** `baseline.txt`
**Branch:** `feat/squad-corpus-financeiro` — worktree `Plataform-squad-corpus-financeiro`, base `origin/develop` @ `c8e93150`
**Status:** ✅ **6/6 concluídas** — branch pronto, não pushado

> ## ⛔ Regra que vale para todas as tasks
>
> **Só arquivos sob `apps/api-ai-squad/crew_data/` e `apps/api-ai-squad/crew_data-legacy/`.**
>
> Nenhum `.py`. Nenhum teste. Nenhum script. Se uma task parecer exigir tocar em código,
> ela está fora de escopo — pare e reporte, não contorne.
>
> Rodar teste é **verificação**, não alteração: `pytest` pode rodar à vontade, desde que
> nenhum arquivo de teste seja editado.

**Gate desta entrega:** os 3 testes de **validação** de `tests/test_corpus_load.py`
verdes (`test_corpus_real_valida_limpo`, `..._descartado_em_silencio`,
`..._aponta_para_arquivo_existente`) + varredura de integridade zerada + fronteira
verificada (T6). Os outros 3 testes desse arquivo são contadores — código, fora de escopo. **Não** é o gate global — ele fica
vermelho de propósito, em 65 falhas previstas.

---

## Já feito (P1 "as duas pastas no branch" — CORPFIN-06 ✅)

| Commit | O quê |
|---|---|
| `d03da3b0` | `feat(squad)`: corpus do setor financeiro, como veio da working tree |
| `d3ede496` | `chore(squad)`: `crew_data-legacy/` versionado (decisão D-3) |
| `cc24611a` | `docs(specs)`: spec, tasks, context e baseline |

Motivo de commitar antes de planejar: as 72 entradas estavam soltas na working tree
principal, no branch `test/sonar-web-cobertura-85`. Durante o próprio levantamento uma
sessão concorrente commitou ali (`1239dfdb`). O conteúdo foi conferido byte a byte contra
a árvore de origem antes do commit.

---

## T1 — Descolar a linha de tabela  ✅ `1f3558ca`
- **What:** separar as duas linhas de `## Seus dossiês` que ficaram numa só linha física.
- **Where:** `crew_data/library/agents/especialista-em-parcerias-e-ecossistema.md:62`
- **Depends on:** —
- **Como:** a linha termina com `…embarcada. || \`setor-financeiro\` | \`talento-tech-…\``.
  O `||` é a junção: trocar por ` |` + quebra de linha + `| `. Nenhum outro conteúdo muda.
- **Done when:** a tabela tem **7** linhas de dados, todas com 3 células, e o parser
  passa por ela. (O plano dizia 8 — erro de contagem ao escrever a task, não defeito.)
  Sozinha, **não** faz o corpus carregar: destrava o parser e expõe as tensions órfãs
  da T3, que estavam atrás do erro.
- **Tests:** `pytest tests/test_corpus_load.py` (só roda, não edita)
- **Gate:** suíte global cai de 86 para ≤65 falhas — o valor medido na sondagem.
- **Requisito:** CORPFIN-01

## T2 — Resolver `bnpl-pix-parcelado.md`  ✅ `bf147228` — premissa CONFIRMADA
- **What:** fechar a referência a um dossiê citado que não existe em `crew_data/`.
- **Where:** `crew_data/library/knowledge/dossiers/setor-financeiro/bnpl-pix-parcelado.md` (novo)
- **Depends on:** T1
- **Premissa assumida (revisar antes de aprovar):** copiar o arquivo da fonte
  `aira-demo-febraban/frontend/docs/_Testes_V1.8_Times_Agentes_Claude_Code/library/knowledge/dossiers/setor-financeiro/bnpl-pix-parcelado.md`.

  **Por quê:** é o **único** arquivo que a extração deixou para trás — os outros 22
  dossiês de `setor-financeiro` são byte-idênticos à fonte. A leitura mais provável é
  omissão na cópia, não exclusão deliberada. Copiar restaura a fidelidade à fonte já
  aprovada e fecha a referência sem editar o agente.

  **Alternativa se a premissa estiver errada:** remover a linha da tabela do agente.
  Custo: perde-se o material de BNPL/Pix Parcelado, que o agente descreve como base para
  avaliar parceiro de crédito no ponto de venda. Reversão é de um arquivo.
- **Done when:** todo dossiê citado em `## Seus dossiês` resolve para arquivo existente.
- **Tests:** eixo B da varredura (T5).
- **Requisito:** CORPFIN-02

## T3 — Remover as tensões órfãs com telecom  ✅ `d9737917`
- **What:** tirar `especialista-de-setor-telecom` das listas `tensions:`.
- **Where:** `crew_data/library/agents/arquiteto-de-dados-ia.md:9` e
  `crew_data/library/agents/design-thinker.md:9`
- **Depends on:** T1
- **Reuses:** o `INDEX.md` de agentes **já** foi editado à mão e reflete o estado final —
  ele é a referência de qual tensão sobra em cada linha. Esta task termina o serviço.
- **Done when:** `tensions: [estrategista-de-negocio]` nos dois arquivos; nenhum
  `tensions` aponta para agente inexistente.
- **Tests:** eixo C da varredura (T5).
- **Gate:** medido na sondagem — T1+T3 juntas levam a suíte a 711 passed / 65 falhas.
- **Requisito:** CORPFIN-03

## T4 — Limpar o texto residual de telecom e `_devs_revisions`  ✅ `a4dae3b0`
- **What:** remover as menções em prosa a um setor e a uma pasta que não existem aqui.
- **Where:**
  - `crew_data/library/knowledge/SKILLS-MAP.md` — 7 ocorrências (6 skills listam o agente
    de telecom + a linha própria dele na tabela por agente)
  - `crew_data/library/knowledge/INDEX.md:72` — dossiê `setor-telecom` "pendente"
  - `crew_data/library/agents/estrategista-de-negocio.md:63`,
    `arquiteto-de-dados-ia.md:60`, `design-thinker.md:60` — "plano em `_devs_revisions/…`"
- **Depends on:** T3
- **Cuidado:** `_devs_revisions/` existe na fonte `aira-demo-febraban`, **não** neste
  repositório. Instruir o LLM a consultá-la é mandá-lo a lugar nenhum.
- **Cuidado 2:** não tocar em `crew_data-legacy/`. Ela é o corpus antigo e **contém**
  telecom por definição — é snapshot histórico, não conteúdo vivo.
- **Done when:** `grep -rn "especialista-de-setor-telecom\|setor-telecom\|_devs_revisions" crew_data/` → vazio.
- **⚠️ Não é `grep telecom`.** Sobram 2 usos legítimos de "telecomunicações" sem relação
  com o agente removido (`methods/regulatory-landscape.md:21`,
  `dossiers/setor-financeiro/pme-mercado-2026.md:176`), byte-idênticos à fonte. O alvo é
  o agente e o dossiê removidos, não a string.
- **Requisito:** CORPFIN-04

## T5 — Varredura de integridade (descartável)  ✅ 5 eixos zerados
- **What:** rodar os 5 eixos da varredura e registrar o resultado na spec.
- **Where:** script ad-hoc no scratchpad — **não** commitado, **não** em `tests/`.
- **Depends on:** T1, T2, T3, T4
- **Por que descartável:** o teste permanente (`tests/test_corpus_integridade.py`) é
  código e está fora de escopo por D-4. Fica registrado como dívida na spec.
- **Eixos:**
  - A: nenhuma linha de tabela colada (`||` dentro de linha `|…`)
  - B: todo dossiê citado em `## Seus dossiês` existe
  - C: todo `tensions:` resolve para agente existente
  - D: todo `agent:` de manifesto de squad resolve (hoje já verde — confirma não-regressão)
  - E: todo slug do `SKILLS-MAP.md` existe em `library/agents/`
- **Done when:** os 5 eixos zerados, com o resultado colado em `baseline.txt`.

## T6 — Verificar a fronteira  ✅ zero código tocado
- **What:** provar que nenhum arquivo fora das duas pastas foi tocado.
- **Where:** verificação sobre o branch inteiro
- **Depends on:** T1–T5
- **Done when:**
  - `git diff --name-only origin/develop...HEAD` lista **só** `apps/api-ai-squad/crew_data/`,
    `apps/api-ai-squad/crew_data-legacy/` e `.specs/features/squad-corpus-setor-financeiro/`
  - `git diff --stat origin/develop...HEAD -- 'apps/api-ai-squad/src' 'apps/api-ai-squad/tests' 'apps/api-ai-squad/alembic' 'apps/api-ai-squad/scripts'` → **vazio**
  - suíte global em **65** falhas — nem mais (mais = a entrega quebrou algo novo), nem
    menos sem explicação (menos = alguém tocou em teste)
- **⚠️ Três pontos, não dois.** `origin/develop` avançou de `c8e93150` para `2d964823`
  durante esta sessão — o branch `test/sonar-web-cobertura-85` foi mergeado. Com `..`, os
  arquivos novos de develop aparecem como `D` e a fronteira dá falso positivo. Medido:
  com `..` apareciam 5 `.specs/features/sonar-web-cobertura-85/*` como deletados; com
  `...` a fronteira fecha limpa.
- **Medição de 2026-08-04 (antes das T1–T5):** 61 arquivos em `crew_data/`, 139 em
  `crew_data-legacy/`, 4 em `.specs/` — e **zero** em `src/`, `tests/`, `alembic/`,
  `scripts/`.
- **Requisito:** CORPFIN-05

---

## Fora da worktree — decisão pendente do usuário

### Limpar a working tree principal  ⚠️ destrutivo
- **What:** remover de `/Users/user/Projetos/Aira/Plataform` as 72 entradas de
  `apps/api-ai-squad` que já estão commitadas aqui.
- **Por quê:** a árvore principal está no branch `test/sonar-web-cobertura-85`. Enquanto
  as alterações do corpus estiverem soltas lá, qualquer `git add -A` as leva para o branch
  errado. O risco não é teórico — `1239dfdb` foi commitado nessa árvore por uma sessão
  concorrente durante o levantamento (sem pegar nada do api-ai-squad, dessa vez).
- **Seguro porque:** `d03da3b0` e `d3ede496` já preservam tudo, conferido byte a byte.
- **Não está no escopo desta spec** — é outra worktree. Fica como recomendação.

---

## Ordem

```
T1 ─┬─ T2 ─┐
    └─ T3 ── T4 ─┴─ T5 ── T6
```

`T1` primeiro e sozinha: sem ela o corpus não carrega e nenhuma outra task pode ser
verificada. `T6` por último porque só faz sentido sobre o conjunto final.


---

## Resultado da execução

| Task | Status | Commit | Prova |
|---|---|---|---|
| T1 tabela colada | ✅ | `1f3558ca` | tabela com 7 linhas × 3 células; parser passa |
| T3 tensions órfãs | ✅ | `d9737917` | `test_corpus_real_valida_limpo` **passa** |
| T2 dossiê ausente | ✅ | `bf147228` | eixo B: 0 dossiês ausentes |
| T4 texto residual | ✅ | `a4dae3b0` | grep do agente/dossiê removidos → vazio |
| T5 varredura | ✅ | — | 5 eixos, **0 violações** |
| T6 fronteira | ✅ | — | **0** arquivos de código no diff |

**Suíte ao fim:** 711 passed, 59 failed, 6 errors → **65 falhas**, exatamente o número
previsto pela sondagem. Vermelho por decisão D-4, não por acidente.

### Desvios do plano, e por quê

1. **A ordem executada foi T1 → T3 → T2 → T4**, não T1 → T2 → T3. Assim que T1 destravou
   o parser, a validação de integridade referencial passou a **alcançar** as 2 tensions
   órfãs e a carga continuou falhando. T3 é que fecha "o corpus carrega", então veio
   antes. T2 não bloqueava nada — o validador de grafo cobre `tensions`, não existência
   de arquivo de dossiê.

2. **A premissa da T2 virou prova.** O plano assumia "omissão na cópia" por
   plausibilidade. A execução achou evidência independente: o `INDEX.md` do dossiê
   `setor-financeiro` **já listava** `bnpl-pix-parcelado.md` na linha 29, com descrição
   completa. O índice esperava o arquivo. Não era premissa.

3. **A T1 previa 8 linhas de dados na tabela; são 7.** Erro de contagem meu ao escrever a
   task, não defeito no corpus.

4. **Dois critérios de aceite estavam errados e foram corrigidos** (ambos documentados em
   `spec.md`, no ponto exato):
   - "`pytest tests/test_corpus_load.py` verde" — 3 testes desse arquivo são contadores,
     que D-4 proíbe tocar. O critério certo isola os testes de validação.
   - "`grep telecom` → 0" — destruiria conteúdo legítimo. Sobraram 2 usos de
     "telecomunicações" sem relação com o agente removido, byte-idênticos à fonte.

5. **O `SKILLS-MAP.md` se declara gerado** por `kit/lint_library.py`, com "NÃO editar à
   mão". O gerador só existe na fonte `aira-demo-febraban` e deriva paths de `SKILL_DIR`
   esperando `teams/` (temos `squads/`) — relocá-lo custava mais do que valia. Editado à
   mão e verificado por **re-derivação**: o índice invertido reconstruído a partir das
   tabelas `## Seus instrumentos` dos 22 agentes bate com o arquivo, com 0 agentes
   fantasma e 0 divergências. Nenhuma das 6 skills do telecom ficou órfã.

### Observação para a spec seguinte

`crew_data/library/knowledge/INDEX.md` lista **13** slices de `setor-financeiro`, mas o
diretório tem **23**. O índice está defasado — e assim também está na fonte
`aira-demo-febraban`, byte a byte. Não é defeito introduzido aqui e não é D1–D4, então
ficou fora. Vale corrigir junto com o realinhamento da suíte.
