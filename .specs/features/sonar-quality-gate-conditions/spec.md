# Condições do Quality Gate do SonarQube — `apps/web` (Onda 1) — Specification

## Problem Statement

O quality gate `Sonar way (legacy)` do projeto `Aira-Platform-Dev-Frontend` está em **ERROR**, e
isso **não é só um painel vermelho: é o deploy do front parado**. O `sonar-scanner` roda dentro
do buildspec do CodeBuild `FRONTEND` com `-Dsonar.qualitygate.wait=true`; com o gate reprovado,
ele sai com código 1 e derruba a fase `BUILD` antes do `pnpm run build`. Todos os builds
recentes do `FRONTEND` falharam por isso.

O pedido chegou como um print das *Conditions on New Code* — 8 condições. O gate real tem
**16**: essas 8 e as mesmas 8 sobre *Overall Code*. As primeiras incidem sobre **277 linhas**;
as segundas, sobre **93 321**.

Esta spec é a **onda 1**: fecha as 4 condições de New Code que reprovam, destrava o deploy,
publica a cobertura que já existe mas nunca chegou ao scanner, e derruba a duplicação onde ela
está concentrada. A **onda 2** — spec própria — fecha as condições de Overall que sobram.

### Retrato do gate (análise de 2026-07-29 16:29, branch `main` ← `homolog`)

**Conditions on New Code** — período `PREVIOUS_VERSION` desde 2026-07-28 22:43, **277 linhas novas**:

| Condição | Métrica | Limite | Atual | |
| --- | --- | --- | --- | :-: |
| Security Hotspots Reviewed | `new_security_hotspots_reviewed` | ≥ 100% | não avaliada — 0 hotspots em código novo | ✅ |
| Coverage | `new_coverage` | ≥ 80% | **0,0%** | ❌ |
| Duplicated Lines (%) | `new_duplicated_lines_density` | ≤ 3% | 1,44% | ✅ |
| Maintainability Rating | `new_maintainability_rating` | A | **B** | ❌ |
| High Severity Issues | `new_software_quality_high_issues` | 0 | **1** | ❌ |
| Medium Severity Issues | `new_software_quality_medium_issues` | 0 | **5** | ❌ |
| Reliability Rating | `new_reliability_rating` | A | A | ✅ |
| Security Rating | `new_security_rating` | A | A | ✅ |

**Conditions on Overall Code** — o bloco que o print não mostra:

| Condição | Métrica | Limite | Atual | Onda |
| --- | --- | --- | --- | :-: |
| Security Hotspots Reviewed | `security_hotspots_reviewed` | ≥ 100% | **0,0%** (28 a revisar) | 1 † |
| Coverage | `coverage` | ≥ 80% | **0,0%** relatado · **41,2% real** | 1 → 2 |
| Duplicated Lines (%) | `duplicated_lines_density` | ≤ 3% | **20,0%** (22 099 linhas) | **1** |
| Maintainability Rating | `software_quality_maintainability_rating` | A | A | ✅ |
| High Severity Issues | `software_quality_high_issues` | 0 | **90** | 2 |
| Medium Severity Issues | `software_quality_medium_issues` | 0 | **368** | 2 |
| Reliability Rating | `software_quality_reliability_rating` | A | **D** | 1 (→C) → 2 (→A) |
| Security Rating | `software_quality_security_rating` | A | A | ✅ |

† depende de permissão que a conta não tem — ver SQG-07.

### Os três achados que mudam o cálculo

1. **`coverage = 0,0%` não é ausência de teste.** A suíte roda **1016 testes passando** em 162
   arquivos e produz **44,4% de linhas / 37,7% de branches** — ~41,2% pela fórmula do Sonar,
   medido nesta sessão. O buildspec **já declara** `-Dsonar.javascript.lcov.reportPaths=coverage/lcov.info`,
   mas **nenhum passo do build roda os testes**: o arquivo nunca existe. É o achado mais barato
   do relatório e o de maior efeito sobre duas condições ao mesmo tempo.
2. **A duplicação de 20% não é difusa.** 93% dela está em `src/mocks` (fixture) e no par
   `aira-squad` / `aira-squad-legacy`, que são espelhos exatos arquivo a arquivo. E
   `aira-squad-legacy` é **código morto**: `App.tsx` nunca o importa.
