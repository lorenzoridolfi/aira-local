# Buildspec versionado do api-personas-sinteticas-quali — restaurar o deploy e ligar o Sonar com cobertura real

**Data:** 2026-08-03
**Escopo:** Large — 5 arquivos novos/alterados no serviço + extensão de uma guarda existente
**Espelha:** `.specs/features/buildspec-versionado-api-ai-squad/` (paridade) e
`.specs/features/buildspec-versionado-web/` (mesma inversão de ordem, mesmo pacote npm)
**Branch:** `fix/buildspec-versionado-api-personas`, em worktree isolada
(`.claude/worktrees/buildspec-personas`) — há sessão concorrente ativa na working tree
principal, tocando justamente este serviço.

---

## 🔴 O deploy do api-personas está ARMADO para quebrar, e a causa é esta feature não existir

Medido em 2026-08-03 com `AWS_PROFILE=aws_aira_plataform`:

| Fato                                                            | Medição                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `source.buildspec` do CodeBuild `API-PERSONAS`                  | **`apps/api-personas-sinteticas-quali/buildspec.yml`** (`lastModified` 31/07 19:16 BRT) |
| Esse arquivo em `origin/homolog`                                | **não existe** — `git ls-tree origin/homolog <path>` devolve vazio         |
| Esse arquivo em `develop`                                       | **não existe**; `apps/api-personas-sinteticas-quali` é idêntico entre as duas branches |
| `apps/api-personas-sinteticas-quali/sonar-project.properties`   | **não existe** em nenhuma branch                                          |
| Último build do projeto (`e31291ce`, 30/07 01:06, commit `3975be30`) | `FAILED` em **`PRE_BUILD`** — `sonar-scanner ... Reason: exit status 1`    |
| Builds depois de 31/07 19:16                                    | **nenhum** — o `YAML_FILE_ERROR` ainda não apareceu                        |
| Imagem do projeto                                               | `aws/codebuild/amazonlinux-x86_64-standard:6.0`, `BUILD_GENERAL1_MEDIUM`, timeout 60 min |
| `environmentVariables` na definição do projeto                  | **`[]` — vazio** (ver R1.4, é consequência séria)                         |

**A situação é a mesma do front, um passo antes.** Em 31/07, entre 19:04 e 19:16, a infra
repontou **os seis** projetos CodeBuild de buildspec inline para caminho de arquivo:

| Projeto        | `lastModified` (31/07) | Aponta para                              | Arquivo existe? |
| -------------- | ---------------------- | ---------------------------------------- | --------------- |
| `API-SQUAD`    | 19:04:32               | `apps/api-ai-squad/buildspec.yml`        | ✅ sim          |
| `API-AUTH`     | 19:12:20               | `apps/api-auth/buildspec.yml`            | ❌ **não**      |
| `FRONTEND`     | 19:13:08               | `apps/web/buildspec.yml`                 | ✅ sim (03/08)  |
| `API-APP`      | 19:14:06               | `apps/api-app/buildspec.yml`             | ❌ **não**      |
| `API-GATEWAY`  | 19:15:05               | `apps/api-gateway/buildspec.yml`         | ❌ **não**      |
| `API-PERSONAS` | 19:16:37               | `apps/api-personas-sinteticas-quali/buildspec.yml` | ❌ **não** |

É exatamente a inversão de ordem que a spec do api-ai-squad declarava como risco:

> ⚠ **Ordem de aplicação — inverter quebra todo build.** O commit precisa estar em
> `homolog` **antes** de a infra apontar o `source.buildspec` para o arquivo.

**Diferença em relação ao front, e é o que dá a esta feature uma janela:** o front só
descobriu o problema quando um build rodou e morreu em `DOWNLOAD_SOURCE`. Aqui **nenhum
build rodou desde a troca**. O próximo disparo do pipeline `API-PERSONAS` falhará antes de
qualquer fase, com `YAML_FILE_ERROR` / `no such file or directory`. Esta feature chega
antes do sintoma — não depois.

