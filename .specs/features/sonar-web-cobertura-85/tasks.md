# Cobertura do `apps/web` — Tasks

**Design**: [`design.md`](./design.md) · **Spec**: [`spec.md`](./spec.md) · **Inventário**: [`inventario.md`](./inventario.md)
**Status**: Draft

**59 tarefas**: 3 de fundação · 51 de teste · 5 de fechamento.

---

## Baseline e gates (medidos em 2026-08-03/04, não presumidos)

| Grandeza | Valor |
| --- | --- |
| Suíte | **182 arquivos / 1.484 testes, zero falhas** |
| Cobertura local | **56,35%** statements (painel: 56,0%) |
| `pnpm -C apps/web typecheck` | ✅ `tsc --noEmit`, exit 0, limpo |
| `pnpm -C apps/web lint` | ⛔ **quebrado**: `sh: eslint: command not found` |

⚠️ **O gate "Build" do `TESTING.md` (`pnpm test && pnpm typecheck && pnpm lint`) não fecha no
`apps/web`** — o `eslint` não está instalado no workspace. O gate de fase desta spec é
`pnpm test:coverage && pnpm typecheck`, **sem lint**, e isso está registrado aqui para que ninguém
interprete a ausência como esquecimento. Consertar o `lint` é dívida conhecida, fora do escopo (a
spec veda mexer no que não é teste).

⚠️ **`typecheck` prova pouco neste projeto:** `apps/web` **não** tem `strictNullChecks`. Ele pega erro
de sintaxe e de assinatura, não erro de `null`. É gate de fumaça, não de correção.

### Comandos de gate

| Nível | Quando | Comando |
| --- | --- | --- |
| **Quick** | após cada tarefa de teste | `pnpm -C apps/web vitest run --testTimeout=30000` |
| **Wave** | ao fechar cada onda | `pnpm -C apps/web test:coverage` + cálculo de eficiência |
| **Build** | ao fechar a fase | `pnpm -C apps/web test:coverage && pnpm -C apps/web typecheck` |

⚠️⚠️ **`pnpm -C apps/web test` (= `vitest run`, sem flag) é FLAKY sob carga — não usar como gate.**
Medido na T0.3: com `load average 22`, `CreateWorkspaceModal.test.tsx` falhou em **5.016 ms**, o
`testTimeout` default de 5 s; o mesmo arquivo passou **23/23** com `--testTimeout=30000`, e não
importa nenhum arquivo alterado pela tarefa. O `test:coverage` já carrega `--testTimeout=30000` — o
`test` não. Por isso o gate quick acima leva a flag explícita, divergindo do `TESTING.md`, que manda
`pnpm test` cru.

⚠️⚠️ **`--testTimeout` NÃO estende o `waitFor`.** Medido na T1.2: `waitFor` tem timeout **próprio de
1 s**, independente do `testTimeout`. Sob CPU faminta o render assíncrono perde essa janela e o teste
falha com `<body><div /></body>` — DOM vazio, que parece bug de render e não é. A duração total do
teste aparece como 12.000 ms mesmo com o `waitFor` tendo desistido em 1.000 ms.

**Protocolo antes de acusar regressão** (já custou duas rodadas nesta spec):

1. `uptime` e `ps aux | sort -nrk3 | head` — na T1.2 o load era **22** e vinha do **Chrome (84% de
   CPU)**, não da suíte
2. Falha durando ~5.000 ms = `testTimeout`; DOM vazio com `waitFor` = a janela de 1 s
3. **Rodar duas vezes**: se o conjunto que falha **muda**, é carga. Medido: run7 = 10 falhas em 2
   arquivos; run8 = 7 falhas em 4 arquivos **diferentes**
4. Reexecutar os arquivos isolados (na T1.2: **15/15 passando**)
5. Conferir o diff de IDs — **zero perdidos** significa que nada sumiu, só oscilou
6. Só então investigar o diff do commit

⭐ **O sinal mais forte é histórico:** `CreateWorkspaceModal.test.tsx` já falhava assim na **T0.3**,
quando as únicas mudanças eram helpers em `src/test/`. Flakiness que precede o trabalho não é
regressão do trabalho.

⛔ **Nunca** acrescentar `--reporter=basic`: no vitest 4 a combinação aborta com `ERR_LOAD_URL` **e
sai com código 0** — suíte não roda, exit code mente.

---

## Contrato comum às 51 tarefas de teste

Todas as tarefas `T1.x`–`T6.x` compartilham este contrato. Ele está escrito **uma vez** de propósito:
51 cópias idênticas escondem a diferença real entre as tarefas, que é o arquivo, o arquétipo e o gap.

**Tools**: MCP `NONE` · Skill: `coding-guidelines` (a suíte tem convenção própria e forte)
**Tests**: `unit` — `web components` → Vitest jsdom (`*.test.tsx`); `web hooks/services` → Vitest
(`*.test.ts`). Fonte: matriz do `TESTING.md`.
**Gate**: `quick`
**`[P]`**: todas as tarefas **dentro de uma mesma onda** são paralelas. `TESTING.md` classifica `web`
como **Parallel-Safe: Sim** (jsdom isolado por arquivo) e nenhum par de tarefas escreve no mesmo
arquivo.

**Done when** (vale para todas):

- [ ] Arquivo de teste criado/estendido ao lado do fonte (`<Nome>.test.tsx` / `.test.ts`)
- [ ] Cada teste assere **comportamento observável** — o que o usuário vê, o que a função devolve,
      qual request sai. Montar componente sem asserção é reprovação, não cobertura
- [ ] Cobertura do(s) arquivo(s) alvo ≥ **88%** no relatório do v8
- [ ] `pnpm -C apps/web test` verde
- [ ] **Diff de IDs** contra a baseline de 1.484: nenhum ID pré-existente ausente (nunca comparar por
      contagem — ela sobe a cada tarefa)
