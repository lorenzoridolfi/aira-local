# Sonar `Aira-Plataform-Dev-Api-App` — fechar o gate no escopo *overall*

> **Projeto Sonar:** `Aira-Plataform-Dev-Api-App` — https://sonarlab.mjv.com.br/dashboard?id=Aira-Plataform-Dev-Api-App&codeScope=overall
> **Código:** `apps/api-app`
> **Branch/worktree:** `spec/sonar-api-app-overall` em `Plataform-sonar-api-app-overall`, a partir de `origin/develop` (`02bb9845`)
> **Medições desta spec:** 2026-08-05, leitura ao vivo do painel (User Token) + execução da suíte no worktree

---

## 1. Estado medido

### 1.1 Quality gate: **ERROR** — 4 de 14 condições vermelhas

`GET /api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-App`

| Condição | Valor | Limiar | Status |
| --- | ---: | ---: | :---: |
| `coverage` | **59,0%** | ≥ 80 | 🔴 |
| `new_coverage` | **74,3%** | ≥ 80 | 🔴 |
| `software_quality_medium_issues` | **2** | 0 | 🔴 |
| `new_software_quality_medium_issues` | **2** | 0 | 🔴 |
| `software_quality_high_issues` | 0 | 0 | ✅ |
| `new_software_quality_high_issues` | 0 | 0 | ✅ |
| `software_quality_maintainability_rating` | 1.0 | ≤ 1 | ✅ |
| `software_quality_reliability_rating` | 1.0 | ≤ 1 | ✅ |
| `software_quality_security_rating` | 1.0 | ≤ 1 | ✅ |
| `new_maintainability_rating` / `new_reliability_rating` / `new_security_rating` | 1.0 | ≤ 1 | ✅ |
| `duplicated_lines_density` | 1,5% | ≤ 3 | ✅ |
| `new_duplicated_lines_density` | 0,0% | ≤ 3 | ✅ |

Período de *new code*: `PREVIOUS_VERSION`, âncora em 2026-07-30T02:10:54Z.

⚠️ Não há condição de *security hotspot* na resposta. Isso é consequência de `security_hotspots = 0`:
sem hotspot, a métrica `security_hotspots_reviewed` some da resposta e a condição sai do gate. **Introduzir
um hotspot novo ressuscita a condição** — vale como restrição, não como tarefa.

### 1.2 Métricas *overall*

| Métrica | Valor |
| --- | ---: |
| `ncloc` | 11.385 |
| `bugs` / `vulnerabilities` / `security_hotspots` | 0 / 0 / 0 |
| `code_smells` (`violations`) | 11 |
| `sqale_index` | 78 min |
| `coverage` / `line_coverage` / `branch_coverage` | 59,0% / 61,2% / 54,0% |
| `lines_to_cover` / `uncovered_lines` | 2.774 / 1.075 |
| `conditions_to_cover` / `uncovered_conditions` | 1.276 / 587 |
| `duplicated_blocks` | 6 |
| `cognitive_complexity` | 604 |

`coverage` do Sonar **não é cobertura de linha** — é
`(linhas cobertas + condições cobertas) / (linhas + condições)`. Aqui: `(1.699 + 689) / 4.050 = 58,96%`.
Para 80% seriam necessárias 3.240 unidades cobertas — **faltam 852**.

### 1.3 As 11 issues abertas (inventário completo)

| Severidade | Regra | Arquivo:linha | Mensagem |
| --- | --- | --- | --- |
| 🟠 **MEDIUM** | `typescript:S4043` | `src/infrastructure/vectors/azure-embedding.adapter.ts:34` | Mover o `sort` para statement separado ou usar `toSorted` |
| 🟠 **MEDIUM** | `typescript:S4043` | `src/infrastructure/vectors/openai-embedding.adapter.ts:30` | idem |
| 🟡 LOW | `typescript:S6606` | `src/config/env.ts:104` | Preferir `??=` |
| 🟡 LOW | `typescript:S7786` | `src/infrastructure/vectors/pgvector.repository.ts:92` | Usar `TypeError` em vez de `Error` |
| 🟡 LOW | `typescript:S4325` | `src/application/upload/complete-upload.usecase.ts:91` | Asserção de tipo desnecessária |
| 🟡 LOW | `typescript:S1874` ×4 | `src/presentation/internal/internal-migrate.controller.ts:14,33` · `internal.module.ts:3,16` | `BackfillTenantAdminsUseCase` depreciado |
| ⚪ INFO | `typescript:S1135` ×2 | `src/application/customer-member/enable-customer-member.usecase.ts:25` · `src/config/constants.ts:19` | `TODO` pendente |