**Consequência que simplifica o plano:** **não há pedido à infra a fazer.** O ponteiro já
está no lugar certo; falta o arquivo. Este é o caso raro em que consertar o CI depende só
de um commit chegar a `homolog`.

---

## O que o buildspec inline fazia — e por que ele já estava errado antes de sumir

O conteúdo está preservado, **fiel**, em
[`buildspec.inline-recuperado.yml`](./buildspec.inline-recuperado.yml). Diferente do caso
do `apps/web` — onde a troca apagou o inline e a reconstrução veio de transcrição do log —
aqui o registro do build `e31291ce` guarda a cópia exata que aquele build usou, e ela
sobrevive à troca da definição do projeto. Procedência: `batch-get-builds`.

Quatro defeitos, todos verificáveis nesse arquivo:

1. **`-Dsonar.qualitygate.wait=true` é a causa registrada da falha de 30/07.** O CodeBuild
   nomeia o comando e a razão: `sonar-scanner ... Reason: exit status 1`. Em `pre_build`,
   isso derruba a fase antes do `docker build`. Mesmo mecanismo que parou o api-ai-squad e
   o front.
2. **`-Dsonar.javascript.lcov.reportPaths` num serviço 100% Python.** É a propriedade do
   sensor **JavaScript**. Nenhum `coverage/lcov.info` existe para este serviço, e nenhuma
   fase roda a suíte. A linha que deveria trazer cobertura aponta para o sensor errado —
   herança de copiar/colar do buildspec do FRONTEND.
3. **`npm install -g sonar-scanner` sem pin.** Mesma classe de bug que matou o `API-SQUAD`
   com `exit 127` em 31/07.
4. **Nenhum `cd` para a pasta do serviço.** O scanner roda da raiz do source, com o caminho
   completo em `sonar.sources`. Consequência direta: um `sonar-project.properties` dentro
   do serviço **não seria lido** — o scanner procura o arquivo no diretório de trabalho.

E `runtime-versions` declara só `nodejs: 24`. Nenhum Python é selecionado: a suíte nunca
teve como rodar.

---

## Objetivo

1. **Restaurar o deploy do api-personas**, criando
   `apps/api-personas-sinteticas-quali/buildspec.yml` — sem ele, o próximo build morre em
   `DOWNLOAD_SOURCE`.
2. **Publicar cobertura real** no painel do Sonar, em vez dos 0,0% de hoje. Isso exige
   construir a instrumentação, que este serviço **não tem** (R3).
3. **Não reintroduzir o quality gate.** Continua desligado (decisão D3 de
   `.specs/features/sonar-quality-gate-conditions/context.md`).

---

## Requisitos

### R1 — Buildspec versionado no repositório

**R1.1** Existe `apps/api-personas-sinteticas-quali/buildspec.yml`, em YAML, versionado no
monorepo.

**R1.2** O conteúdo é equivalente ao inline recuperado em tudo que já funcionava: login no
ECR, `docker build` a partir de `apps/api-personas-sinteticas-quali`, `docker push`,
geração do `imagedefinitions.json` na raiz e o bloco `artifacts`. Nenhuma dessas etapas
muda de comportamento.

**R1.3** Os caminhos são relativos à **raiz do source**, não à pasta do buildspec — o valor
de `source.buildspec` é resolvido contra `CODEBUILD_SRC_DIR`, e os comandos executam de lá.
Portanto o `cd apps/api-personas-sinteticas-quali` **permanece**, mesmo com o arquivo
morando dentro do serviço, e o `cd ../../` do `post_build` também.

**R1.4** O bloco `env.secrets-manager` (`SONAR_TOKEN`, `SONAR_URL`, de `sonar/auth`) vai
**dentro do arquivo**.

