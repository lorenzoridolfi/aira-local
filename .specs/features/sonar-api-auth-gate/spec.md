# Gate do Sonar do api-auth — Especificação

**Projeto Sonar:** `Aira-Plataform-Dev-Api-Auth` (https://sonarlab.mjv.com.br/dashboard?id=Aira-Plataform-Dev-Api-Auth&codeScope=overall)
**Código:** `apps/api-auth` (NestJS 11 + vitest, 51 arquivos em `src/`, 2 692 ncloc)
**Worktree desta feature:** `/Users/user/Projetos/Aira/Plataform-sonar-api-auth` (branch `fix/sonar-api-auth`)
**Medições:** 2026-08-04, contra o sonarlab remoto (token de usuário) e contra o código de `develop`.

---

## Problem Statement

O deploy do `api-auth` está parado desde **27/07/2026**. Três travas empilhadas, medidas nesta data:

1. **O gate reprova e derruba o build.** O buildspec roda `sonar-scanner ... -Dsonar.qualitygate.wait=true` na fase `PRE_BUILD`; o gate está em `ERROR`, o scanner sai 1, a fase morre e o `docker build`/`push` nunca acontecem. É o que se vê no `get-pipeline-state`: estágio Build `Failed` desde 29/07 19:57, estágio deploy `Succeeded` pela última vez em **27/07 18:31**.
2. **O buildspec aponta para um arquivo que não existe.** `batch-get-projects --names API-AUTH` devolve `source.buildspec = "apps/api-auth/buildspec.yml"`, e esse arquivo **não existe no repositório** (nem hoje, nem em nenhum commit — `git log --all -- apps/api-auth/buildspec.yml` vem vazio). O conteúdo que rodava até 29/07 era INLINE na definição do CodeBuild e foi apagado pela troca do ponteiro. Ou seja: mesmo com o gate verde, o próximo build morre antes de qualquer fase, com `YAML_FILE_ERROR`.

3. **A imagem não builda: o `pnpm-lock.yaml` de `develop` está fora de sincronia.** `apps/api-auth/Dockerfile` roda `pnpm install --frozen-lockfile` nas linhas 14 e 40, e a checagem do pnpm é do **workspace inteiro**. Medido hoje num `git archive` limpo de `develop` @ `d624a7eb`:

   ```
   ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with "frozen-lockfile" because
   pnpm-lock.yaml is not up to date with <ROOT>/apps/api-app/package.json
   ```

   A causa está em **outro app** (`apps/api-app/package.json` declara `@vitest/coverage-v8: ^4.1.4` e o lockfile não tem o specifier), mas quem paga é todo Dockerfile com a flag pura — `api-auth` e `api-gateway`. O `apps/web` é imune porque usa `--frozen-lockfile=false`.

A consequência prática da nº 2 é boa: **não há pedido à infra a fazer**. O ponteiro já é um caminho do repositório, então recriar o buildspec cabe num commit — o mesmo caminho que restaurou o deploy do front em 03/08.

⚠️ A ordem importa: consertar só o gate deixa o build morrendo no `docker build`, e consertar só o buildspec deixa o build morrendo no gate. As três travas saem juntas ou o deploy não volta.

---

## Estado medido (2026-08-04)

### As 3 condições em ERROR (de 13 no gate)

| Condição | Limite | Valor hoje | O que fecha |
| --- | --- | --- | --- |
| `coverage` | `< 80` reprova | **0,0 %** | publicar o lcov (o valor real do código já é 80,30 %) |
| `security_hotspots_reviewed` | `< 100` reprova | **0,0 %** (13 hotspots `TO_REVIEW`) | 12 saem com `sonar.test.inclusions`; 1 é correção de código |
| `software_quality_medium_issues` | `> 0` reprova | **9** | corrigir 8 + suprimir 1 com justificativa |

As outras 10 condições estão OK, inclusive **todas as de código novo** (`new_*` = 0). O gate reprova por dívida acumulada, não por regressão.
Demais medidas: `bugs` 0, `vulnerabilities` 0, `duplicated_lines_density` 0,0 %, `sqale_index` 37 min, ratings A em tudo.

### Cobertura — o número publicado é 0,0 %, o número real é 80,30 %

O buildspec passa `-Dsonar.javascript.lcov.reportPaths=apps/api-auth/coverage/lcov.info`, mas **nenhuma fase do buildspec roda testes** e o `apps/api-auth/package.json` não tem script de cobertura nem `@vitest/coverage-v8`. O arquivo nunca existe no CI → o Sonar publica 0,0 % com o caminho configurado.

Medido nesta worktree (`vitest run --coverage`, provider v8, 14 arquivos de teste, **87 testes, todos passando**), aplicando a fórmula do Sonar `(linhas cobertas + condições cobertas) / (linhas + condições)`:

| Cenário | `coverage` do Sonar |
| --- | --- |
| Todo o `src/` (exceto `*.spec.ts`) | **80,30 %** — 65 linhas e 27 condições descobertas em 317 + 150 |
| Sem `main.ts` e `**/*.module.ts` | **83,15 %** |

O limite é `< 80` reprova, então 80,30 % passaria **por 0,3 ponto**. E há motivo medido para não confiar nesses 0,3: no `apps/web`, a mesma conta sobre o lcov previu 70,59 % onde o painel publicou 71,90 % — **viés de −1,31 ponto** entre o preditor local e o painel. É um único ponto de calibração, de outro projeto, mas com o mesmo analisador de JS/TS; e nada garante o sinal do viés aqui. Com 80,30 % locais, o painel pode publicar **abaixo de 80** e a condição continuar em ERROR mesmo com o lcov chegando. Daí o alvo desta spec ser 85 %, não 80 %.

Onde estão as 65 linhas descobertas (arquivo → linhas / condições descobertas):

| Arquivo | linhas | cond. | Observação |
| --- | ---: | ---: | --- |
| `infrastructure/mailer/ses-mailer.client.ts` | 13 | 2 | sem nenhum teste; provider registrado no `MailerModule` |
| `main.ts` | 8 | 0 | bootstrap; candidato a exclusão de cobertura |
| `domain/errors/auth-errors.ts` | 8 | 0 | classes de erro nunca instanciadas em teste |
| `infrastructure/redis/redis-token.client.ts` | 8 | 4 | sem nenhum teste; provider do `RedisModule` |
| `presentation/middleware/correlation-id.middleware.ts` | 6 | 4 | sem nenhum teste |
| `presentation/internal/internal-roles.controller.ts` | 5 | 4 | teste existe, cobre 30,8 % |
| `app.module.ts` | 4 | 2 | fiação de DI; candidato a exclusão |
| `presentation/auth/auth.controller.ts` | 3 | 3 | 94,9 % — faltam os stubs 212-217 e a linha 260 |
| `config/env.ts` | 2 | 1 | linhas 42-43 |
| `infrastructure/app/app-provision.client.ts` | 2 | 2 | linhas 91-92 |
| `presentation/filters/domain-exception.filter.ts` | 2 | 0 | sem nenhum teste |
| `mailer.module.ts`, `auth.module.ts`, `redis.module.ts`, `jwt-token.service.ts` | 1 cada | 0 | resto |

`SesMailerClient` e `RedisTokenClient` estão registrados como providers (`MAILER_PORT`, `PASSWORD_RESET_TOKEN_PORT`) mas **nenhum use-case os consome** — o fluxo de reset de senha é stub (`NotImplementedException('Funcionalidade em reimplementação')` no controller). São código vivo por fiação, não por uso.

### Os 13 security hotspots

| Regra | Onde | Qtd |
| --- | --- | --- |
| `typescript:S2068` (senha hard-coded) | `login-local.usecase.spec.ts` (3), `app-provision.client.spec.ts` (2), `auth.controller.spec.ts` (7) | **12** |
| `typescript:S5852` (ReDoS) | `presentation/auth/auth.controller.ts:40` | **1** |

Os 12 primeiros são fixtures de teste (`password: 's3cret'`, `password: 's3nha'`). **Eles só existem porque o Sonar analisa os `*.spec.ts` como código de produção**: o buildspec passa `-Dsonar.sources=apps/api-auth/src` e nunca declarou `sonar.tests`/`sonar.test.inclusions`. É o mesmo mecanismo já documentado no `apps/web/sonar-project.properties`, onde declarar os testes como teste removeu 3 de 5 `S2068`.

O 13º é código de produção e é **real**. `EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/` é aplicado em `auth.controller.ts:93` sobre `body.email` de `POST /auth/login` — requisição **não autenticada e sem limite de tamanho**. O ponto é ambíguo (`[^\s@]+` também casa `.`), e o custo é quadrático. Medido nesta worktree, com entrada de ataque construída para não casar (`'a@' + 'b.'×k + ' '`), Node 24.15:

| dots (k) | tamanho | tempo |
| ---: | ---: | ---: |
| 1 000 | 2 KB | 4,20 ms |
| 4 000 | 8 KB | 64,74 ms |
| 8 000 | 16 KB | 315,39 ms |
| 16 000 | 32 KB | **979,90 ms** |

Um corpo de 32 KB queima ~1 s de CPU do event loop de um processo Node single-threaded. O `ThrottlerGuard` na rota limita a frequência (`AUTH_RATE_LIMIT_MAX`/`TTL`), mas limita por origem — não elimina o custo por requisição.

### As 11 issues (9 MEDIUM + 2 LOW)

| Regra | Arquivo:linha | Impacto | Correção |
| --- | --- | --- | --- |
| `typescript:S6582` | `application/auth/login-local.usecase.ts:47` | MEDIUM | `!valid \|\| !user \|\| user.status !== 'active'` → optional chain |
| `typescript:S6582` | `application/auth/refresh-token.usecase.ts:65` | MEDIUM | idem |
| `typescript:S6582` | `infrastructure/redis/redis-token.client.ts:24` | MEDIUM | `!data \|\| !data['email']` → `!data?.['email']` |
| `typescript:S3358` | `config/secret-loader.ts:30` | MEDIUM | ternário aninhado → extrair |
| `typescript:S2933` ×2 | `redis-refresh-token.store.spec.ts:25,27` | MEDIUM | `readonly` |
| `typescript:S7721` | `auth.controller.spec.ts:357` | MEDIUM | mover `hostOnlyClear` para o escopo externo |
| `typescript:S4623` | `auth.controller.spec.ts:415` | MEDIUM | remover `undefined` redundante |
| `typescript:S7785` | `main.ts:31` | MEDIUM | **não corrigível** — ver abaixo |
| `typescript:S4325` ×2 | `redis-refresh-token.store.spec.ts:97,141` | LOW | asserção desnecessária |

`S7785` pede *top-level await* no lugar de `void bootstrap()`. O `apps/api-auth/tsconfig.json` estende `@aira/tsconfig/nest.json`, que compila com `"module": "CommonJS"` — *top-level await* é erro de compilação em CJS. Não há correção; é supressão por `sonar.issue.ignore.multicriteria` com `resourceKey` do arquivo, ou trocar o módulo de saída do serviço (fora de escopo).

Os 4 achados em `*.spec.ts` provavelmente somem junto com os hotspots ao declarar os testes como teste — **mas isso é hipótese, não medição**, e as correções custam minutos. Esta spec corrige os 4 no código e trata o desaparecimento como bônus.

### CI — o que existe e o que falta

| Fato | Medido em |
| --- | --- |
| `source.buildspec = apps/api-auth/buildspec.yml`, arquivo inexistente | `codebuild batch-get-projects` |
| Projeto CodeBuild **sem nenhuma env var própria** (`environmentVariables: []`) | idem |
| `REPO=repo`, `IMAGE=api-auth`, `CONTAINER_SERVICE=ApplicationServiceContainerAuth` vêm da **ação do CodePipeline** | `codepipeline get-pipeline` |
| Pipeline constrói a branch **`homolog`** (`DetectChanges: false`) | idem |
| Deploy = ação ECS `Aira-Cluster` / `AIRA-AUTH-SERVICE` (lê `imagedefinitions.json`) | idem |
| `SONAR_URL`/`SONAR_TOKEN` **não estão** na definição do projeto → vinham do bloco `secrets-manager` do buildspec inline (`sonar/auth`, como no `apps/web/buildspec.yml`) | `batch-get-projects` + buildspec do web |

O buildspec inline foi recuperado dos logs do CloudWatch (build `fc770a1b`, 27/07, SUCCEEDED — 3 fases; e build `51732454`, 29/07, FAILED — 4 fases, já com Sonar):

```
install:    npm install -g sonar-scanner ; yum update -y && yum install -y jq
pre_build:  sonar-scanner -Dsonar.projectKey=Aira-Plataform-Dev-Api-Auth \
              -Dsonar.sources=apps/api-auth/src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN \
              -Dsonar.javascript.lcov.reportPaths=apps/api-auth/coverage/lcov.info \
              -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
            (no build de 27/07, o pre_build era o login no ECR)
build:      docker build -f apps/api-auth/Dockerfile -t 546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE .
post_build: docker push ... ; echo "[{\"name\":\"$CONTAINER_SERVICE\",\"imageUri\":\"...\"}]" > imagedefinitions.json
```

⚠️ **O bloco `artifacts:` não é recuperável do log** — o CloudWatch não imprime as fases não-executáveis. O que se sabe: `UPLOAD_ARTIFACTS` terminou `SUCCEEDED` em 27/07 e a ação de deploy é ECS padrão, que lê `imagedefinitions.json` do artefato de entrada. O arquivo novo precisa garantir esse arquivo na raiz do artefato.

⚠️ O `npm install -g sonar-scanner` do inline é **sem versão** — a mesma classe de bug que matou o `API-SQUAD` com `exit 127` quando o pacote renomeou o binário num major. O arquivo novo tem de fixar a versão.

### Os gates locais do serviço (medido na fase Tasks)

| Gate | Comando | Resultado hoje |
| --- | --- | --- |
| Testes | `cd apps/api-auth && pnpm test` | ✅ 87 testes, 14 arquivos |
| Tipos | `cd apps/api-auth && pnpm typecheck` | 🔴 **2 erros** `TS2532: Object is possibly 'undefined'` em `src/config/secret-loader.spec.ts:41,51` — efeito do `noUncheckedIndexedAccess` do preset sobre `sendMock.mock.calls[0][0]` (AUTH-20) |
| Lint | `cd apps/api-auth && pnpm lint` | ⚠️ **inexistente** — não há `eslint.config.*` na raiz nem em `apps/api-auth`, `apps/api-app` ou `apps/web`; `eslint .` sai 2 com "couldn't find an eslint.config file" em qualquer estado do código |

O `pnpm lint` do `Build` gate do `TESTING.md` fica **fora** dos critérios desta feature — cobrar um verde impossível não mede nada. Consertar o lint do monorepo é candidato a onda própria.

### Permissões do token no sonarlab (medido hoje, mesmo token)

- `GET /api/hotspots/show` → `canChangeStatus: false` → **não dá para marcar hotspot como revisado pelo painel/API**.
- `GET /api/issues/search?additionalFields=actions` → `["set_tags","comment","assign"]` → **não dá para marcar issue como falso positivo**.

Sobram dois caminhos para fechar hotspot/issue: **corrigir o código** ou **suprimir por propriedade versionada**. Ambos cabem num commit, o que é preferível de qualquer forma. (Que a métrica ausente faz a condição sumir do gate — e o gate dar `OK` — já foi medido em A/B nesta instância; não é premissa nova desta spec.)

---

## Goals

- [ ] Gate `Aira-Plataform-Dev-Api-Auth` em **`OK`** — as 3 condições em ERROR fechadas.
- [ ] Fase Build do pipeline `API-AUTH` **volta a concluir**, e o estágio deploy roda pela primeira vez desde 27/07.
- [ ] `coverage` publicada **≥ 85 %** (limite é 80; a margem é o objetivo, não o limite).
- [ ] `security_hotspots` do projeto = **0 pendentes**, com o ReDoS **corrigido em código**, não suprimido.
- [ ] `software_quality_medium_issues` = **0**.
- [ ] A configuração do scanner passa a viver em **arquivo versionado** (`apps/api-auth/sonar-project.properties`), não em flags `-D` de um buildspec inline que ninguém consegue editar por commit.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Os outros 5 projetos Sonar (web, api-app, gateway, personas, squad) | cada um tem baseline e pipeline próprios |
| Implementar o fluxo de reset de senha (stubs `forgot-password`/`reset-password`) | mudança de produto; aqui só se cobre o que já existe |
| Trocar `module: CommonJS` do preset Nest para ESM (o que resolveria o `S7785`) | mexe no runtime de 3 serviços; desproporcional a 1 code smell |
| Alterar a definição do CodeBuild pelo console/CLI | desnecessário: o ponteiro já é caminho do repo. E a role SSO não tem `codebuild:UpdateProject` |
| Subir o SonarQube local para medir antes (`pnpm sonar:scan`) | `scripts/dev/sonar-local.mjs` só conhece os alvos `web` e `api-ai-squad`; acrescentar `api-auth` é candidato a onda posterior |
| Remover `SesMailerClient`/`RedisTokenClient` por serem código sem consumidor | é decisão de produto (o reset de senha volta ou não); esta spec cobre-os com teste |
| Rotação do token do Sonar usado nas medições | não é dívida deste serviço |

---

## User Stories

### P1: Build restaurado com configuração versionada ⭐ MVP

**User Story**: Como pessoa desenvolvedora do Aira, quero que o pipeline `API-AUTH` volte a construir e publicar a imagem, para que correções de auth cheguem ao ambiente dev sem intervenção manual na AWS.

**Why P1**: sem isto, nada que esta spec faça chega ao ar — e o serviço está com 8 dias de commits não deployados.

**Acceptance Criteria**:

1. WHEN o pipeline `API-AUTH` roda com o `apps/api-auth/buildspec.yml` presente na branch `homolog` THEN a fase `DOWNLOAD_SOURCE` SHALL concluir sem `YAML_FILE_ERROR`.
2. WHEN a fase `install` roda THEN ela SHALL instalar o `sonar-scanner` com **versão fixa** (`npm install -g sonar-scanner@<versão>`), e o log SHALL conter uma verificação explícita de que o binário existe antes do uso.
3. WHEN a fase de análise roda THEN o scanner SHALL ler `apps/api-auth/sonar-project.properties`, e a linha de comando SHALL conter **apenas** `sonar.host.url`, `sonar.token` e `sonar.scm.disabled` — chave do projeto, `sources`, `tests` e caminho do lcov vivem no arquivo versionado.
4. WHEN a fase `post_build` conclui THEN `imagedefinitions.json` SHALL estar na raiz do artefato com `name = $CONTAINER_SERVICE` e `imageUri = 546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE`.
5. WHEN o buildspec precisa de `SONAR_URL`/`SONAR_TOKEN` THEN ele SHALL declará-los em `env.secrets-manager` a partir de `sonar/auth` — o projeto CodeBuild não tem env vars próprias e não vai ganhar nenhuma.
6. WHEN o build termina THEN o estágio `deploy` (ECS `AIRA-AUTH-SERVICE`) SHALL executar e concluir.
7. WHEN `pnpm install --frozen-lockfile` roda sobre a branch desta feature THEN ele SHALL concluir sem `ERR_PNPM_OUTDATED_LOCKFILE` — hoje falha em `develop` por causa do `apps/api-app/package.json`, e é isso que impede o `docker build` do `api-auth`.
8. WHEN o `pnpm-lock.yaml` é atualizado THEN o diff SHALL ser conferido linha a linha antes do commit: a re-resolução sobe o `vite` de `6.4.2` para `7.3.3` sob a chave do vitest, e essa subida atinge o `apps/web`, fora do escopo desta feature.

**Independent Test**: `aws codepipeline start-pipeline-execution --name API-AUTH` após o merge em `homolog`; `get-pipeline-state` mostra Build `Succeeded` e deploy `Succeeded`. Para a trava do lockfile, antes disso: `git archive HEAD | tar -x -C <tmp> && cd <tmp> && pnpm install --frozen-lockfile`.

---

### P1: Cobertura publicada ≥ 85 % ⭐ MVP

**User Story**: Como responsável pela qualidade, quero que a cobertura real do `api-auth` apareça no painel com margem sobre o limite, para que a condição `coverage` pare de reprovar e não volte a reprovar na primeira linha nova.

**Why P1**: é a condição mais cara das três e a única que exige escrever teste.

**Acceptance Criteria**:

1. WHEN `pnpm --filter api-auth run test:coverage` roda THEN ele SHALL gerar `apps/api-auth/coverage/lcov.info` com caminhos **relativos** a `apps/api-auth` (caminho absoluto publica 0,0 % com o arquivo presente).
2. WHEN o scanner publica a análise THEN a métrica `coverage` do projeto SHALL ser **≥ 85 %**.
3. WHEN a suíte roda THEN os 87 testes existentes SHALL continuar passando, e os novos SHALL cobrir, no mínimo: `ses-mailer.client.ts`, `redis-token.client.ts`, `correlation-id.middleware.ts`, `domain-exception.filter.ts`, os ramos faltantes de `internal-roles.controller.ts` e as classes de erro de `auth-errors.ts`.
4. WHEN um arquivo é excluído do denominador de cobertura THEN a exclusão SHALL estar em `sonar.coverage.exclusions` do arquivo versionado, com comentário justificando, e SHALL limitar-se a `main.ts` e `**/*.module.ts` (bootstrap e fiação de DI).
5. WHEN a configuração de cobertura do vitest é escrita THEN o `include`/`exclude` do vitest SHALL espelhar o que o Sonar mede, para que o número da máquina preveja o do painel.
6. WHEN a fase de teste falha no CI THEN o build SHALL prosseguir com aviso explícito no log, sem derrubar o deploy — a análise sai sem cobertura, que é o pior caso conhecido.

**Independent Test**: rodar `test:coverage` na worktree e conferir pela fórmula do Sonar `(LH+BRH)/(LF+BRF)` sobre o `lcov.info`; hoje dá 80,30 %, o critério é ≥ 85 %.

---

### P1: Zero hotspots pendentes ⭐ MVP

**User Story**: Como pessoa responsável por segurança, quero que os 13 hotspots saiam da fila `TO_REVIEW` pelo caminho certo — testes marcados como teste e o ReDoS corrigido — para que a condição `security_hotspots_reviewed` feche sem esconder risco real.

**Why P1**: é uma das 3 condições em ERROR, e uma das 13 ocorrências é uma vulnerabilidade de negação de serviço numa rota pública.

**Acceptance Criteria**:

1. WHEN `apps/api-auth/sonar-project.properties` declara os `*.spec.ts` como teste (`sonar.test.inclusions`) THEN os 12 hotspots `S2068` em arquivo de teste SHALL desaparecer do inventário.
2. WHEN a validação de e-mail de `POST /auth/login` recebe `'a@' + 'b.'×16000 + ' '` THEN ela SHALL responder em **< 5 ms** (hoje: 979,90 ms) e SHALL continuar rejeitando a entrada.
3. WHEN a validação de e-mail recebe um endereço válido (`alice@customer.com`) THEN ela SHALL aceitá-lo, e WHEN recebe `nao-email`, `a@b`, `@b.com`, `a b@c.com` THEN ela SHALL rejeitar — o comportamento observável de hoje não muda.
4. WHEN o corpo traz um e-mail acima de um limite de tamanho THEN a requisição SHALL ser rejeitada com o mesmo `ValidationError` de hoje, antes de qualquer varredura.
5. WHEN a análise roda THEN `security_hotspots` SHALL ser **0**, e a condição `security_hotspots_reviewed` SHALL sair da lista de condições avaliadas (métrica ausente ⇒ condição descartada ⇒ gate `OK`).
6. WHEN o ReDoS é tratado THEN a correção SHALL ser em código — supressão por `multicriteria` para `S5852` SHALL ser rejeitada nesta feature.

**Independent Test**: teste de unidade com a entrada de ataque acima, com asserção de tempo; e `GET /api/hotspots/search?projectKey=...` devolvendo `total: 0` após a análise.

---

### P1: Zero issues MEDIUM ⭐ MVP

**User Story**: Como pessoa desenvolvedora, quero as 9 issues MEDIUM zeradas, para que a condição `software_quality_medium_issues` feche.

**Why P1**: terceira condição em ERROR. Custo total estimado pelo próprio Sonar: 37 minutos.

**Acceptance Criteria**:

1. WHEN as 8 issues corrigíveis são tratadas THEN cada correção SHALL preservar o comportamento — em particular, `!valid || !user || user.status !== 'active'` → `!valid || user?.status !== 'active'` mantém o `throw` quando `user` é `undefined`, e isso SHALL estar coberto por teste.
2. WHEN a suíte roda após as correções THEN os 87 testes SHALL continuar passando e `pnpm --filter api-auth run typecheck` SHALL passar.
3. WHEN `typescript:S7785` (`main.ts:31`) é tratado THEN a supressão SHALL usar `sonar.issue.ignore.multicriteria` com `ruleKey` **e** `resourceKey` do arquivo específico, com comentário citando o `module: CommonJS` do preset — nunca a regra sozinha.
4. WHEN a análise roda THEN `software_quality_medium_issues` SHALL ser **0** e as 2 issues LOW SHALL também estar corrigidas (custo: 2 minutos, e o painel fica limpo).
5. WHEN uma issue é fechada por supressão THEN o arquivo versionado SHALL explicar **por que** a correção não existe — supressão sem justificativa SHALL ser rejeitada em revisão.

**Independent Test**: `GET /api/issues/search?componentKeys=Aira-Plataform-Dev-Api-Auth&resolved=false` devolvendo `total: 0`.

---

### P2: Guardas contra a regressão

**User Story**: Como quem vai manter isto, quero que as três armadilhas conhecidas falhem alto na próxima vez, para que o serviço não volte ao mesmo estado em silêncio.

**Why P2**: não é necessário para o gate ficar verde hoje, mas é o que impede a repetição — este mesmo serviço já perdeu o buildspec inteiro sem deixar rastro.

**Acceptance Criteria**:

1. WHEN o `sonar-buildspec-check.mjs` roda com `--target=api-auth` THEN ele SHALL reprovar se o pin de versão do scanner sumir ou se `sonar.qualitygate.wait` reaparecer sem que P3 tenha acontecido.
2. WHEN alguém adiciona um `*.spec.ts` novo com `password: '<literal>'` THEN nenhum hotspot novo SHALL aparecer, porque os testes estão declarados como teste.
3. WHEN `coverage/` é gerado localmente THEN ele SHALL estar fora do git.

**Independent Test**: rodar a guarda com o buildspec adulterado e ver a reprovação.

---

### P3: Reintroduzir `sonar.qualitygate.wait`

**User Story**: Como responsável pela qualidade, quero que o build volte a cair quando o gate reprovar, para que a dívida não volte a crescer sem freio.

**Why P3**: é a flag que causou a trava atual. Só faz sentido depois que o gate estiver verde **e** o deploy tiver rodado pelo menos uma vez sem ela.

**Acceptance Criteria**:

1. WHEN o gate do projeto está `OK` por pelo menos uma execução completa do pipeline THEN `-Dsonar.qualitygate.wait=true` MAY voltar à linha de comando do scanner.
2. WHEN a flag volta THEN o passo do scanner SHALL vir **depois** do `docker build`, ou o comentário do buildspec SHALL registrar explicitamente que uma reprovação bloqueia o deploy por decisão, não por acidente.

---

## Edge Cases

- WHEN o `lcov.info` chega ao scanner com caminhos absolutos do runner THEN o Sonar publica 0,0 % **com o arquivo presente** — a falha é silenciosa e parece "cobertura não configurada".
- WHEN os `*.spec.ts` seguem em `sonar.sources` sem `sonar.test.inclusions` THEN eles entram no denominador da cobertura como 0 % e derrubam a métrica mesmo com o lcov correto.
- WHEN a suíte falha no CI THEN o lcov não é gerado; a análise SHALL seguir sem cobertura e o log SHALL dizer isso em uma linha reconhecível, em vez de o build morrer longe da causa.
- WHEN o scanner roda com o working directory na raiz do monorepo THEN o `sonar-project.properties` de `apps/api-auth` **não é lido** — os caminhos do arquivo pressupõem `cd apps/api-auth`.
- WHEN a análise sobe a partir de `homolog` THEN ela mede `homolog`, não `develop`: a validação final desta feature exige o merge chegar a `homolog`.
- WHEN `new_code` está em `PREVIOUS_VERSION` THEN um refactor amplo vira "código novo" e passa a ser cobrado pelas condições `new_*`, hoje todas em 0.
- WHEN alguém tenta marcar hotspot/issue pelo painel THEN falta permissão (medido: `canChangeStatus: false`) — o caminho é código ou propriedade versionada.

---

## Requirement Traceability

| ID | História | Do quê trata | Status |
| --- | --- | --- | --- |
| AUTH-01 | P1 Build | `apps/api-auth/buildspec.yml` versionado, 4 fases, `secrets-manager` do `sonar/auth` | Pending |
| AUTH-02 | P1 Build | pin de versão do `sonar-scanner` + verificação do binário | Pending |
| AUTH-03 | P1 Build | `imagedefinitions.json` na raiz do artefato + bloco `artifacts` | Pending |
| AUTH-04 | P1 Build | `apps/api-auth/sonar-project.properties` com `projectKey`, `sources`, `test.inclusions`, `lcov.reportPaths` | Pending |
| AUTH-05 | P1 Cobertura | `@vitest/coverage-v8` + `test:coverage` + `coverage` no `vitest.config.ts` | Pending |
| AUTH-06 | P1 Cobertura | passo de teste com cobertura no buildspec, não bloqueante | Pending |
| AUTH-07 | P1 Cobertura | testes novos: `ses-mailer`, `redis-token.client`, `correlation-id`, `domain-exception.filter` | Pending |
| AUTH-08 | P1 Cobertura | testes novos: ramos de `internal-roles.controller`, `auth-errors`, `env.ts`, `app-provision.client` | Pending |
| AUTH-09 | P1 Cobertura | `sonar.coverage.exclusions` = `main.ts` + `**/*.module.ts`, justificada | Pending |
| AUTH-10 | P1 Hotspots | validação de e-mail sem backtracking + limite de tamanho + teste de tempo | Pending |
| AUTH-11 | P1 Hotspots | `sonar.test.inclusions` fecha os 12 `S2068` | Pending |
| AUTH-12 | P1 Issues | 3× `S6582` + `S3358` no código de produção | Pending |
| AUTH-13 | P1 Issues | 2× `S2933`, `S7721`, `S4623`, 2× `S4325` nos testes | Pending |
| AUTH-14 | P1 Issues | supressão justificada do `S7785` por regra+arquivo | Pending |
| AUTH-15 | P2 Guardas | `--target=api-auth` na guarda do buildspec | Pending |
| AUTH-16 | P2 Guardas | `coverage/` fora do git | Pending |
| AUTH-17 | P3 | volta do `sonar.qualitygate.wait` | Pending |
| AUTH-18 | P1 Build | `pnpm-lock.yaml` ressincronizado — `--frozen-lockfile` volta a passar no workspace | Pending |
| AUTH-19 | P1 Build | conferência do diff do lockfile (subida do `vite` 6.4.2 → 7.3.3) | Pending |
| AUTH-20 | P1 Issues | os 2 `TS2532` de `secret-loader.spec.ts:41,51` — o gate Build está vermelho na linha de base | Pending |

**Cobertura de requisitos:** 20 no total, **20 mapeados** em `tasks.md` (T1–T19). Nenhum órfão.

---

## Decisões em aberto

| # | Decisão | Recomendação |
| --- | --- | --- |
| D1 | O `-Dsonar.qualitygate.wait=true` volta nesta onda ou fica para depois do primeiro deploy verde? | **Fica para depois** (P3). Foi ele que travou o deploy; restaurar o build e reintroduzir a trava no mesmo commit arrisca 8 dias virarem mais. |
| D2 | `main.ts` e `**/*.module.ts` saem do denominador de cobertura? | **Sim.** São bootstrap e fiação de DI; 83,15 % contra 80,30 % sem escrever um teste que não protege nada. |
| D3 | `SesMailerClient`/`RedisTokenClient` — testar ou remover? | **Testar.** Remover é decisão de produto sobre o reset de senha; testar custa menos e não fecha porta. |
| D4 | O alvo de cobertura é 85 % ou 80 %? | **85 %.** 80,30 % passa por 0,3 ponto — e o preditor local tem viés medido de −1,31 pt contra o painel. |
| D5 | O conserto do `pnpm-lock.yaml` entra nesta MR ou vai numa MR própria? | **Nesta.** Sem ele o `docker build` do `api-auth` não roda, então não é escopo alheio — é pré-requisito. Mas o commit tem de ser separado e o diff, conferido (AUTH-19), porque o efeito colateral atinge `api-app`, `api-gateway` e `web`. |

---

## Success Criteria

- [ ] `GET /api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-Auth` → `status: "OK"`.
- [ ] `coverage` ≥ 85 % no painel (hoje 0,0 %; real medido 80,30 %).
- [ ] `security_hotspots` = 0 e `software_quality_medium_issues` = 0 (hoje 13 e 9).
- [ ] `codepipeline get-pipeline-state --name API-AUTH` → Build `Succeeded` e deploy `Succeeded` com data posterior a 27/07/2026.
- [ ] `pnpm install --frozen-lockfile` conclui num checkout limpo da branch (hoje: `ERR_PNPM_OUTDATED_LOCKFILE`).
- [ ] A entrada de ataque de 32 KB no `POST /auth/login` responde em < 5 ms (hoje ~980 ms).
- [ ] Toda supressão no `sonar-project.properties` tem `resourceKey` de arquivo específico e um comentário dizendo por que não há correção.

---

## Apêndice — como reproduzir as medições

```bash
# gate + métricas (exige VPN e token de usuário do sonarlab em $SONAR_TOKEN)
curl -s -u "$SONAR_TOKEN:" "https://sonarlab.mjv.com.br/api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-Auth"
curl -s -u "$SONAR_TOKEN:" "https://sonarlab.mjv.com.br/api/issues/search?componentKeys=Aira-Plataform-Dev-Api-Auth&resolved=false&ps=200"
curl -s -u "$SONAR_TOKEN:" "https://sonarlab.mjv.com.br/api/hotspots/search?projectKey=Aira-Plataform-Dev-Api-Auth&ps=200"

# cobertura real (na worktree; @vitest/coverage-v8 já adicionado ao apps/api-auth)
cd apps/api-auth && npx vitest run --coverage --coverage.provider=v8 --coverage.reporter=lcov \
  --coverage.include='src/**/*.ts' --coverage.exclude='src/**/*.spec.ts'
# depois: coverage = (soma LH + soma BRH) / (soma LF + soma BRF) do coverage/lcov.info

# ReDoS
node -e "const R=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;const a='a@'+'b.'.repeat(16000)+' ';
const t=process.hrtime.bigint();R.test(a);console.log(Number(process.hrtime.bigint()-t)/1e6+'ms')"

# CI
aws codebuild batch-get-projects --names API-AUTH --region us-east-1
aws codepipeline get-pipeline-state --name API-AUTH --region us-east-1
aws logs get-log-events --log-group-name /aws/codebuild/API-AUTH \
  --log-stream-name fc770a1b-cebe-4575-8f3b-a75c636a928b --region us-east-1 --start-from-head
```

**Estado da worktree ao fim da fase Specify:** `apps/api-auth/package.json` e `pnpm-lock.yaml` já trazem `@vitest/coverage-v8@4.1.5` (adicionado para medir a linha de base) e existe um `apps/api-auth/coverage/` não versionado. O `pnpm add` re-resolveu o lockfile e, de carona, **já fecha o `ERR_PNPM_OUTDATED_LOCKFILE` do `apps/api-app`** — o diff tem 7 inserções: o specifier do `api-app`, o do `api-auth` e a subida do `vite` de `6.4.2` para `7.3.3` sob a chave do vitest (AUTH-19). Nada mais foi alterado.
