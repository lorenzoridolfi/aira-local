# Tirar as suítes que dependem de Postgres do agregado de cobertura do api-app

**Escopo:** Medium — 3 arquivos, nenhum de produção.
**Serviço:** `apps/api-app`
**Data:** 2026-08-15
**Ondas:** 1 — `test/e2e/` fora da cobertura · 2 — `test/integration/` fora da cobertura ·
**3 — nenhuma das duas roda no buildspec**

> ⚠️ **LEIA A ONDA 3 (última seção) ANTES DE QUALQUER OUTRA COISA.** Ela revoga decisões
> das ondas 1 e 2: as linhas separadas de `test:integration` e `test:e2e` foram removidas,
> e com elas todo o Postgres do CI. O estado final é **um buildspec que roda só a suíte
> unitária, sem banco**, com cobertura em 78,04% — **abaixo da condição de 80% do quality
> gate**, por decisão explícita do solicitante, não por regressão.
>
> As seções das ondas 1 e 2 estão preservadas como registro do caminho percorrido e das
> medições, mas **descrevem estados intermediários que não existem mais**.

---

## Correção do enunciado

O pedido original foi "o dockerfile não pode executar todos os testes de `test/e2e/`".

**Nenhum Dockerfile do repositório executa testes.** O `apps/api-app/Dockerfile`, no
estágio `builder`, roda apenas `pnpm prisma:generate` e `pnpm build`; o estágio `runner`
instala dependências de produção e sobe `node dist/main.js`. Não há `RUN pnpm test` em
nenhum dos 7 Dockerfiles.

Quem executa `test/e2e/` é o **`apps/api-app/buildspec.yml`**, na fase `pre_build`:

```yaml
- 'DATABASE_URL=postgresql://... pnpm --filter api-app run test:coverage || echo "[buildspec] AVISO: ..."'
```

O script `test:coverage` aponta para `vitest.coverage.config.ts`, que agrega as três
suítes num único `vitest run` via `projects`:

```ts
projects: [
  { extends: './vitest.config.ts',             test: { name: 'unit' } },
  { extends: './vitest.integration.config.ts', test: { name: 'integration' } },
  { extends: './vitest.e2e.config.ts',         test: { name: 'e2e' } },   // ← o alvo
]
```

O `docker build` do buildspec acontece na fase `build`, **depois** dos testes, e é
indiferente a eles.

---

## Requisitos

| ID | Requisito |
|----|-----------|
| **R1** | O agregado de cobertura consumido pelo CI (`pnpm --filter api-app run test:coverage`) NÃO deve executar os specs de `apps/api-app/test/e2e/`. |
| **R2** | A suíte e2e deve continuar **executável sob demanda**, localmente, pelo script já existente `pnpm --filter api-app run test:e2e`. Nada em `test/e2e/` nem em `vitest.e2e.config.ts` é apagado. |
| **R3** | ~~O `lcov.info` publicado no Sonar deve continuar sendo gerado e ficar **acima de 80%** (condição do quality gate) e acima do piso de diagnóstico de 75 do `lcov-floor-check.mjs`.~~ 🔴 **REVOGADO PELA ONDA 2.** A parte do piso de 75 continua valendo; a de 80% não — a onda 2 leva a cobertura a 78,04% deliberadamente. Ver a seção final. |
| **R4** | Os comentários do `buildspec.yml` e do `sonar-project.properties` que afirmam "as TRÊS suítes" devem passar a descrever o comportamento real (duas), sob pena de repetir o modo de falha que esses comentários existem para evitar. |
| **R5** | A guarda `scripts/dev/sonar-buildspec-check.mjs --target=api-app` deve continuar passando. |

---

## Medição — feita antes de decidir, não depois

Postgres `pgvector/pgvector:pg16` local, mesmo commit (`693d39cc`), mesma máquina,
`prisma migrate deploy` aplicado. Duas execuções, só o projeto `e2e` entrando e saindo:

| Métrica | COM e2e (hoje) | SEM e2e | Δ |
|---|---|---|---|
| **Statements** | **85,10%** (2434/2860) | **84,54%** (2418/2860) | −0,56 pt |
| Lines | 85,60% (2283/2667) | 85,07% (2269/2667) | −0,53 pt |
| Branches | 78,25% (997/1274) | 78,17% (996/1274) | −0,08 pt |
| Functions | 82,75% (715/864) | 82,06% (709/864) | −0,69 pt |
| Arquivos de teste | 147 | 138 | −9 |
| Testes | 1073 (8 falhando) | 1017 (8 falhando) | −56 |

**As 8 falhas são as mesmas nas duas execuções** — todas em
`test/integration/email-templates/` (`email-messages.spec.ts`, `email-scenarios.spec.ts`).
A suíte e2e passa 100% localmente; ela não é a origem de vermelho no CI.

### Quem perde cobertura

Diff do `lcov` linha a linha. Apenas **4 arquivos, 14 linhas**, e nenhum deles cai a zero:

| Arquivo | LF | cobertas COM e2e | SEM e2e |
|---|---|---|---|
| `src/infrastructure/persistence/prisma-workspace.repository.ts` | 14 | 7 | 1 |
| `src/infrastructure/persistence/prisma-document.repository.ts` | 19 | 4 | 1 |
| `src/presentation/workspaces/workspace-documents.controller.ts` | 20 | 8 | 5 |
| `src/infrastructure/persistence/prisma-customer.repository.ts` | 15 | 11 | 9 |

**Conclusão:** a margem sobre o gate de 80% passa de 5,1 pt para 4,5 pt. **R3 não corre
risco.** O e2e nunca foi o que sustentava a cobertura do api-app.

---

## ⚠️ Risco que a medição NÃO cobre — leia antes de aprovar

A cobertura é o argumento fraco aqui; o forte é o oposto. Dos 9 arquivos que saem do CI,
**6 são suítes de autorização**:

```
admin-guards.e2e.spec.ts                    (234 linhas — a maior do diretório)
uploads-guards.e2e.spec.ts
workspaces-guards.e2e.spec.ts
workspace-members-guards.e2e.spec.ts
workspace-documents-guards.e2e.spec.ts
audit-events.e2e.spec.ts
```

São exatamente os testes que provam que um usuário sem role não alcança rota de admin,
workspace alheio ou upload de outro tenant. Com R1 aplicado, **uma regressão de guard
deixa de ser detectada pelo pipeline** e passa a depender de alguém rodar `test:e2e` à
mão. Vale lembrar o que já está registrado sobre o `/squad/*` aberto na internet: falha de
autorização neste produto não é hipotética.

Isso não bloqueia a entrega — é a sua decisão, e ela está tomada. Fica registrado aqui
porque a spec é onde essa troca tem de estar escrita, e porque a mitigação abaixo é barata.

**Mitigação — APROVADA e INCLUÍDA nesta entrega (R6).** O `e2e` fica fora do agregado de
*cobertura*, mas o `buildspec.yml` ganha uma linha separada
`pnpm --filter api-app run test:e2e || echo "[buildspec] AVISO GRAVE: ..."`, no mesmo
padrão fail-soft do restante do arquivo. Preserva o sinal de regressão de guard sem
reintroduzir o e2e no `lcov`.

| | |
|---|---|
| **Posição** | Depois do `test:coverage` e do `test -s coverage/lcov.info`. Intencional: o lcov já foi escrito e conferido, então nada nesta linha pode contaminar o número publicado no Sonar. |
| **Instrumentação** | Nenhuma. `vitest.e2e.config.ts` não tem bloco `coverage`; nenhum lcov é reescrito. **Verificado**: `coverage/lcov.info` ficou byte a byte idêntico (105.698 bytes) antes e depois de rodar o `test:e2e`. |
| **Postgres** | Reaproveita o `aira-test-pg` que a integração já exige. Zero infraestrutura nova. |
| **Migration** | `test/e2e/global-setup.ts` roda o próprio `prisma migrate deploy`, idempotente — não conflita com o passo explícito da integração. |
| **Custo** | ~40s (medido: 9 arquivos / 56 testes). |
| **Fail-soft** | `|| echo`, como todo o resto do arquivo: nesta fase o requisito primordial é o `sonar-scanner` chegar a rodar. Suíte vermelha AVISA, não derruba o build. |

