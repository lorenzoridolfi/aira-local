# Cobertura de testes do `apps/web` — de 56% a 85%

> Spec escrita do zero a partir da medição direta da API do `sonarlab` (User Token) e da
> execução local da suíte em 2026-08-03. Não deriva de nenhuma spec anterior.

## Problem Statement

O quality gate do projeto `Aira-Platform-Dev-Frontend` está em **ERROR por uma única condição**:
`coverage` = **56,0%** contra um limite de **80%**. As outras 13 condições estão verdes, inclusive
`new_coverage` (84,8%) — ou seja, **o código novo já vem coberto; o buraco é dívida acumulada**.

Enquanto a condição estiver vermelha o gate do front não pode voltar a ser bloqueante, e o Sonar do
`apps/web` segue sendo um painel que ninguém pode usar como sinal de regressão: ele já está
vermelho, então nada o deixa "mais vermelho".

## Medição de partida (2026-08-03)

| Grandeza | Valor |
| --- | ---: |
| `coverage` no painel | **56,0%** |
| Denominador | **22.796** unidades (13.095 linhas + 9.701 condições) |
| Unidades cobertas | 12.776 |
| Unidades **não** cobertas | **10.020** |
| Suíte local | 182 arquivos / 1.484 testes, **zero falhas** |
| Cobertura local (`vitest run --coverage`) | **56,35%** statements · 52,13% branches · 58,28% lines |

⭐ **O número local prevê o do painel** (56,35% × 56,0%; branches 52,13% × 52,4%; lines 58,28% ×
58,8%). Isso é o que torna esta spec executável: cada tarefa se mede em ~80 s localmente, sem
depender de merge em `homolog` nem do CodeBuild. A convergência não é acidente — o `coverage.exclude`
do `vitest.config.ts` foi escrito para espelhar `sonar.coverage.exclusions`. **Quebrar esse espelho
quebra a capacidade de medir**, e essa é a razão de D3 abaixo não ser só uma questão de ética de
métrica.

### Composição do buraco — 216 arquivos a 0%

| Situação | Arquivos | Gap |
| --- | ---: | ---: |
| Código **morto** (zero imports em produção e em teste) | 15 | 691 |
| Vivo, mas **mockado** justamente nos testes que o renderizariam | 42 | 2.531 |
| Vivo, sem teste algum | 57 | 1.593 |
| _(demais arquivos a 0%, gap pequeno)_ | 102 | — |

⭐ **A categoria "mockado" é a descoberta que muda o plano.** Arquivos como `PromptBar.tsx` (132 un.)
são usados em produção e aparecem em vários testes — sempre atrás de `vi.mock`, porque são pesados
(Tiptap, slash commands, WebSocket). O mock é a decisão certa para o teste do consumidor e **não deve
ser desfeito**: destravá-lo tornaria os testes de `HomeView`/`ChatView` lentos e frágeis sem cobrir o
componente com asserção de comportamento próprio. A cobertura destes 42 arquivos vem de **teste
direto e dedicado**, nunca de remover o `vi.mock` do consumidor.

## Decisões que já foram tomadas (usuário, 2026-08-03)

| ID | Decisão | Consequência assumida |
| --- | --- | --- |
| **D1** | Meta = **85%**, não os 80% do gate | +6.601 unidades a cobrir = **65,9% de todo o gap** |
| **D2** | **Não deletar** código morto | As 691 unidades mortas permanecem no denominador e **precisam ser testadas** |
| **D3** | **Proibido** mexer em `sonar.coverage.exclusions` | 100% do ganho vem de teste real; denominador congelado em 22.796 |
| **D4** | Reintroduzir `sonar.qualitygate.wait` na última tarefa | O gate volta a **bloquear o deploy do front** |

