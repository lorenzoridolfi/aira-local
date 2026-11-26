# Cobertura do apps/web: fechar a única condição vermelha do gate (80%)

> Medições desta spec: SonarQube remoto `sonarlab.mjv.com.br`, projeto
> `Aira-Platform-Dev-Frontend`, análise de **2026-08-04 21:37 UTC** (a mais recente).
> Obtidas pela API (`/api/qualitygates/project_status`, `/api/measures/component`,
> `/api/measures/component_tree`), não pela leitura do painel.

## Problem Statement

O quality gate do `Aira-Platform-Dev-Frontend` está em **ERROR**, e há **exatamente uma
condição reprovada** entre as 14: `coverage < 80` — o projeto mede **71,9%**. As outras
13 condições (rating de confiabilidade, segurança, manutenibilidade, duplicação,
issues HIGH/MEDIUM, e a cobertura de **código novo**, que está em 89,0%) estão OK.

Ou seja: não há "problemas do Sonar" no plural a resolver no front. Há um número, e
ele está a 8,1 pontos do corte. Enquanto ele não subir, o gate segue vermelho — e o
gate vermelho é o que trava a reintrodução do `sonar.qualitygate.wait` no buildspec,
hoje deliberadamente ausente para que qualidade não derrube o deploy do front.

**A composição do número importa mais que o número.** O denominador do Sonar não é
"linhas": é linhas **mais condições** (ramos).

| Elemento              | A cobrir | Descobertos | Cobertura |
| --------------------- | -------: | ----------: | --------: |
| Linhas                |   13.095 |       3.233 |     75,3% |
| Condições (ramos)     |    9.701 |       3.173 |     67,3% |
| **Total (métrica do gate)** | **22.796** | **6.406** | **71,90%** |

**43% do denominador são ramos, e é neles que a cobertura é pior.** Teste que só
monta o componente e confere que renderizou move pouco o ponteiro; o que move é
exercitar o `if`, o `catch`, o `?.`, o estado vazio e o estado de erro.

Para atingir 80% pela via direta seria preciso cobrir **1.847** elementos hoje
descobertos.

## Goals

- [ ] `coverage` do `Aira-Platform-Dev-Frontend` **≥ 80,0%** no sonarlab (hoje 71,9%)
- [ ] Quality gate do projeto em **OK** (hoje ERROR por essa condição isolada)
- [ ] `new_coverage` permanece **≥ 80%** (hoje 89,0% — não regredir ao adicionar código)
- [ ] Nenhuma das outras 12 condições verdes vira vermelha
- [ ] Existir um instrumento local que **prevê** o número do painel antes de abrir MR
- [ ] `pnpm --filter web run test:coverage` voltar a sair com **exit code 0** com a suíte
      verde (hoje sai 1 mesmo com 2.510/2.510 passando)

## Out of Scope

| Item | Razão |
| --- | --- |
| Inflar `sonar.coverage.exclusions` para "resolver" o número | Excluir código vivo com lógica é maquiar a métrica. As exclusões atuais (`src/mocks`, `src/components/ui` vendorizado do shadcn, `src/test`, `*.d.ts`) já estão justificadas no `sonar-project.properties`; esta spec **não abre novas** salvo o caso previsto em COVW-09. |
| Reintroduzir `sonar.qualitygate.wait` no buildspec | É a consequência natural do gate verde, mas é mudança de política de deploy — decisão separada, com o histórico de 28–31/07 (deploy do front parado por qualidade) como contexto. Fica registrada como P3. |
| Os outros 5 projetos Sonar (api-app, api-auth, api-gateway, api-personas, api-squad) | Escopo é `apps/web`. |
| `new_coverage`, duplicação, hotspots, issues do front | Já verdes. Só precisam **não** regredir — o que vira critério de aceite, não trabalho. |
| Corrigir o drift do `pnpm-lock.yaml` (ver Riscos R4) | Achado colateral, não bloqueia o front (`--frozen-lockfile=false` no buildspec do web). Reportado, não consertado aqui. |
| Refatorar os arquivos alvo | Teste de caracterização primeiro. Mudar comportamento junto com cobrir comportamento torna impossível saber qual dos dois quebrou. |