Só as **duas MEDIUM** movem condição do gate. As 9 restantes são `sqale_index` (78 min) e não
aparecem em nenhuma condição — entram nesta spec como oportunidade, não como requisito.

---

## 2. A causa raiz da cobertura — **não é falta de teste**

> ⭐ Este é o achado que muda o escopo. O trabalho não é escrever ~850 unidades de teste.
> Os testes **já existem e passam**; eles nunca chegam ao relatório que o Sonar lê.

### 2.1 O sintoma que denunciou

Do commit de MR !308, três arquivos irmãos, no mesmo pacote:

| Arquivo | Painel | Spec existe no repo? |
| --- | ---: | --- |
| `src/application/chat/chat-response.usecase.ts` | 94,8% | sim |
| `src/application/chat/chat.service.ts` | **0,0%** | sim (`chat.service.spec.ts`, 9 KB) |
| `src/presentation/chat/chat.gateway.ts` | **0,0%** | sim (`chat.gateway.spec.ts`, 13 KB) |

Um lcov *velho* deixaria os três a 0%. Um a 94,8% e dois a 0% descarta staleness.

### 2.2 Reprodução local

`pnpm --filter api-app run test:coverage` num checkout limpo do worktree:

```
Error: Cannot find module '.prisma/client/default'
 FAIL src/application/chat/__tests__/chat.service.spec.ts
 FAIL src/presentation/chat/__tests__/chat.gateway.spec.ts
```

Depois de `pnpm exec prisma generate`, os mesmos specs: **43 testes verdes**,
`chat.gateway.ts` 95,1% e `chat.service.ts` 100%.

### 2.3 A prova por mutação

Mesmo commit, mesma máquina, suíte agregada completa contra Postgres de teste — só o cliente Prisma
gerado entra e sai:

| Cenário | Arquivos de teste | Testes | Sonar `coverage` |
| --- | --- | --- | ---: |
| **COM** `prisma generate` | 143 passaram / 0 falharam | 999 | **80,4%** |
| **SEM** `prisma generate` | 112 passaram / **31 falharam** | 757 | **60,6%** |
| Painel publicado | — | — | **59,0%** |

Os 60,6% reproduzem os 59,0% do painel (a diferença residual é drift de `ncloc` entre o commit
escaneado e o worktree). **A hipótese está medida, não inferida.**

### 2.4 Por que o CI cai nisso

- `apps/api-app/package.json` **não tem `postinstall` nem `prepare`** — nada dispara `prisma generate`.
- `apps/api-app/buildspec.yml` cita `prisma` uma única vez, no `migrate deploy` (linha 79). **Não há
  `prisma generate` em lugar nenhum do pipeline.**
- `vitest.coverage.config.ts` usa `reportOnFailure: true`. Isso é **correto e deve permanecer** (sem
  ele, uma suíte vermelha não gera lcov *parcial* — não gera lcov nenhum, e a análise publicaria
  0,0%). O efeito colateral é que um lcov **parcial** é publicado **em silêncio**.
- O buildspec encadeia a suíte com `|| echo "[buildspec] AVISO: a suite falhou..."` — deliberado, para
  não derrubar o deploy. Combinado com o item acima, o resultado é: suíte vermelha → cobertura
  deflacionada → gate vermelho, **sem nenhum sinal de erro no build**.

### 2.5 O CI está vivo e foi ele que publicou

| Horário (UTC) | Evento |
| --- | --- |
| 2026-08-05 00:42:26 | MR !308 entra em `develop` |
| 2026-08-05 00:47:14 | `develop` → `homolog` — dispara o pipeline |
| 2026-08-05 00:51:35 | Análise publicada: `ncloc` **11.385**, `coverage` **59,0%** |

O `ncloc` de 11.385 só é possível com o `sonar-project.properties` versionado por !308 em vigor —
prova de que o scanner rodou com a config nova.

⚠️ **`revision` ausente não é assinatura de scan local neste projeto.** O buildspec passa
`-Dsonar.scm.disabled=true` (linha 101), então toda análise do CI sai sem `revision`. O critério que
vale para os outros projetos **não vale aqui** e não deve ser usado para descartar uma análise.

### 2.6 Quanto da lacuna é recuperável sem escrever teste

Comparando painel × lcov local, arquivo a arquivo: **36 arquivos** medem mais localmente que no painel,
somando **751 unidades** — 88% das 852 que faltam para os 80%.

