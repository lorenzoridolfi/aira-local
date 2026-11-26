# As 5 condições que ainda travam o gate — Tasks

**Spec:** [`spec.md`](spec.md) · **Branch:** `fix/sonar-frontend-gate-restante`
**Status:** **Fase A ✅ implementada e verificada** (2026-08-03) — falta só A4 (medir no `sonarlab`
após o merge). Fases B e C **não detalhadas** — ver nota ao fim.

| Tarefa | Status | Resultado medido |
| --- | --- | --- |
| A1 `S3358` | ✅ `6b94902e` | 40/40 no `LibraryView.test.tsx`; `medium_issues` do controle = 3 (só as CSS) |
| A2 supressão | ✅ `0c4ac673` | sintaxe válida na 26.2 — provada por A/B, não presumida |
| A3 scan local | ✅ | **A/B em projeto virgem** (ver abaixo) |
| Gate de regressão | ✅ | **180 arquivos / 1431 testes, ZERO falhas**; `pnpm --filter web build` verde |
| A4 `sonarlab` | ⏳ | depende do merge em `homolog` |

### A3 — o A/B que prova a supressão

O Sonar **local não servia como verificação**: as 3 `css:S4662` estão lá marcadas
`status=RESOLVED resolution=FALSE-POSITIVE` desde a onda anterior, então um scan dando 0 não
provaria nada. Feito A/B em **dois projetos virgens** (apagados depois), controle com
`-Dsonar.issue.ignore.multicriteria.e1.ruleKey=css:S9999` — a linha de comando sobrepõe o arquivo,
então só a supressão muda entre os dois:

| | `probe-a` (controle) | `probe-b` (com a supressão) |
| --- | ---: | ---: |
| issues CSS não resolvidas | **3 × S4662** | **0** |
| `bugs` | 3 | **0** |
| `software_quality_medium_issues` | 3 | **0** |
| `software_quality_reliability_rating` | **3,0 (C)** | **1,0 (A)** |
| `ncloc` de CSS | 551 | **551** |

⚠️ **O `ncloc` de CSS idêntico é o que dá validade ao teste.** Sem ele, `0 issues` seria compatível
com "o CSS não foi analisado" — e a conclusão sairia errada com aparência de evidência. A supressão
tirou a **regra**, não os arquivos.

Confirma também a previsão central da spec: `reliability_rating` C→**A** vem só dessas 3.

**Decisões tomadas (2026-08-03):**

| # | Decisão |
| --- | --- |
| **D1** | ✅ **Sim** — suprimir `css:S4662` via `sonar.issue.ignore.multicriteria`, com escopo **por regra em `**/*.css`**, não por arquivo. Razão: `@source`/`@reference`/`@theme`/`@utility` são vocabulário do Tailwind v4 que o parser CSS do Sonar não conhece — a regra é sistematicamente inaplicável neste código, não é caso pontual. Suprimir os dois arquivos inteiros mascararia achados futuros neles. |
| **D2** | ✅ **Separar** — cobertura 56%→80% (5.475 unidades) vira campanha própria. Com o deploy desbloqueado não há razão para prender A e B a ela. |
| **D3** | ⏸ **Adiado para a Fase B** — não suprimir em bloco o vendorizado. São 3 arquivos; ler sai mais barato que justificar exclusão de regra de segurança por caminho. |
| **D4** | ⏸ **Última tarefa de todas, e só com o gate verde.** Religar `sonar.qualitygate.wait` transforma qualquer queda futura de cobertura em deploy quebrado — é o incidente de 30/07 de novo. |

---

## FASE A — fechar C1, C2 e C3

Alvo: `new_software_quality_medium_issues` 1→**0** · `software_quality_medium_issues` 4→**0** ·
`software_quality_reliability_rating` C→**A**.

### A1: Extrair o ternário aninhado de `LibraryView.tsx`

- **What:** eliminar `typescript:S3358` — ternário aninhado no cálculo de `dialogNoun`
- **Where:** `apps/web/src/features/aira-squad/LibraryView.tsx:409-412`
- **Depends on:** —
- **Reuses:** nada; é local ao componente
- **Done when:** o valor de `dialogNoun` é idêntico para as 3 entradas possíveis
  (`editingExpert.kind === "stakeholder"`, `editingExpert.kind` outro, `createKind` em ambos os
  casos) e não há mais ternário dentro de ternário na expressão
- **Tests:** unit (Vitest) — matriz `TESTING.md` para `web components`. Só acrescentar teste se o
  comportamento de `dialogNoun` ainda não estiver coberto; é refatoração de expressão pura
- **Gate:** `pnpm --filter web test` sem falha nova (diff de IDs) · `pnpm --filter web build` verde
- **Requisito:** `SONARGT-01`

