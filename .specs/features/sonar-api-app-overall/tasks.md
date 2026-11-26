# Tasks — Sonar `Aira-Plataform-Dev-Api-App` (*overall*)

**Status: T1-T7 concluidas. T8 parcial (3 de 7 LOW). T9 aguarda o merge em homolog.**
Resultado medido em [`spec.md` §6c](./spec.md).

Spec: [`spec.md`](./spec.md) · Worktree `Plataform-sonar-api-app-overall`, branch `spec/sonar-api-app-overall`

**Ordem obrigatória:** T1 antes de tudo (sem ele nenhuma medição vale), T9 por último.
`[P]` = pode rodar em paralelo com a task anterior.

⛔ **Restrição que atravessa todas as tasks de pipeline:** o `sonar-scanner` é requisito primordial —
**roda sempre**. Nenhuma task pode torná-lo condicional, pulá-lo, ou colocar `exit` não-zero antes
dele. Ver D1 na spec.

---

## T1 ✅ — Provisionar a medição local e registrar a baseline

- **Rastreia:** pré-requisito de R1–R6
- **Onde:** worktree, sem alterar arquivo do repo
- **O que:**
  1. `pnpm install` no worktree
  2. `pnpm --filter api-app exec prisma generate` ← **sem isto o verificador reproduz o bug**
  3. Criar `aira_app_test_sonarspec` e aplicar `prisma migrate deploy`
  4. Rodar `test:coverage` e guardar `coverage/lcov.info` como baseline
- **Done when:** `143 passed / 999 tests / 0 failed` e o cálculo do lcov dá **80,4%** (80,0% descontando `__tests__/`)
- **Gate:** os números batem com §2.3 da spec. Se divergirem, **parar** — a spec foi medida noutro commit e precisa ser revalidada antes de qualquer código.

## T2 ✅ — `prisma generate` no pipeline

- **Rastreia:** R1
- **Onde:** `apps/api-app/buildspec.yml` (fase `pre_build`, **antes** do `test:coverage` da linha 88)
- **Reusa:** o mesmo `pnpm --filter api-app exec …` já usado no `migrate deploy` da linha 79
- **O que:** acrescentar o passo de geração do cliente. Decidir entre o buildspec e um `postinstall` em
  `apps/api-app/package.json` — o `postinstall` conserta **todos** os consumidores (CI, dev novo,
  Dockerfile), o buildspec conserta só este pipeline.
  ⚠️ Se for `postinstall`, verificar o impacto no `Dockerfile` e no `pnpm install` da raiz do monorepo
  antes de commitar.
- **Done when:** `git grep -n "prisma generate" apps/api-app/` mostra o passo posicionado antes da suíte
- **Testes:** nenhum novo — a prova é T3
- **Gate:** `node scripts/dev/sonar-buildspec-check.mjs --target=api-app` não regride

## T3 ✅ — Provar T2 por mutação

- **Rastreia:** R1
- **Depende de:** T2
- **O que:** mover o diretório `.prisma` gerado para fora, rodar exatamente a sequência do buildspec, e
  conferir que ela **regenera o cliente sozinha** e volta às 143 suítes verdes. Restaurar ao final.
- **Done when:** a partir de um estado sem cliente gerado, a sequência do buildspec chega a
  `143 passed / 0 failed` **sem intervenção manual**
- **Gate:** ⛔ Sem esta prova, T2 é plausível e não verificado. O `Cannot find module '.prisma/client/default'` some do log.

## T4a ✅ — Pipeline auto-curativo quanto ao cliente Prisma

- **Rastreia:** R2a
- **Depende de:** T3
- **Onde:** `apps/api-app/buildspec.yml`, `pre_build`, logo após o `pnpm install`
- **O que:** verificar a presença do cliente gerado e **gerá-lo se faltar**, em vez de seguir para a
  suíte com 31 arquivos condenados. Se T2 tiver optado por `postinstall`, esta task vira a *rede de
  segurança* para o caso de o `postinstall` não disparar (ex.: `--ignore-scripts`).
