# Remediação SonarQube do `apps/web` — Security Hotspots e Bugs — Specification

## Problem Statement

A análise do SonarQube de **2026-07-28 22:49** sobre o projeto `Aira-Platform-Dev-Frontend`
(`https://sonarlab.mjv.com.br`, SonarQube 26.2) fecha com **quality gate em ERROR**.

Retrato do projeto (dado direto de `/api/measures/component`):

| Métrica | Valor |
| --- | --- |
| `security_hotspots` | **40** (0% revisados) |
| `vulnerabilities` | **0** |
| `bugs` | **39** |
| `code_smells` | 1399 |
| `security_rating` | 1 (A) |
| `reliability_rating` | **4 (D)** |
| `coverage` | **0.0%** |
| `duplicated_lines_density` | **20.0%** |
| `sqale_index` | 7608 min (~127 h de dívida) |
| `ncloc` | 93 207 |

As 6 condições que reprovam o gate:

| Condição | Atual | Limite | Esta spec resolve? |
| --- | --- | --- | --- |
| `security_hotspots_reviewed` | 0.0% | ≥ 100% | ✅ sim |
| `software_quality_reliability_rating` | 4 (D) | ≤ 1 (A) | ✅ sim — os 39 bugs *são* o rating |
| `software_quality_high_issues` | 93 | 0 | ⚠️ parcial |
| `software_quality_medium_issues` | 391 | 0 | ⚠️ parcial |
| `coverage` | 0.0% | ≥ 80% | ❌ não (ver Out of Scope) |
| `duplicated_lines_density` | 20.0% | ≤ 3% | ❌ não (ver Out of Scope) |

Dois fatos enquadram o trabalho:

1. **Todas as condições de _new code_ estão OK** (`new_reliability_rating`, `new_security_rating`,
   `new_maintainability_rating`, `new_software_quality_high_issues`,
   `new_software_quality_medium_issues`). Isto é **dívida acumulada, não regressão nova** — não há
   incêndio, há limpeza.
2. **O projeto tem 0 vulnerabilidades e `security_rating` A.** O pedido original apontou para a
   página de *Security Hotspots*, e o escopo acordado foi "Hotspots + Vulnerabilities + Bugs" — na
   prática, portanto, **Hotspots + Bugs**. Nenhuma vulnerabilidade foi encontrada para corrigir, e
   isso é um resultado, não uma lacuna da análise.

O `coverage = 0.0%` merece destaque à parte: `apps/web` **tem** 37 arquivos de teste rodando em
Vitest. Zero por cento quase certamente significa que o pipeline **não está enviando o `lcov`** ao
scanner, não que os testes não existam. É o achado mais barato do relatório inteiro e o de maior
efeito no gate — mas a correção é na configuração do scanner/pipeline, fora de `apps/web`
(ver SNR-09).

### Validade dos achados contra o código atual

A análise rodou sobre a branch que o Sonar chama de `main`, alimentada pelo pipeline (que lê
`homolog`). Verificado por `git diff`: **`apps/web` é idêntico entre `origin/homolog` e
`origin/develop`**. Os achados valem 1:1 contra o HEAD de trabalho — nenhum item precisa ser
descartado por drift.

### Limite conhecido desta spec (resolvido em parte — 2026-07-29)

**Leitura: resolvida.** Com *User Token* (`squ_`) a `/api/hotspots/search` respondeu 200 e os 40
hotspots vieram completos. O inventário abaixo é dado real, não inferido. Os tokens de análise
(`sqp_`/`sqa_`) leem `/api/issues` mas dão 403 em hotspots — ver [`context.md`](./context.md).

**Escrita: continua bloqueada.** `canChangeStatus: false` para esta conta, e
`POST /api/hotspots/change_status` responde 403. Classificar exige *Administer Security Hotspots*
no projeto. Portanto `security_hotspots_reviewed` **segue em 0%** até alguém com essa permissão
aplicar a tabela do inventário no painel — mesmo com 12 dos 40 já corrigidos no código.

---

## Goals

- [ ] Os 40 Security Hotspots saem de 0% para **100% revisados** — cada um classificado no painel
      como *Safe*, *Fixed* ou *Acknowledged*, com justificativa escrita.