| +Unid | Painel | Local | Arquivo |
| ---: | ---: | ---: | --- |
| 107 | 0,0% | 93,9% | `src/presentation/chat/chat.gateway.ts` |
| 83 | 0,0% | 92,2% | `src/presentation/admin/customers/customers.controller.ts` |
| 51 | 0,0% | 100% | `src/infrastructure/persistence/prisma-tenant-usage.repository.ts` |
| 41 | 0,0% | 89,1% | `src/presentation/chat/guards/ws-jwt.guard.ts` |
| 41 | 0,0% | 97,6% | `src/application/chat/chat.service.ts` |
| 34 | 0,0% | 72,3% | `src/presentation/email-templates/email-templates.controller.ts` |
| 29 | 0,0% | 65,9% | `src/infrastructure/prisma/user.repository.ts` |
| 29 | 0,0% | 67,4% | `src/infrastructure/persistence/prisma-mjv-member.repository.ts` |
| 27 | 0,0% | 90,3% | `src/presentation/workspaces/workspaces.controller.ts` |
| 26 | 0,0% | 52,0% | `src/infrastructure/persistence/prisma-customer-member.repository.ts` |
| … | | | (+26 arquivos, 283 unidades) |

### 2.7 ⚠️ A margem é praticamente zero

Os 80,4% incluem 8 *helpers* de teste sob `src/**/__tests__/` que **não são `.spec.ts`** (fakes,
builders). O `exclude` do Vitest só remove `*.spec.ts`, mas o `sonar.test.inclusions` do
`.properties` remove `src/**/__tests__/**` inteiro. Descontando esses 222 unidades:

```
lcov completo               3.348 / 4.163 = 80,4%
descontando __tests__/      3.152 / 3.941 = 80,0%   <- o que o Sonar realmente mede
```

**80,0% contra um limiar de 80.** A condição é `coverage < 80 → ERROR`, então 80,0 passa — mas
qualquer arquivo de produção novo sem teste derruba o gate de volta. Corrigir só o pipeline **não é
suficiente para um resultado estável**; a spec precisa de folga.

---

## 3. Requisitos

### Obrigatórios (fecham as 4 condições)

| ID | Requisito | Fecha |
| --- | --- | --- |
| **R1** | O pipeline do `API-APP` deve gerar o Prisma Client antes de rodar a suíte de cobertura, de modo que o lcov publicado reflita as 143 suítes | `coverage`, `new_coverage` |
| **R2a** | O pipeline deve ser **auto-curativo** quanto à causa conhecida: se o cliente Prisma não estiver presente após o `install`, o build o gera em vez de seguir para a suíte com 31 arquivos condenados | `coverage` (impede a recorrência) |
| **R2b** | Quando a suíte executar menos testes que o piso versionado, o log deve dizer **por quê**, em linha inequívoca, antes do `sonar-scanner` — sem alterar o fluxo do build | `coverage` (diagnóstico da regressão) |
| **R3** | As 2 issues `typescript:S4043` (`azure-embedding.adapter.ts:34`, `openai-embedding.adapter.ts:30`) devem sair do painel | `software_quality_medium_issues`, `new_software_quality_medium_issues` |
| **R4** | O `coverage` *overall* deve fechar com margem de pelo menos **3 pontos** sobre o limiar (alvo ≥ 83%), medido pelo denominador real do Sonar | `coverage`, `new_coverage` |

### Complementares (não movem condição; reduzem dívida)

| ID | Requisito | Efeito |
| --- | --- | --- |
| **R5** | O `exclude` de cobertura do Vitest deve espelhar o `sonar.test.inclusions` do `.properties` | Elimina a divergência de 222 unidades entre medição local e painel |
| **R6** | As 7 issues LOW devem ser resolvidas ou conscientemente aceitas, com o porquê registrado | `sqale_index` 78 min → ~0; sem efeito no gate |

### Fora de escopo

- ⛔ **Não** tornar o `sonar-scanner` condicional, nem pulá-lo, nem posicionar qualquer `exit`
  não-zero antes dele. **A execução do scanner é requisito primordial do pipeline** (definido pelo
  usuário em 2026-08-05). Toda build que chega no `build` roda a análise e publica.
- **Não** adicionar `sonar.qualitygate.wait` ao `.properties` ou ao buildspec. Ele derruba a fase
  `PRE_BUILD` quando o gate reprova e já custou deploy em três projetos desta plataforma. Note que
  isto **não** conflita com o item acima: `wait` bloqueia o build pelo *veredito*; o requisito é que
  a *análise* sempre aconteça.