⚠️ **D2 tem um preço concreto e concentrado:** `features/knowledge/KnowledgeExplorer.tsx` é **o maior
buraco isolado do projeto — 417 unidades, 0% — e não é importado por nenhum arquivo**, nem de produção
nem de teste. Sob D2 ele não sai da base, então precisa de uma suíte completa escrita contra código
que hoje não roda em lugar nenhum. Sozinho, ele é **6,3% da meta inteira**. Isso está aceito e
planejado — fica registrado porque é a linha da spec com pior relação custo/valor de produto, e
reverter D2 é a alavanca mais barata disponível se o esforço apertar.

## Goals

- [ ] `coverage` do `Aira-Platform-Dev-Frontend` ≥ **85,0%** no painel do `sonarlab` (de 56,0%)
- [ ] Quality gate do projeto em **OK** — as 14 condições verdes simultaneamente
- [ ] Suíte segue **verde**, sem teste existente removido, pulado ou enfraquecido
- [ ] `sonar.qualitygate.wait` de volta ao `sonar-project.properties`, protegendo contra regressão

## Out of Scope

| Item | Razão |
| --- | --- |
| `apps/web/packages/aira-ui` e `aira-design-tokens` | **Não estão na análise.** `sonar.sources=src` com o scanner rodando em `apps/web` mede só `apps/web/src`. `aira-ui` tem 294 arquivos e **zero testes**: incluí-lo **derrubaria** a cobertura, não ajudaria. Testá-lo é feature própria. |
| `packages/` da raiz (`eslint-config`, `shared-types`, `tsconfig`) | Fora da análise e sem lógica executável — são config e declarações de tipo. |
| Deletar código morto | Vetado por **D2**. |
| Alterar `sonar.coverage.exclusions` / `sonar.exclusions` | Vetado por **D3**. |
| Refatorar código de produção para "ficar testável" | Só quando o teste for **impossível** sem isso, e com justificativa por escrito na tarefa. Refatoração ampla é outra feature e traria risco de regressão funcional a uma entrega que deveria ser aditiva. |
| Corrigir outras condições do gate | Já estão verdes (13/14). Esta spec só não pode **regredi-las**. |
| Testes E2E / Playwright | A métrica lê `coverage/lcov.info` do vitest. E2E não alimenta o denominador. |

---

## User Stories

As ondas P1 são **independentes entre si** e ordenadas por gap. Cada uma é demoável sozinha: roda-se
`pnpm test:coverage` e compara-se o delta da área contra o valor de partida registrado.

### P1: Onda 1 — `features/settings` ⭐ MVP

**User Story**: Como responsável pela qualidade do front, quero a área de configurações coberta por
teste, para eliminar o maior bolsão único de código não exercitado da aplicação.

**Por que P1**: 16 arquivos, **gap 1.487** — a maior concentração do projeto. Contém dois bolsões
quase intocados: `components/uso-global` (**0,0%**, 330 un.) e `components/email-sends` (**7,8%**,
285 un.).

**Acceptance Criteria**:

1. WHEN a suíte rodar com cobertura THEN `src/features/settings` SHALL apresentar cobertura ≥ 85%
   (partida: 34,9%)
2. WHEN um arquivo desta onda for coberto THEN o teste SHALL asseverar **comportamento observável**
   (o que o usuário vê, o que a função devolve, qual request sai), nunca apenas montar o componente
   para percorrer linhas
3. WHEN um componente for pesado a ponto de exigir `vi.mock` nos consumidores THEN ele SHALL receber
   arquivo de teste **próprio**, e os `vi.mock` dos consumidores SHALL permanecer intactos
4. WHEN a onda terminar THEN a suíte SHALL seguir com **zero falhas** e nenhum ID de teste
   pré-existente SHALL ter desaparecido

**Independent Test**: `pnpm -C apps/web test:coverage` e conferir a linha de `features/settings` no
relatório contra 34,9%.

---

### P1: Onda 2 — `features/workspaces`

**User Story**: Como responsável pela qualidade do front, quero a área de workspaces coberta, por ser
a de maior número de arquivos descobertos.

