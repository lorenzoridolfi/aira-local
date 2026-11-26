# Sonar do `api-gateway` — quality gate verde no `Aira-Plataform-Dev-Api-Gateway`

> Evidências completas (medidas, não estimadas) em [`inventario.md`](./inventario.md).
> Escopo: `apps/api-gateway`, projeto Sonar `Aira-Plataform-Dev-Api-Gateway`.
> Commit base: `d624a7eb` (idêntico em `develop` e `origin/homolog`).

## Problem Statement

O quality gate do `api-gateway` no `sonarlab.mjv.com.br` está em **ERROR com 7 das 13 condições reprovadas** — cobertura 0,0%, duplicação 8,4%, 0% dos hotspots revisados, 12 issues HIGH, 4 MEDIUM, e ratings de confiabilidade (C) e segurança (E). Pior: a análise está **congelada em 30/07/2026** e o pipeline `API-GATEWAY` está parado desde então, porque o CodeBuild aponta `source.buildspec` para `apps/api-gateway/buildspec.yml` — arquivo que não existe em branch nenhuma.

O diagnóstico central é que **quase nada disso é dívida de código de produção**. O scanner foi apontado para `-Dsonar.sources=apps/api-gateway/src` sem declarar `sonar.tests`, então os 13 arquivos `*.spec.ts` foram medidos como código de produção. Resultado: 100% da duplicação, 11 dos 12 hotspots e a única "vulnerabilidade" (rating E) vêm de arquivos de teste. E a cobertura publicada é 0,0% enquanto a suíte real roda **127 testes verdes com 83,65% de cobertura de linha** — nenhum comando do build jamais gerou o `lcov.info` que o scanner procurava.

## Goals

- [ ] `apps/api-gateway/buildspec.yml` versionado no repositório: o pipeline `API-GATEWAY` volta a completar Build e deploy, e volta a publicar análise no Sonar.
- [ ] Escopo do scanner separa teste de produção: cobertura, duplicação e `ncloc` passam a medir só `src/**` de produção.
- [ ] Cobertura publicada no Sonar ≥ 80% (medida local hoje: 83,65% de linha).
- [ ] `software_quality_high_issues` = 0 e `software_quality_medium_issues` = 0.
- [ ] `software_quality_security_rating` = A e `software_quality_reliability_rating` = A.
- [ ] `security_hotspots_reviewed` = 100% (ou métrica ausente por zero hotspots), com veredito explícito para o hotspot de produção.
- [ ] Quality gate `Sonar way (legacy)` em **OK** para `Aira-Plataform-Dev-Api-Gateway`.
- [ ] Harness local (`pnpm sonar:scan --target=api-gateway`) que permite provar cada mudança **antes** de mandar para `homolog`.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Alterar o quality gate remoto (`Sonar way (legacy)`) ou trocar o gate do projeto | O gate é o default compartilhado pelos 6 projetos do sonarlab. Mexer nele mascara os outros e não é decisão deste trabalho. |
| Acrescentar `-Dsonar.qualitygate.wait=true` ao buildspec | Foi a causa registrada da falha do build #33. Faz o scanner sair 1 e derruba a fase **antes** do `docker build`. O gate é sinal, não portão de deploy. |
| Alterar `source.buildspec` no CodeBuild via infra | O ponteiro **já está correto** (`apps/api-gateway/buildspec.yml`). Falta o arquivo, não a permissão. Não há pedido à infra. |
| Refatorar arquitetura do gateway (proxies, plugins, auth) | Nenhuma condição do gate exige mudança de desenho. Refatorar sob a bandeira do Sonar aumenta risco sem ganho de métrica. |
| Os outros 5 projetos Sonar (web, api-app, api-auth, api-personas, api-squad) | Cada um tem escopo e histórico próprios. |
| Suprimir issues de produção com `sonar.issue.ignore.multicriteria` para bater a meta | Supressão só é admissível com justificativa técnica registrada, caso a caso — nunca como atalho de contagem. Ver ADR na fase de Design. |
| Corrigir os 2 TODOs de bypass multi-tenant (`auth.helpers.ts:5,150`) | São INFO e representam trabalho de produto (multi-tenant), não dívida de qualidade. Ficam como estão. |

---

## User Stories

### P1: O build volta a rodar e a análise volta a ser publicada ⭐ MVP