- [ ] Nenhum `.skip`/`.only` introduzido; nenhum teste existente enfraquecido
- [ ] Nenhuma linha nova em `sonar.coverage.exclusions` nem em `coverage.exclude` (**D3**)
- [ ] Nenhum arquivo de produção deletado (**D2**)
- [ ] Alteração em código de produção: **nenhuma**, salvo impossibilidade de teste — e nesse caso a
      tarefa **para e reporta** em vez de refatorar

**Commit**: `test(web): cobre <alvo>` — um commit por tarefa.

---

## Plano de execução

```mermaid
graph TD
    T01[T0.1 fetch.ts] --> W1
    T02[T0.2 providers.tsx] --> W1
    T03[T0.3 transport.ts] --> W2
    W1[Onda 1 · settings<br/>9 tarefas P · gap 1.487] --> M1{T1.M<br/>eficiência real}
    M1 -->|≥88%| W2[Onda 2 · workspaces<br/>8 tarefas P · gap 1.394]
    M1 -->|<88%| REC[T1.R recalibrar<br/>inventário]
    REC --> W2
    W2 --> W3[Onda 3 · aira-squad+review<br/>9 tarefas P · gap 1.341]
    W3 --> W4[Onda 4 · tenants+knowledge<br/>8 tarefas P · gap 1.288]
    W4 --> W5[Onda 5 · shared+personas+research+users<br/>10 tarefas P · gap 1.068]
    W5 --> W6[Onda 6 · transversal<br/>7 tarefas P · gap 939]
    W6 --> T7[T7.1 medição global ≥85%]
    T7 --> T72[T7.2 TESTING.md]
    T7 --> T73[T7.3 coverage.thresholds]
    T72 --> T8[T8.1 merge + painel]
    T73 --> T8
    T8 --> T9[T8.2 qualitygate.wait]
```

**Por que as ondas são sequenciais entre si:** não é dependência de código — é o laço de medição. Cada
onda mede a eficiência real contra a premissa de 88%, e uma onda iniciada antes de a anterior ser
medida perde a chance de recalibrar o inventário. Dentro da onda, tudo é paralelo.

---

## Progresso

| Fase | Status | Medição |
| --- | --- | --- |
| **Fase 0 — Fundação** | ✅ **completa** (3/3) | suíte 1.484 → **1.501**, zero falhas, zero IDs perdidos; cobertura 56,35% → **56,36%**; denominador **inalterado em 13.972** |
| **Fase 1 — Onda 1 · settings** | ✅ **completa (9/9 + T1.M)** | cobertura global **55,4% → 61,65%** · suíte **1.501 → 1.863** · zero IDs perdidos |
| **Fase 2 — Onda 2 · workspaces** | ✅ **completa (8/8)** | cobertura global **61,65% → 67,09%** · suíte **2.343** · área `workspaces` **85,0%** ✅ |
| **Fase 3 — Onda 3 · aira-squad + review** | 🔄 **6 de 9** | cobertura global **67,09% → 70,53%** · suíte **2.343 → 2.510** · `review` **42,0% → 94,4%** ✅ · `aira-squad` **78,3% → 84,3%** (alvo 88%) |

### Onda 3 — tarefas concluídas

| Tarefa | Alvo | Antes | Depois |
| --- | --- | ---: | ---: |
| **T3.1** | `CanvasView.tsx` | 66,0% | **97,4%** |
| **T3.2** | `components/CanvasHeader.tsx` | 0% | **100%** |
| | `components/DeliverableWorkshopPanel.tsx` | 21,0% | **98,4%** |
| | `components/SquadFilesView.tsx` | 80,7% | **92,9%** |
| | `components/readout-viz.tsx` | 71,5% | **79,1%** ⚠️ |
| **T3.4** | `review/components/TagPicker.tsx` | 0% | **85,7%** |
| | `review/components/AttributeTable.tsx` | 7,5% | **95,7%** |
| | `review/components/GroupHeader.tsx` | 49,4% | **97,4%** |
| | `review/components/AttributeAddPopover.tsx` (carona) | 0% | **93,8%** |
| **T3.5** | `review/ReviewAttributesView.tsx` | 36,6% | **95,6%** |
| **T3.9** | `review/steps/BriefingStep.tsx` | 33,3% | **93,3%** |
| **+** | `review/steps/AttributesStep.tsx` (fora do inventário) | 61,7% | **91,5%** |
| | `review/components/PersonasCreationSidebar.tsx` (idem) | 70,7% | **95,1%** |
| | `review/ReviewView.tsx` (idem) | 0% | **100%** |

**Área `features/review`: 42,0% → 94,4%** ✅ · **`features/aira-squad`: 78,3% → 84,3%** (falta ~210
unidades para os 88%; sobram T3.3 `library/` 202, T3.6 `OpportunityCommitteeReadout` 88, T3.7
`SquadCreationChat` 89, T3.8 `lib/` 72).

⚠️ **`readout-viz` para em 79,1% por DECISÃO, não por esquecimento.** As ~30 unidades restantes são
`TreemapCell` e `TreemapTooltip` — renderizadores internos do recharts (`content=`). Sob jsdom o
container mede 0×0 e o recharts **nunca os chama**; alcançá-los exigiria exportá-los, mudança de
produção que a spec proíbe.

⚠️ **Três arquivos fora do inventário entraram na Onda 3** (AttributesStep, PersonasCreationSidebar,
ReviewView, somando 37 unidades). Nenhum cabia numa tarefa pelo corte de gap — mas o critério de
aceite é por ÁREA, e sem eles `review` pararia em ~89%. É a mesma assimetria que a T1.M registrou,
agora resolvida na prática: **fechar área exige varrer o resto, não só os alvos do inventário**.

### Defeito de produção caracterizado na Onda 3