- **Não** mexer nas 2 issues INFO (`S1135`/TODO) — são marcadores de trabalho real de produto.
- **Não** alterar o `sonar.projectKey`. A grafia `Aira-Plataform-` (sem o "t") é a chave real do
  servidor; trocá-la cria projeto novo e zera o histórico.
- **Não** remover `reportOnFailure: true` (ver §2.4).

---

## 4. Restrições de medição

1. **Ler o painel exige *User Token* (`squ_`).** Tokens de análise (`sqa_`/`sqp_`) autenticam em
   `/api/issues` mas dão 403 em `/api/hotspots/*`. O token não entra em arquivo nenhum desta spec.
2. **O sonarlab é Community — não tem análise por branch.** Publicar do worktree com o
   `projectKey` oficial **sobrescreve o veredito oficial**. Para medir, usar
   `projectKey=probe-api-app-<algo>` contra o SonarQube do compose (`localhost:9000`, já no ar).
3. **A suíte agregada exige Postgres com as migrations aplicadas.** Nesta análise foi usado um banco
   dedicado, `aira_app_test_sonarspec` no container `aira-postgres`, para não disputar o
   `aira_app_test` com sessão concorrente.
4. **O número do painel só muda quando o commit chega em `homolog`** — merge em `develop` não dispara
   análise. Hoje `develop` e `homolog` estão na mesma altura (`02bb9845` ⊂ `37ce0d58`).
5. **`prisma generate` é pré-requisito de qualquer medição local.** Sem ele o próprio verificador
   reproduz o bug e mede 60,6%.

---

## 5. Decisões em aberto

| ID | Decisão | Recomendação |
| --- | --- | --- |
| **D1** | ~~Como R2 deve se manifestar~~ **RESOLVIDA pelo usuário (2026-08-05)** | ⛔ **O `sonar-scanner` é requisito primordial: roda SEMPRE.** Isso elimina a opção "pular o scanner" e também o `exit 1` posicionado antes dele — falhar antes impede o scanner de rodar. Falhar *depois* publicaria o número ruim de qualquer forma e ainda bloquearia o deploy, sem ganho. **A detecção já existe e é grátis:** com o scanner sempre publicando, uma suíte encolhida deflaciona o `coverage` e o gate fica ERROR no painel — visível sem mecanismo novo. O que falta é **prevenção** (R2a) e **diagnóstico** (R2b). Por isso R2 foi dividido, e nenhuma das duas metades altera o fluxo do build. |
| **D2** | R4 — de onde tirar as ~119 unidades de folga | Os maiores alvos ainda descobertos **com a suíte correta**: `s3-upload.service.ts` (40), `customer-account.entity.ts` (34), `bedrock-llm.adapter.ts` (27), `prisma-document.repository.ts` (25), `azure-llm.adapter.ts` (24). `main.ts` (29) é bootstrap — só sai por unitário, e provavelmente não vale. |
| **D3** | ~~R3 — `toSorted()` exige ES2023~~ **RESOLVIDA** | `@aira/tsconfig/nest.json` fixa `"lib": ["ES2022"]` e `"target": "ES2022"` — **`toSorted()` não existe nesse `lib` e não compilaria**. A saída é `[...response.data].sort(…)`: satisfaz a S4043 (o `sort` deixa de mutar o array recebido) sem depender de target. |

---

## 6. Critérios de aceite

| ID | Como provar |
| --- | --- |
| **R1** | `git grep -n "prisma generate" apps/api-app/buildspec.yml` retorna linha **antes** do passo `test:coverage`; e um probe local publica `coverage ≥ 80` a partir de checkout **sem** cliente gerado |
| **R2a** | Mutação: remover o cliente Prisma gerado e rodar a sequência do buildspec — ela **regenera sozinha** e chega às 143 suítes verdes, sem intervenção manual |
| **R2b** | Mutação: forçar a suíte abaixo do piso e conferir que a linha de diagnóstico aparece **e** que o `sonar-scanner` roda mesmo assim (`exit 0` no passo de verificação). Com a suíte cheia, nenhuma linha extra |
| **R3** | `GET /api/issues/search?componentKeys=Aira-Plataform-Dev-Api-App&rules=typescript:S4043&resolved=false` retorna `total: 0`; e `pnpm --filter api-app run typecheck` não regride do baseline |
| **R4** | Probe local com `projectKey` descartável reporta `coverage ≥ 83,0`; e as 143 suítes seguem verdes (`999+` testes, 0 falha) |
| **R5** | `vitest.coverage.config.ts` exclui `src/**/__tests__/**`; a diferença entre o `coverage` do probe e o cálculo do lcov cai a < 0,2 pt |
| **R6** | `GET /api/issues/search?...&resolved=false` retorna apenas as 2 INFO (`S1135`), ou cada LOW remanescente tem justificativa escrita nesta pasta |
| **Gate** | `GET /api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-App` → `status: OK`, medido **depois** de o commit chegar em `homolog` |