**Por que P1**: 23 arquivos, **gap 1.361**. É a área com mais arquivos "vivos, mockados" — inclui
`PromptBar.tsx`, `KnowledgePanel.tsx` e os hooks de WebSocket/SSE (`use-workspace-websocket`,
`use-document-sse`, `use-chat-websocket`), todos a 0%.

**Acceptance Criteria**:

1. WHEN a suíte rodar THEN `src/features/workspaces` SHALL apresentar cobertura ≥ 85% (partida: 47,2%)
2. WHEN um hook de WebSocket/SSE for testado THEN o teste SHALL exercitar **abertura, mensagem, erro e
   cleanup no unmount** — o cleanup é o caminho que mais quebra em produção e o que menos aparece em
   teste feliz
3. WHEN `PromptBar` receber teste próprio THEN os `vi.mock("@/features/workspaces/components/PromptBar")`
   de `HomeView.test.tsx` e `ChatView.test.tsx` SHALL continuar existindo e passando

**Independent Test**: delta de `features/workspaces` no relatório de cobertura.

---

### P1: Onda 3 — `features/aira-squad` + `features/review`

**User Story**: Como responsável pela qualidade do front, quero as telas de squad e de revisão de
atributos cobertas.

**Por que P1**: 17 arquivos, **gap 1.341**. `aira-squad` já está em 78,3% — é a área mais perto do
alvo, e o gap se concentra em poucos arquivos grandes (`CanvasView.tsx` 240 un., `CanvasHeader.tsx`
69 un. a 0%, `SquadCreationChat.tsx` 95 un. a 0%). `review` está em 42,0%.

**Acceptance Criteria**:

1. WHEN a suíte rodar THEN `src/features/aira-squad` SHALL apresentar cobertura ≥ 88% (partida: 78,3%)
2. WHEN a suíte rodar THEN `src/features/review` SHALL apresentar cobertura ≥ 85% (partida: 42,0%)
3. WHEN um teste desta onda tocar em SSE THEN ele SHALL distinguir **fim de stream** de **conclusão
   com sucesso** — encerrar o stream sem evento de conclusão é falha, não sucesso

**Independent Test**: delta das duas áreas no relatório.

---

### P1: Onda 4 — `features/tenants` + `features/knowledge`

**User Story**: Como responsável pela qualidade do front, quero as telas de clientes e a de biblioteca
cobertas.

**Por que P1**: 9 arquivos, **gap 1.288**. Concentração extrema: `EditTenantInfoModal.tsx` (333 un.,
0%, vivo e mockado) e `KnowledgeExplorer.tsx` (**417 un., 0%, código morto preservado por D2**) somam
750 das 1.288 unidades.

**Acceptance Criteria**:

1. WHEN a suíte rodar THEN `src/features/tenants` SHALL apresentar cobertura ≥ 85% (partida: 34,3%)
2. WHEN a suíte rodar THEN `src/features/knowledge` SHALL apresentar cobertura ≥ 85% (partida: 19,2%)
3. WHEN o teste de `KnowledgeExplorer.tsx` for escrito THEN ele SHALL registrar em comentário de
   cabeçalho que o componente **não é importado por nenhum arquivo de produção**, para que quem ler
   depois não infira uso a partir da existência do teste

**Independent Test**: delta das duas áreas no relatório.

---

### P1: Onda 5 — `components/shared` + `synthetic-users` + `research` + `users`

**User Story**: Como responsável pela qualidade do front, quero os componentes compartilhados e as
telas de personas/pesquisa cobertos.

**Por que P1**: 16 arquivos, **gap 1.101**. `components/shared` (50,2%) é código reaproveitado por
várias features — cobri-lo tem efeito indireto na estabilidade das outras ondas.

**Acceptance Criteria**:

1. WHEN a suíte rodar THEN `src/components/shared` SHALL apresentar cobertura ≥ 85% (partida: 50,2%)
2. WHEN a suíte rodar THEN `src/features/synthetic-users`, `src/features/research` e
   `src/features/users` SHALL cada uma apresentar cobertura ≥ 85%

