# Condições do Quality Gate do SonarQube — `apps/web` (Onda 1) — Tasks

**Spec**: [`spec.md`](./spec.md) · **Decisões**: [`context.md`](./context.md)
**Design**: dispensado — não há decisão de arquitetura. A onda é remoção de código morto,
correção pontual de achados e configuração de CI. As escolhas que mereciam discussão estão em
`context.md` (D1–D4).
**Status**: **Executada** (2026-07-29) — branch `fix/sonar-quality-gate-onda-1`, 13 commits

| Task | Status | Commit |
| --- | --- | --- |
| T1 · lcov | ✅ | `62f4140d` |
| T2 · remove home-legacy | ✅ | `0e9d1013` |
| T3 · remove aira-squad-legacy | ✅ | `2034e25f` |
| T4 · S2004 | ✅ | `885a0d0b` |
| T5 · S6819 ×3 | ✅ | `7a9d2982` |
| T6 · S6845 ×2 | ✅ | `0e794f7f` |
| T7 · S7781 ×20 | ✅ | `b5af991b` |
| T8 · suíte verde | ✅ | `ed3ef777` |
| T9 · S7767 | ✅ | `3b910205` |
| T10 · S1082 | ✅ | `6fb81a7f` |
| T11 · sonar-project.properties | ✅ | `67677c26` |
| T12 · patch do buildspec | ✅ | `c94d0087` |
| T13 · verificação medida | ⛔ | bloqueada: depende do patch aplicado no CodeBuild |
| T14 · 27 hotspots | ⛔ | bloqueada: exige *Administer Security Hotspots* |
| T15 · roadmap/state/testing | ✅ | `174873ce` |

⚠️ **Escopo ampliado durante a execução:** o usuário definiu **cobertura > 82%** como meta.
Isso excede a onda 1 (que entrega o encanamento e 37,7% medidos) e virou o item central da
onda 2, dimensionado no `ROADMAP.md`: 10 155 unidades a cobrir, 75% delas em `workspaces`,
`settings` e `aira-squad`.

---

## Convenções de gate

| Gate | Comando | Quando |
| --- | --- | --- |
| `quick` | `pnpm -C apps/web test` | toda tarefa que toca `src/` |
| `build` | `pnpm -C apps/web build` (`tsc -b && vite build`) | tarefas que removem ou movem arquivo |
| `cov` | `pnpm -C apps/web test:coverage` | a partir de T1 |

⚠️ **Até T8, ler o gate `quick` por _diff de IDs_, nunca por contagem.** A suíte tem 12 falhas
pré-existentes e, sob carga, rodadas diferentes derrubam testes **diferentes**. Critério de
aprovação antes de T8: *o mesmo conjunto de IDs falhando, ou menos*. Depois de T8: **zero**.

⚠️ `.specs/codebase/TESTING.md` diz "web — 37 test". Está desatualizado: são **162 arquivos /
1028 testes**. Atualizar em T15.

---

## Execution Plan

### Fase 1 — Instrumentação (sequencial)

```
T1
```

### Fase 2 — Código morto (sequencial — T3 depende de T2)

```
T1 → T2 → T3
```

### Fase 3 — Achados de New Code (paralelo — arquivos disjuntos)

```
      ┌→ T4 ─┐
      ├→ T5 ─┤
T3 ───┼→ T6 ─┼──→ T8
      └→ T7 ─┘
```

### Fase 4 — Suíte verde (sequencial)

```
T8
```

### Fase 5 — Reliability e bugs (paralelo)

```
      ┌→ T9 ──┐
T8 ───┤       ├──→ T11
      └→ T10 ─┘
```

### Fase 6 — Configuração do scanner (sequencial)

```
T11 → T12 → T13
```

### Fase 7 — Bloqueados por acesso externo / encerramento

```
T13 → T15
T14  (independente — destravar quando a permissão sair)
```

---

## Task Breakdown

### T1: Instalar o provider de cobertura e gerar `lcov`