**User Story**: Como time da Aira, quero que o pipeline `API-GATEWAY` complete Build e publique análise no Sonar, para que qualquer correção de qualidade seja mensurável e o deploy do gateway deixe de estar travado.

**Why P1**: Sem isto, **nenhuma** outra história é verificável. O build morre em `DOWNLOAD_SOURCE` (buildspec ausente) e, se o arquivo existisse com o conteúdo antigo, morreria em `PRE_BUILD` (`qualitygate.wait`). O último deploy bem-sucedido do gateway é de 28/07.

**Acceptance Criteria**:

1. WHEN o CodeBuild `API-GATEWAY` resolve `source.buildspec` THEN o arquivo `apps/api-gateway/buildspec.yml` SHALL existir na branch `homolog` e ser YAML válido (`version: '0.2'` entre aspas).
2. WHEN o buildspec executa THEN ele SHALL rodar a suíte do gateway gerando `apps/api-gateway/coverage/lcov.info` **antes** da chamada ao `sonar-scanner`.
3. WHEN o `sonar-scanner` é invocado THEN a linha de comando SHALL **não** conter `-Dsonar.qualitygate.wait`.
4. WHEN a suíte do gateway falha THEN o build SHALL falhar (regressão de teste é falha de build), diferente do gate do Sonar, que não derruba o build.
5. WHEN o buildspec instala o scanner THEN a versão SHALL ser pinada (`sonar-scanner@3.1.0`, o mesmo pin já usado por `apps/web` e `apps/api-personas-sinteticas-quali`), e o build SHALL emitir aviso legível se o binário `sonar-scanner` não existir no `PATH`.
6. WHEN o buildspec termina THEN ele SHALL preservar o comportamento de deploy do build #31 que funcionou: `docker build -f apps/api-gateway/Dockerfile … .` a partir da raiz do monorepo, `docker push` e `imagedefinitions.json` com `$CONTAINER_SERVICE`/`$REPO`/`$IMAGE`.
7. WHEN o build lê `SONAR_TOKEN`/`SONAR_URL` THEN eles SHALL vir de `env.secrets-manager: sonar/auth` — o projeto CodeBuild tem `environmentVariables: []` e não os fornece.
8. WHEN o `docker build` do gateway rodar THEN `pnpm install --frozen-lockfile` (linhas 13 e 40 do `apps/api-gateway/Dockerfile`) SHALL completar — hoje o `pnpm-lock.yaml` de `develop` está dessincronizado de `apps/api-app/package.json` (`@vitest/coverage-v8` ausente dos specifiers) e o install falha com `ERR_PNPM_OUTDATED_LOCKFILE`, derrubando o build **antes** do push.
9. WHEN o lockfile for ressincronizado THEN a subida colateral do `vite` (6.4.2 → 7.3.3 na chave do vitest) SHALL ser verificada contra os builds que dependem dela, não presumida inofensiva.
10. WHEN a suíte rodar com cobertura THEN `@vitest/coverage-v8` SHALL estar declarado em `apps/api-gateway/package.json` — hoje ele não está, e a execução local só funciona por resolução transitiva (`auto-install-peers=true`), o que é dependência não declarada.
11. WHEN o harness e o buildspec invocarem a cobertura THEN `apps/api-gateway/package.json` SHALL expor um script `test:coverage`, seguindo a convenção dos outros alvos (`pnpm --filter <app> run test:coverage`); hoje o app só tem `test`.

**Independent Test**: `pnpm install --frozen-lockfile` na raiz completa; `pnpm sonar:check-buildspec` passa; o pipeline `API-GATEWAY` chega a `deploy: Succeeded`; `api/project_analyses/search` mostra uma análise com data posterior a 2026-07-30.

---

### P1: Harness local prova cada mudança antes de ir para `homolog` ⭐ MVP

**User Story**: Como quem vai mexer nas métricas, quero rodar a análise do gateway contra o SonarQube local (mesma versão 26.2 do sonarlab) para provar cada correção em A/B, sem depender de um ciclo de pipeline por tentativa.

**Why P1**: O pipeline só dispara de `homolog`. Sem harness local, cada hipótese custa um merge em `homolog` — e várias das hipóteses centrais desta spec (o que exatamente `sonar.tests` remove das contagens de issue; se remover `void` mantém o lint verde) precisam ser **medidas**, não presumidas.

**Acceptance Criteria**:

1. WHEN o desenvolvedor roda `pnpm sonar:scan --target=api-gateway --coverage` THEN o script SHALL gerar a cobertura do gateway, rodar o scanner containerizado e publicar no SonarQube local.
2. WHEN `--target=api-gateway` é passado sem alvo válido registrado THEN o comando SHALL falhar com mensagem que lista os alvos válidos (comportamento já existente do `resolveTarget`).
3. WHEN o alvo é criado THEN ele SHALL seguir a convenção já em uso: entrada em `TARGETS` de `scripts/dev/sonar-local.mjs` + serviço próprio no `docker-compose.yml` (volume explícito, sem variável de caminho com default silencioso), compartilhando `sonar-scanner-cache`.
4. WHEN `pnpm sonar:status --target=api-gateway` roda THEN SHALL exibir as medidas do projeto local.
5. WHEN a suíte do gateway roda no harness THEN a baseline registrada SHALL ser `nenhuma falha — 127 passando / 13 arquivos`; suíte vermelha aqui é regressão real, não ruído ambiental.

**Independent Test**: `pnpm sonar:up && pnpm sonar:scan --target=api-gateway --coverage` publica análise local; `pnpm sonar:status --target=api-gateway` imprime cobertura > 0.

---

### P1: O escopo do scanner separa código de teste de código de produção ⭐ MVP

**User Story**: Como time, quero que o Sonar meça o gateway pelo código que vai para produção, para que a duplicação de arranjo entre dois testes de regressão e uma chave HMAC falsa de teste parem de reprovar o gate do serviço.

**Why P1**: Sozinha, esta história ataca **4 das 7** condições reprovadas (duplicação, cobertura, hotspots, rating de segurança) sem tocar em uma linha de lógica de produção. É a maior alavanca da spec.

**Acceptance Criteria**:

1. WHEN a análise roda THEN `apps/api-gateway/sonar-project.properties` SHALL estar versionado e declarar `sonar.projectKey=Aira-Plataform-Dev-Api-Gateway`, `sonar.sources=src`, e reclassificar `src/**/*.spec.ts` como teste.
   > Design (TD-1): a forma escolhida é `sonar.test.inclusions` sozinho — padrão já provado na MR !308 do api-app e no `apps/web`, sem `sonar.tests` nem `sonar.exclusions`.
2. WHEN o scanner recebe a cobertura THEN `sonar.javascript.lcov.reportPaths` SHALL apontar para o `lcov.info` gerado pela suíte, e a cobertura publicada SHALL ser > 0.
3. WHEN a análise conclui THEN `duplicated_lines_density` SHALL ser ≤ 3.
4. WHEN a análise conclui THEN o `ncloc` do projeto SHALL cair em relação aos 1918 atuais (prova de que os arquivos de teste saíram da contagem de produção).
5. WHEN os arquivos de teste ainda produzirem issues ou hotspots depois da declaração THEN o efeito real SHALL ser **medido no harness local** e registrado, e o tratamento residual (revisão de hotspot, supressão justificada, ou correção) SHALL ser decidido a partir da medição — nunca da suposição.
   > Design (D1): resolvido. As 12 regras envolvidas têm `scope=MAIN` (consultado em `api/rules/show` na própria instância), então os 13 achados e os 11 hotspots de arquivos de teste **desaparecem**. Nenhuma supressão é necessária; SGW-20 fica sem uso. A medição no harness passa a ser **confirmação**, não decisão.
6. WHEN qualquer supressão for necessária THEN `sonar.issue.ignore.multicriteria` SHALL ser declarado **uma única vez** no arquivo, com todos os índices na mesma chave — redeclarar a chave desativa a declaração anterior em silêncio.
7. WHEN `sonar.exclusions` for considerado THEN ele SHALL ser rejeitado para arquivos de teste: excluir mascara todo achado futuro; declarar como teste preserva a análise.

**Independent Test**: no harness local, comparar duas análises do mesmo commit — sem e com `sonar-project.properties` — e mostrar as deltas de `ncloc`, `coverage`, `duplicated_lines_density`, `security_hotspots` e contagens de issue.

---

### P2: Zero issues HIGH e MEDIUM em código de produção

**User Story**: Como mantenedor do gateway, quero as 14 issues HIGH/MEDIUM de produção resolvidas, para que `software_quality_high_issues` e `software_quality_medium_issues` cheguem a 0 sem esconder nada.