⚠️ O critério final é o **veredito do painel remoto**, não o probe local. O probe mede as mesmas
regras sobre o mesmo código, mas não vê o período de *new code* nem o estado de review dos hotspots.

---

## 6b. R6 — destino de cada issue LOW

| Regra | Local | Destino |
| --- | --- | --- |
| `S6606` | `src/config/env.ts:104` | ✅ resolvida — `_env ??= loadEnv()`. `_env` é objeto ou `undefined`, então `!_env` e `?? ` são equivalentes aqui. |
| `S7786` | `src/infrastructure/vectors/pgvector.repository.ts:92` | ✅ resolvida — `TypeError`. É literalmente uma checagem de tipo (`Number.isInteger`), e `TypeError` estende `Error`, então nenhum `catch` existente muda de comportamento. |
| `S4325` | `src/application/upload/complete-upload.usecase.ts:91` | ✅ resolvida — `const workspaceId = upload.workspaceId` no topo do `if`. ⚠️ **Não bastava apagar o `!`**: o scanner do Sonar roda sem `strictNullChecks` e por isso vê a asserção como supérflua, mas o `tsc` do projeto tem `strict: true` e perde o estreitamento do getter depois dos `await`. O const estreita de uma vez e serve aos dois. |
| `S1874` ×4 | `internal-migrate.controller.ts:14,33` · `internal.module.ts:3,16` | ⏸️ **aceita conscientemente — decisão do usuário pendente** |

### Por que a `S1874` não foi resolvida aqui

`BackfillTenantAdminsUseCase` está marcado `@deprecated` e o corpo do `execute()` devolve um
resultado fixo de zeros — o próprio JSDoc diz que "não tem mais dados para migrar". As quatro
issues são os 4 pontos onde esse símbolo deprecado é **usado**.

As saídas possíveis:

| Opção | Efeito | Avaliação |
| --- | --- | --- |
| Apagar use case + controller + wiring | Fecha as 4; remove ~45 linhas mortas | **Remove o endpoint `POST /internal/migrate/tenant-admins`** — quem chamar passa a receber 404 em vez de zeros. É mudança de superfície HTTP. |
| Tirar a marcação `@deprecated` | Fecha as 4 | Mente: o use case **é** obsoleto. Troca dívida visível por dívida invisível. |
| Aceitar | Não fecha nenhuma | Custo real: 4 issues LOW, **zero condição de gate** — `software_quality_low_issues` não é cobrada. |

Ficou na aceitação porque as 4 issues **não movem condição nenhuma** do gate, e a única saída
que as fecharia de verdade é a remoção de um endpoint — decisão de produto, fora do que esta
spec autoriza. Recomendação: remover, em MR própria, depois de confirmar que ninguém chama a
rota. Enquanto isso, elas ficam onde estão, como marcador honesto de código morto.

---

## 6c. Execução — resultado medido (2026-08-05)

Todas as tasks executadas. 7 commits em `spec/sonar-api-app-overall`.

### Probe local, as 7 condições *overall*

Scanner containerizado (`sonarsource/sonar-scanner-cli:12.1.0.3233_8.0.1`) contra o SonarQube
do compose, `projectKey=probe-api-app-final2`, descartado depois.

| Condição | Antes | Depois | Limiar |
| --- | ---: | ---: | ---: |
| `coverage` | 59,0% | **83,6%** ✅ | ≥ 80 |
| `software_quality_medium_issues` | 2 | **0** ✅ | 0 |
| `software_quality_high_issues` | 0 | 0 ✅ | 0 |
| `software_quality_maintainability_rating` | 1.0 | 1.0 ✅ | ≤ 1 |
| `software_quality_reliability_rating` | 1.0 | 1.0 ✅ | ≤ 1 |
| `software_quality_security_rating` | 1.0 | 1.0 ✅ | ≤ 1 |
| `duplicated_lines_density` | 1,5% | 1,5% ✅ | ≤ 3 |