| ID | Requisito |
|----|-----------|
| **R6** | ~~O `buildspec.yml` deve executar `pnpm --filter api-app run test:e2e` em passo próprio, fora do agregado de cobertura, sem alterar o `lcov.info` publicado.~~ 🔴 **REVOGADO PELA ONDA 3.** A linha separada foi removida; o buildspec não executa o e2e em lugar nenhum. Ver a última seção. |

---

## Mudanças

### 1. `apps/api-app/vitest.coverage.config.ts` — R1

Remover a entrada `e2e` de `projects` e reescrever o comentário de topo, que hoje começa
com "Cobertura AGREGADA: roda as três suítes (unit + integração + e2e)".

O comentário novo registra a medição acima, para o próximo leitor não reintroduzir o
projeto achando que resolve cobertura.

### 2. `apps/api-app/buildspec.yml` — R4 + R6

Duas linhas de comentário passam a mentir depois da mudança:

- L93-96, bloco "Postgres para as suítes de integração e e2e" — o Postgres **continua
  necessário** (a suíte `integration` depende dele), mas a justificativa citando e2e e os
  números "~66% / ~62%" precisa ser atualizada.
- L106, mensagem de aviso do `migrate deploy`: "integracao e e2e vao falhar".
- L110, "Rodando as tres suites com cobertura".

Nenhuma mudança de comando. A marca `test:coverage` — que é o que a guarda do R5 procura —
permanece intacta.

### 3. `apps/api-app/sonar-project.properties` — R4

L21: `# Relatório produzido por 'pnpm --filter api-app test:coverage' (agregado das 3 suítes).`
→ duas suítes.

### Não muda

- `apps/api-app/Dockerfile` — não roda teste; nada a fazer nele.
- `apps/api-app/vitest.e2e.config.ts`, `test/e2e/**`, script `test:e2e` — preservados (R2).
- `--piso=75` do `lcov-floor-check.mjs` — 85,07% passa com folga.

---

## Critérios de aceite

| # | Critério | Como se prova |
|---|---|---|
| **A1** | `pnpm --filter api-app run test:coverage` executa 138 arquivos de teste / 1017 testes, e **nenhum** deles vem de `test/e2e/`. | Saída do vitest não contém a marca `\|e2e\|`; `Test Files ... (138)`. |
| **A2** | `coverage/lcov.info` é gerado e reporta **Lines ≥ 84%** (medido: 85,07%). | `Coverage summary` na saída + `test -s coverage/lcov.info`. |
| **A3** | As mesmas 8 falhas pré-existentes de `test/integration/email-templates/` continuam sendo as únicas falhas — nenhuma falha nova. | `email-messages.spec.ts` (5) e `email-scenarios.spec.ts` (3); nada além disso. |
| **A4** | `pnpm --filter api-app run test:e2e` ainda roda os 9 specs e passa (R2). | `Test Files 9 passed (9)`. |
| **A5** | `node scripts/dev/sonar-buildspec-check.mjs --target=api-app` sai 0 (R5). | Execução direta. |
| **A6** | Nenhum comentário em `buildspec.yml`, `sonar-project.properties` ou `vitest.coverage.config.ts` ainda afirma que o CI roda três suítes. | `grep -rniE "tr[eê]s su[ií]tes\|3 su[ií]tes"` nos 3 arquivos. |
| **A7** | O passo `test:e2e` do buildspec não altera o `lcov.info` já publicado (R6). | Tamanho em bytes de `coverage/lcov.info` idêntico antes e depois. |
| **A8** | O `buildspec.yml` continua sendo YAML válido e os dois comandos novos chegam íntegros ao parser. | `yaml.parse` + inspeção de `phases.pre_build.commands`. |

---

## Resultado da execução — 2026-08-15

Todos os critérios verdes. Postgres `pgvector/pgvector:pg16` local, `prisma migrate deploy`
aplicado, Node 24.15.