> ⚠️ Isto não é preferência de organização. `batch-get-projects` mostra
> `environmentVariables: []` — **vazio**. O bloco vinha do buildspec inline e não existe em
> mais lugar nenhum. Sem ele, `$SONAR_URL` e `$SONAR_TOKEN` chegam **vazios** ao scanner e
> a análise falha longe da causa.
>
> Corolário medido: `REPO`, `IMAGE`, `CONTAINER_SERVICE` e `PROJECT` **também** não estão
> na definição do projeto — chegam pelos overrides da ação do CodePipeline. O `printenv` da
> fase `build` fica onde está, e é ele que prova isso no primeiro log.

**R1.5** `runtime-versions` declara `nodejs: '24'` **e** `python: '3.13'`, ambos entre
aspas.

> `nodejs: 24` é o que o inline já declarava. `python: 3.13` é novo e é o que habilita R3.
> Verificado na documentação da AWS ("Available runtimes") que a imagem deste projeto —
> **Amazon Linux 2023 x86_64 standard:6.0** — oferece `python` 3.10, 3.11, 3.12, **3.13** e
> 3.14, e `nodejs` 22 e 24. Casa com `requires-python = ">=3.13"` do `pyproject.toml` e com
> a base do Dockerfile (`python:3.13-alpine`).
>
> ⚠️ **Não trocar por 3.14**, ainda que a imagem ofereça: `pydantic-core` não compila em
> 3.14 nesta stack (lição já registrada; é a mesma armadilha do `python3` desta máquina).
>
> ⚠️ **As aspas são obrigatórias.** Sem elas o YAML lê `3.13` como float. Aqui daria certo
> por acaso; o mesmo descuido em `3.10` vira `3.1` — versão que não existe — e o erro
> aparece longe da causa.

**R1.6** A cópia fiel do inline anterior fica em `buildspec.inline-recuperado.yml`, nesta
pasta, como caminho de rollback e como prova de procedência.

**R1.7** **Nenhuma solicitação à infra é necessária.** O `source.buildspec` já aponta para
o caminho certo. O único requisito de aplicação é o commit chegar a **`homolog`**, que é a
branch que o pipeline constrói.

### R2 — Análise do Sonar por configuração versionada

**R2.1** A fase `pre_build` faz `cd apps/api-personas-sinteticas-quali` **antes** do
scanner. Sem isso o `sonar-project.properties` de R2.3 não é lido — o scanner procura o
arquivo no diretório de trabalho.

**R2.2** A linha do scanner carrega **apenas** o que é segredo, ambiente ou do checkout:
`-Dsonar.host.url`, `-Dsonar.token`, `-Dsonar.scm.disabled=true`, mais
`-Dsonar.projectKey` e `-Dsonar.sources` (ver R2.4).

**R2.3** Existe `apps/api-personas-sinteticas-quali/sonar-project.properties`, novo,
versionado, com: `sonar.sources=src`, `sonar.tests=tests`, `sonar.python.version=3.13`,
`sonar.python.coverage.reportPaths=coverage.xml`, `sonar.sourceEncoding=UTF-8` e as **duas**
propriedades de exclusão de `__pycache__`.

> ⚠️ `sonar.exclusions` e `sonar.test.exclusions` são **ambas** necessárias, e isto foi
> medido no api-ai-squad: a primeira vale só para `sonar.sources`; sem a segunda, os `.pyc`
> de `tests/__pycache__/` entram no índice.

**R2.4** `-Dsonar.projectKey=Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` e
`-Dsonar.sources=src` **ficam na linha de comando**, como no api-ai-squad e ao contrário do
web.

> Motivo: a chave remota tem grafia **`Aira-Plataform-`** (sem o "t" de *Platform*) —
> divergente do padrão `Aira-Platform-` dos outros projetos. Ela está no inline recuperado
> e é o que o painel de dev conhece. Manter o `-D` na CLI torna essa esquisitice explícita
> no comando e imune a um "conserto" bem-intencionado do `.properties`.
>
> ⚠️ **Não renomear o projeto remoto nesta onda.** Trocar a chave criaria um projeto novo e
> descartaria o histórico de análises do atual. É candidato a onda posterior.

**R2.5** O scanner é instalado com **versão fixa**: `npm install -g sonar-scanner@3.1.0`.