**What**: `apps/web` passa a produzir `coverage/lcov.info`.
**Where**: `apps/web/package.json`, `apps/web/vitest.config.ts`, `.gitignore`
**Depends on**: None
**Reuses**: `vitest.config.ts` existente (bloco `test`)
**Requirement**: SQG-01

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `@vitest/coverage-v8@4.1.5` em `devDependencies` — **versão exata**; `^4.1.4` resolve para
      4.1.10 e dá `unmet peer vitest@4.1.10: found 4.1.5`
- [ ] Script `"test:coverage": "vitest run --coverage --testTimeout=30000"` em `package.json`
- [ ] Bloco `coverage` em `vitest.config.ts` com: `provider: 'v8'`,
      `reporter: ['text-summary', 'lcov']`, `reportOnFailure: true`,
      `include: ['src/**/*.{ts,tsx}']`,
      `exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/mocks/**']`
- [ ] `apps/web/coverage/` ignorado no `.gitignore`
- [ ] `pnpm -C apps/web test:coverage` gera `coverage/lcov.info` **não vazio**
- [ ] O `text-summary` impresso é registrado no relatório da tarefa como **linha de base**

⚠️ `coverage.reportOnFailure` é `false` por padrão. Sem ele, **uma** falha na suíte apaga o
relatório inteiro — e como a suíte só fica verde em T8, o `lcov` não existiria até lá.

**Tests**: none (mudança de configuração) · **Gate**: `cov`

---

### T2: Remover `features/home-legacy`

**What**: apagar a pasta `src/features/home-legacy/` inteira.
**Where**: `apps/web/src/features/home-legacy/**`
**Depends on**: T1
**Reuses**: —
**Requirement**: SQG-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Pasta removida (583 ncloc)
- [ ] `grep -rn "home-legacy" apps/web/src` não retorna nada
- [ ] `pnpm -C apps/web build` passa
- [ ] O gate `quick` perde exatamente **4 falhas** (as de `HomeView.test.tsx`) e nenhuma outra
      muda de estado

**Por que primeiro**: `home-legacy/HomeView.tsx` é o **único** consumidor de `aira-squad-legacy`
fora da própria pasta. Removê-lo antes deixa T3 sem nenhum import a resolver.

**Tests**: none (remoção) · **Gate**: `build` + `quick`

---

### T3: Remover `features/aira-squad-legacy`

**What**: apagar a pasta `src/features/aira-squad-legacy/` inteira.
**Where**: `apps/web/src/features/aira-squad-legacy/**`
**Depends on**: T2
**Reuses**: —
**Requirement**: SQG-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Pasta removida (13 817 ncloc, 5 944 linhas duplicadas)
- [ ] `grep -rn "aira-squad-legacy" apps/web/src` não retorna nada
- [ ] `pnpm -C apps/web build` passa
- [ ] `pnpm -C apps/web test:coverage` roda e a **queda de cobertura é registrada** no relatório
      (estimativa medida nesta sessão: 41,2% → 35,9%)
- [ ] Nenhuma rota do `App.tsx` alterada — a pasta nunca foi roteada

⚠️ **Confirmar a inexistência de import antes de apagar**, não depois: `App.tsx` importa só de
`features/aira-squad`, mas a verificação é `grep` + `tsc -b`, não confiança na spec.

⚠️ Some junto **1 dos 28 hotspots** (`S5852` em `aira-squad-legacy/LibraryView.tsx:88`). T14
trabalha sobre 27.

**Tests**: none (remoção) · **Gate**: `build` + `quick` + `cov`

---

### T4: `S2004` — desaninhar as funções em `KnowledgePanel` [P]

**What**: extrair funções para que nenhuma fique além de 4 níveis de aninhamento.
**Where**: `apps/web/src/features/workspaces/components/KnowledgePanel.tsx:259`
**Depends on**: T3
**Reuses**: padrões de extração de handler já usados no próprio arquivo
**Requirement**: SQG-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Aninhamento ≤ 4 níveis no ponto apontado
- [ ] Comportamento do painel inalterado
- [ ] Gate `quick` sem novas falhas

**Este é o único `HIGH` de New Code** — sozinho reprova `new_software_quality_high_issues`.

**Tests**: unit (se houver teste do painel; caso contrário, none) · **Gate**: `quick`