`violations` 11 → **6** (2 INFO `S1135` + 4 LOW `S1874`, todas aceitas em §6b).
Suíte: 143 → **147 arquivos**, 999 → **1070 testes**, zero falha. `tsc` em 158, igual ao
baseline de `develop`.

### ⭐ O achado que só o probe revelou

**O `prisma generate` faltante não deflacionava só a cobertura — ESCONDIA issues.** Provado
por mutação, mesmo commit, mesma máquina:

| Cenário | `S4043` em `chat.service.ts` |
| --- | ---: |
| COM cliente Prisma gerado | **2** |
| SEM | **0** |

Sem o cliente, a resolução de tipos quebra em todo arquivo que toca Prisma, e regras que
dependem de tipo não disparam lá. Por isso o painel remoto mostrava só as 2 `S4043` dos
adapters de embedding. **Corrigir o R1 sozinho faria o remoto passar a reportar essas duas e
o gate seguiria vermelho** — o fix do `chat.service.ts` é pré-requisito do R1 funcionar, não
um extra.

### ⚠️ Duas armadilhas medidas, não previstas

1. **Hoistar o `reverse()` para `const ordered = messages.reverse()` NÃO fecha a S4043.** A
   regra reclama de *usar o retorno* de um método que muda o array no lugar. Só cedeu com a
   chamada como **statement solto**, descartando o retorno. É o mesmo padrão de
   "código endurecido ≠ regra parada" que o `requireTLS` do S5332 já tinha exibido.
2. **Montar só `apps/api-app` no scanner produz um inventário FALSO.** Sem o `node_modules`
   hasteado do monorepo o TypeScript program não sobe, e as regras que dependem de tipo mudam
   de resultado: o primeiro probe acusou 5 `S4325` inexistentes e escondeu as 2 `S4043` reais.
   O probe tem de montar o repositório inteiro com `-w /repo/apps/api-app`.

### ⚠️ Efeito colateral do probe

Três scans seguidos do SonarQube estouraram a memória do Docker e derrubaram
`aira-postgres`, `aira-redis` e `aira-ministack` por OOM (exit 137). Os containers foram
reiniciados e o banco de medição sobreviveu. **Rodar probe e suíte alternadamente na mesma
máquina exige folga de memória** — e o piso de diagnóstico da R2b foi o que denunciou o
estrago (acusou 0,0% em vez de deixar passar).

### Pendente

- **T9 remoto**: o veredito oficial só sai depois do merge em `develop` **e** em `homolog`.
  O probe mede as mesmas regras sobre o mesmo código, mas não vê o período de *new code*.
- **`new_coverage` e `new_software_quality_medium_issues`**: não medíveis no probe (projeto
  novo não tem baseline de *new code*). Devem seguir as condições *overall*, já que a causa
  era comum.

---

## 7. Comandos de referência

```bash
# Painel ao vivo (User Token squ_, Basic com senha vazia)
T=<squ_…>; B=https://sonarlab.mjv.com.br; P=Aira-Plataform-Dev-Api-App
curl -s -u "$T:" "$B/api/qualitygates/project_status?projectKey=$P"
curl -s -u "$T:" "$B/api/issues/search?componentKeys=$P&resolved=false&ps=100"
curl -s -u "$T:" "$B/api/measures/component_tree?component=$P&metricKeys=uncovered_lines,uncovered_conditions,coverage&qualifier=FIL&ps=500"

# Suíte agregada local (worktree)
docker exec aira-postgres psql -U aira -d postgres -c 'CREATE DATABASE aira_app_test_sonarspec'
cd apps/api-app
pnpm exec prisma generate                                   # ← sem isto, 31 suítes morrem no import
DATABASE_URL=postgresql://aira:aira@localhost:5432/aira_app_test_sonarspec \
  pnpm exec prisma migrate deploy
DATABASE_URL=postgresql://aira:aira@localhost:5432/aira_app_test_sonarspec \
  pnpm run test:coverage

# coverage no formato do Sonar, a partir do lcov
python3 -c "
import sys
f=b=fh=bh=0
for l in open('coverage/lcov.info'):
    if l.startswith('LF:'): f+=int(l[3:])
    elif l.startswith('LH:'): fh+=int(l[3:])
    elif l.startswith('BRF:'): b+=int(l[4:])
    elif l.startswith('BRH:'): bh+=int(l[4:])
print(f'coverage = {(fh+bh)/(f+b)*100:.1f}%')"
```
