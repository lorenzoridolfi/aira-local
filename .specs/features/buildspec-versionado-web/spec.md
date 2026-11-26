# Buildspec versionado do apps/web — restaurar o deploy do front e ligar o Sonar por commit

**Data:** 2026-08-03
**Escopo:** Medium — 1 arquivo novo no repo + extensão de uma guarda existente
**Espelha:** `.specs/features/buildspec-versionado-api-ai-squad/` (mesma abordagem, ordem invertida)

---

## 🔴 O deploy do front está QUEBRADO agora, e a causa é esta feature não existir

Medido em 2026-08-03 com `AWS_PROFILE=aws_aira_plataform`:

| Fato                                                     | Medição                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------- |
| `source.buildspec` do CodeBuild `FRONTEND`               | **`apps/web/buildspec.yml`** (`lastModified` 2026-07-31 19:13 BRT)  |
| `apps/web/buildspec.yml` em `origin/homolog`             | **não existe** — `git ls-tree origin/homolog <path>` devolve vazio   |
| Builds `19540a4e` e `d002b45d` (03/08 13:29 e 13:31)     | `FAILED` em **`DOWNLOAD_SOURCE`**, `YAML_FILE_ERROR`                 |
| Mensagem                                                 | `stat .../apps/web/buildspec.yml: no such file or directory`         |
| Último build que chegou a executar fases                 | `00915a3d`, 30/07 21:10, `FAILED` em `BUILD` (quality gate)          |
| `apps/web/sonar-project.properties` em `origin/homolog`  | **presente**, blob `89a2bf13` — idêntico ao de `develop`             |
| `apps/web` entre `homolog` e `develop`                   | idêntico (`git diff --stat` vazio); `homolog` HEAD = `53c7636f`      |

**A infra já fez a metade dela.** Em 31/07, logo depois de apontar o `API-SQUAD` para
`apps/api-ai-squad/buildspec.yml` (18:39), apontou também o `FRONTEND` para
`apps/web/buildspec.yml` (19:13) — **sem que o arquivo existisse no repositório**. É
exatamente a inversão de ordem que a spec do api-ai-squad declarava como risco:

> ⚠ **Ordem de aplicação — inverter quebra todo build.** O commit precisa estar em
> `homolog` **antes** de a infra apontar o `source.buildspec` para o arquivo.

O front ficou sem deploy de 28/07 a 31/07 pelo quality gate, e de 31/07 até hoje por
buildspec ausente. Mudou o modo de falhar, não o resultado.

**Consequência que inverte o plano em relação ao api-ai-squad:** aqui **não há pedido à
infra**. O ponteiro já está no lugar certo; falta o arquivo. Este é o raro caso em que
consertar o CI depende só de um commit chegar a `homolog` — e é a razão de a feature ser
urgente, não apenas desejável.

---

## O que o buildspec inline fazia (recuperado, porque a definição viva foi sobrescrita)

A troca de 31/07 **apagou** o conteúdo inline da definição do projeto: `batch-get-projects`
hoje devolve só o caminho. A reconstrução veio do log do build `00915a3d` — o CodeBuild
imprime `Running command <comando>` por item de lista, o que torna o log uma transcrição
fiel. Está preservada em [`buildspec.inline-recuperado.yml`](./buildspec.inline-recuperado.yml),
com o nível de evidência marcado linha a linha (o que o log prova × o que veio da
transcrição de 29/07).

Dois achados do log que corrigem o que estava registrado como verdade:

1. **O CI JÁ rodava a suíte com cobertura.** `pnpm turbo run test --filter=web --
   --coverage --watch=false` em `pre_build`: 176 arquivos passaram, `coverage/lcov.info`
   foi gerado e o scanner o leu (`INFO: Analysing [.../apps/web/coverage/lcov.info]`).
   A memória de projeto e o patch de 29/07 dizem que "nenhum passo roda os testes" —
   isso venceu em algum ponto entre 29/07 e 30/07.