---

### T5: `S6819` ×3 — `role="button"` vira `<button>` [P]

**What**: trocar os três elementos com `role="button"` por `<button type="button">`.
**Where**: `features/aira-squad/library/SquadUploadDialog.tsx:129` ·
`features/review/components/GroupHeader.tsx:97` · `layouts/AppLayout.tsx:229`
**Depends on**: T3
**Reuses**: —
**Requirement**: SQG-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Os 3 elementos são `<button type="button">` de fato — remover só o `role` não resolve
- [ ] `type="button"` presente (sem ele, dentro de `<form>`, o clique passa a submeter)
- [ ] Estilo preservado: `<button>` traz `background`, `border` e `font` do agente; conferir que
      as classes utilitárias existentes anulam isso, ou acrescentar `appearance-none`
- [ ] Gate `quick` sem novas falhas

**Tests**: unit · **Gate**: `quick`

---

### T6: `S6845` ×2 — `tabIndex` fora de elemento não-interativo [P]

**What**: tornar o elemento interativo de verdade, ou remover o `tabIndex`.
**Where**: `features/workspaces/components/ChatSessionList.tsx:86` ·
`features/workspaces/components/SourceItem.tsx:156`
**Depends on**: T3
**Reuses**: —
**Requirement**: SQG-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Cada caso decidido pelo comportamento real: **se o elemento é clicável**, vira elemento
      interativo (com tratamento de teclado); **se não é**, o `tabIndex` sai
- [ ] Navegação por teclado verificada manualmente na lista de sessões e no item de fonte
- [ ] Gate `quick` sem novas falhas

Estes dois carregam impacto **RELIABILITY MEDIUM**, então também contam para SQG-06.

**Tests**: unit · **Gate**: `quick`

---

### T7: `S7781` ×9 — `replace` global vira `replaceAll` [P]

**What**: substituir `String#replace` com regex `/g` por `String#replaceAll`.
**Where**: `aira-squad/CanvasView.tsx:101,102` · `aira-squad/components/SquadFilesView.tsx:67,68` ·
`quali-research/hooks/use-criar-questionario.ts:15` · `research/components/bloco-anchor.ts:10` ·
`research/services/entrevistas-api.ts:136` ·
`settings/components/email-sends/CreateScenarioDialog.tsx:45` ·
`tenants/components/CreateTenantModal.tsx:55` · `lib/slugify.ts:27`
**Depends on**: T3
**Reuses**: —
**Requirement**: SQG-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Todas as ocorrências trocadas **apenas onde o regex tem flag `g`** — sem a flag, `replace`
      troca uma ocorrência e `replaceAll` troca todas: é mudança de comportamento
- [ ] `CanvasView.tsx` e `SquadFilesView.tsx` corrigidos **nas duas linhas** cada, não só na que
      está no período de New Code
- [ ] `lib/slugify.ts` mantém o comportamento coberto pelo teste de guarda de 100 ms criado na
      MR !246
- [ ] Gate `quick` sem novas falhas

⚠️ **São LOW e ainda assim obrigatórios.** `new_maintainability_rating` é razão de dívida (85 min)
sobre 277 linhas novas; enquanto sobrar dívida, o rating fica em B e a condição reprova.

**Tests**: unit · **Gate**: `quick`

---

### T8: Zerar as 8 falhas restantes da suíte

**What**: a suíte de `apps/web` termina com 0 falhas.
**Where**: `research/components/QualiCard.test.tsx` (2) ·
`forms/hooks/use-iniciar-pesquisa.test.tsx` (2) · `admin/hooks/use-internal-members.test.ts` (1) ·
`providers/useCanUseFeature.test.tsx` (1) ·
`synthetic-users/components/HomeQualiView.test.tsx` (1) ·
`quali-research/QualiResearchView.test.tsx` (1) — mais o que for produção
**Depends on**: T4, T5, T6, T7
**Reuses**: `src/test/setup.ts`
**Requirement**: SQG-02

**Tools**: MCP: NONE · Skill: `dev-bug` (diagnóstico caso a caso)

**Done when**:

- [ ] `pnpm -C apps/web test` com **0 falhas**
- [ ] `pnpm -C apps/web test:coverage` também com 0 falhas — a instrumentação acrescenta latência
      e estoura `testTimeout` de 5 s em testes que passam sem ela
- [ ] Para cada falha, o relatório diz **o que estava errado**: o teste ou a produção
- [ ] Nenhum `.skip`, nenhum `.todo`, nenhum teste apagado. Contagem final ≥ 1028 − (testes de
      `home-legacy` removidos em T2)
- [ ] Falha que se provar de ambiente recebe `testTimeout` explícito **no arquivo**, com o motivo
      em comentário — o padrão já usado no `LibraryView`

⚠️ **Três das seis suítes falham em asserção de navegação** (`/quali/research`). Antes de mexer
em teste, verificar se não é o mesmo padrão de `navigate` instável do react-router já registrado
no projeto — identidade do `navigate` muda com o pathname, e em deps de efeito o cleanup zera a
tela.

⚠️ **Se uma falha não ceder dentro do escopo desta onda**, a saída **não** é `|| true` no CI: é
registrar como bloqueio e decidir com o usuário. Um passo de teste que tolera falha invalida
SQG-05.

**Tests**: unit · **Gate**: `quick` + `cov`

---

### T9: `S7767` — o único HIGH de reliability [P]

**What**: corrigir o achado que sustenta o *Reliability Rating* em D.
**Where**: `apps/web/src/features/aira-squad/LibraryView.tsx:71`
**Depends on**: T8
**Reuses**: —
**Requirement**: SQG-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Achado corrigido no código (não classificado no painel)
- [ ] `LibraryView.test.tsx` continua verde — o arquivo é conhecidamente lento (~40 s) e já roda
      com `testTimeout` de 20 s
- [ ] Gate `quick` verde

Efeito esperado: `software_quality_reliability_rating` **4 (D) → 3 (C)**. Sozinho. As outras 107
issues de reliability são LOW/MEDIUM e ficam para a onda 2.

**Tests**: unit · **Gate**: `quick`

---

### T10: `S1082` — teclado no elemento clicável do `GroupQuestionsPanel` [P]

**What**: dar tratamento de teclado ao elemento não-interativo com `onClick`.
**Where**: `apps/web/src/features/users/components/GroupQuestionsPanel.tsx:108`
**Depends on**: T8
**Reuses**: o padrão adotado em T6
**Requirement**: SQG-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Elemento acessível por teclado (Enter/Espaço) ou convertido em `<button>`
- [ ] É **1 dos 4 bugs abertos** do projeto — os outros 3 são os `css:S4662`, tratados em T14
- [ ] Gate `quick` verde

**Tests**: unit · **Gate**: `quick`

---

### T11: `sonar-project.properties` versionado

**What**: tirar a configuração do scanner de dentro do buildspec inline.
**Where**: `apps/web/sonar-project.properties` (novo)
**Depends on**: T9, T10
**Reuses**: as flags hoje passadas por CLI no buildspec
**Requirement**: SQG-08, SQG-04 (é aqui que a exclusão de CPD passa a existir)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Arquivo contém `sonar.projectKey`, `sonar.sources=src`,
      `sonar.javascript.lcov.reportPaths=coverage/lcov.info`,
      **`sonar.cpd.exclusions=src/mocks/**`**, `sonar.test.inclusions=src/**/*.test.{ts,tsx}`
- [ ] **Não** contém `sonar.token` nem `sonar.host.url` — segredo e ambiente continuam por CLI
- [ ] `sonar.qualitygate.wait` **ausente** (decisão D3)
- [ ] Comentário no topo dizendo que o buildspec é inline no CodeBuild `FRONTEND` e por que este
      arquivo existe

⚠️ **Marcar os testes como testes** (`sonar.test.inclusions`) muda o denominador de várias
métricas: hoje `src/**/*.test.tsx` é analisado como código de produção, e é de lá que vêm 3 dos
5 `S2068` e 4 dos 14 `S5852`. Comparar a análise seguinte com a anterior antes de comemorar
qualquer queda (AC3 de SQG-08).