**Independent Test**: delta das quatro áreas no relatório.

---

### P1: Onda 6 — `lib` + `admin` + `auth` + `hooks` + `providers` + `quali-research`

**User Story**: Como responsável pela qualidade do front, quero a camada transversal (lib, hooks,
providers, auth) coberta, fechando a meta.

**Por que P1**: 12 arquivos, **gap 939**. Inclui `lib/export-research-pdf.ts` (246 un., 16,9% — o
maior arquivo de lógica pura descoberto, e o de teste mais barato por não ter árvore de componente),
`features/auth` (17,7%) e os providers `TenantsProvider`/`ReviewContext`/`AuthProvider`.

**Acceptance Criteria**:

1. WHEN a suíte rodar THEN `src/lib`, `src/hooks`, `src/providers`, `src/features/auth`,
   `src/features/admin` e `src/features/quali-research` SHALL cada uma apresentar cobertura ≥ 85%
2. WHEN esta onda encerrar THEN a cobertura **global** medida localmente SHALL ser ≥ 85,0%

**Independent Test**: `pnpm -C apps/web test:coverage` — a linha de statements do sumário.

---

### P2: Gate bloqueante de volta

**User Story**: Como responsável pelo pipeline, quero o `sonar.qualitygate.wait` de volta, para que
uma queda futura de cobertura seja barrada no CI em vez de descoberta meses depois.

**Por que P2**: só faz sentido depois de as 14 condições estarem verdes — reintroduzi-lo antes
travaria o deploy do front imediatamente (**D4**).

**Acceptance Criteria**:

1. WHEN o painel confirmar `coverage` ≥ 85% e gate **OK** pós-merge THEN
   `sonar.qualitygate.wait=true` SHALL ser adicionado ao `apps/web/sonar-project.properties`
2. WHEN o `wait` for adicionado THEN o comentário existente que registra a ausência deliberada SHALL
   ser substituído por um que registre a data e a condição que autorizou o retorno
3. WHEN o gate reprovar após esta mudança THEN a fase BUILD do CodeBuild `FRONTEND` SHALL falhar —
   e isso é o comportamento pretendido, não regressão

**Independent Test**: build do `FRONTEND` no CodeBuild concluindo verde com o `wait` ativo.

---

### P2: `TESTING.md` refletindo a suíte real

**User Story**: Como pessoa que vai escrever teste neste repo, quero a documentação de testes
correspondendo ao que existe, para não planejar contra números falsos.

**Por que P2**: o `TESTING.md` do web declara **136 arquivos / 788 testes**; o real medido hoje é
**182 / 1.484**, e ao fim desta spec será substancialmente maior. Documento errado é pior que ausente
porque é citado com confiança.

**Acceptance Criteria**:

1. WHEN as ondas P1 encerrarem THEN `TESTING.md` SHALL registrar a contagem real de arquivos e testes,
   a cobertura de partida e a de chegada, e a data da medição
2. WHEN o documento for atualizado THEN ele SHALL registrar a convenção de **teste direto para
   componente mockado** estabelecida na Onda 2

---

### P3: Guarda local contra regressão silenciosa

**User Story**: Como pessoa desenvolvedora, quero que uma queda de cobertura falhe na minha máquina,
para não descobrir o problema só no CI.

**Por que P3**: valor real, mas o gate remoto (P2) já cobre o caso crítico. É conveniência.

**Acceptance Criteria**:

1. WHEN `pnpm test:coverage` rodar e a cobertura global cair abaixo de **85%** THEN o comando SHALL
   sair com código diferente de zero
2. WHEN o limiar for configurado THEN ele SHALL viver em `vitest.config.ts`
   (`coverage.thresholds`), não em script paralelo que possa divergir do que o Sonar mede

---

## Edge Cases