**Why P2**: Duas condições do gate dependem disto, mas nada aqui é verificável enquanto P1 não devolver o ciclo de análise.

**Acceptance Criteria**:

1. WHEN as 11 ocorrências de `typescript:S3735` (`void` em `reply.*`) em `src/app.ts` (7), `src/errors/error-handler.ts` (3) e `src/plugins/correlation-id.ts` (1) forem tratadas THEN `pnpm --filter api-gateway lint` e `pnpm --filter api-gateway typecheck` SHALL continuar passando — `FastifyReply` é *thenable*, e remover o `void` cru tende a acordar `@typescript-eslint/no-floating-promises`.
2. WHEN o tratamento de S3735 for concluído THEN a suíte SHALL continuar com 127 testes verdes, **incluindo** os testes de `error-handler` que exercitam o caminho `text/event-stream` e o de request abortado.
3. WHEN `src/routes/documents/upload.route.ts:32` for corrigido THEN `NaN` SHALL virar `Number.NaN` e `software_quality_reliability_rating` SHALL chegar a A (esta é a **única** issue de produção com impacto `RELIABILITY:MEDIUM`).
4. WHEN `src/config/secret-loader.ts:35` for corrigido THEN o ternário aninhado `AWS_SECRET_ARN ? … : AWS_SECRET_NAME ? … : null` SHALL virar statement independente, **preservando a precedência do ARN sobre o NAME**, com o teste de precedência em `src/config/secret-loader.spec.ts` continuando verde.
5. WHEN `src/server.ts:42` for tratado THEN a decisão sobre `typescript:S7785` (top-level await × `start().catch`) SHALL preservar o `process.exit(1)` em falha de boot — o crash-loop do ECS é o sinal esperado, não deve ser engolido.
6. WHEN a análise concluir THEN `software_quality_high_issues` = 0 e `software_quality_medium_issues` = 0.

**Independent Test**: `pnpm --filter api-gateway test` (127 verdes) + `lint` + `typecheck`; e a contagem das duas métricas no harness local.

---

### P2: Ratings de segurança e confiabilidade em A

**User Story**: Como responsável pela qualidade, quero `software_quality_security_rating` = A e `software_quality_reliability_rating` = A, para que o gate pare de reprovar por uma chave HMAC deliberadamente falsa dentro de um teste de segurança.

**Why P2**: Depende de P1 (escopo) e se resolve junto com ele na maioria dos cenários — mas precisa de critério próprio porque a métrica de rating é distinta da contagem de issues.

**Acceptance Criteria**:

1. WHEN `typescript:S6437` em `src/__tests__/auth-verify.spec.ts:59` for tratado THEN `software_quality_security_rating` SHALL ser A, e o teste SHALL continuar provando que o gateway **rejeita** um JWT HS256 assinado com chave de atacante.
2. WHEN a chave literal `'attacker-secret'` for tratada THEN a solução SHALL manter explícito no código que se trata de material de teste sem valor (nome/derivação que comunique isso), e não SHALL introduzir dependência de variável de ambiente para rodar a suíte.
3. WHEN a issue de reliability de `upload.route.ts:32` for corrigida (P2 anterior) THEN `software_quality_reliability_rating` SHALL ser A.
4. WHEN qualquer supressão for usada como caminho THEN a justificativa SHALL nomear a regra, o arquivo e o motivo pelo qual o achado é falso positivo — e a supressão SHALL ser limitada ao arquivo, nunca ao projeto.

**Independent Test**: as duas métricas de rating no harness local, e `pnpm --filter api-gateway test` verde com o caso `HS256 com chave de atacante → 401`.

---

### P2: 100% dos security hotspots revisados

**User Story**: Como responsável pela segurança do gateway, quero um veredito explícito para cada hotspot, para que `security_hotspots_reviewed` pare de ser 0% e o único hotspot de produção tenha uma decisão registrada.

**Acceptance Criteria**:

1. WHEN `typescript:S5852` em `src/plugins/auth.helpers.ts:94` for tratado THEN SHALL haver decisão registrada entre reescrever a normalização de `basePath` sem quantificador ilimitado ou marcar como *Safe*, com a justificativa nomeando que `basePath` vem de `env.GATEWAY_BASE_PATH` (configuração de boot) e não de entrada de request.
2. WHEN a decisão for reescrever THEN `stripBasePath` SHALL manter o comportamento coberto hoje: base vazia é no-op, aceita barras nas pontas, e casa só segmento completo (`/api/x`, `/api?x`, `/api`) e nunca `/apixyz` — com os testes de `auth.helpers.spec.ts` verdes.
3. WHEN os 11 hotspots `typescript:S5332` (`http://`) em `src/__tests__/auth.helpers.spec.ts` e `src/config/secret-loader.spec.ts` forem tratados THEN a solução SHALL preservar os upstreams *fake* em `127.0.0.1` (trocar por `https://` quebraria os testes — não é caminho).
4. WHEN a análise concluir THEN `security_hotspots_reviewed` SHALL ser 100 **ou** a métrica SHALL estar ausente por não haver hotspots; se for o segundo caso, isso SHALL ser registrado como consequência conhecida, não como estratégia.

**Independent Test**: `api/hotspots/search?status=TO_REVIEW` retorna `total: 0`, ou 100% em `security_hotspots_reviewed`, medido no harness local e confirmado no sonarlab.

---

### P3: Issues LOW/INFO restantes

**User Story**: Como mantenedor, quero limpar os achados LOW residuais de produção, para reduzir ruído em análises futuras.

**Why P3**: Nenhuma condição do gate depende deles. É higiene.

**Acceptance Criteria**:

1. WHEN `typescript:S4325` em `src/server.ts:31` for tratado THEN a asserção `env[key as UpstreamUrlKey]` SHALL sair ou ser justificada, com `typecheck` verde.
2. WHEN issues LOW de arquivos de teste (`S7781` ×6, `S4325` ×2, `S6551` ×2) permanecerem após a declaração de `sonar.tests` THEN elas SHALL ser corrigidas mecanicamente (`replaceAll`, remoção de asserção redundante, stringificação explícita) — sem supressão.
3. WHEN os 2 `typescript:S1135` (TODOs de bypass multi-tenant em `auth.helpers.ts:5,150`) forem avaliados THEN eles SHALL permanecer — são trabalho de produto, declarados fora de escopo.

---

## Edge Cases

- WHEN alguém acrescentar `-Dsonar.qualitygate.wait=true` "para garantir" THEN o build SHALL falhar em `pre_build` antes do `docker build`, exatamente como o build #33 — o buildspec deve carregar um comentário `⛔` explicando isso.
- WHEN a MR for mesclada só em `develop` THEN **nenhuma análise nova é gerada**: os 6 pipelines disparam de `homolog`. A verificação final exige `homolog`.
- WHEN a análise nova rodar THEN o `new_code` do projeto é `PREVIOUS_VERSION` com marco em 30/07 — um refactor amplo pode aparecer como "código novo" e acordar as 5 condições de *new code* que hoje estão OK. Elas precisam ser conferidas depois da primeira análise, não só as 7 que estão em ERROR.
- WHEN `sonar.issue.ignore.multicriteria` for declarado duas vezes no `.properties` THEN a segunda declaração desativa a primeira **em silêncio**, sem erro no scanner.
- WHEN todos os hotspots forem eliminados THEN `security_hotspots_reviewed` some das medidas e a condição do gate desaparece — o gate passa por ausência de métrica, o que é um resultado válido mas precisa ser reconhecido como tal ao ler o veredito.
- WHEN a cobertura publicada for medida THEN a margem sobre o limite de 80 é de ~3,6 pontos (83,65% local). `src/server.ts` (0%) e `src/routes/documents/upload.schema.ts` (0%) são os dois arquivos que mais pressionam essa margem; qualquer mudança de escopo de cobertura precisa ser medida, não presumida.
- WHEN o `pnpm-lock.yaml` for ressincronizado THEN isso conserta de tabela o `docker build` do **api-app**, que tem o mesmo `--frozen-lockfile`. É efeito colateral desejável, mas a MR precisa dizer isso — não é mudança silenciosa restrita ao gateway.
- WHEN alguém "resolver" o lockfile trocando o Dockerfile do gateway para `--frozen-lockfile=false` (como o `apps/web` faz) THEN o build passa a resolver dependências não travadas em produção — solução rejeitada; o conserto é o lockfile.
- WHEN a suíte for executada no CodeBuild THEN ela sobe servidores Fastify reais em portas efêmeras de `127.0.0.1` (`personas-prefix`, `squad-prefix`, `documents-upload`) — o ambiente do build precisa permitir bind em loopback.
- WHEN a versão do `sonar-scanner` não for pinada THEN o binário pode sair com outro nome e a análise falha com `exit 127`, longe da causa.
- WHEN o `buildspec.yml` for escrito THEN os caminhos são relativos à **raiz do monorepo** (`CODEBUILD_SRC_DIR`), não à pasta do serviço, mesmo com o arquivo morando dentro dela.

