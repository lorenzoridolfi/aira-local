# Cobertura unitária do api-app a 85% no SonarQube

**Projeto Sonar:** `Aira-Plataform-Dev-Api-App` · https://sonarlab.mjv.com.br/dashboard?id=Aira-Plataform-Dev-Api-App
**Escopo:** `apps/api-app` — **somente suíte unitária** (`src/**/*.spec.ts`). Integração e e2e
estão fora por decisão explícita do usuário.
**Data da medição de base:** 2026-08-15, `origin/develop` @ `57dfb0f4`, Node 24.15.0.

---

## 1. Problema

O gate do `Aira-Plataform-Dev-Api-App` reprova por cobertura. O pedido é levar a
**cobertura de teste unitário acima de 85%**, sem contar integração nem e2e.

### Por que a cobertura publicada é a unitária

As ondas 1–3 de 15/08 (MRs !344, !345, !346) tiraram `integration` e `e2e` do agregado de
cobertura **e do buildspec**. Em `origin/homolog` — a branch de onde os 6 pipelines
disparam — o `vitest.coverage.config.ts` tem `projects: [{ ...unit }]` e o `buildspec.yml`
não sobe mais o Postgres. Logo **o número do painel já é o da suíte unitária**, e ele só
sobe com teste unitário novo. O pedido do usuário e o que o CI mede coincidem.

> ⚠️ `origin/develop` ainda tem as três suítes no `vitest.coverage.config.ts`. Localmente a
> medição equivalente ao CI é `pnpm --filter api-app test:coverage:unit` (usa
> `vitest.config.ts`), **não** `test:coverage`.

### A métrica que decide o gate não é a do `Coverage summary`

O Sonar não usa cobertura de linha. Ele usa

```
coverage = (linhas cobertas + condições cobertas) / (linhas + condições)
```

Por isso o `Coverage summary` do Vitest e o painel divergem, e planejar pelo
`Statements` **subestima o esforço**. Toda medição desta spec usa a fórmula do Sonar,
calculada do `coverage/lcov.info` (`DA:` → linhas, `BRDA:` → condições).

### Linha de base medida

| Medida | Valor |
| --- | ---: |
| Arquivos no lcov (= `src/**/*.ts` de produção) | 309 |
| Unidades (linhas + condições) | 3.941 |
| Unidades cobertas | 3.000 |
| **`coverage` do Sonar (estimado)** | **76,12%** |
| Statements do `Coverage summary` (para referência) | 77,48% |

**Para 85% faltam 350 unidades cobertas.** O estoque disponível é de 941 unidades
descobertas, distribuídas assim:

| Camada | Unidades descobertas | Arquivos |
| --- | ---: | ---: |
| `src/infrastructure` | 439 | 46 |
| `src/presentation` | 270 | 29 |
| `src/application` | 145 | 26 |
| `src/domain` | 31 | 9 |
| `src/main.ts` | 29 | 1 |
| `src/app.controller.ts` | 12 | 1 |
| `src/config` | 10 | 2 |
| `src/app.module.ts` | 5 | 1 |

Há folga de sobra; a decisão é **onde** gastar, não **se** dá.

---

## 2. Requisitos

### R1 — A cobertura unitária medida pela fórmula do Sonar fica ≥ 86%

Alvo de trabalho **86%**, não 85%. Margem deliberada: o denominador do Sonar pode diferir
do lcov por alguns arquivos, e a experiência anterior neste mesmo projeto fechou em "80,4%
no lcov / 80,0% no Sonar" contra um limiar de 80 — decimais decidiram o gate. 86% dá
~40 unidades de folga.

- **R1.1** — `pnpm --filter api-app test:coverage:unit` produz `coverage/lcov.info` cuja
  razão `(DA cobertas + BRDA cobertas)/(DA + BRDA)` é ≥ 86,00%.
- **R1.2** — O ganho vem de **teste unitário novo em `src/**/*.spec.ts`**. É proibido
  atingir o número mexendo em `coverage.exclude`, em `sonar.exclusions`,
  `sonar.coverage.exclusions` ou em qualquer recorte do denominador.
- **R1.3** — Nenhum arquivo de `vitest.integration.config.ts`, `vitest.e2e.config.ts`,
  `test/integration/**` ou `test/e2e/**` é criado, alterado ou reintroduzido no agregado.

### R2 — A suíte unitária termina verde e determinística