| Onde | Defeito |
| --- | --- |
| `BriefingStep.tsx` | A validação de nome (`"Nome do grupo é obrigatório"`) é **inalcançável pela tela**: os dois CTAs já ficam desabilitados quando o nome está vazio ou só com espaços, então `handleContinue` nunca roda nesse estado. Defesa redundante — a do perfil, não (aquela dispara de verdade). Registrado no próprio teste. |

### Onda 2 — tarefas concluídas

| Tarefa | Alvo | Antes | Depois |
| --- | --- | ---: | ---: |
| **T2.2** | `use-workspace-websocket.ts` | 0% | **100%** |
| | `use-document-sse.ts` | 0% | **100%** |
| | `use-chat-sessions.ts` | 0% | **96,4%** |
| | `use-workspaces.ts` | 0% | **96,1%** |
| **T2.4** | `use-chat-websocket.ts` | 0% | **100%** |
| | `use-workspace.ts` | 45,5% | **94,3%** |
| | `use-indexing-polling.ts` | 0% | **88,1%** |
| | `use-knowledge-uploads.ts` | 68,5% | **87,4%** ⚠️ |
| **T2.3** | `api-client.ts` ⚠️ morto | 0% | **100%** |
| | `artifact-service.ts` | 43,0% | **99,1%** |
| | `upload.service.ts` | 0% | **97,6%** |
| | `workspace-service.ts` | 0% | **89,6%** |

⚠️ `use-knowledge-uploads` parou 0,6pp abaixo do limiar. O que resta é o bloco pós-conclusão do
`onComplete`, que o arquivo de teste **pré-existente** já caracteriza como inalcançável (`stillActive`
nunca vira `true`). Não vale contorcer teste para alcançar código morto.

⭐ **Os três duplos da T0.3 foram validados contra os hooks reais**, como o design previa — e dois
precisaram de conserto que só o consumidor real revelou:

- `sseDouble` resolvia a promessa de `connect` na hora; a real só resolve quando o **stream acaba**, e
  o hook lê isso como "servidor encerrou". O duplo antigo agendava uma reconexão fantasma por conexão
  e fazia o teste de backoff medir o dobro das tentativas.
- `fakeSocketIo` não tinha `removeAllListeners()` (chamado no cleanup) nem `connected` (lido por
  `sendMessage` para decidir entre emitir e enfileirar).

### Defeitos de produção achados na Onda 2 — caracterizados, não corrigidos

| Onde | Defeito |
| --- | --- |
| `use-document-sse.ts` | **O backoff exponencial nunca engata** — o atraso é sempre 1.000 ms. `connect()` zera o contador (l.54), ou seja, a cada *tentativa*; como SSE não tem evento de "abriu", toda reconexão reinicia a contagem. `RECONNECT_MAX_MS` e o `2 ** attempt` são código morto. O `use-workspace-websocket` zera dentro de `ws.onopen` (l.64) — só após sucesso real — e ali o backoff funciona. Efeito: servidor fora do ar recebe **uma tentativa por segundo, de cada aba**. |
| `use-knowledge-uploads.ts` | **`retryUpload` não reenvia o arquivo.** Atribui `rowToRetry` dentro do updater de `setUploadRows` e lê a variável na linha seguinte; o React não executa o updater ali, a guarda dispara e a função sai. A linha até volta a "enviando" (efeito do próprio updater, no render seguinte), o que dá a impressão de que o reenvio começou — mas nenhum byte sobe. |
| `use-workspace.ts` | Aresta: `useWorkspace(undefined)` fica **preso em `loading: true` para sempre** — o `if (!id) return` acontece antes de qualquer `setLoading`, e o estado nasce `true`. |

### Onda 1 — resultado

| Tarefa | Alvo | Antes | Depois |
| --- | --- | ---: | ---: |
| **T1.1** | `PlansServicesPanel.tsx` | 0% | **91,9%** |
| **T1.2** | `uso-global/FullListDrawer.tsx` | 0% | **100%** |
| | `uso-global/UsoGlobalView.tsx` | 0% | **92,1%** |
| | `uso-global/UsageTable.tsx` | 0% | **90,8%** |
| **T1.3** | `MembersList.tsx` | 50,3% | **93,8%** |
| **T1.4** | `ClienteMembersDrillIn.tsx` | 0% | **100%** |
| | `TenantDrillInContent.tsx` | 0% | **100%** |
| | `ChangePasswordModal.tsx` | 0% | **97,7%** |
| | `ProfileForm.tsx` | 0% | **92,2%** |
| **T1.5** | `EmailSectionList.tsx` | 0% | **95,0%** |
| **T1.6** | `use-settings-navigation.ts` | 63,6% | **96,7%** |
| | `use-email-templates.ts` | 0% | **93,1%** |
| **T1.7** | `EmailVariablesPanel.tsx` | 0% | **100%** |
| | `CreateScenarioDialog.tsx` | 0% | **98,1%** |
| **T1.8** | `MemberAuditPanel.tsx` | 0% | **95,7%** |
| **T1.9** | `TenantOverviewDrawer.tsx` ⚠️ morto | 0% | **100%** |

**Área `features/settings`: 34,9% → 82,2%.**

## ⭐ T1.M — a premissa de 88% se sustentou, com folga

```
gap dos 16 alvos, antes ....... 1.373 unidades locais
gap remanescente .............     89
fechado ......................  1.284
EFICIÊNCIA REAL .............. 93,5%     (premissa do plano: 88%)
```

⭐ **O escopo ENCOLHE, não cresce.** A 93,5%, atacar 6.601 unidades exige **7.060** de gap em vez de
7.501 — **81 arquivos, não 93**. A T1.R (recalibração para cima) fica **cancelada**: era condicional
a eficiência < 88%.

**A Onda 1 fechou 1.487 unidades Sonar — 22,5% da meta — com 16 dos 81 arquivos.** Restam **67
arquivos fora de `settings`, gap 5.678**.

