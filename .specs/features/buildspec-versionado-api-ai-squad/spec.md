# Buildspec versionado do api-ai-squad, com cobertura real no pipeline de squad

**Data:** 2026-07-31
**Escopo:** Medium — 1 arquivo novo no repo + 1 mudança de configuração na infra
**Continua:** `.specs/quick/009-sonar-api-squad-gate-trava-deploy/` (onda 1, já aplicada)

---

## Contexto medido — 31/07/2026, não herdado da spec anterior

A spec 009 registrava a onda 1 como "patch pronto, aplicação bloqueada". **Isso venceu.**
Medido agora, com `AWS_PROFILE=aws_aira_plataform`:

| Fato                                                        | Medição                             |
| ----------------------------------------------------------- | ----------------------------------- |
| Flag `qualitygate.wait` no buildspec vigente                | **ausente** — a onda 1 foi aplicada |
| Flag `javascript.lcov.reportPaths`                          | **ausente**                         |
| Build `API-SQUAD:04645506` (31/07 13:41, commit `64035f68`) | **SUCCEEDED**                       |
| Build anterior `1852017e` (31/07 13:32, mesmo commit)       | `FAILED` em `PRE_BUILD`             |

Os dois builds de 31/07 rodaram sobre o **mesmo commit** e deram resultados opostos — é a
assinatura de que o que mudou entre eles foi o buildspec, não o código. O deploy do squad
está destravado.

### O que ficou aberto

O pipeline `API-SQUAD` já é dedicado ao serviço, e o scan já é restrito a ele:

```
Source (GitHub mjv-aira/aira-plataform, branch homolog, DetectChanges=false)
  └─ Build (CodeBuild API-SQUAD)  → cd apps/api-ai-squad + sonar.sources=src
       └─ deploy (ECS Aira-Cluster / AIRA-SQUAD-SERVICE)
```

"Rodar somente o api-ai-squad" **já acontece**. O que não acontece é a análise ter
conteúdo: nenhuma fase do buildspec roda a suíte, então o log repete a cada build

```
WARN: No report was found for sonar.python.coverage.reportPaths using pattern coverage.xml
```

e o painel `Aira-Platform-Dev-API-Squad` publica **0,0% de cobertura** sobre um serviço
cuja cobertura real, medida no Sonar local, é **85,3%**.

E a correção continua não cabendo num commit: o buildspec é **inline na definição do
projeto CodeBuild**, e o papel SSO de desenvolvimento tem `implicitDeny` em
`codebuild:UpdateProject`.

---

## Objetivo

Duas entregas, uma dependente da outra:

1. **Versionar o buildspec** em `apps/api-ai-squad/buildspec.yml`, para que toda mudança
   futura de CI deste serviço seja um commit revisável — e não um pedido à infra.
2. **Rodar a suíte com cobertura** dentro dele, para que o Sonar analise o api-ai-squad
   com o número real em vez de 0,0%.

O quality gate **continua desligado**. Esta spec não o reintroduz.

---

## Requisitos

### R1 — Buildspec versionado no repositório

**R1.1** Existe `apps/api-ai-squad/buildspec.yml`, em YAML, versionado no monorepo.

**R1.2** O conteúdo é equivalente ao buildspec inline vigente em todas as etapas que
já funcionam: login no ECR, `docker build`, `docker push`, geração do
`imagedefinitions.json` e o bloco `artifacts`. Nenhuma delas muda de comportamento.

**R1.3** Os caminhos internos continuam relativos à **raiz do source**, não à pasta do
buildspec. Confirmado na documentação da AWS: o valor de `source.buildspec` é
"the path to the alternate buildspec file relative to the value of the built-in
environment variable `CODEBUILD_SRC_DIR`", e os comandos seguem executando a partir da
raiz. Portanto o `cd apps/api-ai-squad` **permanece**.

**R1.4** Uma cópia do buildspec inline vigente fica salva em
`buildspec.inline-vigente.json`, nesta pasta, como caminho de rollback.

**R1.5** O documento de solicitação à infra pede **uma única alteração**:
`Source.BuildSpec` do projeto `API-SQUAD` passa de conteúdo inline para o caminho
`apps/api-ai-squad/buildspec.yml`.

> ⚠️ **Corrigido durante a execução (T4):** a alteração **não pode ser feita pelo
> console**. O `API-SQUAD` é gerenciado pela stack `AiraPlatformDevStack` (logical-id
> `AiraSquadBuildProject29D75030`), cuja fonte IaC **não vive neste monorepo** — o
> `infra/cdk` daqui define `AiraPlatformStaging`, outra stack. Mudança pelo console vira
> drift e é revertida no próximo deploy. Ver R5.