| # | Resultado | Evidência |
|---|---|---|
| **A1** | ✅ | `Test Files 2 failed \| 136 passed (138)`, `Tests 8 failed \| 1009 passed (1017)`. Zero ocorrências da marca `\|e2e\|` na saída. |
| **A2** | ✅ | `Statements 84,54%` · `Lines 85,07%` · `coverage/lcov.info` = 105.698 bytes. Acima do gate de 80 e do piso de 75. |
| **A3** | ✅ | Exatamente as 8 falhas pré-existentes: `email-messages.spec.ts` (5) e `email-scenarios.spec.ts` (3). Nenhuma falha nova. |
| **A4** | ✅ | `pnpm run test:e2e` → `Test Files 9 passed (9)`, `Tests 56 passed (56)`, exit 0. |
| **A5** | ✅ | `sonar-buildspec-check.mjs --target=api-app` → **11/11 OK**, exit 0. A marca `test:coverage` que a guarda procura segue intacta. |
| **A6** | ✅ | `grep` não retorna nada nos 3 arquivos. |
| **A7** | ✅ | `coverage/lcov.info` = 105.698 bytes antes **e** depois do `test:e2e`. Byte a byte idêntico. |
| **A8** | ✅ | `yaml.parse` OK — `pre_build` com 18 comandos; as duas linhas novas chegam íntegras ao parser. |

**Diff:** 3 arquivos, +72 / −23. Nenhuma linha de produção. As remoções são só comentários
desatualizados e a entrada `{ extends: './vitest.e2e.config.ts', test: { name: 'e2e' } }`.

---

## Entrega

- **Branch:** `chore/desativar-e2e-ci` — já existe, com worktree em
  `.claude/worktrees/spec-desativar-e2e/`, **vazia** (idêntica a `develop`, sem commits
  próprios). Criada 14/08 18:00. Reaproveitar.
- **MR:** mira `develop`.
- ⚠️ **O efeito só chega ao CI por `homolog`.** Os 6 pipelines do CodeBuild disparam de
  `homolog`, não de `develop` — merge em develop não muda o comportamento do build. É
  preciso o segundo merge `develop → homolog` para o CodeBuild API-APP parar de rodar o e2e.

---
---

# Onda 2 — `test/integration/` fora do agregado

**Pedido:** "desconsidere também os testes test/integration" · **Data:** 2026-08-15

## Medição — feita antes de decidir, de novo

Mesma bancada da onda 1. Terceiro ponto da curva:

| Agregado | Arquivos / testes | Statements | Lines |
|---|---|---|---|
| unit + integração + e2e | 147 / 1073 | 85,10% | 85,60% |
| unit + integração *(onda 1)* | 138 / 1017 | 84,54% | 85,07% |
| **unit** *(onda 2)* | **129 / 964** | **78,04%** | **78,14%** |

**A integração não se parece nem um pouco com o e2e:**

| | e2e | integração |
|---|---|---|
| Queda em statements | −0,56 pt | **−6,50 pt** |
| Arquivos que perdem cobertura | 4 | **58** |
| **Arquivos que vão a ZERO** | 0 | **47** |
| Linhas perdidas | 14 | **185** |

Maiores perdas, todas indo a zero: `email-templates.controller` (−25),
`verify-credentials.use-case` (−12), `prisma-email-scenario.repository` (−11),
`users.controller` (−10), `mock-dashboard.repository` (−9),
`find-user-by-email.use-case` (−7), `prisma.service` (−6),
`correlation-id.middleware` (−6), `internal-auth.middleware` (−6).

## 🔴 O gate de cobertura passa a reprovar — decisão registrada

**78,04% < 80%.** A condição de cobertura do quality gate do API-APP volta ao vermelho,
desfazendo o que as MRs !308 (59,3%→80,1%) e !319 (→83,6%) fecharam.

Isto foi apresentado ao solicitante **com o número medido, antes de qualquer edição**, e a
resposta foi seguir. Fica registrado aqui para que ninguém trate o gate vermelho como
regressão a investigar.

O que **não** acontece:

- **O deploy não trava.** Não há `qualitygate.wait` no buildspec nem no `.properties` —
  confirmado pela guarda (11/11 OK). Gate em ERROR não derruba o build neste serviço.