- **Done when:** a partir de um checkout sem cliente gerado, a sequência do buildspec chega a
  `143 passed / 0 failed` sozinha
- **Gate:** mutação — remover o `.prisma` e rodar; deve se recuperar sem intervenção

## T4b ✅ — Linha de diagnóstico quando a suíte encolhe

- **Rastreia:** R2b
- **Depende de:** T4a
- **Onde:** `apps/api-app/buildspec.yml`, entre o `test:coverage` e o `sonar-scanner`
- **O que:** comparar a contagem de arquivos `SF:` do `coverage/lcov.info` (ou o total de testes)
  contra um piso versionado e, se ficar abaixo, imprimir linha inequívoca dizendo **o que** encolheu e
  **qual a causa provável**.
- ⛔ **O passo tem de terminar com `exit 0` em qualquer cenário.** O `sonar-scanner` é requisito
  primordial e roda sempre — este passo diagnostica, não decide.
  ⚠️ **Não** usar `sonar.qualitygate.wait`.
  ⚠️ **Não** remover `reportOnFailure: true` — sem ele uma suíte vermelha publica 0,0%.
- **Done when:** com a suíte encolhida, a linha aparece **e** o `sonar-scanner` roda em seguida; com a
  suíte cheia, nenhuma linha extra
- **Gate:** mutação nos dois sentidos. ⛔ Verificar explicitamente que o scanner executou no cenário de
  falha — é aí que a implementação tende a errar.
- **Nota:** a *detecção* não depende deste passo. Com o scanner sempre publicando, uma suíte encolhida
  deflaciona o `coverage` e o gate fica ERROR no painel. Esta task encurta o tempo de diagnóstico.

## T5 ✅ — As 2 issues `S4043`

- **Rastreia:** R3
- **Onde:** `src/infrastructure/vectors/azure-embedding.adapter.ts:34` e
  `src/infrastructure/vectors/openai-embedding.adapter.ts:30`
- **O que:** trocar `response.data.sort(…)` por `[...response.data].sort(…)`.
  ⚠️ **`toSorted()` não compila** — `@aira/tsconfig/nest.json` fixa `"lib": ["ES2022"]` e `toSorted` é
  ES2023 (D3, resolvida).
- **Done when:** `pnpm --filter api-app run typecheck` não regride e as suítes de `vectors` seguem verdes
- **Testes:** um teste que prove que `embed()` devolve os embeddings **ordenados por `index`** mesmo com
  a API retornando fora de ordem, e que o array recebido **não é mutado**. Sem isso o fix é cosmético.
- **Gate:** probe local reporta `total: 0` para `rules=typescript:S4043`

## T6 ✅ — Alinhar o `exclude` de cobertura ao `.properties`

- **Rastreia:** R5
- **Onde:** `apps/api-app/vitest.coverage.config.ts` (e `vitest.config.ts`, que tem o mesmo bloco)
- **O que:** acrescentar `src/**/__tests__/**` ao `exclude` de cobertura, espelhando o
  `sonar.test.inclusions` do `sonar-project.properties`
- **Done when:** os 8 helpers de `__tests__/` somem do lcov (222 unidades) e o cálculo local passa a
  bater com o denominador do Sonar
- **Gate:** diferença entre o `coverage` do probe e o cálculo do lcov < 0,2 pt

## T7 ✅ — Folga de cobertura até ≥ 83%