⚠️ **A margem é menor do que parece.** Os 93,5% saem de uma amostra em que **11 dos 16 arquivos
partiram de 0%** — arquivo virgem é mais barato de cobrir do que arquivo parcial, onde só sobram os
ramos difíceis. Os dois parciais desta onda (`MembersList` 50,3% e `use-settings-navigation` 63,6%)
chegaram a 93,8% e 96,7%, o que sustenta o número — mas as ondas 3 e 5 têm proporção bem maior de
parciais. **Remedir ao fim da Onda 2**, não assumir 93,5% até o fim.

⚠️ **O achado de inventário da T1.2 se resolveu sozinho, e isso é informação.** A pasta `uso-global`
estava em 81,9% com `UsageFilters` e os três feeds fora de qualquer tarefa; ao fim da onda a área
`features/settings` chegou a **82,2%** — abaixo dos 85% do critério de aceite. A cobertura incidental
(componentes exercitados pelos testes dos alvos) **não** fecha a diferença sozinha. O critério é por
ÁREA e o inventário é por ARQUIVO: essa discrepância vale para todas as ondas e precisa de decisão
antes da Onda 6, não depois.

⭐ **O denominador não se mexeu com os 3 helpers adicionados** (13.972 antes e depois). É a
confirmação empírica de que `src/test/**` está fora da conta nas duas configurações — a premissa em
que todo o laço de medição se apoia.

---

## Fase 0 — Fundação (3 tarefas) ✅

### T0.1: Helper de resposta HTTP

**What**: `jsonResponse()`, `errorResponse(status)` e `fetchSequence(...)` para mock de `globalThis.fetch`
**Where**: `src/test/fetch.ts` (novo)
**Depends on**: None · **Requirement**: COV-01..06
**Reuses**: o `jsonResponse` local de `features/tenants/hooks/use-customer-members.test.tsx` — hoje
duplicado em 5 testes; este helper é a extração dele, com a mesma assinatura

**Tools**: MCP `NONE` · Skill: `NONE`

**Done when**:
- [ ] `src/test/fetch.ts` exporta os três helpers, tipados
- [ ] Um teste existente que hoje declara `jsonResponse` local passa a importar do helper, **sem
      mudar nenhuma asserção**, provando compatibilidade
- [ ] `pnpm -C apps/web test` verde, diff de IDs sem perda

**Verify**: `pnpm -C apps/web test` — 1.484 IDs presentes.
**Tests**: none (é harness, `src/test/**` está fora do denominador) · **Gate**: quick
**Commit**: `test(web): extrai helper de resposta HTTP para src/test/fetch.ts`

---

### T0.2: Helper de render com providers

**What**: `renderWithProviders(ui, opts)` montando Auth + Tenants + Router
**Where**: `src/test/providers.tsx` (novo)
**Depends on**: None · **Requirement**: COV-01..06
**Reuses**: os 4 `renderWith*` locais existentes (`QualiFormsView`, `CanvasView`,
`QualiResearchView`, `admin/lib/template-defaults`) como referência de quais providers são necessários

**Tools**: MCP `NONE` · Skill: `NONE`

**Done when**:
- [ ] Aceita override de `accessToken` e de tenant atual por opção
- [ ] ⛔ Os 4 helpers locais existentes **permanecem intocados** — convergi-los mexe em teste que já
      passa e arrisca COV-07 sem ganhar cobertura
- [ ] Coberto por ao menos um teste novo real (validado na primeira tarefa que o consumir)

**Verify**: `pnpm -C apps/web test` verde.
**Tests**: none (harness) · **Gate**: quick
**Commit**: `test(web): adiciona renderWithProviders em src/test/providers.tsx`

---

### T0.3: Duplos de transporte

**What**: `FakeWebSocket` (classe), `fakeSocketIo()` e `sseEmitter()` — os três seams do arquétipo B
**Where**: `src/test/transport.ts` (novo)
**Depends on**: None · **Requirement**: COV-02
**Reuses**: `features/workspaces/services/document-sse.service.test.ts` como modelo de emissão de evento

**Tools**: MCP `NONE` · Skill: `NONE`

**Done when**:
- [ ] `FakeWebSocket` expõe disparo manual de `open`/`message`/`error`/`close` e registra se `close()`
      foi chamado — é o que prova o cleanup no unmount
- [ ] `fakeSocketIo()` devolve objeto compatível com o uso de `io()` em `use-chat-websocket.ts`
      (`.on`, `.emit`, `.disconnect`)
- [ ] `sseEmitter()` dirige os callbacks de `connectDocumentSse`

**Verify**: consumido e validado em T2.2 / T2.4.
**Tests**: none (harness) · **Gate**: quick
**Commit**: `test(web): adiciona duplos de WebSocket/SSE em src/test/transport.ts`

---

## Fase 1 — Onda 1 · `features/settings` · gap 1.487 · COV-01

Partida da área: **34,9%** · alvo ≥ 85%. Todas `[P]`, todas dependem de **T0.1, T0.2**.