- **R2.1** — `pnpm --filter api-app test:coverage:unit` sai com **exit 0** na execução
  completa (não só arquivo a arquivo).
- **R2.2** — `src/presentation/uploads/__tests__/uploads.controller.spec.ts` para de
  falhar por timeout. Hoje **passa sozinho em 2,7 s (11 testes)** e os 7 testes que usam
  `supertest` estouram os 30 s quando rodam junto com as outras 128 suítes. Enquanto isso
  vale 29 unidades descobertas em `uploads.controller.ts`, que aparecem como falta de
  teste no painel sem haver falta de teste.
- **R2.3** — Nenhum teste novo depende de Postgres, Redis, LocalStack, rede ou de
  `DATABASE_URL`. Critério de verificação: a suíte roda com `env -u DATABASE_URL` e com
  os containers do compose parados.

### R3 — Os baselines de `tsc` e `eslint` não pioram

Medido nesta base, `apps/api-app`:

| Comando | Base |
| --- | ---: |
| `pnpm typecheck` | **158** erros |
| `pnpm lint` | **92** erros / 197 warnings |

- **R3.1** — `pnpm --filter api-app typecheck` continua em ≤ 158 erros.
- **R3.2** — `pnpm --filter api-app lint` continua em ≤ 92 erros.

> Por que isto é requisito e não zelo: `vi.fn(async () => X)` infere assinatura **vazia**,
> e numa onda anterior deste mesmo projeto os specs novos levaram o `tsc` de 159 para 254
> **sem nenhum teste falhar**. Suíte verde não denuncia. A saída conhecida é anotar as
> fábricas de test double com `any` + `eslint-disable` justificado, como já fazem
> `customers.controller.spec.ts` e irmãos.

### R4 — Os testes provam comportamento, não executam linha

Risco central de uma tarefa de cobertura: escrever teste que roda o código e não afirma
nada. Contramedida obrigatória:

- **R4.1** — Todo teste novo tem asserção sobre o **resultado observável** (valor
  retornado, exceção lançada, ou argumento com que a dependência foi chamada). Chamar o
  método e só verificar que não lançou não conta.
- **R4.2** — Em cada arquivo de spec novo, ao menos um teste é **validado por mutação**:
  quebrar deliberadamente a regra que ele afirma no código de produção tem de deixá-lo
  vermelho. O registro da mutação vai na coluna correspondente de `tasks.md`.
- **R4.3** — Nenhum arquivo de produção muda de comportamento para "ficar testável". Se
  um arquivo exigir mudança de produção, ela vira decisão registrada em `tasks.md` e é
  levantada com o usuário antes.

### R5 — A entrega chega ao pipeline

- **R5.1** — Branch a partir de `origin/develop`, MR para `develop` (convenção do repo).
- **R5.2** — A spec registra explicitamente que **o número do painel só muda quando o
  commit chegar a `homolog`** — os 6 pipelines do CodeBuild disparam de `homolog`, não de
  `develop`. Fechar a MR para `develop` **não** move o gate.

---

## 3. Fora de escopo

- Teste de integração e e2e — excluídos pelo usuário, e é o que a onda 3 (MR !346) tirou
  do CI de propósito.
- Reintroduzir `integration` no `vitest.coverage.config.ts` (o caminho alternativo para o
  gate, valendo ~6,5 pt, e que o usuário rejeitou nesta iteração).
- `sonar.qualitygate.wait` — permanece deliberadamente ausente do `.properties`.
- As 8 falhas pré-existentes de `test/integration/email-templates/` — fora do CI e fora
  da suíte unitária.
- Corrigir issues do Sonar que não sejam cobertura (bugs, smells, hotspots).

---

## 4. Estratégia

Quatro ondas, do maior retorno por esforço para o menor. **Cada onda termina com medição
real**; a execução para na primeira onda que cruzar 86% com folga, e o resto vira estoque
documentado.

| Onda | Alvo | Unidades em jogo | Padrão de teste |
| --- | --- | ---: | --- |
| **A** | Controllers de `src/presentation` | ~197 | `Test.createTestingModule` + use cases mockados, chamada direta ao método (sem `supertest`) — padrão de `customers.controller.spec.ts` |
| **B** | Repositórios de `src/infrastructure/persistence` e `prisma` | ~247 | `PrismaService` como objeto mockado + `new Repo(prisma)` — padrão de `prisma-customer.repository.spec.ts` |
| **C** | Use cases de `src/application` | ~116 | Portas fake, instanciação direta |
| **D** | Serviços e adapters pontuais de `src/infrastructure` | ~172 | Mock do SDK/cliente, instanciação direta |