- **O piso de diagnóstico não dispara.** 78,04% > 75.

O que muda de fato: a folga do piso de 75 cai de 5,4 pt para **3,0 pt**. Documentado no
próprio `buildspec.yml`, com a instrução de reavaliar o valor em vez de tratar o aviso
como ruído caso a suíte unitária perca ~3 pt.

## Mudanças da onda 2

### 1. `vitest.coverage.config.ts`
Sai o projeto `integration`. Resta `unit`. O cabeçalho passa a registrar a curva de três
pontos, a consequência no gate, e o caminho de volta (devolver `integration` fecha o gate;
devolver `e2e` não fecha nada).

**Redundância documentada, não escondida:** com um projeto só, este arquivo produz o mesmo
relatório que `vitest.config.ts` — os blocos `coverage` são idênticos, logo `test:coverage`
e `test:coverage:unit` viraram equivalentes. Mantido assim de propósito: o array `projects`
é o registro explícito do que saiu e o ponto de reintrodução, e o buildspec referencia
`test:coverage`, que é a marca procurada pela guarda `sonar-buildspec-check.mjs`.

### 2. `buildspec.yml`
- Nova linha `test:integration`, fail-soft, **depois** do `test:coverage` e do `test -s`
- Comentário do bloco de cobertura reescrito com a curva e o aviso sobre o gate
- Bloco do Postgres: continua obrigatório, mas agora **para as duas linhas separadas** —
  se ele não subir, o lcov sai igual e as duas suítes falham inteiras
- Bloco do piso: registra a margem que encolheu

### 3. `sonar-project.properties`
O lcov é só da suíte unitária; a cobertura publicada é ~78%, abaixo da condição de 80%.

## Critérios de aceite — onda 2

| # | Critério | Resultado |
|---|---|---|
| **B1** | `test:coverage` roda só a suíte unitária | ✅ 129 arquivos / 964 testes, **exit 0**; zero ocorrências de `\|integration\|` ou `\|e2e\|` |
| **B2** | lcov gerado, cobertura no patamar medido | ✅ Statements 78,04% · Lines 78,14% · lcov 105.152 bytes |
| **B3** | `test:integration` roda em passo próprio | ✅ 9 arquivos / 53 testes; as 8 falhas pré-existentes de `email-templates` aparecem **aqui**, não no passo de cobertura |
| **B4** | `test:e2e` segue rodando | ✅ 9 arquivos / 56 testes, exit 0 |
| **B5** | Nenhum dos dois passos altera o lcov | ✅ 105.152 bytes antes **e** depois de rodar integração + e2e |
| **B6** | Guarda do buildspec | ✅ **11/11 OK**, exit 0 |
| **B7** | YAML válido e ordem correta | ✅ `pre_build` com 21 comandos: `rm -f lcov` → `test:coverage` → `test -s` → `test:integration` → `test:e2e` → `lcov-floor-check` |

**Efeito colateral positivo:** o passo de cobertura agora sai **verde** (exit 0). As 8
falhas de `integration/email-templates` deixaram de contaminá-lo e passaram a ser
reportadas no passo de integração, onde a causa está.

---
---

# Onda 3 — o buildspec não executa NENHUMA das duas

**Pedido:** "NÃO EXECUTA DO BUILDSPEC OS TESTES DE test/integration e test/e2e"
**Data:** 2026-08-15

Revoga a decisão de "linha separada" das ondas 1 e 2. As duas suítes saem do buildspec
por completo: nem no agregado de cobertura, nem em passo próprio.

## O que isso destrava

Sem consumidor de banco, toda a infraestrutura de Postgres do CI vira código morto e foi
removida:

| Removido | Por quê |
|---|---|
| `docker run ... pgvector/pgvector:pg16` + `pg_isready` | Só existia para integração e e2e |
| `prisma migrate deploy` | Idem — nenhuma suíte do CI aplica migration agora |
| `DATABASE_URL=` nas linhas de teste | Apontar para banco inexistente é pior que não ter |
| `docker rm -f aira-test-pg` (post_build) | Sem container para limpar |
| Linha `test:integration` (criada na onda 2) | Revogada |
| Linha `test:e2e` (criada na onda 1) | Revogada |