- [ ] Todo hotspot classificado como risco real tem correção **no código**, não só no painel.
- [ ] Os **39 bugs** são resolvidos, levando `software_quality_reliability_rating` de **4 (D) para
      1 (A)**.
- [ ] Nenhuma correção altera comportamento observável do produto — exceto onde a mudança **é** a
      correção (a11y do SNR-05).
- [ ] O gate `pnpm -C apps/web test` termina com o **mesmo conjunto de falhas pré-existentes**
      (12 falhas em 7 arquivos), verificado por diff de IDs e não por contagem.

## Out of Scope

| Item | Motivo |
| --- | --- |
| **1399 code smells** / `sqale_index` de ~127 h | O escopo acordado é Hotspots + Vulnerabilities + Bugs. Volume de outra ordem; merece roadmap próprio em ondas. |
| **`coverage = 0.0%`** | A correção é fazer o pipeline enviar o `lcov` ao scanner — configuração de CI, fora de `apps/web`. Registrado como SNR-09 (documentar), não como entrega. |
| **`duplicated_lines_density = 20%`** | Refatoração estrutural ampla. As 8 cópias de slugify do SNR-02 são um sintoma; consolidá-las é tentador mas muda comportamento em 8 telas — spec própria. |
| **Headers HTTP (CSP, HSTS, mixed-content, MIME sniffing)** | Decisão D3: quem serve o front é um `httpd:2.4-alpine` cujo Dockerfile vive em `s3://devops-aira/devops.zip`, fora do monorepo. Documentado em SNR-08, não implementado. |
| **Refatorar `useX().loadData()` eliminando a indireção** | Decisão D1: escopo desproporcional e contrário à convenção de `padronizar-hooks-fetching`. O rename para `useData` resolve a regra e a fragilidade. |
| **`features/aira-squad-legacy`** | Feature congelada. **Exceção:** `aira-squad-legacy/lib/squad-tree.test.ts` entra no SNR-04 porque 2 dos 4 achados CRITICAL estão lá e contam no gate. |
| Corrigir os achados dos **outros** projetos Sonar (backends) | Este pedido é sobre `apps/web`. |

---

## Requirements

### SNR-01 — Revisar e classificar os 40 Security Hotspots ⭐ P1

**User Story**: Como responsável técnico, quero cada hotspot revisado e justificado, para que
`security_hotspots_reviewed` chegue a 100% e o painel deixe de ser um passivo opaco.

**Why P1**: é a condição do gate que o pedido original apontou, e a única que hoje está em **0%**.

**Acceptance Criteria**:

1. WHEN a revisão terminar THEN `security_hotspots_reviewed` SHALL ser **100%** para o projeto.
2. WHEN um hotspot for classificado como *Safe* ou *Acknowledged* THEN a justificativa SHALL estar
   escrita no painel **e** refletida na tabela de inventário desta spec.
3. WHEN um hotspot for classificado como risco real THEN SHALL existir correção no código, coberta
   pelos requisitos SNR-06/SNR-07 ou por item novo registrado como desvio de escopo.
4. A conciliação SHALL partir da lista real do painel — o inventário inferido **não** é autoridade.
   ✅ **Feito:** a lista real foi obtida e substituiu a inferida, que estava substancialmente errada
   (ver "Erro de inferência" no inventário).
5. ⚠️ O AC1 **não é alcançável por esta entrega**: a conta disponível não tem permissão de escrita
   em hotspots. A tabela do inventário fica pronta para aplicação por quem tiver.

### SNR-02 — `typescript:S5850` (8×, MAJOR): precedência explícita nas regex de slug

**Acceptance Criteria**:

1. WHEN a regex `/^-+|-+$/g` for reescrita THEN SHALL usar agrupamento explícito
   (`/(?:^-+)|(?:-+$)/g`) e o comportamento SHALL permanecer idêntico.
2. WHEN houver teste cobrindo a função THEN ele SHALL continuar verde sem alteração de expectativa.
3. As 8 ocorrências SHALL ser corrigidas — inclusive `CreateTenantModal.tsx:50`, cuja variante é
   `/^-|-$/g` (sem o `+`).