---

## User Stories

### P1: Remover o código morto antes de escrever um único teste ⭐ MVP

**User Story**: Como time do front, quero apagar os arquivos que não são importados
por ninguém, para não pagar teste por código que o produto não executa.

**Por que P1**: É a maior alavanca da spec, e é a mais barata. Uma varredura das 178
fontes a 0% de cobertura contra todos os `import`/`import()` do `src` devolveu **15
arquivos sem uma única referência em produção**, somando **724 elementos descobertos**
— 11,3% de todo o descoberto do projeto. Como estão a 0%, eles saem do numerador **e**
do denominador: apagar os 15 leva a cobertura de 71,90% para **74,26%** sem nenhum
teste novo, e reduz o trabalho restante de 1.847 para **1.268** elementos (−31%).

**Inventário medido** (descobertos = totais, pois todos estão a 0%):

| Descob. | Arquivo | Confirmação |
| ---: | --- | --- |
| 417 | `src/features/knowledge/KnowledgeExplorer.tsx` | 973 linhas, zero ocorrências do identificador em todo o `src` |
| 95 | `src/features/aira-squad/creation/SquadCreationChat.tsx` | única ocorrência é o **texto** de um `it(...)` em `LibraryView.test.tsx:457` |
| 36 | `src/components/shared/PillToggleGroup.tsx` | zero ocorrências |
| 27 | `src/features/settings/components/member-accordion/WorkspaceMembersPanel.tsx` | zero ocorrências |
| 25 | `src/features/settings/components/overview/TenantJobsFeed.tsx` | zero ocorrências |
| 24 | `src/features/tenants/components/SeatsField.tsx` | zero ocorrências |
| 20 | `src/features/settings/components/billing/BillingView.tsx` | zero ocorrências |
| 17 | `src/features/settings/components/overview/TenantAuditFeed.tsx` | zero ocorrências |
| 16 | `src/features/settings/components/overview/CapacityKpiGrid.tsx` | zero ocorrências |
| 14 | `src/features/admin/hooks/use-dashboard.ts` | zero ocorrências |
| 10 | `src/features/knowledge/KnowledgeLinkField.tsx` | zero ocorrências |
| 10 | `src/components/shared/PageHeader.tsx` | **sombreado**: os 50 usos de `PageHeader` importam de `@aira/ui/patterns/page-header` |
| 10 | `src/features/settings/components/overview/RecentExecutionsTable.tsx` | zero ocorrências |
| 2 | `src/features/settings/lib/notification-options.ts` | zero ocorrências |
| 1 | `src/components/icons/astroid.tsx` | zero ocorrências |

**Acceptance Criteria**:

1. WHEN a varredura de referências for repetida por arquivo, THEN o sistema SHALL
   confirmar zero ocorrência do identificador em `src/**/*.{ts,tsx}` **fora do próprio
   arquivo e de strings de teste** — o `grep` por nome de arquivo é o piso, não a prova:
   a confirmação exige checar também barris (`export * from`), `React.lazy(() => import(...))`
   e tabelas de rota.
2. WHEN um arquivo tiver referência de qualquer natureza, THEN ele SHALL sair desta
   lista e entrar na fila de teste (COVW-03..05), nunca ser apagado.
3. WHEN os arquivos forem removidos, THEN `pnpm --filter web run typecheck` e
   `pnpm --filter web run build` SHALL passar — o compilador é a segunda testemunha da
   ausência de importador.
4. WHEN a suíte rodar após a remoção, THEN os 235 arquivos de teste existentes SHALL
   continuar passando com a mesma contagem de testes.
5. WHEN a cobertura for medida após a remoção, THEN ela SHALL ficar em **74,2% ± 0,3**
   pelo instrumento de COVW-02 — divergência maior significa que a lista está errada.

**Independent Test**: `git rm` dos 15 arquivos → `typecheck` + `build` + suíte verdes →
o instrumento local mede ~74,3%. Demonstrável sem escrever nenhum teste.

---

### P1: Instrumento local que prevê o número do painel ⭐ MVP

**User Story**: Como quem vai escrever os testes, quero saber **antes do MR** quanto o
painel vai marcar, para não descobrir no CI que ataquei os arquivos errados.