- **Rastreia:** R4
- **Depende de:** T1, T6 (o denominador precisa estar correto antes de mirar em número)
- **Bloqueada por:** **D2** — escolher os alvos
- **Onde:** maiores lacunas **com a suíte já correta** (medido em T1):

  | Unid. | Cov. atual | Arquivo |
  | ---: | ---: | --- |
  | 40 | 65,2% | `src/infrastructure/storage/s3-upload.service.ts` |
  | 34 | 47,7% | `src/domain/customer/customer-account.entity.ts` |
  | 27 | 15,6% | `src/infrastructure/llm/bedrock-llm.adapter.ts` |
  | 25 | 13,8% | `src/infrastructure/persistence/prisma-document.repository.ts` |
  | 24 | 0,0% | `src/infrastructure/llm/azure-llm.adapter.ts` |
  | 23 | 28,1% | `src/presentation/workspaces/workspace-documents.controller.ts` |

  ⚠️ `src/main.ts` (29 unid., 0%) é bootstrap — sai só por unitário e provavelmente não compensa.
- **Done when:** probe local reporta `coverage ≥ 83,0` e as suítes seguem verdes
- **Testes:** unitários; `customer-account.entity.ts` é domínio puro e é o melhor retorno por esforço
- **Gate:** ⚠️ Rodar **`tsc` e `eslint` depois de escrever cada spec**. `vi.fn(async () => X)` infere
  assinatura **vazia** e infla o baseline do `tsc` sem que nenhum teste falhe — a suíte verde não
  denuncia. Anotar fábricas de *test double* com `any` + `eslint-disable` justificado.
  ⚠️ `prettier --write` só nos arquivos escritos — glob amplo reformata specs alheios.

## T8 ⏸️ — As 7 issues LOW

- **Rastreia:** R6
- **Depende de:** nada; pode entrar a qualquer momento
- **O que:** resolver ou aceitar, com o porquê escrito:
  - `S6606` `src/config/env.ts:104` — `??=`
  - `S7786` `src/infrastructure/vectors/pgvector.repository.ts:92` — `TypeError`
  - `S4325` `src/application/upload/complete-upload.usecase.ts:91` — asserção desnecessária
    ⚠️ **O scanner do Sonar roda sem `strictNullChecks`.** Remover o `!` seco pode quebrar o `tsc`.
    Usar função que estreita o tipo, não remoção cega.
  - `S1874` ×4 — `BackfillTenantAdminsUseCase` depreciado (`internal-migrate.controller.ts:14,33`,
    `internal.module.ts:3,16`). Decidir: remover o use case ou tirar a marcação `@deprecated`.
- **Done when:** só as 2 INFO (`S1135`) sobram no painel, ou cada LOW remanescente tem justificativa nesta pasta
- **Gate:** `typecheck` e `lint` não regridem do baseline

## T9 ⏸️ — Verificação final no painel remoto

- **Rastreia:** o gate inteiro
- **Depende de:** todas
- **O que:**
  1. Probe local com `projectKey` descartável → conferir `coverage`, `S4043` e as 4 condições
  2. Abrir MR para `develop`
  3. Após o merge em `develop` **e** em `homolog`, aguardar a análise e ler
     `/api/qualitygates/project_status`
- **Done when:** `status: OK` no painel remoto
- **Gate:** ⛔ **O critério é o painel remoto, não o probe.**
  ⚠️ Nunca publicar do worktree com o `projectKey` oficial — o sonarlab é Community, não tem análise
  por branch, e a publicação **sobrescreve o veredito oficial**.
  ⚠️ O número só muda quando o commit chega em **`homolog`** — merge em `develop` não dispara análise.
  ⚠️ `revision` ausente **não** indica scan local neste projeto (o buildspec passa
  `-Dsonar.scm.disabled=true`); não use esse critério para descartar a análise.

---

## Rastreabilidade

| Requisito | Tasks | Condição do gate que fecha |
| --- | --- | --- |
| R1 | T2, T3 | `coverage`, `new_coverage` |
| R2a | T4a | impede a recorrência |
| R2b | T4b | diagnóstico da regressão |
| R3 | T5 | `software_quality_medium_issues`, `new_software_quality_medium_issues` |
| R4 | T7 | `coverage`, `new_coverage` (margem) |
| R5 | T6 | — (precisão de medição) |
| R6 | T8 | — (`sqale_index`) |
| todos | T1, T9 | veredito final |