> **Nota:** a precedência atual **já é** a pretendida — `^-+|-+$` significa `(^-+)|(-+$)`. O Sonar
> pede o agrupamento explícito por legibilidade. É correção de forma, risco ~zero.
>
> ⚠️ **Descoberto depois:** a MESMA regex carrega um segundo achado, o `S5852` (ReDoS), que é
> problema de verdade — quadrático, 55 s em 256k caracteres. O agrupamento do S5850 **não** o
> resolve (medido: 3462 ms antes, 3415 ms depois). A correção real foi trocar o trim por
> `trimHyphens` O(n) — ver o inventário de hotspots e o commit `ceb3094`.

### SNR-03 — `typescript:S6440` (12×, MAJOR): `loadData` → `useData`

**Acceptance Criteria**:

1. WHEN o rename for aplicado THEN os 10 hooks que hoje devolvem `{ loadData }` SHALL devolver
   `{ useData }`, e os 8 consumidores SHALL chamar `useX().useData()`.
2. WHEN o rename for aplicado THEN os 4 arquivos de teste que mockam `{ loadData: () => state }`
   SHALL ser atualizados no mesmo commit — **eles quebram se só a produção for renomeada**.
3. WHEN `pnpm -C apps/web test` rodar THEN o conjunto de falhas SHALL ser idêntico ao baseline.
4. Nenhuma chamada SHALL passar a ser condicional — a semântica de invocação não muda.
5. As assinaturas de tipo que declaram `loadData(): X` SHALL ser renomeadas junto (7 delas).

> **Verificado:** todas as 8 chamadas de consumo já são incondicionais, inclusive
> `OperationsPanel.tsx:206`, que desestrutura antes de chamar. **Não há bug ativo** — o rename
> compra a vigilância do linter contra o bug futuro. Ver D1 em `context.md`.

### SNR-04 — `typescript:S2871` (4×, **CRITICAL**): `.sort()` sem comparador

**Acceptance Criteria**:

1. WHEN `[...next].sort()` for corrigido THEN SHALL receber comparador explícito
   (`(a, b) => a.localeCompare(b)`), nos dois lados da asserção.
2. As 4 ocorrências SHALL ser corrigidas: 2 em `aira-squad/lib/squad-tree.test.ts:33` e 2 em
   `aira-squad-legacy/lib/squad-tree.test.ts:33` (mesma linha, dois `sort()` na mesma expressão).
3. O teste SHALL continuar verde — a ordenação de strings ASCII já coincidia com a de
   `localeCompare` para os dados usados.

### SNR-05 — `typescript:S1082` (7×, MINOR): elementos clicáveis sem acesso por teclado

**Acceptance Criteria**:

1. WHEN um `<div>`/`<h4>` não-interativo tiver `onClick` THEN SHALL receber `role`, `tabIndex={0}` e
   handler de teclado (`onKeyDown` para Enter/Space) — **ou** ser trocado por `<button>`.
2. WHEN o elemento existir só para **parar propagação** (`onClick={(e) => e.stopPropagation()}` em
   `SquadSessionsActivity.tsx:188`) THEN SHALL ser tratado como *não interativo* — a correção certa é
   suprimir a regra com justificativa, não adicionar teclado a um wrapper que não tem ação própria.
3. WHEN o elemento for uma zona de drag-and-drop (`SquadUploadDialog.tsx:129`) THEN SHALL ter
   alternativa acionável por teclado — o input de arquivo já existente satisfaz, se estiver
   alcançável por foco.
4. Este é o único requisito que **muda comportamento observável** — e a mudança é a correção.

### SNR-06 — `typescript:S6544` (3×, MAJOR): promise onde se espera retorno `void`

**Acceptance Criteria**:

1. WHEN uma função `async` for passada a uma prop que espera `void` THEN SHALL ser embrulhada de
   forma que a rejeição não vire *unhandled rejection* (`() => { void fn(); }` com `.catch`, ou
   handler síncrono que trate o erro).
2. As 3 ocorrências SHALL ser corrigidas: `KnowledgePanel.tsx:255`, `use-workspace.ts:96`
   (`onReconnect: refresh`), `auth-session.ts:25`.
3. ⚠️ `auth-session.ts:25` está no caminho do **refresh de token**. A correção SHALL preservar a
   semântica de single-flight (`inFlightRefresh`) — regressão aqui derruba a sessão do usuário.
   SHALL ser coberta pelos testes existentes de `AuthProvider.refresh` e `AuthProvider.401-retry`.

### SNR-07 — Bugs unitários restantes (2×, MAJOR)

**Acceptance Criteria**:

1. `typescript:S3923` em `lib/api.test.ts:23` — o ternário
   `(name) => name.toLowerCase() === 'content-length' ? null : null` retorna `null` nos dois ramos.
   WHEN corrigido THEN o mock SHALL de fato exercitar o caminho em que `content-length` **existe**,
   e não apenas simplificar para `() => null`. **Este é bug de verdade: o teste hoje não testa o que
   diz testar.**
2. `typescript:S3531` em `forms/hooks/use-iniciar-pesquisa.test.tsx:138` — generator sem `yield`.
   WHEN corrigido THEN o generator SHALL manter o comportamento pretendido (lançar `ApiError(422)`
   antes de emitir), sem que o teste deixe de cobrir o cenário.

### SNR-08 — `css:S4662` (3×) e headers HTTP: classificar sem alterar código

**Acceptance Criteria**:

1. `css:S4662` ("Unexpected unknown at-rule `@reference`") em `index.css:32-33` e
   `minimal-tiptap/styles/index.css:7` SHALL ser classificado como **falso positivo** — `@reference`
   é at-rule legítima do **Tailwind v4**, desconhecida do parser CSS do Sonar. O código **não** SHALL
   ser alterado.
2. A supressão SHALL ser feita no painel (*Won't Fix*) **ou** por configuração do scanner, e a
   escolha SHALL ser registrada. Alterar o CSS para agradar o parser quebraria o build do Tailwind.
3. Os hotspots de header (CSP `S5728`, HSTS `S5739`, mixed-content `S5730`, MIME `S5734`), **se**
   aparecerem na lista real, SHALL ser documentados com o patch sugerido de `httpd.conf` e marcados
   como **fora de `apps/web`** — a mudança é em `s3://devops-aira/devops.zip`. Ver D3.

### SNR-09 — Registrar o gap de cobertura (documentação, não entrega)

**Acceptance Criteria**:

1. SHALL ficar registrado que `coverage = 0.0%` com 37 arquivos de teste existentes indica **`lcov`
   não enviado ao scanner**, não ausência de testes.
2. SHALL constar o que falta. ⚠️ **Corrigido durante a execução:** a suposição inicial de que o
   provider v8 já estava configurado estava **errada** — aquilo vale para o `api-app`. Verificado
   em `apps/web/vitest.config.ts`: **não há seção `coverage`**, e **`@vitest/coverage-v8` não está
   instalado**. São 4 passos, não 1:
   1. instalar `@vitest/coverage-v8` como devDependency de `apps/web`;
   2. adicionar `test.coverage` ao `vitest.config.ts` com `provider: 'v8'` e
      `reporter: ['text', 'lcov']`;
   3. adicionar script `"test:coverage": "vitest run --coverage"` ao `package.json`;
   4. apontar `sonar.javascript.lcov.reportPaths=apps/web/coverage/lcov.info` no scanner e fazer o
      pipeline rodar o passo de cobertura **antes** da análise.
3. Este requisito **não** entrega a correção — é o insumo para a decisão de quem cuida do pipeline.
   Os passos 1–3 são em `apps/web` e caberiam numa spec própria; o 4 é de CI.

---

## Inventário

### Bugs — 39/39, dado direto da API (autoridade)

| Regra | Sev | N | Arquivos |
| --- | --- | --- | --- |
| `typescript:S6440` | MAJOR | 12 | `admin/hooks/use-global-audit.ts:59`, `use-internal-audit.ts:42`, `use-internal-members.ts:43,44,45,53`, `use-overdue-invoices.ts:57`, `use-system-errors.ts:55`, `use-tenants-usage.ts:61,63,74`, `tenants/hooks/use-mjv-assignments.ts:47` |
| `typescript:S5850` | MAJOR | 8 | `aira-squad/CanvasView.tsx:101`, `aira-squad/components/SquadFilesView.tsx:67`, `quali-research/hooks/use-criar-questionario.ts:14`, `research/components/bloco-anchor.ts:8`, `research/services/entrevistas-api.ts:135`, `settings/components/email-sends/CreateScenarioDialog.tsx:44`, `tenants/components/CreateTenantModal.tsx:50`, `lib/slugify.ts:7` |
| `typescript:S1082` | MINOR | 7 | `aira-squad/library/SquadSessionsActivity.tsx:188`, `aira-squad/library/SquadUploadDialog.tsx:129`, `review/components/GroupHeader.tsx:97`, `users/components/GroupQuestionsPanel.tsx:108`, `workspaces/components/ChatSessionList.tsx:75`, `workspaces/components/SourceItem.tsx:148`, `layouts/AppLayout.tsx:229` |
| `typescript:S2871` | **CRITICAL** | 4 | `aira-squad/lib/squad-tree.test.ts:33` (2×), `aira-squad-legacy/lib/squad-tree.test.ts:33` (2×) |
| `css:S4662` | MAJOR | 3 | `components/ui/minimal-tiptap/styles/index.css:7`, `index.css:32`, `index.css:33` |
| `typescript:S6544` | MAJOR | 3 | `workspaces/components/KnowledgePanel.tsx:255`, `workspaces/hooks/use-workspace.ts:96`, `lib/auth-session.ts:25` |
| `typescript:S3923` | MAJOR | 1 | `lib/api.test.ts:23` |
| `typescript:S3531` | MAJOR | 1 | `forms/hooks/use-iniciar-pesquisa.test.tsx:138` |

### Security Hotspots — 40/40, dado direto da API (autoridade)

Obtido em 2026-07-29 com **User Token** (`squ_`), fechando a T1. **Substitui o inventário inferido**,
que estava substancialmente errado — ver "Erro de inferência" abaixo.

| Regra | Arquivo:linha | Veredito | Justificativa |
| --- | --- | --- | --- |
| `S5852` | `src/features/aira-squad/CanvasView.tsx:101` | **Fixed** | Quadrática (55 s em 256k). Trocada por `trimHyphens` O(n) — commit `ceb3094`. |
| `S5852` | `src/features/aira-squad/components/SquadFilesView.tsx:67` | **Fixed** | Quadrática (55 s em 256k). Trocada por `trimHyphens` O(n) — commit `ceb3094`. |
| `S5852` | `src/features/aira-squad/components/TotemShareModal.tsx:55` | **Fixed** | Quadrática (14,9 s em 64k pontos). Domínio em segmentos sem ponto — commit `cb9e211`. |
| `S5852` | `src/features/auth/ForgotPasswordView.tsx:17` | **Fixed** | Quadrática (14,9 s em 64k pontos). Domínio em segmentos sem ponto — commit `cb9e211`. |
| `S5852` | `src/features/auth/components/LoginForm.tsx:39` | **Fixed** | Quadrática (14,9 s em 64k pontos). Domínio em segmentos sem ponto — commit `cb9e211`. |
| `S5852` | `src/features/quali-research/hooks/use-criar-questionario.ts:14` | **Fixed** | Quadrática (55 s em 256k). Trocada por `trimHyphens` O(n) — commit `ceb3094`. |
| `S5852` | `src/features/research/components/bloco-anchor.ts:8` | **Fixed** | Quadrática (55 s em 256k). Trocada por `trimHyphens` O(n) — commit `ceb3094`. |
| `S5852` | `src/features/research/services/entrevistas-api.ts:135` | **Fixed** | Quadrática (55 s em 256k). Trocada por `trimHyphens` O(n) — commit `ceb3094`. |
| `S5852` | `src/features/settings/components/email-sends/CreateScenarioDialog.tsx:44` | **Fixed** | Quadrática (55 s em 256k). Trocada por `trimHyphens` O(n) — commit `ceb3094`. |
| `S5852` | `src/features/tenants/components/BulkInviteMembersModal.tsx:43` | **Fixed** | Quadrática (14,9 s em 64k pontos). Domínio em segmentos sem ponto — commit `cb9e211`. |
| `S5852` | `src/features/tenants/components/CreateTenantModal.tsx:156` | **Fixed** | Quadrática (14,9 s em 64k pontos). Domínio em segmentos sem ponto — commit `cb9e211`. |
| `S5852` | `src/lib/slugify.ts:7` | **Fixed** | Quadrática (55 s em 256k). Trocada por `trimHyphens` O(n) — commit `ceb3094`. |
| `S5852` | `src/features/aira-squad-legacy/LibraryView.tsx:88` | Acknowledged | Quadrática, mas a entrada não é hostil: padding base64 em teste / barra final de rota interna. Sem input de usuário. |
| `S5852` | `src/features/auth/components/LoginForm.test.tsx:11` | Acknowledged | Quadrática, mas a entrada não é hostil: padding base64 em teste / barra final de rota interna. Sem input de usuário. |
| `S5852` | `src/features/settings/hooks/use-settings-navigation.ts:177` | Acknowledged | Quadrática, mas a entrada não é hostil: padding base64 em teste / barra final de rota interna. Sem input de usuário. |
| `S5852` | `src/providers/AuthProvider.401-retry.test.tsx:15` | Acknowledged | Quadrática, mas a entrada não é hostil: padding base64 em teste / barra final de rota interna. Sem input de usuário. |
| `S5852` | `src/providers/AuthProvider.refresh.test.tsx:11` | Acknowledged | Quadrática, mas a entrada não é hostil: padding base64 em teste / barra final de rota interna. Sem input de usuário. |
| `S5852` | `src/providers/AuthProvider.test.ts:22` | Acknowledged | Quadrática, mas a entrada não é hostil: padding base64 em teste / barra final de rota interna. Sem input de usuário. |
| `S5852` | `src/providers/useCanUseFeature.test.tsx:10` | Acknowledged | Quadrática, mas a entrada não é hostil: padding base64 em teste / barra final de rota interna. Sem input de usuário. |
| `S1523` | `src/components/ui/minimal-tiptap/utils.ts:70` | Safe | Falso positivo, e o inverso do risco: a string `javascript:` está na lista `blockedProtocols`, ou seja, é a checagem que BLOQUEIA o protocolo. |
| `S2068` | `src/lib/password-strength.ts:30` | Safe | Falso positivo: não há credencial. São rótulo de erro de validação de força de senha, textos de UI em português e `password: 'x'` em login mockado de teste. |
| `S2068` | `src/lib/ui/copy.ts:55` | Safe | Falso positivo: não há credencial. São rótulo de erro de validação de força de senha, textos de UI em português e `password: 'x'` em login mockado de teste. |
| `S2068` | `src/lib/ui/copy.ts:56` | Safe | Falso positivo: não há credencial. São rótulo de erro de validação de força de senha, textos de UI em português e `password: 'x'` em login mockado de teste. |
| `S2068` | `src/providers/AuthProvider.refresh.test.tsx:215` | Safe | Falso positivo: não há credencial. São rótulo de erro de validação de força de senha, textos de UI em português e `password: 'x'` em login mockado de teste. |
| `S2068` | `src/providers/useCanUseFeature.test.tsx:89` | Safe | Falso positivo: não há credencial. São rótulo de erro de validação de força de senha, textos de UI em português e `password: 'x'` em login mockado de teste. |
| `S2245` | `src/components/ui/minimal-tiptap/utils.ts:129` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S2245` | `src/features/aira-squad/creation/SquadCreationChat.tsx:97` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S2245` | `src/features/aira-squad/library/SquadUploadDialog.tsx:101` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S2245` | `src/features/workspaces/components/CreateWorkspaceModal.tsx:51` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S2245` | `src/features/workspaces/components/CreateWorkspaceModal.tsx:262` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S2245` | `src/features/workspaces/hooks/use-knowledge-uploads.ts:138` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S2245` | `src/lib/api.ts:67` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S2245` | `src/providers/PersonaGruposProvider.tsx:83` | Safe | PRNG não-criptográfico: id de UI / jitter de backoff / largura de skeleton / taxa de erro do mock. Nenhum alimenta decisão de segurança, token ou chave. |
| `S5852` | `src/components/ui/minimal-tiptap/extensions/markdown-paste/markdown-paste.ts:13` | Safe | Linear na medição (128k → <1 ms). Não há ambiguidade de quantificador explorável. |
| `S5852` | `src/components/ui/minimal-tiptap/utils.ts:182` | Safe | Linear na medição (128k → <1 ms). Não há ambiguidade de quantificador explorável. |
| `S5852` | `src/features/admin/hooks/use-tenant-overview.ts:45` | Safe | Linear na medição (128k → <1 ms). Não há ambiguidade de quantificador explorável. |
| `S5852` | `src/features/aira-squad/lib/squad-zip-parser.ts:59` | Safe | Linear na medição (128k → <1 ms). Não há ambiguidade de quantificador explorável. |
| `S5852` | `src/features/aira-squad/lib/squad-zip-parser.ts:70` | Safe | Linear na medição (128k → <1 ms). Não há ambiguidade de quantificador explorável. |
| `S5852` | `src/features/research/lib/chip-parsers.ts:75` | Safe | Linear na medição (128k → <1 ms). Não há ambiguidade de quantificador explorável. |
| `S5852` | `src/features/research/lib/chip-parsers.ts:75` | Safe | Linear na medição (128k → <1 ms). Não há ambiguidade de quantificador explorável. |

**Totais:** Fixed 12 · Acknowledged 7 · Safe 21 · **40** no total


**Sem permissão para classificar:** `canChangeStatus: false` para esta conta —
`POST /api/hotspots/change_status` responde 403. A tabela acima está pronta para ser aplicada no
painel por alguém com *Administer Security Hotspots*. Enquanto não for aplicada,
`security_hotspots_reviewed` **continua em 0%** e o gate segue reprovando por essa condição, mesmo
com os 12 já corrigidos no código.

### ⚠️ Erro de inferência — registrado de propósito

O inventário inferido por varredura local errou feio, e vale registrar para não se repetir:

| Categoria | Inferido | Real |
| --- | --- | --- |
| `S5852` (ReDoS) | **0** | **26 (65% do total)** |
| `S5148` (window.open) | 3 | **0 — não existe** |
| `S2255` (cookies) | até 6 | **0** |
| `S2068` | 5, em `mocks/settings-mock-data.ts` | 5, em arquivos **totalmente outros** |
| `S2245` | 9 | 8 |
| `S5332` | 15 candidatos | **0** (loopback é excepcionado) |

**A lição:** a busca local achou o que eu sabia procurar. ReDoS não se acha por `grep` — exige
análise de ambiguidade de quantificador, que é justamente o que o Sonar faz. E o `S5148`, que eu ia
"corrigir" com risco real de quebrar a exportação de PDF em 3 telas, **nunca esteve no relatório**.
Bloquear a T9 na conciliação evitou uma mudança arriscada e inútil.

**Segundo erro, na medição.** A primeira medição do ReDoS de slug deu linear e eu quase classifiquei
como *Safe*. A string de ataque começava com hífen — o que faz a alternativa `^-+` casar no offset 0
e o regex sair de imediato. Era o **melhor** caso disfarçado de pior. Com `X` + hífens + `X` o
tempo explode para 55 s em 256k. Medir mal é pior do que não medir: produz um "Safe" com aparência
de evidência.

---

## Riscos

| Risco | Mitigação |
| --- | --- |
| Corrigir hotspot inferido que não existe no painel, ou deixar passar um que existe | T1 é bloqueante: nada de hotspot antes da conciliação. |
| `noopener` faz `window.open` devolver `null` e quebra a exportação de PDF em 3 telas | Testar manualmente os 3 fluxos (canvas, persona, pesquisa) antes de fechar o SNR-01. O código já trata `if (!win)`, mas com `toast` de pop-up bloqueado — mensagem errada para esta causa. |
| Rename do SNR-03 quebrar testes que mockam `{ loadData }` | Renomear produção + 4 mocks no mesmo commit; gate por diff de IDs de falha. |
| Regressão no refresh de token (SNR-06) derrubar sessões | Cobrir por `AuthProvider.refresh.test.tsx` e `AuthProvider.401-retry.test.tsx`, que já existem. |
| `apps/web` **não tem `strictNullChecks`** e `pnpm lint` está quebrado (eslint ausente) | Nenhum critério de aceite desta spec depende de `typecheck` ou `lint` para provar correção. O gate é `pnpm -C apps/web test` + verificação manual. |
| Gate lido por contagem mascarar regressão | 12 falhas pré-existentes em 7 arquivos: comparar **conjunto de IDs**, nunca o número. |
| A próxima análise só rodar no pipeline (`homolog`) | O efeito no painel só aparece depois do merge. Prever janela entre entrega e confirmação do gate. |

## Referências

- Painel: `https://sonarlab.mjv.com.br/security_hotspots?id=Aira-Platform-Dev-Frontend`
- Decisões e limites de acesso: [`context.md`](./context.md)
- Padrão de fetching que motiva D1: `.specs/features/padronizar-hooks-fetching/spec.md`
- Deploy do front / Dockerfile fora do repo: `project_frontend_deploy_codepipeline_s3_devops`