**Por que P1**: sem isto, todo o resto é trabalho às cegas — e o feedback só chega depois
de merge em `homolog`, que é de onde o CodePipeline do front dispara (merge em `develop`
não gera análise). O `text-summary` do vitest **não** responde à pergunta: ele imprime
linhas e ramos separados, enquanto a métrica do gate é a razão única
`(linhas cobertas + condições cobertas) / (linhas a cobrir + condições a cobrir)`.

**Calibração já medida nesta sessão** (worktree em `develop` @ `d624a7eb`, suíte completa,
137s):

| Fonte | Linhas | Ramos | Fórmula do Sonar |
| --- | ---: | ---: | ---: |
| `lcov.info`, **só `src/`** | 74,54% | 67,31% | **71,21%** |
| Painel sonarlab | 75,3% | 67,3% | **71,90%** |
| Desvio | | | **−0,69 ponto** |

⚠️ **O filtro `src/` não é detalhe — é a diferença entre prever e errar.** O `lcov.info`
gerado em `apps/web` inclui **67 arquivos de `packages/aira-ui/`** (1.504 elementos a
61,9%), porque o alias `@aira/ui` do `vitest.config.ts` resolve para
`node_modules/@aira/ui/src`. O Sonar **não** os vê: o scanner roda com working dir em
`apps/web` e `sonar.sources=src`. Medir com eles dentro dá **70,59%** — um viés de
−1,31 pt, quase o dobro do real, que faria toda a fila de trabalho ser dimensionada
para mais esforço do que o necessário.

O preditor é **conservador** (subestima em 0,69 pt), que é a direção segura. R2 está,
portanto, medido e fechado.

**Acceptance Criteria**:

1. WHEN o instrumento for executado sobre `apps/web/coverage/lcov.info`, THEN ele SHALL
   imprimir a cobertura pela **fórmula do Sonar** (`LF/LH` + `BRF/BRH` do lcov agregados
   num só quociente), não as duas métricas separadas.
2. WHEN o instrumento agregar os arquivos, THEN ele SHALL considerar **apenas os que
   começam com `src/`**, espelhando `sonar.sources=src`, e SHALL informar quantos ficaram
   de fora — silenciar isso é o erro que ele existe para impedir.
3. WHEN executado no `develop` limpo, THEN ele SHALL devolver **71,21% ± 0,1** —
   número já medido, que serve de teste do próprio instrumento.
4. WHEN o instrumento for executado, THEN ele SHALL também listar os N arquivos com mais
   elementos descobertos, para que a fila de trabalho se reordene sozinha a cada onda.
5. WHEN o instrumento reportar a meta, THEN ele SHALL usar **79,31% local** como
   equivalente a 80% no painel (80,0 − 0,69 de viés), e SHALL imprimir esse viés junto do
   número para que ele não vire folclore.

**Independent Test**: rodar o instrumento no `develop` limpo e obter 71,21%.

---

### P1: Onda A — tenants e os modais compartilhados ⭐ MVP

**User Story**: Como time do front, quero cobrir o cluster `features/tenants`, para
converter a área com pior cobertura absoluta em cobertura real.

**Por que P1**: `features/tenants` são 20 arquivos a **34,5%** — 959 elementos
descobertos, a maior concentração do projeto. São modais e painéis de formulário, o
tipo de código que a suíte atual já sabe testar (`CreateTenantModal.test.tsx` é o
molde: RTL + `userEvent` + `vi.mock` do hook de dados).

**Alvos medidos** (descobertos / cobertura atual):

| Descob. | Cob. | Arquivo |
| ---: | ---: | --- |
| 333 | 0,0% | `src/features/tenants/components/EditTenantInfoModal.tsx` (574 linhas) |
| 131 | 29,9% | `src/features/tenants/components/OperationsPanel.tsx` |
| 113 | 62,2% | `src/features/tenants/components/CreateTenantModal.tsx` (já tem teste — falta ramo) |
| 105 | 48,3% | `src/features/tenants/components/BulkInviteMembersModal.tsx` |
| 72 | 51,0% | `src/providers/TenantsProvider.tsx` |
| 49 | 0,0% | `src/features/tenants/components/TenantTokensPanel.tsx` |
| 34 | 0,0% | `src/features/tenants/components/ChangeTenantAvatarModal.tsx` |