| # | Alvo | Gap | Cob. | Arquétipo |
| --- | --- | ---: | ---: | --- |
| **T1.1** `[P]` | `settings/components/PlansServicesPanel.tsx` | 321 | 0,0% | **A** — vivo, mockado nos consumidores |
| **T1.2** `[P]` | `settings/components/uso-global/` — `UsageTable`(99), `FullListDrawer`(78), `UsoGlobalView`(77) | 254 | 0,0% | C — pasta inteira a zero |
| **T1.3** `[P]` | `settings/components/MembersList.tsx` | 196 | 50,3% | D — ramos faltantes |
| **T1.4** `[P]` | `settings/components/` — `ClienteMembersDrillIn`(58), `ProfileForm`(55), `ChangePasswordModal`(47), `TenantDrillInContent`(36) | 196 | 0–40% | A/C |
| **T1.5** `[P]` | `settings/components/email-sends/EmailSectionList.tsx` | 173 | 0,0% | A |
| **T1.6** `[P]` | `settings/hooks/` — `use-settings-navigation`(88), `use-email-templates`(61) | 149 | 0–59% | D/A — hooks, `*.test.ts` |
| **T1.7** `[P]` | `settings/components/email-sends/` — `CreateScenarioDialog`(53), `EmailVariablesPanel`(36) | 89 | 0,0% | C |
| **T1.8** `[P]` | `settings/components/member-accordion/MemberAuditPanel.tsx` | 70 | 0,0% | A |
| **T1.9** `[P]` | `settings/components/overview/TenantOverviewDrawer.tsx` | 39 | 0,0% | ⚠️ **morto** — 0 imports |

⚠️ **T1.9 cobre código morto** (preservado por **D2**). O teste deve trazer, no cabeçalho, a nota de
que o componente não é importado por nenhum arquivo de produção — senão quem ler depois infere uso a
partir da existência do teste.

⚠️ **T1.3 (`MembersList`, 50,3%)**: ler o relatório HTML do v8 antes de escrever. Em arquivo parcial o
que sobra é ramo de erro/vazio/permissão — adivinhar desperdiça o teste.

### T1.M: Medir a eficiência real da Onda 1 ⛔ **portão**

**What**: calcular `ganho real ÷ 1.487` e decidir se o inventário segue válido
**Where**: registra o resultado neste arquivo · **Depends on**: T1.1–T1.9 · **Requirement**: COV-01

**Done when**:
- [ ] `pnpm -C apps/web test:coverage` executado; cobertura global e de `features/settings` anotadas
- [ ] Eficiência calculada e registrada
- [ ] **Se < 88%**: abrir T1.R e estender o inventário pelo ranking do `inventario.md` antes da Onda 2
- [ ] `features/settings` ≥ 85%

**Tests**: none · **Gate**: wave
**Commit**: `docs(specs): registra eficiência medida da onda 1`

### T1.R: Recalibrar inventário *(condicional — só se T1.M < 88%)*

**What**: acrescentar ao `inventario.md` os próximos arquivos do ranking até fechar o déficit
**Where**: `.specs/features/sonar-web-cobertura-85/inventario.md` · **Depends on**: T1.M
**Done when**:
- [ ] Déficit recalculado com a eficiência medida
- [ ] ⛔ Compensação por exclusão **não** é opção (**D3**) — o escopo cresce, e ponto

**Tests**: none · **Gate**: none
**Commit**: `docs(specs): recalibra inventário com a eficiência medida`

---

## Fase 2 — Onda 2 · `features/workspaces` · gap 1.394 · COV-02

Partida: **47,2%** · alvo ≥ 85%. Todas `[P]`, dependem de **T0.1, T0.2, T0.3, T1.M**.

| # | Alvo | Gap | Arquétipo |
| --- | --- | ---: | --- |
| **T2.1** `[P]` | `workspaces/components/` — `WorkspaceChat`(83), `SlashEditor`(70), `WorkspacesView`(59), `ChatSessionList`(46) | 258 | C |
| **T2.2** `[P]` | `workspaces/hooks/` — `use-workspace-websocket`(68), `use-document-sse`(65), `use-chat-sessions`(57), `use-workspaces`(56) | 246 | **B** — 3 seams distintos |
| **T2.3** `[P]` | `workspaces/services/` — `workspace-service`(78), `artifact-service`(69), `upload.service`(37), `api-client`(33) | 217 | E — lógica pura |
| **T2.4** `[P]` | `workspaces/hooks/` — `use-chat-websocket`(54), `use-workspace`(52), `use-knowledge-uploads`(46), `use-indexing-polling`(44) | 196 | **B** |
| **T2.5** `[P]` | `workspaces/components/` — `CreateWorkspaceModal`(43), `ArtifactViewerModal`(42), `knowledge-panel-helpers`(38), `SpaceCardMjv`(36) | 159 | C/E |
| **T2.6** `[P]` | `workspaces/components/PromptBar.tsx` | 132 | **A** — mock de `SlashEditor` |
| **T2.7** `[P]` | `workspaces/components/KnowledgePanel.tsx` | 116 | **A** |
| **T2.8** `[P]` | `workspaces/components/` — `ChatSessionsPanel`(35), `RenameSessionDialog`(35) | 70 | C |

**Regras específicas desta onda** (do design, §3-B):

- **T2.2/T2.4**: cada hook de transporte cobre **abertura · mensagem · erro · cleanup no unmount**.
  Seams: `use-document-sse` → `vi.mock` do serviço · `use-workspace-websocket` → `globalThis.WebSocket`
  · `use-chat-websocket` → `vi.mock("socket.io-client")`.
- ⚠️ **`renderHook` invoca o efeito 1×; `render()` sob `<StrictMode>` invoca 2×.** Teste de conexão
  duplicada escrito com `renderHook` **passa contra código bugado**. Caminho de montagem/remontagem
  usa `render()`.
- ⚠️ Backoff usa `setTimeout` (1s→30s): `vi.useFakeTimers()` (precedente:
  `use-knowledge-uploads.test.ts`). Avançar o relógio dentro de `act()` — `waitFor` com timer falso
  trava.
- **T2.6**: `PromptBar` não importa Tiptap; importa `SlashEditor`. Mockar `SlashEditor` e exercitar
  anexos/token/submit/slash. ⛔ Os `vi.mock("@/features/workspaces/components/PromptBar")` de
  `HomeView.test.tsx` e `ChatView.test.tsx` **permanecem**.
- ⚠️ `T2.5` toca `CreateWorkspaceModal`, cujo teste **já existe e mocka `Math.random`** — não remover
  esse mock.
