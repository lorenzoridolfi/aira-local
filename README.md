# aira-plataform

Monorepo da plataforma Aira.

## Stack

- **Gerenciamento:** [Turborepo](https://turbo.build) + [pnpm](https://pnpm.io) workspaces
- **Runtime:** Node.js 24.15 LTS, Python 3.11+
- **Apps:**
  - [`apps/web`](apps/web) — Frontend React 19 + Vite 6 + Tailwind v4 + TypeScript
  - [`apps/api-gateway`](apps/api-gateway) — API Gateway / BFF em Fastify
  - [`apps/api-app`](apps/api-app) — API de aplicação em NestJS (Express)
  - [`apps/api-auth`](apps/api-auth) — API de autenticação (Keycloak + Google SSO) em NestJS (Express)
  - [`apps/api-personas-sinteticas-quali-legacy`](apps/api-personas-sinteticas-quali-legacy) — API de IA em FastAPI (Python, gerenciado por [uv](https://docs.astral.sh/uv/))
- **Pacotes compartilhados:**
  - [`packages/tsconfig`](packages/tsconfig) — bases TypeScript
  - [`packages/eslint-config`](packages/eslint-config) — regras de lint
  - [`packages/shared-types`](packages/shared-types) — DTOs/contratos TS
  - [`apps/web/packages/aira-ui`](apps/web/packages/aira-ui) — biblioteca de componentes (`@aira/ui`)
  - [`apps/web/packages/aira-design-tokens`](apps/web/packages/aira-design-tokens) — design tokens OKLCH + preset Tailwind v4 (`@aira/design-tokens`)

## Arquitetura de runtime HTTP

O monorepo usa **dois frameworks HTTP intencionalmente**:

- **Fastify** no `api-gateway` — proxy reverso com streaming multipart (uploads grandes), throughput sensível. Plugins Fastify (`http-proxy`, `multipart`, `jwt`, `rate-limit`) cobrem o fluxo nativo. NestJS+Express ali seria *downgrade* de performance.
- **NestJS (Express)** em `api-app` e `api-auth` — DDD (`domain/application/infrastructure/presentation`) com DI/decorators, Prisma no `api-app`. O Nest dá DI gratuita pros use-cases.

Não unificar com `NestJS + FastifyAdapter`: as APIs do Nest mudam de signature, plugins Fastify ficam acessíveis só via `getHttpAdapter().getInstance()` (não casa com módulos), e o custo de migração não tem benefício concreto.

Test runner unificado: **Vitest** em todos os apps Node (web, docs, api-gateway, api-app, api-auth). NestJS apps usam `unplugin-swc` no `vitest.config.ts` pra cobrir `experimentalDecorators` + `emitDecoratorMetadata`.

## Pré-requisitos

Funciona em **macOS, Linux e Windows (sem WSL)**. Apenas Node.js + pnpm + Docker são exigidos para o ambiente local.

```bash
node -v        # >= 24 (recomendado 24.12 LTS)
pnpm -v        # >= 9
docker -v      # >= 24.0 (com `docker compose` v2 — NÃO use o legacy `docker-compose` v1)
uv --version   # apenas para a api-ia (Python)
```

Instalar **uv** (Python package manager):
- macOS / Linux: `curl -LsSf https://astral.sh/uv/install.sh | sh`
- Windows (PowerShell): `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"`

Instalar **AWS CLI v2** (necessário para deploy do CDK e troubleshooting):
- macOS: `brew install awscli`
- Linux: `curl "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o "awscliv2.zip" && unzip awscliv2.zip && sudo ./aws/install`
- Windows: `msiexec.exe /i https://awscli.amazonaws.com/AWSCLIV2.msi`

(Opcional, recomendado) **aws-vault** para gerenciar credenciais com segurança: <https://github.com/99designs/aws-vault>.

---

## Setup do ambiente local

Passo a passo de zero até "tudo rodando". Os comandos são cross-platform — usam `pnpm` + Docker + Node, sem `make`/`bash`.

### 1. Clonar e instalar dependências

```bash
git clone <repo-url> aira-plataform
cd aira-plataform

pnpm install                       # deps Node de todo o monorepo
pnpm --filter api-personas-sinteticas-quali-legacy run sync      # deps Python da api-ia (uv)
```

### 2. Variáveis de ambiente (`.env`)

Os `.env` de cada app são gerenciados por um **vault criptografado** (`scripts/dev/envs.enc`) commitado no repositório. Você precisa apenas do arquivo `.vault-key` para descriptografá-los — o próprio `pnpm infra:bootstrap` faz tudo automaticamente.

#### Para devs (fluxo padrão)

1. Peça o arquivo `.vault-key` ao admin (via 1Password ou canal seguro).
2. Salve-o em `scripts/dev/.vault-key` (já está no `.gitignore` — nunca é commitado).
3. Rode o bootstrap (passo 4) — os `.env` serão criados automaticamente.

> Não é necessário copiar `.env.example` manualmente.

#### Para o admin (atualizar o vault)

O vault precisa ser regerado sempre que qualquer `.env` mudar:

```bash
# 1. Gerar o .vault-key (apenas uma vez, na primeira configuração)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" > scripts/dev/.vault-key

# 2. Configure o .env raiz e os .env de cada app normalmente.
#    O bootstrap pode gerar os app-envs a partir do root .env (passo 4).

# 3. Criptografar e commitar
pnpm infra:encrypt
git add scripts/dev/envs.enc && git commit -m "chore: atualiza vault de envs"

# 4. Compartilhar .vault-key com os devs via canal seguro (NUNCA no git)
```

O vault usa **AES-256-GCM + scrypt** — o conteúdo de `envs.enc` é opaco e seguro para ficar no repositório.

> **Fallback sem vault:** se `envs.enc` ou `.vault-key` não existirem, o bootstrap gera os `.env` automaticamente a partir do `.env` raiz usando templates. Útil para o primeiro setup antes de criar o vault.

### 3. Subir a infra local (Docker)

```bash
pnpm infra:up        # postgres, keycloak, ministack, redis, mailhog
pnpm infra:ps        # confira que todos estão "healthy" — pode levar ~60s na 1ª vez
```

| Serviço | Porta | Finalidade |
|---|---|---|
| postgres | 5432 | Banco transacional + banco do Keycloak |
| keycloak | 8080 | Identity provider (realm `aira`, importado automaticamente) |
| **ministack** | **4566** | **Emulador AWS local (S3, SQS, DynamoDB, Lambda, ...) — [ministackorg/ministack](https://github.com/ministackorg/ministack)** |
| redis | 6379 | Cache local (opcional) |
| mailhog | 1025 (SMTP), 8025 (UI) | Captura SMTP em dev — ver e-mails em `http://localhost:8025` |

### 4. Bootstrap (ministack + Keycloak + .env)

Aguarde a ministack e o Keycloak ficarem healthy (`pnpm infra:ps`), depois:

```bash
pnpm infra:bootstrap
```

O bootstrap executa em ordem:
1. **Cria o perfil AWS CLI `ministack`** em `~/.aws/` para que o AWS CLI funcione sem `aws configure`.
2. **Sincroniza os `.env` de cada app** — descriptografa `scripts/dev/envs.enc` com o `.vault-key` e grava os arquivos. Se o vault não estiver disponível, gera a partir do `.env` raiz (fallback).
3. **Provisiona recursos AWS na ministack** via AWS SDK (S3 com versioning + lifecycle, SQS com DLQs, DynamoDB).
4. **Configura Keycloak** atribuindo `realm-admin` ao service account `aira-admin-cli`.
5. **Valida os endpoints locais** (health checks — não-fatal se os apps ainda não estiverem rodando).

Idempotente — pode rodar várias vezes sem efeitos colaterais. A cada execução, os `.env` anteriores são preservados como `.env.bak.<timestamp>`. UI Admin do Keycloak: `http://localhost:8080` (`admin` / `admin`).

> Pode rodar só o provisionamento AWS com `pnpm infra:provision` (útil quando se reseta a ministack).

### 5. Aplicar migrações e seed

Schemas versionados por ferramentas diferentes: o `api-app` usa **Prisma**; o
`api-ai-squad` (schema `crew`) e o `api-personas-sinteticas-quali` (schema `personas`)
usam **Alembic**. Rode todos.

```bash
pnpm --filter api-app prisma:generate          # gera client TS
pnpm --filter api-app prisma:migrate:dev       # aplica migrations no postgres local
pnpm --filter api-ai-squad migrate             # alembic upgrade head (schema `crew`)
pnpm --filter api-personas-sinteticas-quali migrate  # alembic upgrade head (schema `personas`)
pnpm --filter api-app pgvector:migrate         # aplica migrations manuais do pgvector (extensão + tabelas vetoriais)
pnpm --filter api-app exec prisma db seed      # popula tenant MJV, usuários e email scenarios
pnpm --filter api-ai-squad exec uv run --env-file .env python -m scripts.seed_catalog  # squad de exemplo (só ENV=local)
```

> ⚠️ O `api-ai-squad` e o `api-personas-sinteticas-quali` **não** criam o schema no
> boot — é decisão de projeto, não descuido. Sem este passo o serviço sobe normalmente e
> só falha depois, ao consultar tabela ou coluna que ainda não existe. Ver
> [Alembic (api-ai-squad)](#alembic-api-ai-squad).
>
> O `migrate` da quali aceita args do alembic após `--` (ex.: `migrate -- current`).
> Com `AWS_SECRET_ARN` no `.env`, o secret do LocalStack vence o `DATABASE_URL` e a
> migration vai para o postgres **local**. Para mirar o `DATABASE_URL` do `.env` (ex.:
> RDS dev), rode em `apps/api-personas-sinteticas-quali`:
> `AWS_SECRET_ARN= API_APP_URL=http://unused node scripts/migrate.mjs` — e confira o
> alvo com `migrate -- current` antes e depois.

### 6. (Opcional) Deploy do CDK ministack na AWS real

A **ministack local** cobre o ambiente de dev. Para staging/prod, o CDK em [`infra/cdk`](infra/cdk) provisiona o equivalente na AWS real. Pule este passo se você só vai trabalhar local.

Configurar credenciais AWS:
```bash
aws-vault add aira-staging                      # recomendado
# ou: aws configure --profile aira-staging
aws sts get-caller-identity                     # validar
```

Deploy:
```bash
pnpm --filter @aira/cdk exec cdk bootstrap      # 1ª vez na conta/região
pnpm cdk:diff
pnpm cdk:deploy
```

Após o deploy, configure o `.env` para apontar para AWS real removendo `AWS_ENDPOINT_URL` e usando os bucket names das `CfnOutput`s (`aira-documents-staging`, etc.).

### 7. Subir os apps

Em terminais separados (ou tudo via Turbo):

```bash
# Tudo de uma vez (paralelo)
pnpm dev

# Ou individualmente
pnpm --filter web dev          # http://localhost:5173
pnpm --filter api-gateway dev  # http://localhost:3000
pnpm --filter api-app dev      # http://localhost:3001
pnpm --filter api-personas-sinteticas-quali-legacy dev       # http://localhost:8000
```

### 8. Validar que tudo funciona

```bash
# Health checks
curl http://localhost:3000/health   # api-gateway
curl http://localhost:3001/health   # api-app
curl http://localhost:8000/health   # api-ia
curl http://localhost:5173          # web (Vite serve a SPA)

# Postgres
docker exec aira-postgres pg_isready -U aira

# Keycloak (lista realms — exige token admin)
curl http://localhost:8080/realms/aira/.well-known/openid-configuration | head

# Ministack (lista o bucket de documentos)
aws --endpoint-url=http://localhost:4566 s3 ls s3://aira-documents-local/
aws --endpoint-url=http://localhost:4566 sqs list-queues
aws --endpoint-url=http://localhost:4566 dynamodb list-tables
```

**Smoke test do upload (feature mais recente):**

```bash
# Gera arquivo de 50 MB
node -e "require('fs').writeFileSync('/tmp/sample.pdf', Buffer.alloc(50*1024*1024))"

curl -i -X POST http://localhost:3000/documents/upload \
  -H "x-correlation-id: smoke-$(node -e "console.log(Date.now())")" \
  -H "x-file-size: $(node -e "console.log(require('fs').statSync('/tmp/sample.pdf').size)")" \
  -H "x-tenant-id: tenant-abc" \
  -F "file=@/tmp/sample.pdf;type=application/pdf"

# Resposta esperada: 201 com { bucket, key, etag, size, correlationId }
aws --endpoint-url=http://localhost:4566 s3 ls s3://aira-documents-local/tenants/tenant-abc/documents/
```

---

## Comandos do dia a dia

### Apps (na raiz do monorepo)

```bash
pnpm dev          # dev de todos os apps em paralelo (Turbo)
pnpm build        # build de todos
pnpm lint
pnpm typecheck
pnpm test
pnpm clean        # limpa caches e node_modules
```

Filtrar por app:
```bash
pnpm --filter <app> dev | build | lint | typecheck | test
```

### Infraestrutura local (Docker)

```bash
pnpm infra:up         # sobe containers
pnpm infra:down       # derruba preservando volumes
pnpm infra:logs       # logs de todos os serviços (Ctrl+C para sair)
pnpm infra:ps         # status
pnpm infra:bootstrap  # sincroniza .env, provisiona AWS na ministack + configura Keycloak (idempotente)
pnpm infra:encrypt    # (admin) criptografa os .env locais → scripts/dev/envs.enc para commitar
pnpm infra:provision  # apenas reprovisiona recursos AWS na ministack
pnpm infra:teardown   # derruba e APAGA volumes (perde dados do Postgres)
```

### SonarQube local (Docker, sob demanda)

O SonarQube **não** sobe com `pnpm infra:up`: ele vive nos profiles `sonar` /
`sonar-scan` do compose e pede ~4 GB de RAM só para o Elasticsearch embutido, o que
seria imposto cobrado de toda sessão de desenvolvimento.

```bash
pnpm sonar:up               # sobe o servidor em http://localhost:9000 (só ele; não toca na stack da app)
pnpm sonar:scan --coverage  # gera a cobertura do apps/web e analisa
pnpm sonar:scan             # analisa reaproveitando a cobertura já gerada
pnpm sonar:down             # derruba SÓ o Sonar, preservando volumes e a stack da app
pnpm sonar:reset            # apaga os volumes do Sonar (pede confirmação) — recomeça do zero
pnpm sonar:gate             # (re)aplica o gate espelhado de 16 condições — o sonar:up já faz
pnpm sonar:status           # placar das 16 condições da última análise, sem reanalisar
```

**Alvos de análise.** Sem `--target` o alvo é o `web`, e todo comando acima se comporta como
sempre. Os alvos vivem numa tabela no começo do `scripts/dev/sonar-local.mjs` (serviço de scanner,
`projectKey`, arquivo e comando de cobertura, gate) — acrescentar uma das outras APIs é uma entrada
lá mais um serviço no compose.

| Alvo | Projeto no Sonar | Gate espelhado |
| --- | --- | --- |
| `web` (default) | `Aira-Platform-Dev-Frontend` | sim, 16 condições |
| `api-ai-squad` | `Aira-Platform-Dev-Api-Ai-Squad` | **não** — só medição |

```bash
pnpm sonar:scan --target=api-ai-squad --coverage   # roda a suíte com pytest-cov e analisa
pnpm sonar:scan --target=api-ai-squad              # analisa reaproveitando o coverage.xml
pnpm sonar:status --target=api-ai-squad            # métricas do retrato (não há gate a avaliar)
```

⚠️ **O projeto do `api-ai-squad` NÃO tem quality gate espelhado, e isso é decisão.** As 16
condições foram medidas no projeto **FRONTEND** do `sonarlab`; não há evidência de que o remoto as
cobra das APIs Python, e não é possível conferir (exige VPN e o secret `sonar/auth` é negado ao
papel SSO). Espelhá-las produziria um ❌ inventado por nós. Aqui se **mede**: nenhum veredito ✅/❌
deste projeto vale como decisão de qualidade — nem o do gate default do servidor. Por isso
`pnpm sonar:gate --target=api-ai-squad` **recusa** em vez de aplicar.

**A suíte do `api-ai-squad` tem 22 falhas ambientais pré-existentes** (corpus externo ausente na
máquina de desenvolvimento — ver *api-ai-squad: como ler o gate* em `.specs/codebase/TESTING.md`).
A análise segue mesmo assim, de propósito: o Sonar mede **cobertura**, não o resultado da suíte, e
o `pytest-cov` grava o relatório com teste vermelho. O que o comando **não** aceita é analisar com
relatório velho — aí o número publicado descreveria outro código.

O `pytest-cov` chega pelo `requirements-dev.txt`, e um `.venv` antigo é atualizado
automaticamente: o `ensureVenv` compara o hash dos arquivos de requisitos com o selo gravado em
`.venv/.requirements.sha256` e reinstala quando muda. O serviço exige **Python 3.13**
(o `.python-version` do diretório resolve isso com pyenv/asdf); em 3.14 o `pip install` morre
compilando `pydantic-core`, e o bootstrap falha alto dizendo isso em vez de criar um venv
inutilizável.

**Quality gate espelhado.** O `pnpm sonar:up` replica no local as **16 condições** do gate
`Sonar way (legacy)` do `sonarlab` (8 sobre *New Code* + as mesmas 8 sobre *Overall Code*) e
atribui ao projeto — é idempotente, corrige condição divergente e remove condição que não esteja
na definição, dizendo qual.

⚠️ **As 8 condições de New Code NÃO são comparáveis ao remoto.** O local não tem baseline de
release, então o "código novo" é vazio: 3 dessas condições saem como *não avaliada* e as outras 5
passam trivialmente. **Compare apenas o bloco Overall.** Um "New Code todo verde" aqui não
significa progresso nenhum.

A definição das 16 é uma **cópia** (medida em `/api/qualitygates/show` do `sonarlab` em
2026-07-29, mesma build de servidor: `26.2.0.119303`). Cópia envelhece, então há como provar que
ainda confere:

```bash
pnpm sonar:gate --check                              # confere o gate local contra a cópia
SONAR_REMOTE_TOKEN=<token> pnpm sonar:gate --check    # confere contra o sonarlab AO VIVO (exige VPN)
```

Com `SONAR_REMOTE_TOKEN` o script lê o gate do remoto, usa **essa** definição como verdade e
aponta condição por condição o que divergiu da cópia embutida em
`scripts/dev/sonar-local.mjs`.

**Login inicial:** `admin` / `admin`. O SonarQube força a troca da senha no primeiro
acesso pela interface. Depois disso o `pnpm sonar:up` não consegue mais gerar o token
de análise sozinho — rode uma vez com a senha nova (`SONAR_ADMIN_PASSWORD=<senha> pnpm
sonar:up`) ou gere um token em *Minha conta → Segurança* e grave em
`.sonar-local/token`. O token sobrevive a trocas de senha, então é uma vez só.

⚠️ **Este painel não decide o quality gate.** O veredito ✅/❌ continua sendo o do
`sonarlab.mjv.com.br`, que aplica o gate `Sonar way (legacy)` com 16 condições — o local
usa o gate default e serve para **medir métricas** (issues, cobertura, duplicação) antes
de abrir MR. A versão da imagem é a mesma do remoto (26.2) justamente para os números
serem comparáveis; o `projectKey` também é o mesmo (`Aira-Platform-Dev-Frontend`), então
**ao citar um número, diga de qual host e de qual projeto ele veio** — o painel local tem dois
projetos, e um deles (o `api-ai-squad`) não existe no remoto.

Por que isso existe: a análise do CI roda no buildspec inline do CodeBuild `FRONTEND` e
está bloqueada por permissão IAM (ver `.specs/project/STATE.md`, `B-SONAR-01`) — sem o
Sonar local não há onde medir o efeito de uma correção antes do merge.

### CDK ministack (AWS)

```bash
pnpm cdk:diff                                  # diff do staging
pnpm cdk:deploy                                # deploy do staging
pnpm --filter @aira/cdk synth AiraPlatformProd # synth de prod (sem deploy)
```

### Prisma (api-app)

```bash
pnpm --filter api-app prisma:migrate:dev      # cria/aplica migration em dev
pnpm --filter api-app prisma:migrate:deploy   # apenas aplica migrations existentes (CI/staging)
pnpm --filter api-app prisma:generate         # regenera client após editar schema
pnpm --filter api-app exec prisma db seed     # popula tenant MJV, usuários e email scenarios (idempotente)
```

### Alembic (api-ai-squad)

Migrations do schema `crew` (Postgres). Rodam **fora do boot** do serviço — passo
separado, ANTES de subir o app. Idempotente: reaplicar não faz nada.

```bash
pnpm --filter api-ai-squad migrate                    # upgrade head (default)
pnpm --filter api-ai-squad migrate -- current         # revisão aplicada hoje no banco
pnpm --filter api-ai-squad migrate -- downgrade base  # reverte
```

Funciona em **Linux, macOS e Windows** — o script resolve o binário no layout certo da
venv do app (`bin/` vs `Scripts/`), então não depende de shell POSIX nem de venv ativada.
O job de deploy/CI usa o equivalente em shell, `apps/api-ai-squad/scripts/migrate.sh`.

---

## Recursos AWS

Dois ambientes:

- **Dev local** — emulados pela [**ministack**](https://github.com/ministackorg/ministack) (drop-in compatível com AWS, container `ministackorg/ministack` na porta 4566). Provisionados pelo `pnpm infra:bootstrap` via AWS SDK em [`scripts/dev/provision-aws.mjs`](scripts/dev/provision-aws.mjs).
- **Staging / prod** — na AWS real, provisionados pelo CDK em [`infra/cdk`](infra/cdk).

A diferença é controlada por `AWS_ENDPOINT_URL`: definido (ex.: `http://localhost:4566`) força o SDK a falar com a ministack; vazio faz cair na AWS real.

### Cobertura da ministack local

| Recurso | Provisionado por | Local | CDK staging/prod |
|---|---|---|---|
| Bucket S3 de documentos (upload) | `provision-aws.mjs` / `DocumentsBucketConstruct` | `aira-documents-local` (versioning + lifecycle abort-incomplete-mpu) | `aira-documents-staging` |
| Buckets S3 assets / exports | idem | `aira-{assets,exports}-local` | `aira-{assets,exports}-staging` |
| SQS (events / ai / websocket-dispatch) + DLQs | idem | `sqs-*-local` + `-dlq` (redrive policy: maxReceiveCount=3) | `sqs-*-staging` |
| DynamoDB `websocket_connections` | idem | tabela local | tabela staging |
| Lambda (ai-document, RAG extract/chunk/embed) | `provision-aws.mjs` / `LambdaConstruct` + `RagLambdasConstruct` | `aira_*_local` | `aira_*_staging` |
| Step Functions (vectorize-asset) | `provision-aws.mjs` / `StepFunctionsConstruct` | `aira-local-vectorize-asset` | `aira-staging-vectorize-asset` |
| Postgres | docker-compose (postgres) | `aira-postgres` | `RdsConstruct` (RDS) |

### CDK ministack (staging / prod)

Stacks em [`infra/cdk/bin/aira.ts`](infra/cdk/bin/aira.ts):
- `AiraPlatformStaging` — t4g.medium, Multi-AZ
- `AiraPlatformProd` — t4g.large, Multi-AZ

---

## Solução de problemas

**Keycloak não fica healthy.** O healthcheck demora ~60s no primeiro boot (precisa importar o realm). Se não subir em ~3min, `pnpm infra:logs` para ver. Causa comum: porta 8080 já em uso.

**`pnpm infra:provision` falha com `ECONNREFUSED 127.0.0.1:4566`.** A ministack ainda não subiu. Rode `pnpm infra:ps` e espere `aira-ministack` ficar `(healthy)`.

**Apps locais retornam `CredentialsProviderError`.** Confirme que o `.env` tem `AWS_ACCESS_KEY_ID=test` e `AWS_SECRET_ACCESS_KEY=test` (ministack aceita qualquer valor).

**`pnpm cdk:deploy` falha com "need bootstrap".** Para usar AWS real (staging/prod), rode `pnpm --filter @aira/cdk exec cdk bootstrap` uma vez na conta/região alvo.

**`POST /documents/upload` retorna 401 `UPLOAD_UNAUTHORIZED`.** O `INTERNAL_UPLOAD_TOKEN` não bate entre `apps/api-gateway/.env` e `apps/api-app/.env`. Sincronize.

**`POST /documents/upload` retorna 502 `UPSTREAM_ERROR`.** O `api-app` não está rodando ou `API_APP_URL` no gateway aponta errado. Verifique `pnpm --filter api-app dev` e a URL no `.env` do gateway.

**Prisma migrate falha com "P3014".** Postgres ainda não subiu. Espere o healthcheck (`pnpm infra:ps` mostra `(healthy)`) e tente de novo.

**`api-ai-squad` sobe mas quebra ao usar sessões (`UndefinedColumn`, `UndefinedTable`).** O schema `crew` está atrás do código — as migrations não são aplicadas no boot. Rode `pnpm --filter api-ai-squad migrate`. Para ver em que revisão o banco está: `pnpm --filter api-ai-squad migrate -- current`.

**Conflito de portas (3000/3001/5173/8000/8080).** Outro serviço usando. Mate (`lsof -i :3000` no macOS/Linux, `netstat -ano | findstr :3000` no Windows) ou ajuste `PORT` no `.env` do app afetado.

**`pnpm sonar:up` falha dizendo que a porta 9000 está ocupada.** Outro processo está na
porta. `lsof -i :9000` no macOS/Linux (`netstat -ano | findstr :9000` no Windows) mostra
quem é.

**O SonarQube não fica UP / morre durante o boot.** Duas causas medidas:
- **RAM.** Ele pede ~4 GB. `docker info` mostra o total disponível ao Docker — se
  estiver perto disso com a stack da app no ar, derrube o que não estiver usando
  (`pnpm sonar:up` já não sobe a stack da app junto).
- **`vm.max_map_count`.** O Elasticsearch embutido exige ≥ 524288 e a VM do Docker
  Desktop vem com 262144. O serviço `sonar-sysctl` do compose corrige isso
  automaticamente em todo `pnpm sonar:up` (o valor volta ao default quando a VM
  reinicia, por isso ele roda sempre). Para conferir:
  `docker run --rm busybox sysctl vm.max_map_count`.

**`pnpm sonar:up` sobe o servidor mas não consegue gerar o token.** A senha do admin já
foi trocada (o SonarQube força isso no primeiro login pela UI). Veja *SonarQube local*
em **Comandos do dia a dia**.

**A cobertura aparece como 0,0% no painel local.** A análise rodou sem o relatório de
cobertura do alvo (`apps/web/coverage/lcov.info` no `web`, `apps/api-ai-squad/coverage.xml`
no `api-ai-squad`). Use `--coverage`. O `pnpm sonar:scan` aborta nesse caso justamente para
não publicar um número falso — é o mesmo engano que hoje faz o painel remoto mostrar 0,0%
com a cobertura real em ~41%.

⚠️ **Ao conferir cobertura, compare `line_coverage`, nunca `coverage`.** O campo `coverage` do
Sonar é `(linhas cobertas + condições cobertas) / (linhas a cobrir + condições a cobrir)` e por
isso **não** bate com o total que o `vitest`/`pytest-cov` imprime. No `api-ai-squad` os dois
coincidem (85,3%) só porque o `pytest-cov` roda sem `--cov-branch` e não há cobertura de condição
para entrar na fórmula — no `web` eles diferem. Comparar o campo errado leva à conclusão falsa de
que o relatório não chegou.

**`pytest: error: unrecognized arguments: --cov` no `api-ai-squad`.** O `.venv` é anterior ao
`pytest-cov` e foi criado por uma versão do bootstrap que não lia o `requirements-dev.txt`. Rode
`pnpm --filter api-ai-squad run setup` — o `ensureVenv` compara o hash dos requisitos com o selo
do venv e reinstala. Se ele falhar dizendo que não achou Python 3.13, instale a versão
(`pyenv install 3.13.12`); o `.python-version` do diretório faz o resto.

**No Windows, `pnpm infra:bootstrap` falha com `EHOSTUNREACH` no Keycloak.** Confirme que o Keycloak está mapeado para `localhost:8080` (não `0.0.0.0`). Em alguns Docker Desktop antigos do Windows, `KEYCLOAK_BASE_URL=http://localhost:8080` não resolve do host — use `http://127.0.0.1:8080`.

---

## Boas práticas

Veja [docs/best-practices.md](docs/best-practices.md).

## Portas locais (padrão)

| Serviço / App | Porta(s) | Origem |
|---|---|---|
| web (Vite) | 5173 | host |
| api-gateway (Fastify) | 3000 | host |
| api-app (NestJS) | 3001 | host |
| api-personas-sinteticas-quali-legacy (FastAPI) | 8000 | host |
| postgres | 5432 | docker-compose |
| keycloak | 8080 | docker-compose |
| ministack (AWS emulator) | 4566 | docker-compose |
| redis | 6379 | docker-compose |
| mailhog SMTP / UI | 1025 / 8025 | docker-compose |
| sonarqube | 9000 | docker-compose (profile `sonar`, sob demanda) |