2. **O scanner do FRONTEND é o pacote npm `sonar-scanner`**, instalado sem pin
   (`npm install -g sonar-scanner`) — não o CLI Java, como estava registrado. É a mesma
   classe de dependência que derrubou o `API-SQUAD` com `exit 127` em 31/07.

E um aviso do scanner que ninguém tratou:

```
WARN: Could not resolve 66 file paths in [.../apps/web/coverage/lcov.info]
```

66 arquivos do relatório não casaram com arquivos analisados. Não derruba nada e não é
objetivo desta onda, mas explica por que o número do painel pode ficar abaixo do medido
localmente. Fica registrado como U3.

---

## Objetivo

1. **Restaurar o deploy do front**, criando `apps/web/buildspec.yml` — sem isso, todo
   build morre em `DOWNLOAD_SOURCE`.
2. **Manter a análise do SonarQube**, agora configurada por commit em vez de por console.
3. **Não reintroduzir o quality gate.** Ele continua desligado (decisão D3 de
   `.specs/features/sonar-quality-gate-conditions/context.md`).

---

## Requisitos

### R1 — Buildspec versionado no repositório

**R1.1** Existe `apps/web/buildspec.yml`, em YAML, versionado no monorepo.

**R1.2** O conteúdo é equivalente ao inline recuperado em tudo que já funcionava:
`corepack`/pnpm 9.15.9, `pnpm install --frozen-lockfile=false` na raiz, geração do
`.env.production`, `pnpm run build`, `cp -a dist $CODEBUILD_SRC_DIR_devops`,
`docker build`/`push` a partir do diretório da segunda fonte, `imagedefinitions.json` e o
bloco `artifacts`. Nenhuma dessas etapas muda de comportamento.

**R1.3** Os caminhos são relativos à **raiz do source**, não à pasta do buildspec — o
valor de `source.buildspec` é resolvido contra `CODEBUILD_SRC_DIR`. Portanto o
`cd apps/web` da fase `build` **permanece**, e o `imagedefinitions.json` continua sendo
escrito **antes** dele, na raiz (é de lá que a ação de deploy o consome).

**R1.4** O bloco `env.secrets-manager` (`SONAR_TOKEN`, `SONAR_URL` de `sonar/auth`) vai
**dentro do arquivo**. Ele vinha do buildspec inline e **não existe na definição do
projeto** — `batch-get-projects` mostra `environmentVariables` só com `REPO`, `IMAGE` e
`CONTAINER_SERVICE`. Sem esse bloco, `$SONAR_URL` e `$SONAR_TOKEN` chegam vazios ao
scanner.

**R1.5** `runtime-versions: nodejs: '24'`, entre aspas. O log prova que 24 é a versão
selecionada hoje na imagem `aws/codebuild/amazonlinux-x86_64-standard:6.0`
(*"Selecting 'nodejs' runtime version '24' based on manual selections"*). As aspas evitam
que o YAML leia a versão como número — a mesma armadilha documentada no buildspec do
api-ai-squad.

**R1.6** A cópia do inline recuperado fica em `buildspec.inline-recuperado.yml`, nesta
pasta, como caminho de rollback e como registro do que o log prova × do que é transcrição.

**R1.7** **Nenhuma solicitação à infra é necessária.** O `source.buildspec` já aponta para
o caminho certo. O único requisito de aplicação é o commit chegar a **`homolog`** — que é
a branch que o pipeline constrói.

### R2 — Análise do Sonar por configuração versionada

**R2.1** A linha do scanner carrega **apenas** o que é segredo, ambiente ou do checkout:
`-Dsonar.host.url`, `-Dsonar.token`, `-Dsonar.scm.disabled=true`.

**R2.2** `projectKey`, `sources` e `javascript.lcov.reportPaths` **saem da linha de
comando**: já vivem em `apps/web/sonar-project.properties`, que o scanner lê do diretório
de trabalho (`apps/web`).