3. **O *Reliability Rating* D é sustentado por um único achado.** Das 108 issues com impacto de
   reliability, exatamente **uma** é HIGH: `typescript:S7767` em
   `features/aira-squad/LibraryView.tsx:71`. Corrigida, o rating cai para C. Chegar a **A**
   exige zerar as 108 — isso é onda 2.

---

## Goals

- [ ] **O deploy do front volta a acontecer.** O build do CodeBuild `FRONTEND` conclui com
      sucesso e a imagem chega ao ECR.
- [ ] As **4 condições de New Code que reprovam** passam a OK, sem afrouxar limite nenhum.
- [ ] A cobertura relatada sai de **0,0% para ≥ 35%** — o número real, que já existe.
      *(Limite ajustado de 40% para 35% em 2026-07-29, medido: com `aira-squad-legacy` removido
      em T3 a cobertura de linhas caiu de 44,0% para 38,3%, e a fórmula do Sonar — que mistura
      linhas e condições — projeta ~36%. O 40% original foi escrito antes da medição.)*
- [ ] `duplicated_lines_density` sai de **20,0% para ≤ 3%**, verificado por medição do scanner e
      não por estimativa.
- [ ] `software_quality_reliability_rating` sai de **D para C** (o caminho até A é onda 2).
- [ ] A suíte de `apps/web` termina com **zero falhas**, para que o passo de teste possa entrar
      no CI sem `|| true`.
- [ ] Nenhuma correção altera comportamento observável do produto — exceto onde a mudança **é** a
      correção (a11y de `S6819`/`S6845`/`S1082`).

## Out of Scope

| Item | Motivo |
| --- | --- |
| **Cobertura de 41% → 80%** (`coverage`, Overall) | ~6–8 mil linhas a cobrir com teste novo. Onda 2, com spec e faseamento próprios. A onda 1 entrega o encanamento (`lcov` publicado) sem o qual a onda 2 não tem placar. |
| **Os 90 HIGH e 368 MEDIUM restantes** (Overall) | `S3776` (45), `S2004` (23), `S3358` (131), `S4624` (37)… são refatorações de complexidade e de estilo em ~450 pontos. Onda 2. |
| **`software_quality_reliability_rating` de C até A** | Exige zerar as 108 issues com impacto de reliability, não só o único HIGH. Onda 2. |
| **Outros projetos do sonarlab** (backends) | Decisão do usuário: escopo é `Aira-Platform-Dev-Frontend`. Cada backend tem stack e runner próprios; herdam do mesmo gate default e provavelmente têm o mesmo buraco de `lcov`, mas não entram aqui. |
| **Trocar o gate do projeto** por um mais frouxo | Ver D3 em [`context.md`](./context.md): exige a mesma permissão de admin que hoje falta, então não é atalho. |
| **Refatorar `src/mocks` para eliminar duplicação real** | Duplicação entre fixtures de persona é o formato esperado do dado. Vai para `sonar.cpd.exclusions`. |
| **Headers HTTP (CSP, HSTS)** | Herdado da spec anterior: quem serve o front é um `httpd:2.4-alpine` cujo Dockerfile vive em `s3://devops-aira/devops.zip`, fora do monorepo. |

---

## Requirements

### SQG-01 — A cobertura sai do repositório em formato `lcov` ⭐ P1

**User Story**: Como responsável técnico, quero que a suíte de `apps/web` produza
`coverage/lcov.info`, para que o scanner pare de relatar 0% sobre um projeto que tem 1016 testes
passando.

**Why P1**: destrava sozinho **duas** condições do gate (`coverage` e `new_coverage`), é a
mudança mais barata do relatório, e sem ela a onda 2 não tem como medir progresso.

**Acceptance Criteria**:

1. WHEN `pnpm -C apps/web test:coverage` roda THEN o comando SHALL gerar
   `apps/web/coverage/lcov.info` não vazio.
2. WHEN a suíte tiver falhas THEN o relatório de cobertura SHALL ser gerado assim mesmo
   (`coverage.reportOnFailure: true`) — sem isso, uma única falha apaga o relatório inteiro.
3. WHEN a cobertura for calculada THEN arquivos de teste, `src/test/**` e `src/mocks/**` SHALL
   estar fora do denominador.