### R2 — Cobertura real publicada

**R2.1** A fase `install` declara `runtime-versions` com `python: 3.13`.

> Não é preferência: `scripts/venv-utils.mjs` tem `REQUIRED_MINOR = '3.13'` e **falha
> alto** em qualquer outra versão, com a mensagem "Python 3.13 não encontrado". Verificado
> na documentação da AWS que a `Ubuntu 22.04 standard:7.0` — a imagem que o projeto usa —
> oferece `python: 3.13` em `runtime-versions`. É a mesma minor do `.python-version`
> (`3.13.12`) e da base do Dockerfile (`python:3.13-alpine`).

**R2.2** A fase `install` declara `nodejs`, porque o passo de cobertura é um script Node
e o `sonarqube-scanner` é instalado via npm. Piso real: `import.meta.dirname`, usado por
`venv-utils.mjs` e `test-coverage.mjs`, exige Node **≥ 20.11**.

**R2.3** A fase `pre_build` executa `node scripts/test-coverage.mjs` a partir de
`apps/api-ai-squad`, **antes** do `sonar-scanner`, produzindo `coverage.xml`.

**R2.4** O `sonar-scanner` publica a cobertura. A propriedade
`sonar.python.coverage.reportPaths=coverage.xml` **não vai para a linha de comando**: ela
já vive no `sonar-project.properties` versionado, que o scanner lê do diretório de
trabalho.

**R2.5** O passo de cobertura **não derruba o build**. Se ele falhar, o build segue, o log
registra o aviso de forma explícita, e a análise é publicada sem cobertura — que é
exatamente o estado de hoje, ou seja, nunca uma regressão.

**R2.6** Nenhum `coverage.xml` de outra origem pode ser publicado. O arquivo é removido
antes da execução, tornando a invariante explícita no próprio buildspec.

### R3 — O que NÃO muda

**R3.1** `-Dsonar.qualitygate.wait` continua **ausente**. Não é reintroduzido aqui, nem no
`sonar-project.properties`.

**R3.2** `-Dsonar.projectKey=Aira-Platform-Dev-API-Squad` e `-Dsonar.sources=src`
continuam na linha de comando. Motivo específico e não negociável nesta onda: o
`sonar-project.properties` declara `sonar.projectKey=Aira-Platform-Dev-Api-Ai-Squad`, que
é a chave do projeto **LOCAL** — outra. Consolidar mandaria a análise do CI para o
projeto errado.

**R3.3** A imagem publicada no ECR não muda. O `.dockerignore` já exclui `.venv/`,
`tests/`, `scripts/`, `conftest.py`, `pytest.ini` e `requirements-dev.txt`, então o
`.venv` criado no CI não entra na imagem.

**R3.4** Os outros 5 projetos CodeBuild ficam fora do escopo. A mesma abordagem serve para
eles, mas o pedido foi o squad.

### R5 — 🔴 Descoberto na execução: a análise do Sonar é drift

**Não estava previsto e muda o valor desta feature.** Medido em 31/07 comparando o
template implantado da `AiraPlatformDevStack` com o projeto vivo:

|                         | Template (IaC)                     | Projeto vivo               |
| ----------------------- | ---------------------------------- | -------------------------- |
| Fases                   | `pre_build`, `build`, `post_build` | + `install`                |
| `env.secrets-manager`   | **ausente**                        | `SONAR_TOKEN`, `SONAR_URL` |
| Comandos em `pre_build` | 2                                  | 6                          |
| `sonar-scanner`         | **não existe**                     | existe                     |

A integração com o SonarQube **inteira** — não só a correção da onda 1 — foi aplicada à
mão e não existe na fonte de infraestrutura. O próximo deploy da stack a remove em
silêncio, sem erro nenhum.

**R5.1** A solicitação à infra pede a mudança na **fonte IaC**, não pelo console, e
explica esse motivo.

**R5.2** Evidência preservada em `buildspec.template-cfn.json` (o template implantado) ao
lado de `buildspec.inline-vigente.json` (o que está vivo).

**R5.3** Consequência positiva, e é o argumento mais forte a favor desta feature: com o
`BuildSpec` apontando para um arquivo do repositório, o conteúdo passa a viver no git e
**esta classe de divergência deixa de existir**. Aplicar a mudança **restaura** a análise
em vez de replicá-la no IaC.