> Diferença deliberada em relação ao api-ai-squad, onde essas flags **ficaram** na CLI: lá
> o `sonar-project.properties` declara a chave do projeto **local**
> (`Aira-Platform-Dev-Api-Ai-Squad`), diferente da remota. No web não há esse conflito —
> `sonar-project.properties` e `scripts/dev/sonar-local.mjs` usam a **mesma** chave
> `Aira-Platform-Dev-Frontend` que o CI usa. Verificado nos dois arquivos.

**R2.3** O arquivo `apps/web/sonar-project.properties` **não muda** nesta onda. Já está em
`homolog` (blob `89a2bf13`) e já contém tudo que R2.2 exige.

**R2.4** O scanner é instalado com **versão fixa**: `npm install -g sonar-scanner@3.1.0`.
`3.1.0` é o `latest` do pacote hoje (`npm view sonar-scanner version`) e o que rodou no
build `00915a3d`, então o pin **não muda a versão** — congela a de hoje. Motivo: é a mesma
classe de bug que derrubou o `API-SQUAD` com `exit 127` em 31/07, quando um
`npm install -g` sem pin trocou de major e renomeou o binário.

> ⚠️ `sonar-scanner` e `sonarqube-scanner` são pacotes npm **diferentes**. O pin do
> api-ai-squad (`sonarqube-scanner@4.4.0`) não se aplica aqui e não deve ser copiado.

### R3 — Cobertura

**R3.1** A cobertura é gerada em `pre_build`, com `pnpm --filter web run test:coverage`.

> Decisão do usuário (03/08). É o mesmo comando que `scripts/dev/sonar-local.mjs` roda
> localmente, então o número medido na máquina passa a prever o do painel; traz
> `--testTimeout=30000`, que neutraliza a flakiness conhecida de `LibraryView.test.tsx`
> sob carga; e roda da raiz do monorepo. Substitui o `pnpm turbo run test --filter=web`
> que o inline usava.
>
> ⚠️ **NÃO usar `pnpm run test:coverage`** (sem `--filter`): o script vive em
> `apps/web/package.json`, não na raiz, e da raiz isso falha com `ERR_PNPM_NO_SCRIPT` —
> erro já cometido na aplicação de 29/07.

**R3.2** O passo fica em `pre_build`, **depois** do `pnpm install`. Em `install` as
dependências ainda não existem.

**R3.3** O passo **não derruba o build**. Decisão do usuário (03/08), mesma política do
api-ai-squad (D4): o deploy não cai por qualidade. Se a suíte falhar, o log registra o
aviso de forma explícita e a análise sai sem cobertura — o pior caso é o estado de hoje,
nunca uma regressão.
**O custo é declarado:** a falha fica visível só no log, sem alarme. Conferir na primeira
execução.

**R3.4** O `coverage/lcov.info` é removido antes da execução (`rm -f`), tornando "nunca
publicar cobertura de outra origem" verdadeiro por construção — e não por acidente de o
diretório estar no `.gitignore`.

### R4 — O que NÃO muda

**R4.1** `-Dsonar.qualitygate.wait` continua **ausente**, no buildspec e no
`sonar-project.properties`. Não é reintroduzido aqui. Volta como última tarefa da onda 2
do Sonar, quando as 16 condições do gate passarem.

**R4.2** A segunda fonte (`devops`, de `s3://devops-aira/devops.zip`) e o
`$CODEBUILD_SRC_DIR_devops` continuam como estão. O `Dockerfile` do front vive nesse zip,
fora do git, e esta feature não o toca.

**R4.3** As duas linhas que geram `.env.production` continuam **no buildspec**, com os
mesmos valores. Que a configuração de runtime do front nasça no CI em vez de em arquivo
versionado é dívida conhecida — e mexer nela aqui misturaria uma mudança de comportamento
do produto com um conserto de CI.

**R4.4** Os outros 4 CodeBuild (`API-APP`, `API-AUTH`, `API-GATEWAY`, `API-PERSONAS`)
ficam fora do escopo. Seguem inline, com `qualitygate.wait`, e continuam dependendo da
infra.

### R5 — Guarda contra regressão