- WHEN um teste for escrito só para percorrer linhas, sem asserção sobre comportamento observável
  THEN a tarefa SHALL ser rejeitada na revisão — cobertura sem asserção sobe a métrica e não protege
  nada, e é indistinguível de fraude para quem lê o painel depois
- WHEN a cobertura de uma área subir porque um teste existente foi enfraquecido, pulado (`.skip`) ou
  removido THEN a onda SHALL ser considerada reprovada
- WHEN um arquivo exigir refatoração de produção para ser testável THEN a tarefa SHALL parar e
  reportar, em vez de refatorar por conta própria — mudança de produção nesta spec é exceção
  justificada, não rotina
- WHEN a eficiência real ficar abaixo de 88% por arquivo THEN o inventário SHALL ser estendido com os
  próximos arquivos do ranking, e **não** compensado com exclusão (**D3**)
- WHEN `new_coverage` (hoje 84,8%, condição **verde**) cair abaixo de 80% THEN a entrega SHALL ser
  bloqueada — fechar dívida velha não pode abrir dívida nova
- WHEN a suíte ficar lenta a ponto de estourar timeout sob carga THEN o diagnóstico SHALL começar por
  `uptime` e por reexecução com `--testTimeout` elevado, antes de acusar qualquer teste de flaky
- WHEN um arquivo do inventário tiver sumido do working tree (renomeado desde a análise) THEN a
  tarefa SHALL reportar a divergência em vez de recriar o arquivo

---

## Requirement Traceability

| ID | Story | Gap alvo | Fase | Status |
| --- | --- | ---: | --- | --- |
| COV-01 | P1: Onda 1 — settings | 1.487 | Execute | ✅ **Verificado** |
| COV-02 | P1: Onda 2 — workspaces | 1.361 | Execute | 🔄 **3 de 8** |
| COV-03 | P1: Onda 3 — aira-squad + review | 1.341 | Tasks | Pending |
| COV-04 | P1: Onda 4 — tenants + knowledge | 1.288 | Tasks | Pending |
| COV-05 | P1: Onda 5 — shared + personas + research + users | 1.101 | Tasks | Pending |
| COV-06 | P1: Onda 6 — lib + admin + auth + hooks + providers | 939 | Tasks | Pending |
| COV-07 | P1: suíte verde, nenhum teste pré-existente perdido | — | Execute | 🔄 **Em dia** — 1.863 testes, zero falhas, zero IDs perdidos em 9/9 gates |
| COV-08 | P2: `sonar.qualitygate.wait` reintroduzido | — | Tasks | Pending |
| COV-09 | P2: `TESTING.md` atualizada | — | Tasks | Pending |
| COV-10 | P3: `coverage.thresholds` local | — | Tasks | Pending |

**Soma dos gaps das ondas P1: 7.517 unidades em 93 arquivos** — inventário em
[`inventario.md`](./inventario.md).

⭐ **Reprojeção após a medição da T1.M (eficiência real 93,5%, contra 88% presumidos):** o escopo cai
para **7.060 unidades em 81 arquivos**. A Onda 1 fechou **1.487 unidades — 22,5% da meta — com 16
deles**; restam **67 arquivos fora de `settings`, gap 5.678**.

---

## Progresso medido

| Marco | Cobertura global (linhas+condições) | Suíte |
| --- | ---: | ---: |
| Partida | 55,4% | 1.484 |
| Fim da Fase 0 (fundação) | 55,4% | 1.501 |
| **Fim da Onda 1** | **61,65%** | **1.863** |
| Onda 2 — 3 de 8 tarefas | **64,33%** | **2.086** |
| Meta | 85,0% | — |

**Área `features/settings`: 34,9% → 82,2%.**

### Defeitos de produção encontrados — caracterizados, não corrigidos

Produção está fora do escopo desta spec (nenhuma tarefa altera código de produção). Os dois têm
testes que fixam o comportamento **atual**, para que a correção futura quebre o arquivo de propósito
em vez de passar despercebida.