---

## Requirement Traceability

| ID | Story | Condição do gate atacada | Fase | Status |
| --- | --- | --- | --- | --- |
| SGW-01 | P1: Build | — (habilitador de tudo) | Design | Pending |
| SGW-02 | P1: Build | `coverage` (gera o lcov) | Design | Pending |
| SGW-03 | P1: Build | — (sem `qualitygate.wait`) | Design | Pending |
| SGW-04 | P1: Build | — (suíte falha ⇒ build falha) | Design | Pending |
| SGW-05 | P1: Build | — (pin do scanner) | Design | Pending |
| SGW-06 | P1: Build | — (deploy preservado) | Design | Pending |
| SGW-07 | P1: Build | — (secrets do `sonar/auth`) | Design | Pending |
| SGW-08 | P1: Build | 🔴 bloqueador: lockfile dessincronizado quebra o `docker build` | Design | Pending |
| SGW-09 | P1: Build | — (verificar a subida colateral do `vite`) | Design | Pending |
| SGW-10 | P1: Build | `coverage` (declarar `@vitest/coverage-v8`) | Design | Pending |
| SGW-11 | P1: Build | — (script `test:coverage`) | Design | Pending |
| SGW-12 | P1: Harness | — (verificabilidade) | Design | Pending |
| SGW-13 | P1: Harness | — | Design | Pending |
| SGW-14 | P1: Harness | — | Design | Pending |
| SGW-15 | P1: Escopo | — (`sonar.tests` declarado) | Design | Pending |
| SGW-16 | P1: Escopo | `coverage` | Design | Pending |
| SGW-17 | P1: Escopo | `duplicated_lines_density` | Design | Pending |
| SGW-18 | P1: Escopo | — (prova via `ncloc`) | Design | Pending |
| SGW-19 | P1: Escopo | — (medir efeito real em issues) | Design | Pending |
| SGW-20 | P1: Escopo | — (`multicriteria` chave única) | Design | Pending |
| SGW-21 | P2: HIGH/MEDIUM | `software_quality_high_issues` | - | Pending |
| SGW-22 | P2: HIGH/MEDIUM | — (lint/typecheck verdes) | - | Pending |
| SGW-23 | P2: HIGH/MEDIUM | `software_quality_reliability_rating` | - | Pending |
| SGW-24 | P2: HIGH/MEDIUM | `software_quality_medium_issues` | - | Pending |
| SGW-25 | P2: Ratings | `software_quality_security_rating` | - | Pending |
| SGW-26 | P2: Hotspots | `security_hotspots_reviewed` | - | Pending |
| SGW-27 | P2: Hotspots | — (veredito do S5852 de produção) | - | Pending |
| SGW-28 | P3: LOW/INFO | — | - | Pending |

**Cobertura:** 28 requisitos, 0 mapeados para tarefas ainda ⚠️

---

## Success Criteria

- [ ] `api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-Gateway` retorna `status: OK` — as 7 condições hoje em ERROR passam, e as 6 que hoje estão OK **continuam** OK.
- [ ] `api/project_analyses/search` mostra análise com data posterior a 2026-07-30, disparada pelo pipeline (não por scan manual).
- [ ] O pipeline `API-GATEWAY` chega a `deploy: Succeeded` — o gateway volta a ser publicável.
- [ ] `pnpm --filter api-gateway test` → 127 testes verdes em 13 arquivos; `lint` e `typecheck` verdes.
- [ ] `pnpm install --frozen-lockfile` na raiz completa sem `ERR_PNPM_OUTDATED_LOCKFILE` (bloqueador do `docker build`).
- [ ] `pnpm sonar:scan --target=api-gateway --coverage` reproduz localmente o veredito do sonarlab, com a versão 26.2 em paridade.
- [ ] Nenhuma issue de **produção** foi suprimida sem justificativa técnica escrita nomeando regra, arquivo e motivo.
- [ ] `pnpm sonar:check-buildspec` passa.