**`pre_build` caiu de 21 para 13 comandos.** O `prisma generate` **fica** — não depende de
banco e sem ele 31 suítes morrem no import, deflacionando a cobertura em ~20 pt.

## ✅ A premissa foi verificada, não presumida

Antes de remover a infraestrutura de banco, a pergunta que decide tudo é: *a suíte
unitária sobrevive sem Postgres e sem `DATABASE_URL`?*

```
$ docker ps -a --filter name=aira-test-pg   # nenhum container
$ env -u DATABASE_URL pnpm run test:coverage
  Test Files  129 passed (129)
  Tests       964 passed (964)              EXIT 0
  Statements  78.04%   Lines 78.14%
```

Sim. Cobertura idêntica à medida com banco no ar.

## ⚠️ Achado que corrige a onda 2

O `lcov-floor-check.mjs` **não reporta o mesmo número que o vitest**. Ele agrega
statements, branches, functions e linhas em "unidades". Medido nos três lcov guardados:

| Agregado | vitest (statements) | **floor-check (unidades)** |
|---|---|---|
| unit + integração + e2e | 85,10% | **83,2%** (3280/3941) |
| unit + integração | 84,54% | **82,8%** (3265/3941) |
| **unit** *(hoje)* | 78,04% | **76,7%** (3021/3941) |

Na onda 2 eu registrei que a folga sobre o piso de 75 cairia para 3,0 pt, lendo o número
do vitest. **Pela métrica do próprio checker a folga é de 1,7 pt** — bem mais apertada.
O comentário no `buildspec.yml` foi corrigido com os três valores medidos e a instrução de
reavaliar o piso, em vez de tratar o aviso como ruído, se a unitária perder terreno.

O piso continua passando (exit 0).

## 🔴 O que o CI deixa de verificar

| | |
|---|---|
| **109 testes** deixam de rodar no pipeline | 53 de integração + 56 de e2e |
| **47 arquivos de `src/`** com ZERO cobertura | Controllers, repositórios Prisma, middlewares |
| **8 falhas conhecidas ficam invisíveis** | `test/integration/email-templates/` — não foram corrigidas, só deixaram de ser reportadas |
| 🔴 **6 suítes de AUTORIZAÇÃO param de rodar** | `admin-guards`, `uploads-guards`, `workspaces-guards`, `workspace-members-guards`, `workspace-documents-guards`, `audit-events` |

A última linha é a que importa: a verificação de que usuário sem role não alcança rota de
admin, workspace alheio ou upload de outro tenant passa a depender de alguém rodar a suíte
à mão. Isso está escrito em bloco `⛔` no próprio `buildspec.yml`, junto com o caminho de
reversão, para não ser redescoberto por acidente.

## Critérios de aceite — onda 3

| # | Critério | Resultado |
|---|---|---|
| **C1** | Nenhuma linha de comando do buildspec referencia banco ou as duas suítes | ✅ `grep` por `aira-test-pg\|pgvector\|pg_isready\|migrate deploy\|test:integration\|test:e2e\|DATABASE_URL=` não retorna comando algum (só comentários) |
| **C2** | Guarda do buildspec | ✅ **11/11 OK** |
| **C3** | YAML válido, sequência enxuta | ✅ `pre_build` 21 → **13** comandos; `post_build` 4 |
| **C4** | `test:coverage` passa sem Postgres e sem `DATABASE_URL` | ✅ 129 arquivos / 964 testes, exit 0, 78,04% |
| **C5** | lcov gerado | ✅ 105.152 bytes |
| **C6** | `lcov-floor-check --piso=75` | ✅ 76,7%, acima do piso, exit 0 |

## Preservado

`test/integration/**`, `test/e2e/**`, `vitest.integration.config.ts`,
`vitest.e2e.config.ts` e os scripts `test:integration` / `test:e2e` seguem **intactos** e
rodáveis sob demanda (exigem Postgres + migration; ver `.env.test`).
**Zero linhas de produção alteradas** nas três ondas.