> Nota: `cloudformation detect-stack-resource-drift` **não serve** aqui — devolve
> `ValidationError: Drift detection is not supported for the specified ResourceType` para
> `AWS::CodeBuild::Project`. A comparação tem de ser feita com `get-template` contra
> `batch-get-projects`.

### R4 — Higiene do artefato

**R4.1** O `.venv` criado na build (~centenas de MB) e os `__pycache__` ficam **fora** do
artefato S3, via `artifacts.exclude-paths`. Hoje o bloco é `files: ['**/*']` sem exclusão,
então o venv iria inteiro para o bucket a cada build.

**R4.2** O `imagedefinitions.json` continua na raiz do artefato — é o que a fase `deploy`
(ECS) consome.

---

## Critérios de aceite

Todos verificáveis no primeiro build depois da aplicação:

- [ ] **A1** `PRE_BUILD` = `SUCCEEDED`
- [ ] **A2** O log mostra a suíte rodando (linha de sumário do pytest) e
      `[test-coverage] coverage.xml gerado`
- [ ] **A3** O log **não** contém mais o aviso `No report was found` do scanner
- [ ] **A4** O painel `Aira-Platform-Dev-API-Squad` mostra cobertura **> 0%**
- [ ] **A5** `buildStatus` = `SUCCEEDED` e a fase `deploy` do pipeline conclui
- [ ] **A6** O buildspec vigente na AWS é o caminho do arquivo, não JSON inline
- [ ] **A7** O artefato no S3 não contém `.venv`

---

## Riscos e incógnitas — declarados, não estimados

**U1 — Quantas falhas a suíte terá no CI, ninguém sabe ainda.** A baseline conhecida é
"22 falhas ambientais" (`.specs/codebase/TESTING.md`), atribuídas ao corpus do skill
ausente _nesta máquina_. Medido agora: `crew_data/` tem **133 arquivos rastreados no
git** e está presente em `origin/homolog`. O número no CI pode ser menor. **Não afeta o
build** — o `test-coverage.mjs` sai 0 quando a suíte falha mas o XML foi gerado, por
decisão registrada no próprio script. Medir no primeiro build, não presumir.

**U2 — Duração e memória.** O projeto roda em `BUILD_GENERAL1_SMALL` com timeout de 60
min. Entram um `pip install` de ~25 dependências e ~460 testes. O Dockerfile registra que
`psycopg2-binary`, `asyncpg` e `pydantic-core` já publicam wheel — o install resolve em
binário, sem compilar. Ainda assim, é a primeira vez que a suíte roda neste container.

**U3 — Resolução dos caminhos do coverage.** O `.coveragerc` tem `relative_files = true`,
que faz o XML sair com `filename="src/..."`. Isso foi medido contra o Sonar **local**,
onde o base dir é `/usr/src`. No CI o base dir é `apps/api-ai-squad` — a expectativa é que
resolva igual, mas o critério **A4** existe justamente para provar, e não para supor. O
modo de falha, se houver, é conhecido e silencioso: relatório presente, 0,0% publicado.

**B1 — Bloqueio de permissão (o mesmo da onda 1).** `codebuild:UpdateProject` sobre
`arn:aws:codebuild:us-east-1:546494700342:project/API-SQUAD` é `implicitDeny` para o papel
SSO. A troca do `source.buildspec` **tem de ser feita por quem tem a permissão**.

**⚠ Ordem de aplicação — inverter quebra todo build.** O commit precisa estar em
`homolog` **antes** de a infra apontar o `source.buildspec` para o arquivo. Se a infra
inverter, todo build falha com "buildspec file not found" até o merge chegar.

---

## Rastreabilidade

| Req       | Onde                                                | Tarefa |
| --------- | --------------------------------------------------- | ------ |
| R1.1–R1.3 | `apps/api-ai-squad/buildspec.yml`                   | T2     |
| R1.4      | `.specs/features/.../buildspec.inline-vigente.json` | T1     |
| R1.5      | `.specs/features/.../solicitacao-infra.md`          | T4     |
| R2.1–R2.6 | `apps/api-ai-squad/buildspec.yml`                   | T2     |
| R3.1–R3.4 | idem (por omissão deliberada)                       | T2, T3 |
| R4.1–R4.2 | bloco `artifacts` do buildspec                      | T2     |
| A1–A7     | `.specs/features/.../verificacao.md`                | T5     |
