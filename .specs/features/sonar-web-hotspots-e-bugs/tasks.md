# Tasks — Remediação SonarQube do `apps/web`

## Status (2026-07-29)

**Concluídas: T1, T2, T3, T4, T5, T6, T7, T8, T12** e a parte de entrega da **T13**.
**T9 cancelada** — o `S5148` (`window.open` sem `noopener`) que ela ia corrigir **não existe no
relatório**. Era invenção do inventário inferido. A correção teria risco real de quebrar a
exportação de PDF em 3 telas, em troca de nada.
**T10 bloqueada por permissão, não por token:** a conta tem `canChangeStatus: false` e
`POST /api/hotspots/change_status` responde 403. A classificação dos 40 está pronta na tabela do
inventário, para quem tiver *Administer Security Hotspots* aplicar.
**T11 pendente** (classificar os 3 `css:S4662` como falso positivo) — mesma trava de permissão.

**T1 rendeu a correção de 12 hotspots reais de ReDoS**, fora do previsto: 5 validações de e-mail
(quadráticas, 14,9 s em 64k) e 7 cópias de slug (quadráticas, 55 s em 256k). Commits `cb9e211`
e `ceb3094`.

**Branch:** `fix/sonar-web-hotspots-e-bugs` (pushada) · **MR [!246](https://gitlab.mjv.com.br/mjv-aira/aira-plataform/-/merge_requests/246) → `develop`, aberta.**
7 commits atômicos, um por regra do Sonar. 49 arquivos (46 de código + 3 da spec).

⚠️ O efeito no painel só aparece depois que o merge chegar em `homolog` — é de lá que o pipeline
analisa, não de `develop`.

Resultado: **36 dos 39 bugs corrigidos no código** — `S5850` 8, `S6440` 12, `S2871` 4, `S1082` 7,
`S6544` 3, `S3923` 1, `S3531` 1. Os **3 restantes** são os `css:S4662`, que **não se corrigem em
código**: são falso positivo do parser CSS sobre o `@reference` do Tailwind v4, e a resolução é
classificá-los no painel (T11). **Nenhum bug depende da conciliação de hotspots.**

Gates:
- `pnpm -C apps/web test` → **12 failed | 1008 passed (1020)**; diff de IDs contra o baseline
  **vazio**. O passado subiu de 1007 para 1008 por causa do teste novo de `content-length` (T5).
- `pnpm -C apps/web typecheck` → **0 erros**.

✅ **Achado colateral RESOLVIDO — `LibraryView.test.tsx` era flaky por timeout.**

Corrigido no commit `4622e74`: `vi.setConfig({ testTimeout: 20_000 })` com escopo de arquivo (os
outros 161 seguem com 5 s). Depois disso, `pnpm -C apps/web test` **sem flag** rodou duas vezes
seguidas com diff de IDs vazio contra o baseline — antes o gate só ficava estável passando
`--testTimeout=20000` na mão. A evidência que levou ao diagnóstico:

`aira-squad-legacy/LibraryView.test.tsx` (19 testes, **~40 s** de arquivo) estoura o `testTimeout`
default de 5 s sob carga paralela. Evidência de que **não** é regressão desta spec:

| Execução da suíte completa | Testes do LibraryView que falharam |
| --- | --- |
| 1ª (pós-T8) | `criar chama a API com o corpo do formulário e recarrega` (5093 ms) |
| 2ª (pós-T8) | **nenhum** — diff vazio contra o baseline |
| 3ª (pós-T6 refinada) | `editar chama a API com o slug do time` (5187 ms) e `editar que falha não fecha o diálogo` (5429 ms) |
| 4ª, com `--testTimeout=20000` | **nenhum** — diff vazio contra o baseline |

Três execuções, três conjuntos diferentes: não-determinístico. Regressão seria determinística. E
elevar o timeout para 20 s zera as falhas sem tocar em uma linha de código de produção. As margens
eram de 4–9% acima do limite (5093/5187/5429 ms contra 5000 ms).

⚠️ **Correção de premissa na T12.** A spec afirmava que o provider de cobertura v8 já estava
configurado. **Estava errado** — isso vale para o `api-app`. O `apps/web/vitest.config.ts` não tem
seção `coverage` e o `@vitest/coverage-v8` não está instalado. O SNR-09 foi corrigido: são 4 passos,
não 1.

---

`[P]` = paralelizável com as outras marcadas do mesmo bloco.

⚠️ Após qualquer bloco `[P]`, revisar `git diff` de **todos** os arquivos antes de commitar
(lição em `feedback_parallel_agents_git_stash`).

**Gate:** `pnpm -C apps/web test`
**Como ler o gate:** `apps/web` tem **12 falhas pré-existentes em 7 arquivos**. Verde significa
**o mesmo conjunto de IDs**, não o mesmo número:

```bash
pnpm -C apps/web test 2>&1 | grep -E '^\s*(FAIL|×)' | sort > /tmp/agora.txt
diff /tmp/baseline-web.txt /tmp/agora.txt   # tem de sair vazio
```

⚠️ **Não** usar `pnpm -C apps/web typecheck` nem `pnpm lint` como prova de correção:
`apps/web` não tem `strictNullChecks` e o `lint` está quebrado (eslint ausente). Ver
`project_web_sem_strict_null_checks` e `project_web_lockfile_undici_broken`.

---

## Fase 0 — Fundação (bloqueante)

### T1 — Conciliar o inventário de hotspots com o painel
- **O quê**: obter a lista real dos 40 hotspots (regra, `arquivo:linha`, categoria,
  `vulnerabilityProbability`) e substituir a tabela inferida da `spec.md`.
- **Onde**: `.specs/features/sonar-web-hotspots-e-bugs/spec.md` (seção *Inventário → Security Hotspots*)
- **Depende de**: — ⚠️ **bloqueia T9 e T10**
- **Como**: `/api/hotspots/search?project=Aira-Platform-Dev-Frontend&ps=500` com **User Token**
  (`squ_…`). Os tokens de análise (`sqp_`/`sqa_`) dão 403. Alternativa: exportar/colar a lista do
  painel.
- **Pronto quando**: a tabela da spec reflete os 40 itens reais e a linha "Aritmética" some ou fecha
- **Testes**: n/a (documentação)
- **Requisitos**: SNR-01

### T2 — Capturar o baseline do gate
- **O quê**: rodar a suíte no HEAD limpo e salvar o conjunto de falhas.
- **Onde**: `/tmp/baseline-web.txt`
- **Depende de**: —
- **Pronto quando**: arquivo salvo e a contagem confere com as 12 falhas em 7 arquivos esperadas.
  **Se divergir, parar e investigar antes de tocar em qualquer código.**
- **Requisitos**: todos (é a régua de aceite)

---

## Fase 1 — Bugs de correção mecânica `[P]`

Blocos independentes entre si; nenhum toca arquivo do outro.

### T3 [P] — `S5850`: agrupamento explícito nas 8 regex de slug
- **O quê**: `/^-+|-+$/g` → `/(?:^-+)|(?:-+$)/g` nas 8 ocorrências.
- **Onde**: `CanvasView.tsx:101`, `SquadFilesView.tsx:67`, `use-criar-questionario.ts:14`,
  `bloco-anchor.ts:8`, `entrevistas-api.ts:135`, `CreateScenarioDialog.tsx:44`,
  `CreateTenantModal.tsx:50` (variante `/^-|-$/g`), `lib/slugify.ts:7`
- **Depende de**: T2
- **Pronto quando**: 8 sites corrigidos; gate no baseline
- **Testes**: os existentes de slug/anchor (regressão). Se algum não tiver teste, adicionar um caso
  provando `"--abc--" → "abc"` antes de mexer.
- **Requisitos**: SNR-02

### T4 [P] — `S2871`: comparador explícito nos 4 `.sort()`
- **O quê**: `[...next].sort()` → `[...next].sort((a, b) => a.localeCompare(b))`, nos **dois** lados
  da asserção.
- **Onde**: `aira-squad/lib/squad-tree.test.ts:33`, `aira-squad-legacy/lib/squad-tree.test.ts:33`
- **Depende de**: T2
- **Pronto quando**: 4 achados CRITICAL zerados; os 2 testes verdes
- **Testes**: os próprios
- **Requisitos**: SNR-04

### T5 [P] — `S3923` + `S3531`: dois bugs unitários em teste
- **O quê**:
  1. `api.test.ts:23` — o ternário retorna `null` nos dois ramos. Corrigir para o mock **exercitar**
     o caminho com `content-length` presente (não simplificar para `() => null`, que preserva o
     furo).
  2. `use-iniciar-pesquisa.test.tsx:138` — generator sem `yield`; manter o cenário de
     `ApiError(422)` coberto.
- **Onde**: `lib/api.test.ts`, `features/forms/hooks/use-iniciar-pesquisa.test.tsx`
- **Depende de**: T2
- **Pronto quando**: os 2 achados zerados **e** o teste de `api.ts` cobrindo de fato o header
  `content-length`
- **Testes**: os próprios — ⚠️ o de `api.test.ts` pode passar a **falhar** ao testar o que antes não
  testava. Se falhar, é achado novo: registrar como desvio de escopo, não silenciar.
- **Requisitos**: SNR-07

### T6 [P] — `S1082`: acesso por teclado nos 7 elementos clicáveis
- **O quê**: por ocorrência, decidir entre (a) trocar por `<button>`, (b) `role` + `tabIndex={0}` +
  `onKeyDown`, (c) suprimir com justificativa quando o elemento só faz `stopPropagation`.
- **Onde**: `SquadSessionsActivity.tsx:188` (caso (c) — só para propagação),
  `SquadUploadDialog.tsx:129` (dropzone — garantir o input de arquivo alcançável por foco),
  `GroupHeader.tsx:97`, `GroupQuestionsPanel.tsx:108`, `ChatSessionList.tsx:75`,
  `SourceItem.tsx:148`, `AppLayout.tsx:229`
- **Depende de**: T2
- **Pronto quando**: os 7 tratados, cada um com a escolha registrada
- **Testes**: adicionar caso de teclado (Enter/Space dispara a mesma ação do clique) para os que
  virarem interativos
- **Requisitos**: SNR-05
- ⚠️ **Único bloco que muda comportamento observável.** Verificar visualmente que nenhum
  `tabIndex` novo cria armadilha de foco em modal.

### T7 [P] — `S6544`: promise onde se espera `void`
- **O quê**: embrulhar as 3 chamadas para que a rejeição não vire *unhandled rejection*.
- **Onde**: `KnowledgePanel.tsx:255`, `use-workspace.ts:96` (`onReconnect: refresh`),
  `lib/auth-session.ts:25`
- **Depende de**: T2
- **Pronto quando**: 3 achados zerados; semântica de single-flight preservada
- **Testes**: `AuthProvider.refresh.test.tsx` e `AuthProvider.401-retry.test.tsx` (já existem)
- **Requisitos**: SNR-06
- ⚠️ `auth-session.ts` está no caminho do **refresh de token**. Regressão aqui derruba sessão.
  Não alterar a identidade de `inFlightRefresh` nem a ordem do `.finally`.

---

## Fase 2 — Rename estrutural (sozinho)

### T8 — `S6440`: `loadData` → `useData` em 24 arquivos
- **O quê**: renomear a função devolvida pelos hooks de fetching e todos os call sites e tipos.
- **Onde** (24 arquivos):
  - **Definem (10)**: `use-admin-dashboard.ts`, `use-customer-overview.ts`, `use-global-audit.ts`,
    `use-internal-audit.ts`, `use-internal-members.ts`, `use-internal-usage.ts`,
    `use-overdue-invoices.ts`, `use-system-errors.ts`, `use-tenants-usage.ts`,
    `tenants/hooks/use-mjv-assignments.ts`
  - **Consomem (8)**: `InternalMembersDrillIn.tsx:39`, `TenantDrillInContent.tsx:30`,
    `AdminDashboard.tsx:13`, `UsoGlobalView.tsx:76`, `AuditFeed.tsx:22`, `BillingFeed.tsx`,
    `SystemErrorsFeed.tsx:21`, `OperationsPanel.tsx:143,205-206`
  - **Testam (6)**: `use-admin-dashboard.test.ts`, `use-internal-members.test.ts`,
    `use-internal-usage.test.ts`, `use-overdue-invoices.test.ts`,
    `InternalMembersDrillIn.test.tsx` (mocka `{ loadData: () => hookState }`),
    `OperationsPanel.test.tsx` (mocka 2×)
- **Depende de**: T2 — **não paralelizar**: toca arquivos de várias features ao mesmo tempo
- **Reusa**: nada; é rename mecânico
- **Pronto quando**: `grep -rn "loadData" apps/web/src` volta **vazio** e o gate está no baseline
- **Testes**: os 6 arquivos acima; os 4 que mockam quebram se a produção for renomeada sozinha
- **Requisitos**: SNR-03
- **Atenção**: renomear também as **7 assinaturas de tipo** `loadData(): X` nas interfaces de
  retorno. `use-mjv-assignments.ts` devolve `{ loadData, updateFeatureFlags }` e o
  `OperationsPanel.tsx:205` **desestrutura** antes de chamar — os dois sites mudam.

---

## Fase 3 — Hotspots (depende da conciliação)

### T9 — `S5148`: `noopener` nas 3 janelas de impressão
- **O quê**: passar `"noopener,noreferrer"` em `window.open`, seguindo o padrão já usado em
  `link-popover-block.tsx:38`.
- **Onde**: `CanvasView.tsx:120`, `lib/export-persona.ts:269`, `lib/export-research-pdf.ts:63`
- **Depende de**: **T1** (confirmar que os 3 estão na lista real)
- **Pronto quando**: os 3 corrigidos **e** os 3 fluxos de PDF validados manualmente
- **Testes**: UAT manual — não há teste automatizado de `window.open` + `document.write`
- **Requisitos**: SNR-01
- ⚠️ **Risco alto de regressão silenciosa.** Com `noopener`, `window.open` devolve `null` em vários
  navegadores — e as 3 chamadas fazem `document.write` no retorno logo em seguida. Se `null`, o
  código cai no ramo de "pop-up bloqueado", que mostra a mensagem **errada** para esta causa.
  **Se a exportação quebrar, classificar o hotspot como *Safe* (janela `about:blank` sem URL externa,
  sem risco de tabnabbing) em vez de forçar a correção.** Decidir com a evidência do teste manual.

### T10 — Classificar os 40 hotspots no painel
- **O quê**: revisar item a item; marcar *Safe* / *Fixed* / *Acknowledged* com justificativa escrita.
- **Onde**: painel do SonarQube + tabela de inventário da `spec.md`
- **Depende de**: T1, T9
- **Pronto quando**: `security_hotspots_reviewed` = **100%**
- **Requisitos**: SNR-01
- **Nota**: justificar **item a item**. Os candidatos de `S2245` (jitter, IDs de UI, largura de
  skeleton) são provável *Safe*, mas classificar 9 em bloco é o tipo de gesto que esconde o décimo.
  Requer permissão de *Administer Security Hotspots* — os tokens de análise não bastam.

---

## Fase 4 — Documentação e fechamento

### T11 [P] — `css:S4662` e headers HTTP
- **O quê**: (a) marcar os 3 `@reference` como falso positivo do parser CSS (at-rule legítima do
  Tailwind v4) — **sem tocar no CSS**; (b) se hotspots de header aparecerem na T1, registrar o patch
  sugerido de `httpd.conf` marcado como fora de `apps/web`.
- **Onde**: painel + `spec.md`
- **Depende de**: T1
- **Requisitos**: SNR-08

### T12 [P] — Registrar o gap de `coverage = 0.0%`
- **O quê**: documentar que o valor indica `lcov` não enviado ao scanner, não ausência de testes; e
  o que falta (`vitest --coverage` com provider v8 + `sonar.javascript.lcov.reportPaths`).
- **Onde**: `spec.md` + `.specs/project/STATE.md`
- **Depende de**: —
- **Requisitos**: SNR-09

### T13 — Gate final e fechamento
- **O quê**: rodar o gate, conferir por diff de IDs, revisar `git diff` inteiro, commitar e abrir MR
  para `develop`.
- **Depende de**: T3–T12
- **Pronto quando**: gate no baseline; `grep -rn "loadData" apps/web/src` vazio; MR aberta
- **Requisitos**: todos
- **Nota**: o efeito no painel só aparece após o merge chegar em `homolog` (é de lá que o pipeline
  analisa). Prever janela entre a entrega e a confirmação do gate.

---

## Ordem sugerida

```
T1 ─┐                    (bloqueia T9, T10, T11)
T2 ─┴─→ [T3 T4 T5 T6 T7] ─→ T8 ─→ T9 ─→ T10 ─→ [T11 T12] ─→ T13
         └── bloco [P] ──┘
```

## Rastreabilidade

| Requisito | Tasks | Achados cobertos |
| --- | --- | --- |
| SNR-01 | T1, T9, T10 | 40 hotspots |
| SNR-02 | T3 | 8 × `S5850` |
| SNR-03 | T8 | 12 × `S6440` |
| SNR-04 | T4 | 4 × `S2871` |
| SNR-05 | T6 | 7 × `S1082` |
| SNR-06 | T7 | 3 × `S6544` |
| SNR-07 | T5 | `S3923`, `S3531` |
| SNR-08 | T11 | 3 × `css:S4662` + headers |
| SNR-09 | T12 | `coverage` (doc) |

**Cobertura:** 39/39 bugs + 40/40 hotspots.