| Onde | Defeito |
| --- | --- |
| `MembersList.tsx` | O **"desfazer"** da desativação persiste `desativar` de novo em vez de reativar. O `onClick` entregue ao toast capturou o `members` do render anterior; a segunda passagem recalcula `isDeactivating = true`. Medido: `onDeactivate` 2×, `onReactivate` 0×. A linha volta a ativa **na tela** (o `setMembers` lê o estado corrente), então a UI diz que desfez e a persistência diz o contrário. |
| `use-document-sse.ts` | **O backoff exponencial nunca engata** — o atraso é sempre 1.000 ms. `connect()` zera o contador a cada *tentativa* (l.54), e o SSE não tem evento de "abriu" para distinguir tentativa de sucesso. `RECONNECT_MAX_MS` e o `2 ** attempt` são código morto. O `use-workspace-websocket` zera dentro de `ws.onopen` (l.64) e ali o backoff funciona. Efeito: servidor fora do ar recebe uma tentativa por segundo, de cada aba aberta. |
| `use-knowledge-uploads.ts` | **`retryUpload` não reenvia o arquivo.** Atribui `rowToRetry` dentro do updater de `setUploadRows` e lê a variável na linha seguinte; o React não executa o updater ali, a guarda dispara e a função sai sem fazer nada. A linha volta a "enviando" — efeito do próprio updater no render seguinte — então o usuário vê o que parece um reenvio começando, mas nenhum byte sobe. |
| `use-settings-navigation.ts` | Os **três redirects de deeplink legado** (`?tenantId=`, `?clienteId=`, `?mjvTeam=mjv`) são anulados pelo effect de normalização de tab, que roda no mesmo commit e navega depois. Trajeto medido: `["/settings?tenantId=t-42", "/settings/dashboard"]` — a rota do cliente nunca é visitada. O comentário no fonte confia na ordem de **declaração** dos effects; ela não protege, porque todos rodam antes de qualquer re-render. |

---

## Aritmética da meta (e a folga que não existe)

```
denominador congelado (D3) .............. 22.796 unidades
cobertas hoje ........................... 12.776  (56,0%)
necessário para 85% ..................... 19.377
a cobrir ................................ +6.601  ← 65,9% de TODO o gap do projeto
```

A 88% de eficiência por arquivo (valor plausível para componente React: guardas defensivas e ramos de
erro sempre sobram), é preciso **atacar 7.501 unidades de gap = 93 arquivos**. A sensibilidade a essa
premissa é alta e precisa ser vigiada onda a onda:

| Eficiência real por arquivo | Arquivos necessários |
| ---: | ---: |
| 95% | 78 |
| 90% | 88 |
| **88% (premissa)** | **93** |
| 85% | 101 |

⚠️ **A premissa de 88% é a maior incerteza desta spec.** Ela não vem de medição — vem de estimativa.
A Onda 1 é a que a valida: ao fim dela, dividir o ganho real de unidades pelo gap atacado dá a
eficiência verdadeira. Se vier abaixo de 88%, o inventário estende pelo ranking (a lista tem 481
arquivos; o 94º em diante existe) e **o escopo cresce** — sob D3 não há outra saída.

---

## Success Criteria

- [ ] `coverage` ≥ **85,0%** no `sonarlab`, medido pela API após merge em `homolog`
- [ ] `qualitygates/project_status` do projeto = **OK**, 14 de 14 condições
- [ ] `new_coverage` ≥ 80% (não regredida a partir dos 84,8% atuais)
- [ ] `pnpm -C apps/web test:coverage` com **zero falhas** e ≥ 85,0% em statements
- [ ] **Zero** linhas adicionadas a `sonar.coverage.exclusions` (D3) e **zero** arquivos deletados (D2)
- [ ] Diff de IDs de teste contra a baseline de 1.484: nenhum ID pré-existente ausente
- [ ] `sonar.qualitygate.wait=true` no properties, com build do `FRONTEND` verde depois disso