> ⚠️ `sonar-scanner` e `sonarqube-scanner` são pacotes npm **diferentes**, com tabelas de
> binário diferentes. Este serviço usa `sonar-scanner`, o mesmo do FRONTEND — **não** copiar
> o pin `sonarqube-scanner@4.4.0` do api-ai-squad. `3.1.0` é a versão que o pin do web
> congelou em 03/08; usar a mesma mantém os dois pipelines de `sonar-scanner` alinhados.

**R2.6** Uma verificação não bloqueante `command -v sonar-scanner` precede a análise, para
separar "binário ausente" de "scanner rodou e falhou". Sem ela, um pin perdido volta a matar
o build com um `exit 127` sem contexto.

**R2.7** `-Dsonar.javascript.lcov.reportPaths` **é removido**. É a propriedade do sensor
JavaScript num serviço Python; o equivalente correto é
`sonar.python.coverage.reportPaths`, que vive no `.properties` (R2.3).

### R3 — Cobertura: a instrumentação não existe e precisa ser construída

Este é o requisito que diferencia esta spec das duas anteriores. O `apps/web` já rodava
cobertura no CI, e o `api-ai-squad` já tinha `pytest-cov`, `.coveragerc` e
`test-coverage.mjs`. **O api-personas-sinteticas-quali não tem nada disso** — medido:
`pytest-cov` não está no `pyproject.toml`, não há `.coveragerc`, não há
`scripts/test-coverage.mjs`, não há `sonar-project.properties`.

**R3.1** `pytest-cov` entra em `[project.optional-dependencies] dev` do `pyproject.toml`.
É de lá que o `ensureVenv()` instala (`pip install -e ".[dev]"`).

**R3.2** A configuração do coverage.py vai para **`[tool.coverage.run]` no
`pyproject.toml`**, com `source = ["src"]`, `relative_files = true` e omissão de
`__pycache__`.

> ⚠️ **Diferença deliberada em relação ao api-ai-squad, que usa `.coveragerc`:** aquele
> serviço não tem `pyproject.toml` — o comentário do próprio `.coveragerc` de lá diz que
> "o serviço não tem pyproject.toml, setup.cfg nem tox.ini onde a seção pudesse morar".
> Este tem. Um arquivo a menos, mesma semântica.
>
> `relative_files = true` é o requisito, não enfeite: sem ele o XML sai com caminhos
> absolutos da máquina que rodou, o scanner não casa arquivo nenhum e o Sonar publica
> **0,0% de cobertura com o relatório presente** — falso negativo silencioso. Não existe
> flag de linha de comando equivalente no pytest-cov; precisa de arquivo de configuração.

**R3.3** Existe `apps/api-personas-sinteticas-quali/scripts/test-coverage.mjs`, espelhando
o do api-ai-squad, com a **guarda de mtime**: captura o mtime do `coverage.xml` antes de
rodar e só aceita o relatório se ele foi regravado. Sem isso, uma suíte que morre na coleta
deixaria o XML da execução anterior e a análise publicaria cobertura de **outro** código.

**R3.4** O script roda `pytest -m "not pg"`, e essa exclusão é **de segurança, não de
conveniência**. Medido: 282 testes coletados no total, **204** no conjunto default e 78
marcados `pg`. Os `pg` usam o fixture `prepared_db`, que faz
`DROP SCHEMA IF EXISTS personas CASCADE` e `TRUNCATE public.users, public.mjv_customer_assignments`.

> Nota de crédito onde é devido: o `conftest.py` de integração deste serviço tem uma guarda
> que o api-ai-squad **não** tem — `pytest.fail` se `PERSONAS_QUALI_TEST_DB` contiver
> `rds.amazonaws.com`, e `skip` se a variável não estiver definida. No CI ela não está
> definida, então os `pg` pulariam de qualquer forma. O `-m "not pg"` é a **segunda**
> camada, e as duas ficam. Vale lembrar que o `.env` do checkout resolve `DATABASE_URL`
> para o RDS de dev; camada redundante aqui é barata e o erro é irreversível.