**Acceptance Criteria**:

1. WHEN os testes da onda A estiverem escritos, THEN cada arquivo da tabela SHALL medir
   **≥ 75%** de cobertura combinada (linhas+ramos) pelo instrumento de COVW-02.
2. WHEN um teste for escrito, THEN ele SHALL exercitar pelo menos o caminho de **erro**
   e o de **estado vazio** além do caminho feliz — é onde vivem os ramos descobertos.
3. WHEN um teste precisar de dado remoto, THEN ele SHALL mockar o hook/serviço no limite
   do módulo (padrão de `CreateTenantModal.test.tsx`), nunca a `fetch` global.
4. WHEN a onda A fechar, THEN a cobertura global SHALL estar em **≥ 76,4% local**
   (≈ 77,1% no painel), partindo dos 73,56% pós-purga.

**Independent Test**: `pnpm --filter web run test:coverage` e conferir os 7 arquivos na
saída do instrumento.

---

### P1: Onda B — personas, grid e o gerador de PDF ⭐ MVP

**User Story**: Como time do front, quero cobrir o cluster de personas e o
`export-research-pdf`, porque é onde há mais elemento descoberto por hora de trabalho.

**Por que P1**: `src/lib/export-research-pdf.ts` tem **246 descobertos a 16,9%** e é,
em quase toda a sua extensão, **função pura que devolve string de HTML**
(`buildCoverHtml`, `buildSinteseHtml`, `buildPieChartSVG`, `buildHBarChartSVG`,
`buildVBarChartSVG`, `buildDashboardHtml`, `buildFieldGrid`, `buildPersonaBlock`,
`buildRespostasHtml`, `buildFooterHtml`, `docTitle`). Só `printHtml` e `runExport`
tocam `window.open`. É o melhor retorno da spec inteira. `use-persona-editing.ts` é
hook puro (104 descobertos a 0%), território de `renderHook`.

**Alvos medidos**:

| Descob. | Cob. | Arquivo |
| ---: | ---: | --- |
| 246 | 16,9% | `src/lib/export-research-pdf.ts` |
| 130 | 37,2% | `src/features/synthetic-users/components/SyntheticUsersGrid.tsx` |
| 107 | 0,0% | `src/components/shared/PersonaSectionEditModal.tsx` |
| 104 | 0,0% | `src/hooks/use-persona-editing.ts` |
| 98 | 0,0% | `src/features/synthetic-users/components/HomePersonasView.tsx` |
| 79 | 1,3% | `src/features/research/components/blocks/DemograficosBlock.tsx` |
| 75 | 34,8% | `src/features/synthetic-users/components/PersonaExplorerModal.tsx` |

**Acceptance Criteria**:

1. WHEN as funções puras de `export-research-pdf.ts` forem testadas, THEN cada uma SHALL
   ser exercitada com **dado presente e dado ausente** — os ramos descobertos ali são os
   `??`, `?.` e os blocos condicionais de seção vazia.
2. WHEN `printHtml`/`runExport` forem testados, THEN `window.open` SHALL ser stubbado e o
   caminho de **retorno `null`** (popup bloqueado) SHALL ter asserção própria.
3. WHEN `use-persona-editing.ts` for testado via `renderHook`, THEN o teste SHALL cobrir
   abrir, editar, salvar, cancelar e apagar — por seção **e** por persona inteira.
4. WHEN a onda B fechar, THEN a cobertura global SHALL estar em **≥ 79,3% local**
   (≈ **80,0% no painel** — em cima da linha). **Isso não é aprovação** — ver a
   aritmética abaixo.

**Independent Test**: idem onda A, sobre os 7 arquivos.

---

### P1: Onda C — o que efetivamente cruza os 80% ⭐ MVP

**User Story**: Como time do front, quero fechar a terceira onda, porque é ela — e não a
segunda — que leva o painel acima do corte.