**Tests**: none · **Gate**: none (validado em T13)

---

### T12: Patch do buildspec do CodeBuild `FRONTEND`

**What**: produzir e validar o buildspec novo — **entrega é o patch**, não a aplicação.
**Where**: `.specs/features/sonar-quality-gate-conditions/buildspec.patch.yml` (novo)
**Depends on**: T11
**Reuses**: buildspec atual, obtido por
`aws codebuild batch-get-projects --names FRONTEND --query 'projects[0].source.buildspec'`
**Requirement**: SQG-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Passo `pnpm run test:coverage` inserido **antes** do `sonar-scanner`, dentro de `apps/web`
- [ ] `-Dsonar.qualitygate.wait=true` **removido**, com comentário datado dizendo que volta ao
      fim da onda 2
- [ ] Nenhum `|| true` em passo de teste
- [ ] Flags que migraram para o `sonar-project.properties` (T11) removidas da linha de comando
- [ ] `test:coverage` validado sob **Node 20** (runtime do CI; o local é 24.15) — se quebrar sob
      20, o patch não está pronto
- [ ] Patch e instruções de aplicação escritos para quem tem `codebuild:UpdateProject`

⚠️ **Dependência externa.** O buildspec é inline na definição do CodeBuild — não existe
`buildspec.yml` no monorepo. O papel SSO disponível é read-only.

**Tests**: none · **Gate**: none

---

### T13: Validar a análise pós-mudança

**What**: provar por medição que as condições viraram, e que o build volta a passar.
**Where**: `.specs/features/sonar-quality-gate-conditions/verificacao.md` (novo)
**Depends on**: T12 (+ aplicação do patch pelo DevOps)
**Reuses**: os mesmos endpoints usados no levantamento
**Requirement**: SQG-01, SQG-03, SQG-04, SQG-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `aws codebuild batch-get-builds` mostra `buildStatus: SUCCEEDED` no `FRONTEND`
- [ ] `/api/qualitygates/project_status` com as 4 condições `new_*` que reprovavam em `OK`
- [ ] `coverage` ≥ 35% (era 0,0) — limite ajustado após a medição da T3
- [ ] `duplicated_lines_density` ≤ 3% (era 20,0) — **se ficar acima, o próximo alvo sai do
      `component_tree` real**, não da estimativa da spec
- [ ] `software_quality_reliability_rating` ≤ 3 (era 4)
- [ ] As 4 condições `new_*` relidas **depois** da análise pós-remoção: apagar 14 mil linhas com
      `sonar.scm.disabled=true` pode reclassificar o que conta como código novo
- [ ] Todas as consultas com **`resolved=false`** — sem o filtro, os números vêm inflados e batem
      com o retrato anterior à MR !246

**Tests**: none · **Gate**: none

---

### T14: Classificar os 27 hotspots — ⛔ bloqueado por permissão

**What**: aplicar no painel o veredito de cada hotspot.
**Where**: painel do SonarQube (não há entrega de código)
**Depends on**: concessão de *Administer Security Hotspots* no projeto
**Reuses**: os vereditos já escritos em `spec.md` → SQG-07 e na spec anterior
**Requirement**: SQG-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Permissão concedida (`/api/hotspots/show` com `canChangeStatus: true`)
- [ ] Os 27 restantes classificados como *Safe* / *Fixed* / *Acknowledged* com justificativa
- [ ] Os 14 `S5852` avaliados por **medição** de tempo, com a entrada de ataque começando por um
      caractere que **não** é o repetido
- [ ] Os 3 `css:S4662` marcados como falso positivo (at-rules do Tailwind v4)
- [ ] `security_hotspots_reviewed` = 100%

⚠️ **Não iniciar sem a permissão.** Hoje `POST /api/hotspots/change_status` responde 403. Esta
tarefa não bloqueia nenhuma outra da onda.

**Tests**: none · **Gate**: none

---

### T15: Registrar a onda 2 e atualizar a memória do projeto