⚠️ É **refatoração de expressão, não mudança de regra**. Se o valor mudar para qualquer entrada, é
regressão — o `(editingExpert ? editingExpert.kind : createKind)` interno é parte do dado, não do
aninhamento que a regra reclama.

### A2: Suprimir `css:S4662` no `sonar-project.properties`

- **What:** acrescentar `sonar.issue.ignore.multicriteria` para `css:S4662` em `**/*.css`
- **Where:** `apps/web/sonar-project.properties` (versionado desde 29/07)
- **Depends on:** —  (independente de A1; arquivos diferentes)
- **Reuses:** o próprio arquivo já documenta cada exclusão com o **porquê** — seguir esse padrão
- **Done when:** o bloco existe, comentado com a razão (at-rules do Tailwind v4), e o escopo é a
  **regra em `**/*.css`** — nunca `sonar.exclusions` do arquivo
- **Tests:** none (configuração de análise; não há código a exercitar)
- **Gate:** verificação real é a análise seguinte no `sonarlab` — ver A4
- **Requisitos:** `SONARGT-02`, `SONARGT-03`

⚠️ **A sintaxe precisa ser conferida contra a 26.2, não presumida.** A propriedade existe
(confirmada em `/api/settings/list_definitions`, categoria `exclusions`), mas a forma
`…multicriteria.<id>.ruleKey` / `.resourceKey` **não foi verificada nesta versão**. Verificar no
SonarQube **local** (mesma 26.2, já no ar) antes de considerar A2 pronta — é exatamente para isso
que a instância local existe.

### A3: Verificar no Sonar local

- **What:** rodar `pnpm sonar:scan --coverage` e confirmar que `css:S4662` sumiu e que nenhuma
  outra regra de CSS foi junto
- **Depends on:** A1, A2
- **Done when:** `issues/search?rules=css:S4662&resolved=false` = 0 no local **e** o total de issues
  de CSS caiu **exatamente 3** — se caiu mais, o escopo da supressão está largo demais
- **Gate:** o `lcov.info` precisa ser **novo** (checar `mtime`) — analisar com lcov velho publica
  número que descreve outro código
- **Requisito:** `SONARGT-03`

### A4: Confirmar no `sonarlab` após o merge

- **What:** ler `qualitygates/project_status` na análise seguinte ao merge em `homolog`
- **Depends on:** A3 + merge
- **Done when:** `new_software_quality_medium_issues` = 0 · `software_quality_medium_issues` = 0 ·
  `software_quality_reliability_rating` = 1 (A) · e as **11 condições verdes seguem verdes**
- **Tests:** none (medição)
- **Requisitos:** `SONARGT-01`, `SONARGT-02`, `SONARGT-09`

⚠️ Exige *User Token* (`squ_`) pedido ao usuário — o secret `sonar/auth` é negado à role SSO e o
token de análise dá 403 em parte das rotas.

---

## FASES B e C — não detalhadas de propósito

**Fase B (C4, os 19 hotspots):** veredito por item antes de qualquer supressão, com os 8 `S5852`
**medidos** (payload adversário `X`+`---`+`X`, nunca `----X`). D3 se decide aqui, depois de ler os
3 arquivos vendorizados. Detalhar quando a Fase A fechar.

**Fase C (C5, cobertura):** spec própria por D2. Gap de 5.475 unidades; `settings` + `workspaces` +
`aira-squad` + `tenants` somam 6.064 — as 4 features cobrem o gap inteiro.

Detalhar contra número **novo**, nunca contra o desta spec: planejar contra retrato velho é o erro
que fez a onda 1 apostar na issue errada.

---

## Diagram-Definition Cross-Check

| Tarefa | `Depends on` no corpo | Diagrama | Status |
| --- | --- | --- | --- |
| A1 | None | raiz | ✅ |
| A2 | None | raiz (paralela a A1 — arquivos distintos) | ✅ |
| A3 | A1, A2 | A1→A3, A2→A3 | ✅ |
| A4 | A3 + merge | A3→A4 | ✅ |

A1 e A2 são `[P]`: não compartilham arquivo (`LibraryView.tsx` × `sonar-project.properties`) e não
dependem uma da outra. Ficam em **commits separados** — um é código, o outro é configuração de
análise, e misturá-los tornaria impossível reverter só a supressão.

## Test Co-location Validation

| Tarefa | Camada | Matriz (`TESTING.md`) exige | Tarefa diz | Status |
| --- | --- | --- | --- | --- |
| A1 | `web components` | Unit (Vitest) | unit | ✅ |
| A2 | configuração de análise | — | none | ✅ |
| A3, A4 | medição | — | none | ✅ |