**Por que P1 (e não P2, como a estimativa inicial sugeria)**: a conta com taxa de captura
realista de **75% por arquivo** põe purga + A + B em **80,01% no painel** — um centésimo
acima do corte. Isso não é margem, é sorteio: qualquer merge alheio em `homolog`, qualquer
arquivo que capture 70% em vez de 75%, e a análise volta reprovada. Promover C a MVP é o
que separa "passou" de "quase passou".

| Etapa | Elementos cobertos | Local | Painel (est.) |
| --- | ---: | ---: | ---: |
| Hoje | — | 71,21% | 71,90% |
| + purga (COVW-01) | 0 (remove 674 do denominador) | 73,56% | ~74,25% |
| + onda A (764 atacados × 75%) | +573 | 76,38% | ~77,07% |
| + onda B (800 × 75%) | +600 | 79,32% | **~80,01% ⚠️ sorteio** |
| + onda C (786 × 75%) | +590 | **82,21%** | **~82,90% ✅** |

Números em elementos do `lcov` restrito a `src/` — a mesma régua do instrumento, não a
contagem do painel (que difere um pouco na definição de ramo).

**Alvos medidos**:

| Descob. | Cob. | Arquivo |
| ---: | ---: | --- |
| 132 | 0,0% | `src/features/auth/ForgotPasswordView.tsx` |
| 107 | 58,5% | `src/features/users/UsersView.tsx` |
| 102 | 67,0% | `src/features/aira-squad/components/OpportunityCommitteeReadout.tsx` |
| 95 | 16,7% | `src/features/aira-squad/library/LibrarySessions.tsx` |
| 78 | 61,8% | `src/features/aira-squad/library/SquadSessionsActivity.tsx` |
| 77 | 71,3% | `src/features/research/ResearchView.tsx` |
| 68 | 48,9% | `src/features/users/components/GroupQuestionsPanel.tsx` |
| 62 | 6,1% | `src/features/admin/hooks/use-global-audit.ts` |
| 57 | 0,0% | `src/features/admin/hooks/use-internal-audit.ts` |
| 52 | 0,0% | `src/features/research/components/RespostasView.tsx` |

**Acceptance Criteria**:

1. WHEN a onda C fechar, THEN a cobertura global SHALL estar em **≥ 81,0% local**
   (≈ 81,7% no painel) — 79,31% seria o equivalente exato de 80%, e terminar ali seria
   repetir o erro da onda B em escala maior.
2. WHEN a fila for reordenada pelo instrumento a cada onda, THEN os alvos SHALL ser
   relidos da medição corrente — esta tabela é o retrato de 04/08, não um contrato.
3. WHEN a taxa de captura real de uma onda ficar abaixo de 75%, THEN a onda seguinte
   SHALL ser redimensionada pela taxa **medida**, não pela estimada.
4. WHEN, após a análise em `homolog`, o painel ficar entre 78% e 80%, THEN uma onda D
   SHALL ser aberta a partir da fila reordenada — o critério de pronto é o painel, não
   o número de ondas executadas.

**Independent Test**: instrumento local ≥ 81,3%.

---

### P2: Fechar os 2 erros não tratados que já deixam a suíte em exit 1

**User Story**: Como time, quero que `test:coverage` saia com código 0 quando tudo passa,
para que a trava de regressão de COVW-06 signifique alguma coisa.

**Por que P2**: medido nesta sessão — **235 arquivos e 2.510 testes passam**, e mesmo
assim o comando **sai com código 1**, por 2 *unhandled errors* de
`scrollIntoView`/`EditorView.dispatch` (prosemirror sob jsdom) originados em
`src/features/workspaces/components/SlashEditor.handle.test.tsx`. Consequências reais:

- o `|| echo "[buildspec] AVISO: coverage/lcov.info NAO foi gerado..."` do buildspec
  **dispara em toda build**, o que torna o aviso ruído permanente e uma falha de verdade
  indistinguível dele;
- um limiar de cobertura (COVW-06) não muda nada enquanto o exit code já é 1 por
  outro motivo.

A cobertura em si não é afetada: `reportOnFailure: true` grava o `lcov.info` mesmo assim
— é por isso que o painel tem 71,9% e não 0%.

**Acceptance Criteria**:

1. WHEN `pnpm --filter web run test:coverage` rodar com a suíte inteira verde, THEN o
   processo SHALL sair com **código 0**.