**What**: fechar a onda e deixar o próximo passo escrito.
**Where**: `.specs/project/ROADMAP.md`, `.specs/project/STATE.md`, `.specs/codebase/TESTING.md`
**Depends on**: T13
**Reuses**: —
**Requirement**: —

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `ROADMAP.md` com a onda 2: 90 HIGH, 368 MEDIUM, cobertura 41%→80%, reliability C→A, e a
      **reintrodução do `-Dsonar.qualitygate.wait=true`** como última tarefa
- [ ] `STATE.md`: `I-FRONT-01` / `B-FRONT-01` **encerrados** — o pipeline `FRONTEND` não parou de
      disparar; ele dispara e falha no quality gate
- [ ] `STATE.md` registra a dívida datada da flag removida
- [ ] `TESTING.md` corrigido: web tem **162 arquivos / 1028 testes**, não 37; comando de
      cobertura documentado

**Tests**: none · **Gate**: none

---

## Check 2 — Cross-check diagrama × definição

| Task | `Depends on` | Aparece no diagrama como | |
| --- | --- | --- | :-: |
| T1 | None | raiz da Fase 1 | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 [P] | T3 | ramo de T3 | ✅ |
| T5 [P] | T3 | ramo de T3 | ✅ |
| T6 [P] | T3 | ramo de T3 | ✅ |
| T7 [P] | T3 | ramo de T3 | ✅ |
| T8 | T4, T5, T6, T7 | convergência dos 4 ramos | ✅ |
| T9 [P] | T8 | ramo de T8 | ✅ |
| T10 [P] | T8 | ramo de T8 | ✅ |
| T11 | T9, T10 | convergência → T11 | ✅ |
| T12 | T11 | `T11 → T12` | ✅ |
| T13 | T12 | `T12 → T13` | ✅ |
| T14 | permissão externa | fora da cadeia | ✅ |
| T15 | T13 | `T13 → T15` | ✅ |

**Segurança do `[P]`:** os quatro ramos da Fase 3 tocam conjuntos **disjuntos** de arquivos
(T4: `KnowledgePanel`; T5: `SquadUploadDialog`, `GroupHeader`, `AppLayout`; T6: `ChatSessionList`,
`SourceItem`; T7: 8 arquivos, nenhum repetido). T9 e T10 idem (`LibraryView` × `GroupQuestionsPanel`).

⚠️ Ao executar a Fase 3 em paralelo, **revisar o `git diff` de todos os arquivos antes de
commitar** — sub-agentes paralelos já produziram perda de trabalho neste repositório.

---

## Check 3 — Co-locação de teste

| Task | Camada tocada | Tipo exigido (TESTING.md) | Campo `Tests` | |
| --- | --- | --- | --- | :-: |
| T1 | config | none | none | ✅ |
| T2, T3 | remoção de feature | none | none | ✅ |
| T4 | componente React | unit | unit | ✅ |
| T5, T6 | componente React | unit | unit | ✅ |
| T7 | lib + componentes | unit | unit | ✅ |
| T8 | teste + produção | unit | unit | ✅ |
| T9, T10 | componente React | unit | unit | ✅ |
| T11, T12 | config / CI | none | none | ✅ |
| T13, T14, T15 | verificação / doc | none | none | ✅ |

---

## Ordem de commits (atômicos, um por tarefa)

```
T1   chore(web): gera lcov com @vitest/coverage-v8
T2   refactor(web): remove feature morta home-legacy
T3   refactor(web): remove fork congelado aira-squad-legacy
T4   fix(web): S2004 — desaninha funções em KnowledgePanel
T5   fix(a11y): S6819 — role="button" vira <button> (3 pontos)
T6   fix(a11y): S6845 — tabIndex fora de elemento não-interativo
T7   refactor(web): S7781 — replace global vira replaceAll
T8   test(web): zera as falhas pré-existentes da suíte
T9   fix(web): S7767 em LibraryView — único HIGH de reliability
T10  fix(a11y): S1082 — teclado no GroupQuestionsPanel
T11  chore(sonar): versiona sonar-project.properties
T12  docs(sonar): patch do buildspec do CodeBuild FRONTEND
T13  docs(sonar): verificação medida da análise pós-onda-1
T15  docs: registra onda 2 e encerra I-FRONT-01
```