**R3.5** O passo de cobertura fica em `pre_build`, **antes** do `sonar-scanner`, e **não
derruba o build**.

> Mesma política do api-ai-squad (D4) e do web (R3.3): o deploy não cai por qualidade — foi
> por qualidade que este pipeline ficou parado. Se a suíte falhar, o log registra o aviso de
> forma explícita e a análise sai sem cobertura, que é exatamente o estado de hoje, nunca
> uma regressão.
> **O custo é declarado:** a falha fica visível só no log, sem alarme. Conferir na primeira
> execução.

**R3.6** O `coverage.xml` é removido (`rm -f`) antes da execução, tornando "nunca publicar
cobertura de outra origem" verdadeiro por construção, e não por acidente de o arquivo estar
no `.gitignore`.

**R3.7** `coverage.xml`, `.coverage` e `.pytest_cache` estão ignorados pelo git para este
serviço. Verificar o `.gitignore` do serviço e completar se faltar.

### R4 — O que NÃO muda

**R4.1** `-Dsonar.qualitygate.wait` continua **ausente**, no buildspec e no
`sonar-project.properties`. Volta como última tarefa da onda 2 do Sonar, quando as 16
condições do gate passarem.

**R4.2** O `Dockerfile` e a imagem publicada no ECR **não mudam**. Conferir que o
`.dockerignore` do serviço exclui `.venv/`, `tests/` e `coverage.xml` — o CI passa a criar
um `.venv` de centenas de MB dentro da pasta, e ele não pode entrar no contexto do
`docker build`. Se faltar, completar (é correção de higiene, não mudança de comportamento
da imagem).

**R4.3** O `yum update -y && yum install -y jq` do inline é **mantido por fidelidade**
nesta onda, como foi feito no web. Nenhum comando usa `jq` e o `update` custa ~50 s e é não
determinístico; removê-lo é candidato à próxima onda, não a esta, cujo objetivo é restaurar
o deploy.

**R4.4** A suíte, o código-fonte e o comportamento do serviço não são tocados. Se algum
teste falhar no CI, isso é **medição**, não trabalho desta spec (R3.5 garante que não
derruba nada).

**R4.5** Os outros 3 CodeBuild com ponteiro sem arquivo — `API-APP`, `API-AUTH`,
`API-GATEWAY` — ficam **fora do escopo**, por decisão do usuário (03/08). Ver B2.

### R5 — Guarda contra regressão

**R5.1** `scripts/dev/sonar-buildspec-check.mjs` passa a cobrir um **terceiro** alvo:
`apps/api-personas-sinteticas-quali`. Hoje o mapa `ALVOS` tem `api-ai-squad` e `web`.

**R5.2** As checagens são as mesmas em espírito, com os parâmetros deste alvo: ausência de
`qualitygate.wait` **nos comandos** (não no texto — os arquivos citam a flag em comentário,
de propósito), pin exato de `sonar-scanner`, presença do `cd`, presença do passo de
cobertura, e coerência entre a chave efetiva e a remota
`Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali`.

**R5.3** O `--self-test` do script ganha os casos deste alvo e **continua provando por
mutação**: critério verde não vale nada se a guarda não reprovar o arquivo quebrado — lição
registrada em `feedback_criterio_aceite_amostra_de_um`.

**R5.4** O buildspec executa a guarda em `install`, **não bloqueante**, com
`--target=api-personas`. O enforcement real é `pnpm sonar:check-buildspec` em code review:
o monorepo não tem CI próprio para exigi-lo no merge.

### R6 — Higiene do artefato

**R6.1** `.venv` e `__pycache__` ficam **fora** do artefato S3, via
`artifacts.exclude-paths`. Hoje o bloco é `files: ['**/*']` sem exclusão, e a partir desta
onda o build cria um `.venv` de centenas de MB dentro do serviço.