2. WHEN o stub de `scrollIntoView` for adicionado, THEN ele SHALL viver em
   `src/test/setup.ts` (harness já existente), não em teste individual.
3. WHEN a correção for aplicada, THEN os 2.510 testes SHALL continuar passando, sem
   `skip` novo.

**Independent Test**: rodar o comando e conferir `echo $?` = 0.

---

### P2: Trava contra regressão

**User Story**: Como time, quero que uma queda de cobertura falhe **na máquina de quem
escreveu o código**, não três merges depois no painel.

**Por que P2**: o buildspec do front roda `test:coverage` de forma deliberadamente
**não bloqueante** (`|| echo AVISO`), e a análise só dispara de `homolog`. Sem uma trava
local, o sinal de regressão chega tarde e sem dono.

**Acceptance Criteria**:

1. WHEN `vitest.config.ts` declarar `coverage.thresholds`, THEN o valor SHALL ser o
   medido ao fim da onda C **menos 1 ponto**, e SHALL ser comentado com a data e o motivo
   do número (convenção de comentário já vigente no arquivo).
2. WHEN a cobertura cair abaixo do limiar, THEN `pnpm --filter web run test:coverage`
   SHALL sair com código diferente de zero.
3. WHEN o limiar quebrar o build do CI, THEN ele SHALL continuar **não bloqueante** —
   o `|| echo AVISO` do buildspec permanece intocado nesta spec.

**Independent Test**: baixar o limiar artificialmente e ver o comando falhar.

---

### P3: Devolver o `sonar.qualitygate.wait` ao buildspec

**User Story**: Como tech lead, quero que o gate volte a poder derrubar o build do front,
agora que ele está verde.

**Por que P3**: é decisão de política de deploy, não de cobertura. Só faz sentido depois
de o gate ficar verde e **permanecer** verde por mais de uma análise.

**Acceptance Criteria**:

