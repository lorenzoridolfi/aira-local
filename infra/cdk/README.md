# @aira/cdk — Infraestrutura AWS via CDK

AWS CDK em TypeScript. Gera CloudFormation via `cdk synth`, aplica via `cdk deploy`.
Os containers da aplicação (front + 4 APIs) rodam em **ECS Fargate**, provisionado
pelo próprio CDK (`EcsConstruct`), espelhando a topologia da conta aira-* (2 ALBs
internet-facing, task role compartilhada). Também é deployável localmente na
**ministack** via `cdklocal` (ver seção [Deploy local na ministack](#deploy-local-na-ministack-cdklocal)).

## Pré-requisitos

- **Node 24** (ver `.nvmrc` na raiz — `nvm use`). Node 16 quebra o pnpm.
- **pnpm 9** (`packageManager` definido na raiz do monorepo).
- **Credenciais AWS** configuradas (para `diff`/`deploy`) — perfil ou variáveis padrão.
- Dependências instaladas a partir da raiz do monorepo:

```bash
pnpm install
```

## Configuração do `.env` (obrigatório antes do synth/deploy)

O CDK **importa uma VPC existente** e lê os IDs dela de variáveis de ambiente.
Elas são carregadas automaticamente de `infra/cdk/.env` (via `dotenv`, em
`bin/aira.ts`). Sem essas variáveis o `synth`/`deploy` falha com erro claro
("Variável de ambiente obrigatória ausente: …").

```bash
cp .env.example .env   # depois preencha com os IDs reais da VPC
```

Variáveis **obrigatórias**:

| Variável                   | Descrição                                  |
| -------------------------- | ------------------------------------------ |
| `AIRA_VPC_ID`              | ID da VPC existente a importar             |
| `AIRA_VPC_CIDR`            | CIDR da VPC (ex.: `10.0.0.0/16`)           |
| `AIRA_PRIVATE_SUBNET_1_ID` | Subnet privada AZ `us-east-1a`             |
| `AIRA_PRIVATE_SUBNET_2_ID` | Subnet privada AZ `us-east-1b`             |
| `AIRA_PUBLIC_SUBNET_1_ID`  | Subnet pública AZ `us-east-1a`             |
| `AIRA_PUBLIC_SUBNET_2_ID`  | Subnet pública AZ `us-east-1b`             |

Variáveis **opcionais**:

| Variável              | Descrição                              |
| --------------------- | -------------------------------------- |
| `CDK_DEFAULT_ACCOUNT` | Conta AWS alvo do deploy               |
| `CDK_DEFAULT_REGION`  | Região (default `us-east-1`)           |

> O `.env` é ignorado pelo git (contém IDs do ambiente). Use o `.env.example`
> como referência.

## Layout

```
infra/cdk/
├── bin/aira.ts           # entry point: carrega .env e declara stacks por ambiente
├── lib/
│   ├── aira-platform-stack.ts   # stack raiz que compõe todos os constructs
│   ├── network-construct.ts     # importa VPC existente + Security Groups
│   ├── rds-construct.ts
│   ├── s3-buckets-construct.ts
│   ├── documents-bucket-construct.ts
│   ├── sqs-construct.ts
│   ├── ecr-construct.ts
│   ├── secrets-construct.ts
│   ├── elasticache-construct.ts
│   ├── ecs-construct.ts          # cluster Fargate, 5 serviços, 2 ALBs, roles
│   ├── lambda-construct.ts
│   ├── step-functions-construct.ts
│   ├── websocket-api-construct.ts
│   ├── ses-construct.ts
│   ├── pipeline-construct.ts
│   ├── observability-construct.ts
│   └── common-tags.ts
├── test/                 # unit tests com aws-cdk-lib/assertions
├── cdk.json              # configuração da CLI
├── .env.example          # template das variáveis de ambiente
├── tsconfig.json
└── package.json
```

## Bootstrap (uma vez por conta AWS)

```bash
pnpm --filter @aira/cdk exec cdk bootstrap aws://<account-id>/us-east-1
```

Cria a stack `CDKToolkit` com bucket S3 de assets e IAM roles necessárias para
`cdk deploy`.

## Deploy na AWS (passo a passo)

Fluxo completo, do zero até a stack no ar. Os passos 1–4 são feitos **uma vez**;
o ciclo de trabalho é o passo 6 em diante.

1. **Selecione o Node e instale as dependências** (a partir da raiz do monorepo):

   ```bash
   nvm use            # Node 24, conforme .nvmrc
   pnpm install
   ```

2. **Configure as credenciais AWS** da conta alvo (perfil nomeado, SSO ou
   variáveis de ambiente). Confirme que estão ativas:

   ```bash
   aws sts get-caller-identity      # deve retornar a conta/role esperada
   # opcional, se usa perfis:  export AWS_PROFILE=<seu-perfil>
   ```

3. **Crie e preencha o `.env`** com os IDs da VPC existente (ver tabela acima):

   ```bash
   cp .env.example .env && nano .env
   ```

4. **Bootstrap da conta/região** (uma vez por conta AWS — ver seção acima):

   ```bash
   pnpm --filter @aira/cdk exec cdk bootstrap aws://<account-id>/us-east-1
   ```

5. **Valide localmente** antes de tocar a AWS:

   ```bash
   pnpm --filter @aira/cdk synth AiraPlatformStaging   # deve terminar sem "Found errors"
   pnpm --filter @aira/cdk test
   ```

6. **Revise o delta** contra o que já está na conta:

   ```bash
   pnpm --filter @aira/cdk diff AiraPlatformStaging
   ```

7. **Faça o deploy** em staging:

   ```bash
   pnpm --filter @aira/cdk deploy AiraPlatformStaging
   # iteração local resiliente (mantém recursos já criados se um falhar):
   pnpm --filter @aira/cdk deploy:staging
   ```

8. **Confira os outputs** impressos ao final do deploy (também visíveis no
   console do CloudFormation): `VpcId`, `RdsEndpoint`, `AssetsBucket`,
   `DocumentsBucket`, `ApiAppRoleArn`, `EventsQueueUrl`, `WebSocketApiId`,
   `AnthropicSecretArn`.

**Produção:** a stack `AiraPlatformProd` está comentada em `bin/aira.ts`.
Descomente-a (e ajuste conta/região/parâmetros) para sintetizar e deployar prod
— sempre via `diff` antes do `deploy`.

> Dicas:
> - Se o deploy falhar na **primeira criação**, a stack pode ficar em
>   `ROLLBACK_COMPLETE` (não atualizável). Rode `cdk destroy AiraPlatformStaging`
>   (ou delete a stack no console) antes de tentar de novo — **não** adianta
>   apagar `cdk.out`.
> - O `PipelineConstruct` (CodePipeline) só é criado se `githubConnectionArn`,
>   `githubOwner` e `githubRepo` forem passados em `bin/aira.ts`. Sem eles, o
>   deploy ignora o pipeline. O deploy das APIs/front usa
>   `aws ecs update-service --force-new-deployment`.

## Deploy local na ministack (cdklocal)

Para validar a IaC **sem tocar na conta AWS real**, o stack é deployável na
[ministack](https://github.com/ministackorg/ministack) (emulador AWS local em
`localhost:4566`) via [`aws-cdk-local`](https://www.npmjs.com/package/aws-cdk-local)
(`cdklocal`). `CDK_LOCAL=1` desliga o cdk-nag (ele trata violações como erro e não
agrega no emulador).

> ⚠️ A ministack (como a LocalStack community) pode **não executar o data-plane do
> ECS/ECR** (containers de fato). O objetivo aqui é o **control-plane verde** —
> cluster/serviços/task-defs/ALBs criados. Para subir containers de fato localmente,
> use o caminho de container local existente (`pnpm eks:local:up` / compose).

**Procedimento (a partir de `infra/cdk/`):**

```bash
# 0) ministack no ar (a partir da raiz do monorepo): docker compose up -d ministack
curl http://localhost:4566/_ministack/health        # deve responder OK

# 1) bootstrap do CDK na ministack (uma vez)
pnpm --filter @aira/cdk bootstrap:local

# 2) provisiona a VPC/subnets na ministack (o stack IMPORTA VPC; precisa existir antes)
pnpm --filter @aira/cdk deploy:network:local
#   → anote os outputs (VpcId, subnets) e grave em infra/cdk/.env:
#     AIRA_VPC_ID, AIRA_PRIVATE_SUBNET_1/2_ID, AIRA_PUBLIC_SUBNET_1/2_ID, AIRA_VPC_CIDR

# 3) deploy da plataforma (ECS/ALB/etc.) na ministack
pnpm --filter @aira/cdk deploy:local
```

Os scripts usam o profile `ministack` (criado por `pnpm infra:bootstrap`,
creds `test/test`). `synth:local` valida o synth com nag desligado.

## Convenções

- **Tags obrigatórias** aplicadas via `applyCommonTags()` em cada stack:
  `Project=aira`, `Environment`, `ManagedBy=cdk`, `CostCenter`.
- **cdk-nag (AwsSolutionsChecks)** habilitado por default em cada stack; trata
  violações de segurança como **erro** no `synth`. Exceções intencionais são
  registradas via `NagSuppressions` com justificativa no próprio código.
- **Versões travadas** em `package.json`: `aws-cdk-lib ~2.165`, `constructs ~10.4`.
- **Nenhuma mudança manual no console AWS** após o go-live.

## Constructs

A stack `AiraPlatformStack` (`lib/aira-platform-stack.ts`) compõe:

**Fundação**

- `NetworkConstruct` — **importa** uma VPC existente (2 AZs) e cria apenas os
  Security Groups por tier (ALB, ECS, RDS). Não cria VPC/NAT/endpoints.
- `RdsConstruct` — Postgres 16, secret gerado com rotação 30d, Performance
  Insights, backup 7d. Multi-AZ em prod; single-AZ em staging (`rdsMultiAz`).
- `S3BucketsConstruct` — buckets da plataforma (assets, access logs) com KMS + lifecycle.
- `DocumentsBucketConstruct` — bucket de documentos com suporte a multipart upload.
- `SqsConstruct` — filas + DLQs + alarmes CloudWatch.
- `EcrConstruct` — repositórios de imagens.
- `SecretsConstruct` — secrets da aplicação (Anthropic API key, JWT secret).
- `ElastiCacheConstruct` — Redis na VPC importada.

**Camada de aplicação**

- `EcsConstruct` — cluster ECS Fargate com 5 serviços (front + api-gateway/app/auth/
  personas), 2 ALBs internet-facing (front + API com path-routing `/api/app*`,
  `/api/auth*`, `/api/personas*`, `/api/*`), task role + execution role
  compartilhadas. Espelha a conta aira-* (trace §3.1/3.2). ⚠️ O path-routing direto
  a app/auth/personas reproduz o desenho atual do dev (gateway contornável) — decisão
  consciente de espelhar o real.
- `LambdaConstruct` — Lambdas (ai-document, websocket authorizer/dispatcher).
- `StepFunctionsConstruct` — state machines (vectorize-asset, generate-personas, run-research).
- `WebSocketApiConstruct` — API Gateway WebSocket.
- `SesConstruct` — envio de e-mail (domínio verificado opcional).

**CI/CD e observabilidade**

- `PipelineConstruct` — criado **apenas** quando `githubConnectionArn`, `githubOwner`
  e `githubRepo` são informados em `bin/aira.ts`. Build Docker → ECR → `aws ecs
  update-service --force-new-deployment` (front + 4 APIs); lambdas via update-function-code.
- `ObservabilityConstruct` — log groups, dashboards e monitoramento de RDS/Step Functions.
- `ApiAppRole` — task role **compartilhada** dos serviços ECS (`ecs-tasks.amazonaws.com`):
  S3 documents (multipart) + SQS + Secrets. Espelha a `AiraTaskRole` da conta real.

## Comandos úteis

```bash
# 1) prepare o ambiente (uma vez)
cp .env.example .env && nano .env          # preencha os IDs da VPC

# 2) fluxo de trabalho
pnpm --filter @aira/cdk synth                         # gera CloudFormation em cdk.out/
pnpm --filter @aira/cdk test                          # testes unitários
pnpm --filter @aira/cdk diff AiraPlatformStaging      # delta vs. stack real
pnpm --filter @aira/cdk deploy AiraPlatformStaging    # aplica em staging
pnpm --filter @aira/cdk deploy:staging                # deploy staging com --no-rollback
```

> `cdk deploy` **já roda o synth** internamente — não é preciso rodar `synth`
> antes nem apagar `cdk.out` entre tentativas. Para iteração local resiliente,
> `deploy:staging` usa `--no-rollback`: recursos já criados são mantidos quando
> um falha, permitindo corrigir o CDK e re-deployar só o delta.

## Pipeline CI

[.github/workflows/cdk.yml](../../.github/workflows/cdk.yml):

- PR: `typecheck → lint → test → synth → diff (staging)`.
- Push em `main`: `deploy staging` automático; prod requer aprovação manual
  via environment `prod` no GitHub.

> ⚠️ O job de `synth`/`diff` no CI também precisa das variáveis `AIRA_*` da VPC
> (hoje só injeta `CDK_DEFAULT_*`). Garanta que estejam disponíveis no workflow
> (ex.: GitHub Secrets) ou o synth no CI falhará.