**R6.2** O `imagedefinitions.json` continua sendo escrito na **raiz** do source e permanece
na raiz do artefato — é o que a ação `deploy` (ECS) do pipeline consome. A imagem chega ao
ECR pelo `docker push`, não pelo artefato.

---

## Critérios de aceite

Verificáveis no primeiro build depois do merge em `homolog`:

- [ ] **A1** `DOWNLOAD_SOURCE` = `SUCCEEDED` e o log mostra `Phases found in YAML: 4`
      (hoje o próximo build falharia com `YAML_FILE_ERROR`)
- [ ] **A2** O log mostra `Selecting 'python' runtime version '3.13'` e
      `Selecting 'nodejs' runtime version '24'`
- [ ] **A3** O log mostra a suíte rodando (sumário do pytest, ~204 testes selecionados) e
      `[test-coverage] coverage.xml gerado`
- [ ] **A4** O log **não** contém `No report was found for
      sonar.python.coverage.reportPaths`, e **não** contém `QUALITY GATE STATUS: FAILED`
- [ ] **A5** `PRE_BUILD` = `SUCCEEDED` (hoje é onde o build de 30/07 morreu)
- [ ] **A6** `BUILD` e `POST_BUILD` = `SUCCEEDED`: `docker build`, `docker push`,
      `imagedefinitions.json` gerado na raiz
- [ ] **A7** `buildStatus` = `SUCCEEDED` e a fase `deploy` (ECS) conclui — **o personas
      volta a ser entregue em dev**
- [ ] **A8** O painel `Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` recebe análise nova
      com cobertura **> 0%**
- [ ] **A9** O artefato no S3 não contém `.venv`
- [ ] **A10** `node scripts/dev/sonar-buildspec-check.mjs --self-test` passa nos 3 alvos, e
      a guarda **reprova por mutação** um buildspec com `qualitygate.wait`, sem pin, ou sem
      o passo de cobertura

**Verificáveis localmente, antes do merge (é o que a execução desta spec entrega):**

- [ ] **L1** `pnpm --filter api-personas-sinteticas-quali exec node scripts/test-coverage.mjs`
      gera `coverage.xml`
- [ ] **L2** `grep -c 'filename="' coverage.xml` > 0 e **nenhum** caminho absoluto
      (`/Users/...`) no XML — é o teste do `relative_files`
- [ ] **L3** O YAML do buildspec parseia e as 4 fases estão presentes
- [ ] **L4** `node scripts/dev/sonar-buildspec-check.mjs --target=api-personas` passa, e
      reprova por mutação

---

## Riscos e incógnitas — declarados, não estimados

**U1 — Quantos dos 204 testes passam no CI, ninguém sabe ainda.** Medido nesta máquina: a
**coleta** funciona (282 coletados, 204 selecionados, 0 erro de coleta), o que descarta o
modo de falha mais provável — um serviço fail-loud que morre importando por falta de env.
Se algum teste falhar por ambiente no CI, **não derruba o build**: R3.5 e a guarda de mtime
de R3.3 garantem que o pior caso é análise com o XML gerado mesmo assim.

**U2 — O `ensureVenv()` sai cedo se `.venv` já existir.** Ele não reinstala dependências.
No CI o container é limpo e o venv nasce com `pytest-cov`; **na máquina de quem já tem
`.venv`, não**. Quem for validar localmente precisa de um
`pip install -e ".[dev]"` explícito, ou apagar o `.venv`. É armadilha silenciosa: o sintoma
é `unrecognized arguments: --cov`.

**U3 — `findSystemPython()` deste serviço não tem guarda de versão.** O do api-ai-squad tem
`REQUIRED_MINOR = '3.13'` e falha alto; este apenas tenta `python3.13` e cai para `python3`.
No CI o `runtime-versions: python: '3.13'` resolve os dois para 3.13, então o risco não se
materializa lá. Fora do CI, num host onde `python3` seja 3.14, o venv nasce quebrado
(`pydantic-core` não compila). Adicionar a guarda é candidato a onda posterior — **não** é
objetivo desta, que não toca o comportamento do serviço.