- ⚠️ `api-client.ts` e `use-dashboard.ts` são **código morto** preservado por D2 — mesma nota de
  cabeçalho da T1.9.

---

## Fase 3 — Onda 3 · `aira-squad` + `review` · gap 1.341 · COV-03

Partida: aira-squad **78,3%** (alvo ≥ 88%) · review **42,0%** (alvo ≥ 85%). Todas `[P]`, dependem de
**T0.1, T0.2, T2.\***.

| # | Alvo | Gap | Arquétipo |
| --- | --- | ---: | --- |
| **T3.1** `[P]` | `aira-squad/CanvasView.tsx` | 240 | D — 65,8% |
| **T3.2** `[P]` | `aira-squad/components/` — `CanvasHeader`(69), `DeliverableWorkshopPanel`(59), `readout-viz`(48), `SquadFilesView`(39) | 215 | A/C |
| **T3.3** `[P]` | `aira-squad/library/` — `LibrarySessions`(95), `SquadSessionsActivity`(78), `SquadFormDialog`(35) | 208 | C/D |
| **T3.4** `[P]` | `review/components/` — `AttributeTable`(92), `GroupHeader`(45), `TagPicker`(44) | 181 | C/D |
| **T3.5** `[P]` | `review/ReviewAttributesView.tsx` | 158 | D — 37,8% |
| **T3.6** `[P]` | `aira-squad/components/OpportunityCommitteeReadout.tsx` | 102 | D — 67,0% |
| **T3.7** `[P]` | `aira-squad/creation/SquadCreationChat.tsx` | 95 | C — 0,0% |
| **T3.8** `[P]` | `aira-squad/lib/` — `squad-engine`(40), `readout-markdown`(38) | 78 | E |
| **T3.9** `[P]` | `review/steps/BriefingStep.tsx` | 64 | D |

⚠️ **Onde houver SSE (T3.1, T3.7, T3.8): fim de stream ≠ sucesso.** O teste tem de exigir evento de
conclusão explícito; encerrar o stream sem ele é falha. Esse bug já existiu neste repo.

⚠️ **T3.6 — ternário com campo opcional:** `Expert.kind` é `kind?: ProfileKind`. Ramo externo que
parece redundante é a defesa do `undefined`. Não assertar inalcançabilidade sem conferir o tipo.

⚠️ **`LibraryView.test.tsx` desta área é lento (~40 s)** e estoura timeout sob carga, derrubando
testes **diferentes** a cada execução. Antes de acusar regressão: `uptime` e reexecutar com
`--testTimeout` elevado.

---

## Fase 4 — Onda 4 · `tenants` + `knowledge` · gap 1.288 · COV-04

Partida: tenants **34,3%** · knowledge **19,2%** · alvo ≥ 85%. Todas `[P]`, dependem de
**T0.1, T0.2, T3.\***.

| # | Alvo | Gap | Arquétipo |
| --- | --- | ---: | --- |
| **T4.1** `[P]` | `knowledge/KnowledgeExplorer.tsx` | **417** | ⚠️ **morto** — o maior buraco isolado do projeto |
| **T4.2** `[P]` | `tenants/components/EditTenantInfoModal.tsx` | 333 | **A** — vivo, mockado |
| **T4.3** `[P]` | `tenants/components/OperationsPanel.tsx` | 131 | D — 29,9% |
| **T4.4** `[P]` | `tenants/components/CreateTenantModal.tsx` | 113 | D — 62,2% |
| **T4.5** `[P]` | `tenants/components/BulkInviteMembersModal.tsx` | 109 | D — 46,3% |
| **T4.6** `[P]` | `tenants/components/` — `TenantTokensPanel`(49), `ChangeTenantAvatarModal`(34) | 83 | C |
| **T4.7** `[P]` | `tenants/hooks/use-customer-members.ts` | 55 | D — 59,3% |
| **T4.8** `[P]` | `knowledge/KnowledgeDocPanel.tsx` | 47 | D — 61,8% |

⚠️⚠️ **T4.1 é a tarefa de pior relação custo/valor da spec inteira**: 417 unidades — **6,3% da meta** —
escritas contra uma view que **nenhuma rota alcança** (zero imports em produção e em teste). Está aqui
por **D2**. Se o esforço apertar em qualquer ponto do plano, esta é a primeira tarefa a reabrir com o
usuário: reverter D2 devolve 691 unidades, 417 delas aqui. Cabeçalho do teste registra a ausência de
uso.

⚠️ **T4.3/T4.4/T4.5 já têm teste próprio** (`OperationsPanel.test.tsx`, `CreateTenantModal.test.tsx`,
`BulkInviteMembersModal.test.tsx`): **estender**, nunca reescrever — reescrever arrisca COV-07.

---

## Fase 5 — Onda 5 · `shared` + personas + `research` + `users` · gap 1.068 · COV-05

Alvo ≥ 85% nas quatro áreas. Todas `[P]`, dependem de **T0.1, T0.2, T4.\***.

| # | Alvo | Gap | Arquétipo |
| --- | --- | ---: | --- |
| **T5.1** `[P]` | `components/shared/` — `UserMenu`(67), `ClientesCard`(45), `PersonaProfileSections`(37), `PillToggleGroup`(36) | 185 | A/C · ⚠️ `PillToggleGroup` é **morto** |
| **T5.2** `[P]` | `synthetic-users/components/` — `HomePersonasView`(98), `PersonaExplorerModal`(75) | 173 | C/D |
| **T5.3** `[P]` | `synthetic-users/components/SyntheticUsersGrid.tsx` | 130 | D — 37,2% |
| **T5.4** `[P]` | `users/UsersView.tsx` | 107 | D — 58,5% |
| **T5.5** `[P]` | `components/shared/PersonaSectionEditModal.tsx` | 107 | **A** — 0,0% |
| **T5.6** `[P]` | `research/components/` — `QualiCard`(55), `RespostasView`(52) | 107 | C/D |
| **T5.7** `[P]` | `research/components/blocks/DemograficosBlock.tsx` | 79 | C — 1,3% |
| **T5.8** `[P]` | `research/ResearchView.tsx` | 77 | D — 71,3% |
| **T5.9** `[P]` | `users/components/GroupQuestionsPanel.tsx` | 68 | D |
| **T5.10** `[P]` | `components/shared/AppSidebarMVP.tsx` | 35 | D — 78,5% |