1. WHEN o gate estiver OK em duas análises consecutivas do `homolog`, THEN a
   reintrodução SHALL ser proposta como mudança própria, com a nota do
   `sonar-project.properties` ("NOTA — `sonar.qualitygate.wait` está DELIBERADAMENTE
   ausente") atualizada no mesmo commit.

---

## Edge Cases

- WHEN um arquivo da lista de código morto for exportado por um barril (`index.ts`) sem
  ser consumido, THEN ele SHALL ser tratado como morto **e** o barril SHALL ser ajustado
  no mesmo commit — senão o `build` quebra.
- WHEN um teste novo importar um módulo até então nunca importado, THEN esse módulo entra
  no relatório do v8 e a cobertura global pode **cair** — o `include: ["src/**/*.{ts,tsx}"]`
  do `vitest.config.ts` já neutraliza isso (todo arquivo entra como 0% mesmo sem teste),
  mas o efeito SHALL ser verificado, não presumido.
- WHEN a suíte falhar no CI, THEN o buildspec publica a análise **sem cobertura** e o
  painel marca 0,0% — o `reportOnFailure: true` do vitest mitiga, mas suíte vermelha em
  `homolog` SHALL ser tratada como incidente de gate, não como flakiness.
- WHEN um teste usar `userEvent` sob timer falso, THEN ele SHALL travar até o timeout —
  padrão conhecido nesta suíte; usar `advanceTimers` ou não falsificar o timer.
- WHEN um teste depender de `waitFor` com espera maior que 1s, THEN o timeout padrão do
  RTL SHALL ser elevado explicitamente (o buildspec já roda com `--testTimeout=30000`).
- WHEN um arquivo alvo passar de 0% para >0% mas com **ramos** ainda descobertos, THEN o
  ganho medido SHALL ser menor que o esperado pela contagem de linhas — 43% do denominador
  são condições.

---

## Requirement Traceability

| ID | Story | Fase | Status |
| --- | --- | --- | --- |
| COVW-01 | P1: Remover código morto (15 arquivos) | Tasks | Pending |
| COVW-02 | P1: Instrumento de medição local (calibrado: −1,31 pt) | Tasks | Pending |
| COVW-03 | P1: Onda A — tenants + modais (7 arquivos, 837 desc.) | Tasks | Pending |
| COVW-04 | P1: Onda B — personas + PDF (7 arquivos, 839 desc.) | Tasks | Pending |
| COVW-05 | P1: Onda C — cruzar os 80% (10 arquivos, 830 desc.) | Tasks | Pending |
| COVW-06 | P2: Trava de regressão (`coverage.thresholds`) | Tasks | Pending |
| COVW-07 | P1: Verificação no gate remoto (via `homolog`) | Tasks | Pending |
| COVW-08 | P3: Devolver `sonar.qualitygate.wait` | — | Pending |
| COVW-09 | Exclusão de cobertura nova, **se e somente se** justificada por código de terceiro sem lógica própria | — | Pending |
| COVW-10 | P2: Zerar os 2 *unhandled errors* que já deixam `test:coverage` em exit 1 | Tasks | Pending |

**Coverage:** 10 requisitos, 0 mapeados para tasks (fase Tasks ainda não executada).
**Dependências:** COVW-02 precede todas as ondas (é o instrumento de medida);
COVW-01 precede A/B/C (muda o denominador); COVW-10 precede COVW-06 (limiar só faz
sentido com exit code confiável); COVW-07 depende de A+B+C e de merge em `homolog`.

---

## Success Criteria

- [ ] `coverage` ≥ **80,0%** no sonarlab para `Aira-Platform-Dev-Frontend` — verificado
      pela API (`/api/measures/component?metricKeys=coverage`), não pelo painel
- [ ] `qualitygates/project_status` devolve **`status: OK`**
- [ ] `new_coverage` ≥ 80% e as outras 12 condições seguem OK na mesma análise
- [ ] Instrumento local prevê o número do painel com desvio ≤ 2 pontos
- [ ] `pnpm --filter web run test:coverage` com **exit code 0**, sem teste `skip`/`only`
      novo, e sem queda na contagem de 2.510 testes
- [ ] `pnpm --filter web run typecheck` e `build` verdes após a purga
- [ ] Nenhuma exclusão nova em `sonar.coverage.exclusions` sem justificativa escrita no
      próprio `sonar-project.properties`

---

## Riscos

**R1 — O veredito só existe em `homolog`.** Os 6 CodePipelines disparam de `homolog`;
merge em `develop` **não** gera análise no Sonar. Fechar COVW-07 exige merge até
`homolog`, e o ciclo de feedback é de uma análise por merge. É o principal custo de
calendário desta spec.

**R2 — Contagem de ramo do v8 ≠ condição do Sonar. ✅ MEDIDO E FECHADO.** O viés é de
**−0,69 ponto** (local 71,21% × painel 71,90%), na direção conservadora — **desde que o
lcov seja filtrado para `src/`**. Sem o filtro, o mesmo cálculo dá −1,31 pt, e a primeira
versão desta spec trazia esse número errado: os 67 arquivos de `packages/aira-ui/` que o
vitest instrumenta pelo alias `@aira/ui` não existem para o Sonar. Ressalva que permanece:
é **um** ponto de calibração, tratado como aditivo por falta de evidência contrária. A
onda A produz o segundo — se divergir em mais de 0,5 ponto, refazer a conversão antes da
onda C.

**R3 — A tabela de alvos envelhece.** Todo alvo aqui é do retrato de 04/08 21:37.
Qualquer merge em `homolog` no meio do caminho move os números. Por isso COVW-02 exige
que a fila seja **reordenada pela medição corrente** a cada onda.

**R4 — Achado colateral: `pnpm-lock.yaml` fora de sincronia.** Medido nesta sessão:
`pnpm install --frozen-lockfile` na raiz falha com `ERR_PNPM_OUTDATED_LOCKFILE` —
`apps/api-app/package.json` declara `@vitest/coverage-v8` e o lockfile não. **Não afeta
o front** (`apps/web/buildspec.yml` e `apps/web/Dockerfile` usam
`--frozen-lockfile=false`), mas `apps/api-app/Dockerfile` e `apps/api-gateway/Dockerfile`
usam `--frozen-lockfile` puro e devem estar quebrando. Fora do escopo; reportado para
tratamento próprio.