4. WHEN o provider for instalado THEN a versão SHALL ser **exatamente** a do `vitest` em uso
   (4.1.5) — `@vitest/coverage-v8@^4.1.4` resolve para 4.1.10 e quebra o peer.
5. WHEN o `.gitignore` for verificado THEN `apps/web/coverage/` SHALL estar ignorado.

**Independent Test**: rodar o script e abrir `coverage/lcov.info`; conferir que o total bate com
o `text-summary` impresso.

---

### SQG-02 — As 12 falhas pré-existentes da suíte são eliminadas ⭐ P1

**User Story**: Como responsável técnico, quero a suíte verde, para que o passo de teste possa
entrar no buildspec sem `|| true` — um passo de teste que tolera falha é decoração.

**Why P1**: é pré-requisito de SQG-05. Enquanto a suíte falhar, ou o CI quebra, ou o CI mente.

**Estado medido** (`vitest run --testTimeout=30000`, nesta sessão) — **12 falhas em 7 arquivos**:

| Arquivo | Falhas | Observação |
| --- | :-: | --- |
| `features/home-legacy/HomeView.test.tsx` | 4 | **desaparecem com SQG-04** (o arquivo é apagado) |
| `features/research/components/QualiCard.test.tsx` | 2 | navegação `/quali/research` (comportamento legado) |
| `features/forms/hooks/use-iniciar-pesquisa.test.tsx` | 2 | fluxo SSE + navegação |
| `features/admin/hooks/use-internal-members.test.ts` | 1 | mapeamento `lastAccessAt` → `last_access_at` |
| `providers/useCanUseFeature.test.tsx` | 1 | `mjv` sem cliente → `workspaces` false |
| `features/synthetic-users/components/HomeQualiView.test.tsx` | 1 | navegação pós-sucesso |
| `features/quali-research/QualiResearchView.test.tsx` | 1 | delay de 300 ms no select de persona |

Restam **8 falhas em 6 arquivos** depois de SQG-04.

**Acceptance Criteria**:

1. WHEN `pnpm -C apps/web test` roda THEN SHALL terminar com **0 falhas**.
2. WHEN uma falha for corrigida THEN a correção SHALL ser no que estiver errado — teste **ou**
   produção. Um teste que documenta comportamento que o produto não tem mais é o teste que muda;
   um teste que pega bug de verdade obriga a mudar a produção.
3. WHEN uma falha se revelar de ambiente (timeout sob carga, e não defeito) THEN SHALL ser
   tratada como o `LibraryView` já foi — `testTimeout` explícito no arquivo, com o motivo escrito
   em comentário —, nunca com `skip`.
4. WHEN a suíte rodar sob `--coverage` THEN SHALL continuar em 0 falhas: a instrumentação
   acrescenta latência e estoura `testTimeout` de 5 s em testes que passam sem ela.

⚠️ **Ler por diff de IDs, nunca por contagem.** Rodadas diferentes derrubam testes **diferentes**
sob carga. A rodada sem `--testTimeout` elevado deu 14 falhas em 8 arquivos; com 30 s, 12 em 7.

**Independent Test**: `pnpm -C apps/web test` e `pnpm -C apps/web test:coverage`, ambos verdes.

---

### SQG-03 — As 4 condições de New Code passam ⭐ P1

**User Story**: Como responsável técnico, quero que o código escrito no período corrente entre
limpo, para que o bloco do print pare de reprovar.

**Why P1**: é literalmente o pedido do usuário.

**Inventário completo — 14 achados** (`/api/issues/search?inNewCodePeriod=true&resolved=false`):

| Regra | Sev. | Arquivo:linha | O que é |
| --- | :-: | --- | --- |
| `typescript:S2004` | **HIGH** | `features/workspaces/components/KnowledgePanel.tsx:259` | funções aninhadas > 4 níveis |
| `typescript:S6819` | MEDIUM | `features/aira-squad/library/SquadUploadDialog.tsx:129` | `role="button"` em vez de `<button>` |
| `typescript:S6819` | MEDIUM | `features/review/components/GroupHeader.tsx:97` | idem |
| `typescript:S6819` | MEDIUM | `layouts/AppLayout.tsx:229` | idem |
| `typescript:S6845` | MEDIUM | `features/workspaces/components/ChatSessionList.tsx:86` | `tabIndex` em elemento não-interativo |
| `typescript:S6845` | MEDIUM | `features/workspaces/components/SourceItem.tsx:156` | idem |
| `typescript:S7781` | LOW ×8 | `aira-squad/CanvasView.tsx:102` · `aira-squad/components/SquadFilesView.tsx:68` · `quali-research/hooks/use-criar-questionario.ts:15` · `research/components/bloco-anchor.ts:10` · `research/services/entrevistas-api.ts:136` · `settings/components/email-sends/CreateScenarioDialog.tsx:45` · `tenants/components/CreateTenantModal.tsx:55` · `lib/slugify.ts:27` | `replace()` global → `replaceAll()` |