⚠️ **`components/shared` é consumido por várias features.** Teste que mude comportamento aqui quebra
longe da causa — asserção sobre saída, nunca sobre implementação interna.

⚠️ **T5.5 depende de `hooks/use-persona-editing.ts`, que é alvo da T6.5** (onda seguinte). Não há
dependência de código — `use-persona-editing` já existe e funciona; T5.5 pode mocká-lo, como já faz
`vi.mock("@/hooks/use-persona-editing")` em teste vigente.

---

## Fase 6 — Onda 6 · camada transversal · gap 939 · COV-06

Alvo ≥ 85% em `lib`, `hooks`, `providers`, `auth`, `admin`, `quali-research`. Todas `[P]`, dependem de
**T0.1, T0.2, T5.\***.

| # | Alvo | Gap | Arquétipo |
| --- | --- | ---: | --- |
| **T6.1** `[P]` | `lib/export-research-pdf.ts` | 246 | **E** — melhor custo/benefício do inventário |
| **T6.2** `[P]` | `admin/hooks/` — `use-global-audit`(62), `use-internal-audit`(57), `use-overdue-invoices`(51), `use-tenants-usage`(36) | 206 | C — hooks de fetch |
| **T6.3** `[P]` | `providers/` — `TenantsProvider`(72), `ReviewContext`(50), `AuthProvider`(37) | 159 | D |
| **T6.4** `[P]` | `features/auth/ForgotPasswordView.tsx` | 132 | C — 0,0% |
| **T6.5** `[P]` | `hooks/use-persona-editing.ts` | 104 | **A** — 0,0%, mockado nos consumidores |
| **T6.6** `[P]` | `features/quali-research/QualiResearchView.tsx` | 53 | D |
| **T6.7** `[P]` | `features/auth/components/LoginForm.tsx` | 39 | D — 50,6% |

⚠️ **T6.1**: já existe `export-research-pdf.test.ts` cobrindo pouco (16,9%). São 6 funções exportadas,
sem árvore de componente. Padrão de asserção sobre HTML gerado: `lib/export-persona.test.ts`.

⚠️ **T6.3 — `AuthProvider` é mockado por dezenas de testes.** Testá-lo de verdade é teste **próprio**;
os `vi.mock("@/providers/AuthProvider")` alheios permanecem. Vale o mesmo do arquétipo A.

---

## Fase 7 — Fechamento

### T7.1: Medição global ≥ 85%

**What**: provar a meta localmente antes de qualquer merge
**Where**: — · **Depends on**: T6.1–T6.7 · **Requirement**: COV-06, COV-07

**Done when**:
- [ ] `pnpm -C apps/web test:coverage` → statements ≥ **85,0%**
- [ ] `pnpm -C apps/web typecheck` exit 0
- [ ] Zero falhas; diff de IDs contra 1.484 sem perda
- [ ] `git diff --stat` confirma: **zero** arquivos de produção deletados, **zero** linhas novas em
      `sonar.coverage.exclusions`/`coverage.exclude`

**Verify**: sumário do v8 + `git diff sonar-project.properties vitest.config.ts` vazio.
**Tests**: none · **Gate**: build
**Commit**: — (só medição)

### T7.2: `TESTING.md` refletindo o real `[P]`

**What**: corrigir contagem e registrar a convenção de teste direto para componente mockado
**Where**: `.specs/codebase/TESTING.md` · **Depends on**: T7.1 · **Requirement**: COV-09

**Done when**:
- [ ] Contagem real de arquivos/testes (hoje o doc diz **136/788**; o real era **182/1.484** antes
      desta spec e será maior ao fim)
- [ ] Cobertura de partida (56,0%) e de chegada, com data
- [ ] Convenção do arquétipo A registrada
- [ ] Registrado que `pnpm lint` do `apps/web` está quebrado e por quê

**Tests**: none · **Gate**: none
**Commit**: `docs(specs): atualiza TESTING.md com a suíte real do web`

### T7.3: Limiar local de cobertura `[P]`

**What**: `coverage.thresholds` fazendo `test:coverage` falhar abaixo de 85%
**Where**: `apps/web/vitest.config.ts` · **Depends on**: T7.1 · **Requirement**: COV-10

**Done when**:
- [ ] `thresholds: { statements: 85 }` em `coverage`
- [ ] Verificado por mutação: baixar o limiar a 99 faz o comando **falhar**; devolver a 85 faz passar
- [ ] ⛔ Nada de script paralelo — divergiria do que o Sonar mede

**Verify**: rodar com 99 (deve falhar), reverter para 85 (deve passar).
**Tests**: none · **Gate**: quick
**Commit**: `test(web): exige 85% de cobertura no gate local`

---

## Fase 8 — Painel e gate bloqueante

### T8.1: Merge e confirmação no `sonarlab`

**What**: levar a branch a `develop`→`homolog` e confirmar o painel pela API
**Where**: MR + `curl` na API · **Depends on**: T7.2, T7.3 · **Requirement**: COV-07

**Done when**:
- [ ] MR aberta contra `develop`, commits atômicos (um por tarefa)
- [ ] Após chegar a `homolog` e o CodeBuild `FRONTEND` rodar: `measures/component` → `coverage` ≥ 85,0%
- [ ] `qualitygates/project_status` → **OK**, 14 de 14
- [ ] `new_coverage` ≥ 80% (hoje 84,8% — fechar dívida velha não pode abrir dívida nova)