**R5.1** `scripts/dev/sonar-buildspec-check.mjs` passa a cobrir **também** o par
`apps/web/buildspec.yml` + `apps/web/sonar-project.properties`. Hoje as constantes
`BUILDSPEC`/`PROPERTIES` estão fixas no api-ai-squad.

**R5.2** As checagens do web são as mesmas em espírito, com as diferenças do alvo:
ausência de `qualitygate.wait` **nos comandos** (não no texto — os dois arquivos mencionam
a flag em comentário, de propósito), pin exato do `sonar-scanner`, e coerência entre a
chave do `sonar-project.properties` e a que o CI analisa.

**R5.3** O `--self-test` do script continua provando por mutação, agora com os casos do
web. Critério de aceite verde não vale nada aqui se ele não reprovar o arquivo quebrado —
lição registrada em `feedback_criterio_aceite_amostra_de_um`.

**R5.4** O buildspec do web executa a guarda em `install`, de forma **não bloqueante**,
como o do api-ai-squad faz. O enforcement real é `pnpm sonar:check-buildspec` em code
review: o monorepo não tem CI próprio para exigi-lo no merge.

### R6 — Higiene do artefato

**R6.1** `node_modules` e `dist` ficam **fora** do artefato S3, via
`artifacts.exclude-paths`. Hoje o bloco é `files: ['**/*']` sem exclusão, e depois do
`pnpm install` na raiz de um monorepo isso são centenas de MB enviados a cada build.

**R6.2** O `imagedefinitions.json` continua na raiz do artefato. Verificado que é a única
coisa que a fase seguinte consome: a ação `deploy` do pipeline é do tipo `ECS`
(`ClusterName: Aira-Cluster`, `ServiceName: AIRA-FRONT-SERVICE`) e recebe `BuildArtifact`.
A imagem chega ao ECR pelo `docker push` do `post_build`, não pelo artefato.

---

## Critérios de aceite

Verificáveis no primeiro build depois do merge em `homolog`:

- [ ] **A1** `DOWNLOAD_SOURCE` = `SUCCEEDED` e o log mostra `Phases found in YAML: 4`
      (hoje falha com `YAML_FILE_ERROR`)
- [ ] **A2** O log mostra a suíte rodando e `coverage/lcov.info` sendo gerado
- [ ] **A3** O log mostra `INFO: Analysing [.../apps/web/coverage/lcov.info]` e **não**
      contém `QUALITY GATE STATUS: FAILED`
- [ ] **A4** `BUILD` = `SUCCEEDED`, com `pnpm run build` executado e `dist/` gerado
- [ ] **A5** `POST_BUILD` = `SUCCEEDED`: `cp -a dist`, `docker build`, `docker push`
- [ ] **A6** `buildStatus` = `SUCCEEDED` e a fase `deploy` (ECS `AIRA-FRONT-SERVICE`)
      conclui — **o front volta a ser entregue em dev**
- [ ] **A7** O painel `Aira-Platform-Dev-Frontend` recebe análise nova com cobertura > 0%
- [ ] **A8** `node scripts/dev/sonar-buildspec-check.mjs --self-test` passa, e a guarda
      reprova por mutação um `apps/web/buildspec.yml` com `qualitygate.wait` ou sem pin

---

## Riscos e incógnitas — declarados, não estimados

**U1 — O que há depois do `sonar-scanner` é transcrição, não log.** A fase `BUILD` de
30/07 morreu no scanner, então `pnpm run build` e o miolo do `post_build` nunca
apareceram como `Running command`. Vêm da leitura de 29/07. Entre 29/07 e 30/07 o
buildspec comprovadamente mudou (o passo de cobertura entrou com outro comando), então
essas seções podem ter mudado também. **Modo de falha:** o build passa das fases novas e
morre numa etapa antiga. Mitigação: A4 e A5 existem para provar cada uma, e o rollback é
reverter o arquivo.