**Acceptance Criteria**:

1. WHEN a próxima análise rodar THEN `new_software_quality_high_issues` SHALL ser **0**.
2. WHEN a próxima análise rodar THEN `new_software_quality_medium_issues` SHALL ser **0**.
3. WHEN a próxima análise rodar THEN `new_maintainability_rating` SHALL ser **A**.
4. WHEN a próxima análise rodar THEN `new_coverage` SHALL ser **≥ 80%** sobre as linhas novas —
   atendido por SQG-01 mais teste para o que a onda introduzir. Ver *Edge Cases*.
5. WHEN os 8 `S7781` forem corrigidos THEN `replaceAll` SHALL substituir `replace` **apenas** onde
   o regex tem flag `g` — trocar sem a flag muda o comportamento de uma substituição para todas.
6. WHEN um `S6819` for corrigido THEN o elemento SHALL virar `<button type="button">` de fato,
   com o estilo preservado — não basta remover o `role`.

⚠️ **Os 8 `S7781` são LOW e ainda assim obrigatórios.** `new_maintainability_rating` é razão de
dívida sobre linhas novas: **85 min sobre 277 linhas**. Enquanto sobrar dívida, o rating fica B —
e a condição 3 não passa. Não há corte de severidade que ajude aqui.

⚠️ **`CanvasView.tsx` tem `S7781` na linha 101 _e_ na 102.** Só a 102 está no período; corrigir
as duas evita que a 101 entre no código novo da próxima janela.

**Independent Test**: `/api/qualitygates/project_status?projectKey=Aira-Platform-Dev-Frontend`
com as 4 condições `new_*` em `OK`.

---

### SQG-04 — Duplicação de 20,0% para ≤ 3% ⭐ P1

**User Story**: Como responsável técnico, quero a duplicação dentro do limite, para que a
condição pare de reprovar sem que se tenha refatorado código que ninguém executa.

**Why P1**: é a condição de Overall com melhor razão entre efeito e risco — e remove 13 817
linhas de código morto de quebra.

**Acceptance Criteria**:

1. WHEN `src/features/aira-squad-legacy/**` e `src/features/home-legacy/**` forem removidos
   THEN o build (`pnpm -C apps/web build`) SHALL continuar passando.
2. WHEN a remoção for feita THEN nenhum import remanescente SHALL apontar para as pastas
   removidas — verificado por `grep` **e** pelo `tsc -b` do build.
3. WHEN o scanner rodar com `sonar.cpd.exclusions=src/mocks/**` THEN
   `duplicated_lines_density` SHALL ser **≤ 3%**.
4. WHEN o resultado ficar acima de 3% THEN o próximo alvo SHALL ser escolhido pelo
   `component_tree` real, e não por palpite — a estimativa desta spec **não** é o critério.
5. WHEN as pastas forem removidas THEN a cobertura relatada SHALL **cair**, e isso SHALL estar
   registrado no relatório da tarefa, não descoberto depois. Ver *Edge Cases*.

**Prova de que é código morto** (registrada em [`context.md`](./context.md) → D2): `App.tsx`
importa só de `aira-squad`; `aira-squad-legacy` só é referenciado por `home-legacy/HomeView.tsx`;
`home-legacy` não é referenciado por ninguém. `knip` **não** vale como prova — ele conta os
próprios testes como entrypoint.

**Independent Test**: `duplicated_lines_density` na análise seguinte; `pnpm -C apps/web build` verde.

---

### SQG-05 — O buildspec roda os testes e para de derrubar o build ⭐ P1

**User Story**: Como time, quero o deploy do front funcionando de novo, e quero que a análise do
Sonar receba a cobertura, para que o gate reflita a realidade em vez de bloquear o pipeline.