Somam ~732 unidades disponíveis contra 350 necessárias. A margem existe porque nenhum
arquivo fecha em 100%.

**Não entram no plano:** `src/main.ts` (29), `src/app.module.ts` (5) e os `*.module.ts`
(~18) — wiring de bootstrap, alto custo e baixo valor de regressão. Ficam como estoque de
emergência caso as quatro ondas não alcancem a meta.

---

## 5. Critérios de aceite

Cada critério nomeia **o que prova**, não um comando de grep.

| # | Critério | Como se prova |
| --- | --- | --- |
| **A1** | `coverage` do Sonar (fórmula linhas+condições sobre o lcov unitário) ≥ 86,00% | `node scripts/dev/sonar-lcov-coverage.mjs` sobre `apps/api-app/coverage/lcov.info` recém-gerado por `test:coverage:unit`, com o total impresso |
| **A2** | Suíte unitária verde de ponta a ponta | `pnpm --filter api-app test:coverage:unit` exit **0**, com o total de arquivos/testes registrado antes e depois |
| **A3** | `uploads.controller.spec.ts` deixa de flakar e mantém a cobertura de `uploads.controller.ts` | 5 execuções seguidas da suíte completa sem falha nesse arquivo; `uploads.controller.ts` ≥ 90% no relatório final |
| **A4** | Independência de infraestrutura | Suíte completa verde com `env -u DATABASE_URL` **+** nenhum spec novo importando cliente em runtime (`ioredis`/`pg`/`PrismaClient`/`@aws-sdk`) — verificado por grep sobre o diff. ⚠️ Os containers do compose **não** foram derrubados: a máquina é compartilhada com outras sessões e parar `aira-redis`/`aira-ministack` quebraria trabalho alheio. A prova aqui é por construção (o único import de cliente é `import type Redis`, apagado na compilação) e não por ausência de serviço |
| **A5** | `tsc` ≤ 158 erros | `pnpm --filter api-app typecheck 2>&1 \| grep -c "error TS"` |
| **A6** | `eslint` ≤ 92 erros | linha de resumo do `pnpm --filter api-app lint` |
| **A7** | Denominador intacto | `git diff origin/develop -- apps/api-app/sonar-project.properties apps/api-app/vitest.config.ts apps/api-app/vitest.coverage.config.ts` **vazio** (nenhuma exclusão nova) |
| **A8** | Nenhum teste de integração/e2e tocado | `git diff --name-only origin/develop` não contém `test/integration/`, `test/e2e/`, `vitest.integration.config.ts`, `vitest.e2e.config.ts` |
| **A9** | Mutação registrada por arquivo de spec novo | coluna "mutação" preenchida em `tasks.md` para cada task, citando a linha de produção quebrada e o teste que ficou vermelho |

---

## 6. Riscos conhecidos

| Risco | Efeito | Mitigação |
| --- | --- | --- |
| `vi.fn(async () => X)` infere assinatura vazia | `tsc` explode sem nenhum teste falhar | R3.1 é gate por onda, não só no fim |
| `prettier --write` com glob amplo | reformata dezenas de specs alheios | formatar só os arquivos escritos, um a um |
| Working tree disputada por sessão concorrente | perda silenciosa de arquivo | commit por task, nunca `git stash` |
| Teste que executa sem afirmar | número sobe, regressão continua passando | R4.1 + R4.2 (mutação obrigatória) |
| Três scans/rodadas pesadas seguidas derrubam containers do Docker por OOM | falha enganosa em outra suíte | não é necessário scanner local aqui; a medição é do lcov |
| O painel não muda ao fechar em `develop` | conclusão errada de "não funcionou" | R5.2 |

---

## 7. Referências

- `.specs/features/sonar-api-app-gate/` — onda que levou a cobertura de 59,3% a 80,1%
- `.specs/features/sonar-api-app-overall/` — onda do `prisma generate`
- `apps/api-app/sonar-project.properties` — `sonar.test.inclusions`, supressões e1/e2
- `apps/api-app/buildspec.yml` — por que `prisma generate` é obrigatório antes da suíte