**U4 — Duração e memória.** `BUILD_GENERAL1_MEDIUM`, timeout 60 min. Entram um `pip install`
de ~20 dependências e ~204 testes, numa fase que hoje não faz nenhum dos dois. O Dockerfile
registra que `psycopg2-binary`, `asyncpg` e `pydantic-core` publicam wheel — o install
resolve em binário, sem compilar. Ainda assim é a primeira vez que a suíte roda neste
container.

**U5 — Resolução dos caminhos do coverage no CI.** `relative_files = true` faz o XML sair
com `<source>` relativo. Isso será medido **localmente** (L2), com base dir
`apps/api-personas-sinteticas-quali`. No CI o base dir é o mesmo, pelo `cd` de R2.1 — a
expectativa é que resolva igual, mas **A8 existe para provar, não para supor**. O modo de
falha é conhecido e silencioso: relatório presente, 0,0% publicado.

**U6 — Não há como conferir o projeto remoto do Sonar antes do build.** O `sonarlab` exige
VPN e o secret `sonar/auth` é negado ao papel SSO. A chave
`Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` vem do buildspec inline recuperado, ou
seja, é a que o CI usava — mas **não foi verificada contra o servidor**. Se o projeto não
existir lá, o scanner o cria na primeira análise (comportamento default), o que é
aceitável. A grafia `Plataform` está preservada de propósito (R2.4).

**B1 — Sem bloqueio de permissão.** Ao contrário das ondas anteriores de Sonar, esta **não**
depende de `codebuild:UpdateProject` nem de pedido à infra. O ponteiro já está aplicado.

**B2 — 🔴 Os outros 3 pipelines seguem armados para quebrar.** `API-APP`, `API-AUTH` e
`API-GATEWAY` estão no mesmo estado exato: ponteiro para arquivo inexistente desde 31/07
19:12–19:15. **Fora do escopo por decisão do usuário (03/08)**, mas o achado fica
registrado aqui porque ninguém mais o registrou: o próximo build de cada um morrerá em
`DOWNLOAD_SOURCE`. Recomendação: replicar esta feature nos três, em ondas próprias, na
ordem em que cada serviço precisar de deploy.

**⚠ Ordem de entrega.** O commit precisa chegar a **`homolog`**, não só a `develop`. Enquanto
estiver só em `develop`, o pipeline continua sem o arquivo que o ponteiro exige.

---

## Rastreabilidade

| Req       | Onde                                                        | Tarefa |
| --------- | ----------------------------------------------------------- | ------ |
| R1.1–R1.5 | `apps/api-personas-sinteticas-quali/buildspec.yml`          | T3     |
| R1.6      | `./buildspec.inline-recuperado.yml`                         | T1 ✅  |
| R1.7      | (nenhum artefato — ausência deliberada de pedido à infra)   | —      |
| R2.1–R2.2 | `apps/api-personas-sinteticas-quali/buildspec.yml`          | T3     |
| R2.3      | `apps/api-personas-sinteticas-quali/sonar-project.properties` | T4   |
| R2.4–R2.7 | `apps/api-personas-sinteticas-quali/buildspec.yml`          | T3     |
| R3.1–R3.2 | `apps/api-personas-sinteticas-quali/pyproject.toml`         | T2     |
| R3.3–R3.4 | `apps/api-personas-sinteticas-quali/scripts/test-coverage.mjs` | T2  |
| R3.5–R3.6 | `apps/api-personas-sinteticas-quali/buildspec.yml`          | T3     |
| R3.7      | `apps/api-personas-sinteticas-quali/.gitignore`             | T2     |
| R4.1–R4.5 | idem (por omissão deliberada) + `.dockerignore`             | T3     |
| R5.1–R5.4 | `scripts/dev/sonar-buildspec-check.mjs`                     | T5     |
| R6.1–R6.2 | bloco `artifacts` do buildspec                              | T3     |
| L1–L4     | `./verificacao.md`                                          | T6     |
| A1–A10    | `./verificacao.md`                                          | T7     |