**Why P1**: é a condição de existência das outras. Sem esta mudança, o `lcov` de SQG-01 nunca
chega ao scanner e o build segue morrendo.

**Estado atual do buildspec** (inline no CodeBuild `FRONTEND`, fase `build`):

```yaml
- cd apps/web
- echo "VITE_API_URL=..." >> .env.production
- echo "VITE_GOOGLE_CLIENT_ID=..." >> .env.production
# ⛔ nenhum passo de teste aqui — coverage/lcov.info nunca existe
- sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-Frontend -Dsonar.sources=src \
    -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN \
    -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info \
    -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true   # ⛔ derruba o build
- pnpm run build
```

**Acceptance Criteria**:

1. WHEN o buildspec for alterado THEN SHALL rodar `pnpm run test:coverage` **antes** do
   `sonar-scanner`, no diretório `apps/web`.
2. WHEN o `sonar-scanner` for invocado THEN `-Dsonar.qualitygate.wait=true` SHALL ter sido
   removido (decisão D3), e a remoção SHALL estar registrada como dívida com data de retorno.
3. WHEN o build rodar THEN SHALL concluir com sucesso e publicar a imagem no ECR.
4. WHEN a análise for publicada THEN `coverage` SHALL ser **≥ 35%**, provando que o `lcov`
   chegou.
5. WHEN os testes falharem no CI THEN o build SHALL falhar — **sem** `|| true`. É o que torna
   SQG-02 pré-requisito desta tarefa.

⚠️ **Dependência externa.** O buildspec é **inline na definição do CodeBuild**, não é arquivo do
repositório — não existe `buildspec.yml` em lugar nenhum do monorepo. Alterá-lo exige
`codebuild:UpdateProject` ou acesso ao console; o papel SSO usado hoje é read-only. **A entrega
desta spec é o patch pronto e validado; a aplicação depende do time de DevOps.**

⚠️ **O runtime do CI é Node 20**, o local é 24.15. O `test:coverage` SHALL ser verificado sob
Node 20 antes de o patch ser considerado pronto.

**Independent Test**: build do `FRONTEND` com `buildStatus: SUCCEEDED` e `coverage` ≥ 35% no painel.

---

### SQG-06 — *Reliability Rating* de D para C — P2

**User Story**: Como responsável técnico, quero o rating fora de D, para que a distância até A
seja um trabalho de volume e não de gravidade.

**Why P2**: não é condição que a onda 1 feche (A continua fora de alcance), mas é uma correção
única com efeito desproporcional, e arruma os bugs abertos de quebra.

**Acceptance Criteria**:

1. WHEN `typescript:S7767` em `features/aira-squad/LibraryView.tsx:71` for corrigido THEN
   `software_quality_reliability_rating` SHALL ser **≤ 3 (C)** — é o único achado HIGH de
   reliability entre as 108 issues.
2. WHEN os 4 bugs abertos forem tratados THEN 3 deles (`css:S4662` em
   `minimal-tiptap/styles/index.css:7` e `index.css:32,33`) SHALL ser classificados como falso
   positivo **no painel**, sem alteração de CSS — `@reference` e `@source` são at-rules do
   Tailwind v4 (decisão D4).
3. WHEN `typescript:S1082` em `features/users/components/GroupQuestionsPanel.tsx:108` for
   corrigido THEN o elemento clicável SHALL ganhar tratamento de teclado — é a11y real.

---

### SQG-07 — Os 28 Security Hotspots são classificados — P2

**User Story**: Como responsável técnico, quero cada hotspot revisado e justificado, para que
`security_hotspots_reviewed` deixe de ser 0%.

**Why P2**: ⚠️ **não é alcançável pela nossa conta.** É o mesmo bloqueio da MR !246:
`POST /api/hotspots/change_status` responde 403 e `/api/hotspots/show` traz
`canChangeStatus: false`. Classificar exige *Administer Security Hotspots* no projeto.

**Inventário completo — 28 hotspots, todos `TO_REVIEW`:**

| Regra | Prob. | Qtd | Veredito proposto |
| --- | :-: | :-: | --- |
| `typescript:S5852` (ReDoS) | MEDIUM | 14 | caso a caso; os 2 quadráticos reais já foram corrigidos na !246 |
| `typescript:S2245` (PRNG fraco) | MEDIUM | 8 | *Safe* — `Math.random()` para id de UI, nunca para segredo |
| `typescript:S2068` (senha embutida) | HIGH | 5 | *Safe* — falso positivo (decisão D4) |
| `typescript:S1523` (avaliação dinâmica) | MEDIUM | 1 | *Safe* — é a checagem que **bloqueia** `javascript:` |