**U2 — Duração do build.** `BUILD_GENERAL1_MEDIUM`, timeout de 60 min. O passo de
cobertura levou ~2min35s em 30/07 com `turbo`; `test:coverage` roda a mesma suíte com
timeout por teste maior. Não há motivo para chegar perto do limite, mas é a primeira
execução deste comando neste container.

**U3 — ✅ RESOLVIDO na execução: `Could not resolve 66 file paths` é o `@aira/ui`.** Medido
no lcov gerado localmente: 391 caminhos `src/...` e **66 caminhos `packages/...`** — 66 =
66. São arquivos de `packages/aira-ui/src/**`, que o v8 instrumenta porque os testes os
importam e que o scanner não encontra (base dir `apps/web`, `sonar.sources=src`). Não é
defeito e **não afeta** a cobertura publicada de `src/`. Ver `verificacao.md` → V5.

**U4 — O `yum update -y` do `install` é mantido por fidelidade.** Ele custa ~50 s e é não
determinístico (o conteúdo do repositório muda com o tempo), e nenhum comando da lista usa
o `jq` que ele instala. Removê-lo é candidato à próxima onda, não a esta: uma mudança de
comportamento a mais num commit cujo objetivo é restaurar o deploy.

**U5 — O scan local do web publica na MESMA chave do CI.** `sonar-local.mjs` usa
`Aira-Platform-Dev-Frontend`, igual ao CI. Um `pnpm sonar:scan` local sobrescreve a
análise do painel de dev. É condição preexistente, fora do escopo, mas passa a importar
mais quando o pipeline voltar a publicar.

**⚠ Sem bloqueio de permissão desta vez.** Ao contrário de todas as ondas anteriores de
Sonar, esta **não depende** de `codebuild:UpdateProject` nem de pedido à infra. O ponteiro
já está aplicado. Se o merge em `homolog` acontecer, o CI muda.

---

## Tarefas

| ID  | O quê                                                                                  | Depende de | Estado |
| --- | -------------------------------------------------------------------------------------- | ---------- | ------ |
| T1  | Recuperar o inline do log e salvar como `buildspec.inline-recuperado.yml`                | —          | ✅ feito |
| T2  | Criar `apps/web/buildspec.yml` (R1, R2, R3, R4, R6)                                     | T1         | ✅ feito |
| T3  | Estender `scripts/dev/sonar-buildspec-check.mjs` para o alvo web, com `--self-test` (R5) | T2         | ✅ feito — 22/22 nos 2 alvos, self-test 18/18 |
| T4  | Validar localmente: cobertura, YAML e guarda reprovando por mutação                      | T2, T3     | ✅ feito — 7 mutações reprovadas; ver `verificacao.md` |
| T5  | Registrar a verificação em `verificacao.md` e acompanhar o primeiro build (A1–A8)        | T4         | 🟡 registro feito; A1–A8 aguardam o merge em `homolog` |

**Ordem de entrega:** o commit precisa chegar a **`homolog`**, não só a `develop`. Enquanto
estiver só em `develop`, o pipeline continua morrendo em `DOWNLOAD_SOURCE`.

---

## Rastreabilidade

| Req       | Onde                                            | Tarefa |
| --------- | ----------------------------------------------- | ------ |
| R1.1–R1.5 | `apps/web/buildspec.yml`                        | T2     |
| R1.6      | `./buildspec.inline-recuperado.yml`             | T1     |
| R1.7      | (nenhum artefato — ausência deliberada de pedido à infra) | —      |
| R2.1–R2.4 | `apps/web/buildspec.yml`                        | T2     |
| R2.3      | `apps/web/sonar-project.properties` (inalterado) | —      |
| R3.1–R3.4 | `apps/web/buildspec.yml`                        | T2     |
| R4.1–R4.4 | idem (por omissão deliberada)                   | T2     |
| R5.1–R5.4 | `scripts/dev/sonar-buildspec-check.mjs`         | T3     |
| R6.1–R6.2 | bloco `artifacts` do buildspec                  | T2     |
| A1–A8     | `./verificacao.md`                              | T5     |