⚠️ O pipeline lê **`homolog`**, não `develop`. Medir antes disso mede a análise antiga e conclui errado.
⚠️ Ler o painel exige **User Token** (`squ_`); token de análise dá 403 em parte das rotas.

**Tests**: none · **Gate**: none
**Commit**: — (merge)

### T8.2: Reintroduzir `sonar.qualitygate.wait` ⛔ **último passo**

**What**: devolver o gate bloqueante ao properties
**Where**: `apps/web/sonar-project.properties` · **Depends on**: T8.1 · **Requirement**: COV-08

**Done when**:
- [ ] `sonar.qualitygate.wait=true` adicionado
- [ ] A nota atual que registra a ausência deliberada é **substituída** por uma que registra a data e a
      condição que autorizou o retorno
- [ ] Build do CodeBuild `FRONTEND` **verde** com o `wait` ativo
- [ ] ⛔ Só depois de T8.1 confirmar as 14 verdes — hoje `coverage` está em ERROR e o `wait`
      **travaria o deploy do front na hora**

**Tests**: none · **Gate**: build (CI)
**Commit**: `ci(web): reativa sonar.qualitygate.wait com o gate verde`

---

## Check 1 — Granularidade

| Faixa | Escopo | Status |
| --- | --- | --- |
| T0.1–T0.3 | 1 arquivo cada | ✅ |
| 21 tarefas de arquivo único (gap ≥ 100) | 1 fonte + 1 teste | ✅ |
| 30 tarefas agrupadas (gap < 100) | 2–4 arquivos **da mesma pasta**, mesmo setup de mock | ⚠️ **OK por coesão** |
| T1.M, T1.R, T7.1–T7.3, T8.1, T8.2 | 1 entregável cada | ✅ |

**Regra de agrupamento aplicada**: `gap ≥ 100` → tarefa própria; abaixo disso, agrupa por pasta imediata,
teto de 4 arquivos. Sem a regra seriam 93 tarefas, das quais 30 com menos de 100 unidades — granularidade
que custa mais em coordenação do que economiza em risco. Nenhum grupo cruza pasta.

## Check 2 — Diagrama × definição

| Tarefas | `Depends on` (corpo) | Diagrama | Status |
| --- | --- | --- | --- |
| T0.1, T0.2, T0.3 | None | sem seta de entrada | ✅ |
| T1.1–T1.9 | T0.1, T0.2 | `T01→W1`, `T02→W1` | ✅ |
| T1.M | T1.1–T1.9 | `W1→M1` | ✅ |
| T1.R | T1.M (condicional) | `M1 -->|<88%| REC` | ✅ |
| T2.1–T2.8 | T0.1, T0.2, **T0.3**, T1.M | `T03→W2`, `M1→W2`, `REC→W2` | ✅ |
| T3.\* | T0.1, T0.2, T2.\* | `W2→W3` | ✅ |
| T4.\* | T0.1, T0.2, T3.\* | `W3→W4` | ✅ |
| T5.\* | T0.1, T0.2, T4.\* | `W4→W5` | ✅ |
| T6.\* | T0.1, T0.2, T5.\* | `W5→W6` | ✅ |
| T7.1 | T6.1–T6.7 | `W6→T7` | ✅ |
| T7.2, T7.3 | T7.1 | `T7→T72`, `T7→T73` | ✅ |
| T8.1 | T7.2, T7.3 | `T72→T8`, `T73→T8` | ✅ |
| T8.2 | T8.1 | `T8→T9` | ✅ |

Nenhuma tarefa `[P]` depende de outra `[P]` da mesma fase. ✅

## Check 3 — Co-locação de teste

| Tarefas | Camada (matriz do `TESTING.md`) | Matriz exige | Tarefa diz | Status |
| --- | --- | --- | --- | --- |
| T0.1–T0.3 | harness — `src/test/**`, fora do denominador | — | none | ✅ |
| Tarefas de `*.tsx` | `web components` | Unit (Vitest jsdom) | unit | ✅ |
| Tarefas de `*.ts` (hooks/services/lib) | `web hooks/services` | Unit (Vitest) | unit | ✅ |
| T1.M, T1.R, T7.1, T8.1 | medição/documentação | — | none | ✅ |
| T7.2 | documentação | — | none | ✅ |
| T7.3 | config de teste | — | none | ✅ |
| T8.2 | config de CI | — | none | ✅ |

Nenhuma tarefa produz código de produção não verificado — **nenhuma tarefa produz código de produção**.
`Tests: none` aparece só onde a matriz não exige, nunca como adiamento. ✅

**Parallel-Safe**: `TESTING.md` classifica `web` como **Sim** (jsdom isolado por arquivo). Todas as
tarefas `[P]` respeitam a regra. ✅

---

## Rastreabilidade

| ID | Tarefas | Gap | Status |
| --- | --- | ---: | --- |
| COV-01 | T1.1–T1.9, T1.M, T1.R | 1.487 | Pending |
| COV-02 | T2.1–T2.8 | 1.394 | Pending |
| COV-03 | T3.1–T3.9 | 1.341 | Pending |
| COV-04 | T4.1–T4.8 | 1.288 | Pending |
| COV-05 | T5.1–T5.10 | 1.068 | Pending |
| COV-06 | T6.1–T6.7 | 939 | Pending |
| COV-07 | contrato comum + T7.1 + T8.1 | — | Pending |
| COV-08 | T8.2 | — | Pending |
| COV-09 | T7.2 | — | Pending |
| COV-10 | T7.3 | — | Pending |

**10 de 10 requisitos mapeados. Gap coberto pelas tarefas: 7.517 unidades / 93 arquivos.**