<details><summary>Lista item a item</summary>

```
S1523  MEDIUM  components/ui/minimal-tiptap/utils.ts:70
S2068  HIGH    lib/password-strength.ts:30
S2068  HIGH    lib/ui/copy.ts:55
S2068  HIGH    lib/ui/copy.ts:56
S2068  HIGH    providers/AuthProvider.refresh.test.tsx:215
S2068  HIGH    providers/useCanUseFeature.test.tsx:89
S2245  MEDIUM  components/ui/minimal-tiptap/utils.ts:129
S2245  MEDIUM  features/aira-squad/creation/SquadCreationChat.tsx:97
S2245  MEDIUM  features/aira-squad/library/SquadUploadDialog.tsx:101
S2245  MEDIUM  features/workspaces/components/CreateWorkspaceModal.tsx:51
S2245  MEDIUM  features/workspaces/components/CreateWorkspaceModal.tsx:262
S2245  MEDIUM  features/workspaces/hooks/use-knowledge-uploads.ts:138
S2245  MEDIUM  lib/api.ts:67
S2245  MEDIUM  providers/PersonaGruposProvider.tsx:83
S5852  MEDIUM  components/ui/minimal-tiptap/extensions/markdown-paste/markdown-paste.ts:13
S5852  MEDIUM  components/ui/minimal-tiptap/utils.ts:182
S5852  MEDIUM  features/admin/hooks/use-tenant-overview.ts:45
S5852  MEDIUM  features/aira-squad-legacy/LibraryView.tsx:88      ← some com SQG-04
S5852  MEDIUM  features/aira-squad/lib/squad-zip-parser.ts:59
S5852  MEDIUM  features/aira-squad/lib/squad-zip-parser.ts:70
S5852  MEDIUM  features/auth/components/LoginForm.test.tsx:11
S5852  MEDIUM  features/research/lib/chip-parsers.ts:75  (×2)
S5852  MEDIUM  features/settings/hooks/use-settings-navigation.ts:177
S5852  MEDIUM  providers/AuthProvider.401-retry.test.tsx:15
S5852  MEDIUM  providers/AuthProvider.refresh.test.tsx:11
S5852  MEDIUM  providers/AuthProvider.test.ts:22
S5852  MEDIUM  providers/useCanUseFeature.test.tsx:10
```

</details>

**Acceptance Criteria**:

1. WHEN um `S5852` for avaliado THEN a decisão SHALL vir de **medição** de tempo de casamento,
   não de leitura do regex.
2. WHEN o tempo for medido THEN a entrada de ataque SHALL **não** começar pelo caractere
   repetido — com `-----…X` a alternativa casa no offset 0 e o regex sai de imediato, dando
   aparência linear a um regex quadrático. Usar `X` + repetição + `X`.
3. WHEN um hotspot for classificado THEN a justificativa SHALL estar escrita no painel **e**
   nesta spec.
4. WHEN a permissão não for concedida THEN a condição SHALL permanecer aberta, e a tabela acima
   SHALL ficar pronta para aplicação por quem tiver — **esta spec não promete o que a conta não
   pode fazer**.

---

### SQG-08 — Configuração do scanner passa a ser versionada — P3

**User Story**: Como time, quero as exclusões e chaves do Sonar num arquivo do repositório, para
que mudá-las não dependa de acesso ao console da AWS.

**Why P3**: melhora de manutenção, não condição de gate. Mas é o que impede a próxima exclusão
de virar outro chamado de DevOps.

**Acceptance Criteria**:

1. WHEN `apps/web/sonar-project.properties` existir THEN SHALL conter `sonar.projectKey`,
   `sonar.sources`, `sonar.javascript.lcov.reportPaths`, `sonar.cpd.exclusions` e
   `sonar.test.inclusions`.
2. WHEN o buildspec invocar o scanner THEN SHALL passar por CLI **apenas** o que é segredo ou
   específico do ambiente (`sonar.host.url`, `sonar.token`).
3. WHEN o arquivo for adotado THEN a primeira análise seguinte SHALL ser comparada com a
   anterior para provar que nenhuma métrica mudou por acidente de configuração.

---

## Edge Cases

- **WHEN as pastas legacy forem removidas THEN a cobertura relatada CAI.** Medido:
  41,2% → 35,9%. `aira-squad-legacy` é bem testado, e sai levando seus testes junto. Nenhuma
  condição muda de status por isso na onda 1 (ambos os números estão longe de 80%), mas o
  relatório da tarefa **deve** declarar a queda — descobri-la depois pareceria regressão.
- **WHEN `new_coverage` for avaliado sobre 277 linhas THEN qualquer arquivo novo sem teste
  reprova sozinho.** O denominador é minúsculo: um único módulo novo descoberto derruba a
  condição. Toda linha que a onda 1 introduzir precisa nascer com teste.
- **WHEN a onda 1 remover 13 817 linhas THEN o período de *new code* muda de forma.** O período
  é `PREVIOUS_VERSION` com `sonar.scm.disabled=true`, então "código novo" é apurado por
  comparação de conteúdo entre análises. Uma remoção grande pode reclassificar linhas. Reler as
  4 condições `new_*` **depois** da primeira análise pós-remoção, sem assumir continuidade.
- **WHEN o scanner rodar sem `lcov` THEN ele não falha** — segue publicando 0%. Ausência de erro
  no log do CodeBuild **não** prova que a cobertura subiu; a prova é a métrica no painel.
- **WHEN a suíte rodar com `--coverage` THEN testes que passam sem instrumentação estouram
  `testTimeout` de 5 s.** Medido: 14 falhas com o default, 12 com `--testTimeout=30000`. O script
  de CI precisa do timeout elevado.
- **WHEN `/api/issues/search` for consultado sem `resolved=false` THEN os números vêm inflados**
  (94/396/39 em vez de 90/368/4) e batem com o retrato **anterior** à MR !246 — dando a impressão
  de que nada foi corrigido.
- **WHEN o gate voltar a ser bloqueante (fim da onda 2) THEN qualquer condição vermelha volta a
  travar o deploy.** A reintrodução da flag é uma decisão de time, não um passo mecânico.

---

## Requirement Traceability

| ID | Story | Condição do gate atacada | Fase | Status |
| --- | --- | --- | --- | --- |
| SQG-01 | P1: `lcov` no repositório | `coverage`, `new_coverage` | Tasks | Pending |
| SQG-02 | P1: suíte verde | (habilita SQG-05) | Tasks | Pending |
| SQG-03 | P1: New Code limpo | `new_*_high_issues`, `new_*_medium_issues`, `new_maintainability_rating` | Tasks | Pending |
| SQG-04 | P1: duplicação ≤ 3% | `duplicated_lines_density` | Tasks | Pending |
| SQG-05 | P1: buildspec | destrava o deploy · entrega `coverage` | Tasks | Pending |
| SQG-06 | P2: reliability D→C | `software_quality_reliability_rating` (parcial) | Tasks | Pending |
| SQG-07 | P2: hotspots | `security_hotspots_reviewed` ⚠️ bloqueado | Tasks | Pending |
| SQG-08 | P3: config versionada | — (manutenção) | Tasks | Pending |

**Coverage:** 8 requisitos, 8 mapeados para tarefas, 0 sem mapeamento.

---

## Success Criteria

- [ ] Build do CodeBuild `FRONTEND` com `buildStatus: SUCCEEDED` e imagem nova no ECR.
- [ ] `/api/qualitygates/project_status` com as **4 condições `new_*`** que hoje reprovam em `OK`.
- [ ] `coverage` ≥ 35% no painel (era 0,0%) — ver nota em *Goals* sobre o ajuste do limite.
- [ ] `duplicated_lines_density` ≤ 3% (era 20,0%).
- [ ] `software_quality_reliability_rating` ≤ 3 (C) (era 4/D).
- [ ] `pnpm -C apps/web test` com **0 falhas** (eram 12).
- [ ] Nenhuma rota, tela ou comportamento do produto alterado — exceto os 6 ajustes de a11y.
- [ ] Onda 2 registrada no `ROADMAP.md` com o que sobrou: 90 HIGH, 368 MEDIUM, cobertura
      41%→80%, reliability C→A, e a **reintrodução do `qualitygate.wait`**.
