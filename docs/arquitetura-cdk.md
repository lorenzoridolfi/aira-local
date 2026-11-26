# Arquitetura da Infraestrutura (AWS CDK)

> Documento de arquitetura da infraestrutura como código (IaC) da plataforma Aira.
> Fonte: `infra/cdk/` (AWS CDK em TypeScript). Gerado a partir da leitura direta do
> código em 2026-05-29. Para o passo a passo de deploy, ver
> [`infra/cdk/README.md`](../infra/cdk/README.md).
>
> **Atualização 2026-05-30:** o K8s foi **migrado para EKS gerenciado via CDK** (stack
> separada `AiraEksStaging`), revertendo a decisão anterior de "K8s self-managed em EC2".
> Ver §11. Histórico de correções de deploy em
> [`modificacoes-deploy-cdk.md`](./modificacoes-deploy-cdk.md).

---

## 1. Visão geral

A infraestrutura da Aira é definida com **AWS CDK (TypeScript)**. O CDK sintetiza
templates CloudFormation (`cdk synth`) que são aplicados com `cdk deploy`.

A decisão de arquitetura central é: **os containers da aplicação rodam em Kubernetes**,
e o CDK **importa** a VPC existente por ID (não a cria) — provisionando os recursos AWS
periféricos de que a aplicação depende (dados, mensageria, secrets, CDN, funções
serverless, CI/CD e observabilidade).

> **Mudança 2026-05-30:** o Kubernetes deixou de ser "self-managed em EC2 fora do CDK" e
> passou a ser **Amazon EKS provisionado via CDK**, em uma **stack separada**
> `AiraEksStaging` (`bin/eks.ts`). A `AiraPlatformStack` **não** cria o EKS — as duas
> stacks compartilham a mesma VPC importada. Ver §11.

A `AiraPlatformStack` (recursos periféricos) é instanciada por ambiente em `bin/aira.ts`;
o cluster EKS vive na stack `AiraEksStaging` (`bin/eks.ts`).

### Princípios de design

| Princípio | Como se manifesta no código |
| --- | --- |
| **VPC importada, não criada** | `NetworkConstruct` lê IDs de VPC/subnets de variáveis `AIRA_*` |
| **Segurança como erro de build** | `cdk-nag` (`AwsSolutionsChecks`) habilitado por default; exceções via `NagSuppressions` justificadas no código |
| **Criptografia em todo lugar** | KMS no S3, RDS encryptado, Redis com TLS + at-rest, TLS obrigatório em SQS/SES |
| **Custo controlado por ambiente** | Staging usa single-AZ e instâncias menores; prod usa multi-AZ |
| **Tags obrigatórias** | `applyCommonTags()` aplica `Project/Environment/ManagedBy/CostCenter` na stack |
| **Nomenclatura previsível** | Prefixo `aira` + sufixo de ambiente em todos os recursos |

---

## 2. Estrutura do projeto

```
infra/cdk/
├── bin/aira.ts                    # entry point: carrega .env e declara stacks por ambiente
├── lib/
│   ├── aira-platform-stack.ts     # stack raiz que compõe todos os constructs
│   ├── common-tags.ts             # tags globais aplicadas via applyCommonTags()
│   │
│   │  ── Fundação ──
│   ├── network-construct.ts       # importa VPC existente + Security Groups
│   ├── rds-construct.ts           # PostgreSQL 16
│   ├── s3-buckets-construct.ts    # assets / exports / backups / access-logs + KMS
│   ├── documents-bucket-construct.ts  # bucket de documentos (multipart upload)
│   ├── sqs-construct.ts           # filas events/ai + DLQs
│   ├── ecr-construct.ts           # 5 repositórios de imagens
│   ├── secrets-construct.ts       # Anthropic / Keycloak / JWT
│   ├── elasticache-construct.ts   # Redis 7
│   │
│   │  ── Camada de aplicação ──
│   ├── web-construct.ts           # S3 + CloudFront (OAC)
│   ├── lambda-construct.ts        # Lambda ai-document
│   ├── step-functions-construct.ts # 3 state machines
│   ├── websocket-api-construct.ts # API Gateway WebSocket
│   ├── ses-construct.ts           # envio de e-mail
│   │
│   │  ── CI/CD e observabilidade ──
│   ├── pipeline-construct.ts      # 6 CodePipelines (condicional)
│   └── observability-construct.ts # log groups, dashboard, alarmes, X-Ray
├── test/                          # testes unitários (aws-cdk-lib/assertions)
├── cdk.json
├── .env.example
└── package.json
```

---

## 3. Diagrama de componentes

```mermaid
graph TB
    subgraph stack["AiraPlatformStack (por ambiente)"]
        subgraph fund["Fundação"]
            NET["NetworkConstruct<br/>VPC importada + 3 SGs"]
            RDS["RdsConstruct<br/>PostgreSQL 16"]
            S3["S3BucketsConstruct<br/>assets/exports/backups/logs + KMS"]
            DOC["DocumentsBucketConstruct<br/>multipart upload"]
            SQS["SqsConstruct<br/>events + ai + DLQs"]
            ECR["EcrConstruct<br/>5 repos"]
            SEC["SecretsConstruct<br/>Anthropic/Keycloak/JWT"]
            REDIS["ElastiCacheConstruct<br/>Redis 7"]
        end

        subgraph app["Camada de aplicação"]
            WEB["WebConstruct<br/>S3 + CloudFront (OAC)"]
            LAMBDA["LambdaConstruct<br/>aira_ai_document"]
            SFN["StepFunctionsConstruct<br/>3 state machines"]
            WS["WebSocketApiConstruct<br/>API Gateway WS"]
            SES["SesConstruct<br/>ConfigSet + bounce topic"]
        end

        subgraph cicd["CI/CD e observabilidade"]
            PIPE["PipelineConstruct<br/>6 CodePipelines (condicional)"]
            OBS["ObservabilityConstruct<br/>logs + dashboard + alarmes"]
            ROLE["ApiAppRole<br/>IAM para pods K8s"]
        end
    end

    K8S["Amazon EKS<br/>(stack AiraEksStaging)"]

    RDS --> NET
    REDIS --> NET
    LAMBDA -- "OBJECT_CREATED" --> S3
    LAMBDA -- "StartExecution" --> SFN
    K8S -. "assume" .-> ROLE
    ROLE --> DOC
    ROLE --> SQS
    ROLE --> SEC
    ROLE --> RDS
    PIPE --> ECR
    PIPE --> WEB
    PIPE -. "kubectl set image" .-> K8S
```

---

## 4. Composição da stack

`AiraPlatformStack` (`lib/aira-platform-stack.ts`) compõe os constructs em três blocos
e conecta dependências cruzadas. Sequência relevante:

1. **Fundação** — `Network → Rds → S3 → Documents → Sqs → Ecr → Secrets → Redis`.
   RDS e Redis recebem a VPC importada e seus security groups; o bucket de documentos
   recebe o bucket de access-logs.
2. **Aplicação** — `Web → Lambda → StepFunctions → WsApi → Ses`.
   Há uma **dependência invertida** entre Lambda e Step Functions: a stack injeta o
   ARN da state machine `VectorizeAsset` na env var `VECTORIZE_ASSET_STATE_MACHINE_ARN`
   da Lambda `ai-document` e concede `grantStartExecution`.
3. **CI/CD** — `PipelineConstruct` é criado **apenas** se as quatro props forem
   informadas (`githubConnectionArn`, `githubOwner`, `githubRepo`, `kubeconfigSecretArn`).
4. **ApiAppRole** — IAM role para os pods `api-app` no K8s, com permissões para
   documents (multipart), SQS (events/ai), secrets (Anthropic/Keycloak) e o secret do RDS.
5. **Observabilidade** — recebe os ARNs das state machines e o instance ID do RDS para
   montar alarmes e dashboard.
6. **Outputs** — `VpcId`, `RdsEndpoint`, `AssetsBucket`, `DocumentsBucket`,
   `ApiAppRoleArn`, `EventsQueueUrl`, `WebSocketApiId`, `AnthropicSecretArn`.

### Props da stack (`AiraPlatformStackProps`)

| Prop | Obrigatória | Descrição |
| --- | --- | --- |
| `environment` | sim | `'staging'` ou `'prod'` |
| `costCenter` | sim | Centro de custo para tagging |
| `rdsInstanceType` | não | Tipo de instância do RDS |
| `rdsMultiAz` | não | Liga/desliga Multi-AZ no RDS |
| `enableCdkNag` | não | Default `true` — roda `AwsSolutionsChecks` |
| `githubConnectionArn`, `githubOwner`, `githubRepo` | não | Habilitam o pipeline |
| `kubeconfigSecretArn` | não | Secret do kubeconfig para deploy via kubectl |
| `sesEmailDomain` | não | Domínio verificado no SES |
| `webCertificateArn` | não | Certificado ACM (us-east-1) para CloudFront |

### Ambientes (`bin/aira.ts`)

- **`AiraPlatformStaging`** — ativo. `rdsInstanceType: t4g.small`, `rdsMultiAz: false`.
- **`AiraPlatformProd`** — comentado. Modelo: `t4g.large`, `rdsMultiAz: true`.

O `.env` da pasta do CDK é carregado por `dotenv` antes da síntese, fornecendo os IDs
da VPC importada (`AIRA_VPC_ID`, `AIRA_*_SUBNET_*_ID`, `AIRA_VPC_CIDR`).

---

## 5. Constructs em detalhe

### 5.1 Fundação

#### NetworkConstruct
- **Importa** a VPC existente (2 AZs: `us-east-1a` / `us-east-1b`) via variáveis `AIRA_*`. **Não** cria VPC, NAT ou endpoints.
- Cria **3 Security Groups** por tier:
  - **ALB** — ingresso HTTPS `tcp/443` de qualquer IP, egress livre.
  - **ECS** — ingresso apenas do ALB, egress livre.
  - **RDS** — ingresso `tcp/5432` apenas do SG do ECS, egress bloqueado.
- Expõe: `vpc`, `albSecurityGroup`, `ecsSecurityGroup`, `rdsSecurityGroup`.
- Supressão: `AwsSolutions-EC23` (ALB precisa aceitar 443 público).

#### RdsConstruct
- **`rds.DatabaseInstance`** — PostgreSQL **16.4**, instance type configurável (default `t4g.medium`), 100 GB com auto-scaling até 400 GB.
- Encryption KMS; backup 7 dias; Performance Insights; logs `postgresql` para CloudWatch; deletion protection; `removalPolicy: SNAPSHOT`; instance ID `aira-{environment}`.
- **`secretsmanager.Secret`** com **rotação automática de 30 dias** (hosted, single-user). Database name `aira`.
- **Staging:** `multiAz: false`. **Prod:** `multiAz: true`.
- Supressões: `AwsSolutions-RDS11` (porta 5432 padrão), `AwsSolutions-RDS3` (single-AZ intencional em staging).

#### S3BucketsConstruct
- **4 buckets** + **1 chave KMS** dedicada (com rotação). Todos: block public access, SSL obrigatório, `removalPolicy: RETAIN`.
  - **access-logs** (`aira-access-logs-{env}`) — encryption S3-managed, expira após **90 dias**, recebe os server access logs dos demais.
  - **assets** (`aira-assets-{env}`) — versionado, versões antigas → DEEP_ARCHIVE após **180 dias**.
  - **exports** (`aira-exports-{env}`) — versionado.
  - **backups** (`aira-backups-{env}`) — sem versionamento.
- Supressão: `AwsSolutions-S1` no bucket de logs (não loga para si mesmo).

#### DocumentsBucketConstruct
- **`aira-documents-{env}`** — encryption S3-managed (não usa a KMS dos demais), versionado, block public access, SSL obrigatório, `RETAIN`.
- Lifecycle: aborta multipart uploads incompletos após **1 dia**.
- Helpers de permissão usados pela `ApiAppRole`: `grantMultipartUpload()` e `grantListMultipartUploads()`.

#### SqsConstruct
- **2 filas + 2 DLQs**, todas com `SecureTransport` (DENY sem TLS):

  | Fila | Visibility timeout | Retenção | maxReceiveCount | Retenção DLQ |
  | --- | --- | --- | --- | --- |
  | `sqs-events-{env}` | 30s | 4 dias | 3 | 14 dias |
  | `sqs-ai-{env}` | 120s | 4 dias | 3 | 14 dias |

- Alarme CloudWatch por DLQ (se `alarmTopic` fornecido): dispara quando há mensagem visível.
- Expõe: `events`, `ai`, `dlqs`.

#### EcrConstruct
- **5 repositórios** `aira/{serviço}`: `api-gateway`, `api-app`, `api-auth`, `api-personas`, `keycloak`.
- Scan on push, encryption AES-256, `removalPolicy: RETAIN`.
- Lifecycle: remove imagens sem tag após 7 dias; mantém no máximo 10 imagens.

#### SecretsConstruct
- **3 secrets** (sem rotação automática — supressão `AwsSolutions-SMG4`):
  - `aira/{env}/anthropic-api-key` — preenchido manualmente.
  - `aira/{env}/keycloak/client-secret` — copiado do console Keycloak.
  - `aira/{env}/app/jwt-secret` — **auto-gerado** (64 chars, sem pontuação).

#### ElastiCacheConstruct
- **`elasticache.CfnReplicationGroup`** (L1) — Redis **7.1**, encryption at-rest + transit (TLS), auto minor upgrade. Subnet group + SG dedicados.
- SG: ingresso `tcp/6379` apenas do CIDR da VPC (pods K8s); egress bloqueado.

  | | Staging | Prod |
  | --- | --- | --- |
  | Nós | 1 | 2 |
  | Node type | cache.t4g.micro | cache.t4g.small |
  | Multi-AZ / failover | desligado | ligado |

- Outputs: `RedisEndpoint`, `RedisPort`.
- Supressões: `AwsSolutions-EC23/AEC4/AEC5/AEC6` (acesso restrito ao CIDR; Redis AUTH planejado para hardening).

### 5.2 Camada de aplicação

#### WebConstruct
- **S3** `aira-web-{env}` privado (block public access, SSL, `RETAIN`) + **CloudFront** com **Origin Access Control (OAC)**.
- CloudFront: `REDIRECT_TO_HTTPS`, cache `CACHING_OPTIMIZED`, compressão, TLS 1.2 (2021), logging em bucket centralizado. Erros 403/404 → `/index.html` 200 (suporte a SPA / React Router).
- Domínio customizado opcional (`certificateArn` + `domainNames`).
- Outputs: `DistributionUrl`, `WebBucketName`. Supressões: `AwsSolutions-CFR4/CFR1`.

#### LambdaConstruct
- **1 função**: `aira_ai_document_{env}` — Node.js 22.x, ARM_64 (Graviton), código em `infra/lambdas/ai-document`.
- Disparada por evento **`OBJECT_CREATED`** no bucket assets, filtrada pelo prefixo `tenant/`.
- Env var `VECTORIZE_ASSET_STATE_MACHINE_ARN` injetada pela stack; inicia a state machine `VectorizeAsset`.
- Supressões: `AwsSolutions-L1` (Node 22 ainda não reconhecido como latest pelo nag), `IAM4`, `IAM5`.

#### StepFunctionsConstruct
- **3 state machines**, cada uma definida por arquivo ASL em `infra/stepfunctions/`:
  - `aira-{env}-vectorize-asset` — pipeline RAG (parse → chunk → embed → upsert).
  - `aira-{env}-generate-synthetic-personas` — geração de personas sintéticas em batch.
  - `aira-{env}-run-research` — execução de pesquisas com fan-out de entrevistas.
- Cada uma: log group `/aws/states/aira-{env}/{machine}` (retenção 1 mês, `DESTROY`), log level `ALL`, X-Ray habilitado. Role de execução compartilhada com supressão `IAM5` (Logs/X-Ray exigem `resource:*`).

#### WebSocketApiConstruct
- **API Gateway WebSocket** (recursos L1): `aira-{env}-ws-api`, route selection `$request.body.action`.
- Rotas `$connect` / `$disconnect` / `$default` com integrações **MOCK** — a autenticação/roteamento real fica na camada de aplicação (K8s); rotas são stubs no MVP (`authorization: NONE`).
- Stage `ws` com auto-deploy, access logs em `/aws/aira/{env}/ws-api-access` (1 mês), métricas detalhadas.
- Outputs: `WebSocketUrl` (`wss://…/ws`), `WebSocketApiId`. Supressões: `AwsSolutions-APIG4/APIG1`.

#### SesConstruct
- **`ConfigurationSet`** `aira-{env}-ses` (suppression `BOUNCES_AND_COMPLAINTS`, TLS `REQUIRE`).
- **SNS topic** `aira-{env}-ses-bounces` para bounces/complaints (TLS enforçado).
- **`EmailIdentity`** de domínio **opcional** — criado só se `sesEmailDomain` for informado (verificação do domínio é manual).

### 5.3 CI/CD e observabilidade

#### PipelineConstruct (condicional)
- **6 CodePipelines** + CodeBuild + bucket de artefatos `aira-pipeline-artifacts-{env}` (`DESTROY`, auto-delete). Source via GitHub (CodeStar connection, branch `main`).
  - **4 APIs** (`api-gateway`, `api-app`, `api-auth`, `api-personas`): build Docker ARM64 → push ECR (`:$COMMIT` e `:latest`) → deploy `kubectl set image` + `rollout status`.
  - **web**: Node 20 + pnpm → `pnpm --filter web build` → `aws s3 sync` + invalidação CloudFront (`/index.html`, `/assets/*`).
  - **lambdas**: Node 20 → zip + `aws lambda update-function-code` para `websocket-dispatcher`, `ai-document`, `websocket-authorizer` (nomes `aira_{name}_{env}`).
- Role do CodeBuild com permissões para ECR token, push/pull, leitura do secret do kubeconfig, S3 do web, invalidação CF e `lambda:UpdateFunctionCode`. Supressões: `S1`, `IAM5`.

#### ObservabilityConstruct
- **Log groups** `/aws/aira/{env}/{service}` (default: `api-gateway`, `api-app`, `api-ia`, `upload-api`; retenção 1 mês).
- **X-Ray sampling rule** `aira-{env}-default` (10% fixed rate, reservoir 1).
- **SNS ops topic** `aira-{env}-ops-alerts` (TLS enforçado).
- **Alarmes**: conexões do RDS (> 80, 2 períodos) e falhas de Step Functions (> 0, 1 período).
- **CloudWatch Dashboard** `aira-{env}-overview` em 3 linhas: HTTP API (requests, latência p50/p99, 4xx/5xx); SQS + Step Functions (mensagens visíveis, DLQs, execuções); Lambda + RDS (invocações, erros, conexões).

#### ApiAppRole (na stack)
- IAM role `aira-api-app-{env}` (assumida por EC2/pods K8s) com: multipart no bucket de documentos, `SendMessages` em events/ai, leitura dos secrets Anthropic/Keycloak e do secret do RDS.
- Supressão `AwsSolutions-IAM5` para o wildcard `bucket/*` necessário às operações de objeto S3.

---

## 6. Fluxos principais

### 6.1 Ingestão de documento → vetorização (RAG)

```mermaid
sequenceDiagram
    participant App as Pods api-app (K8s)
    participant S3 as Bucket assets
    participant L as Lambda aira_ai_document
    participant SFN as Step Function VectorizeAsset

    App->>S3: upload (multipart) sob tenant/...
    S3-->>L: evento OBJECT_CREATED (prefixo tenant/)
    L->>SFN: StartExecution (ARN via env var)
    SFN->>SFN: parse → chunk → embed → upsert
```

### 6.2 Deploy contínuo (quando o pipeline está habilitado)

```mermaid
sequenceDiagram
    participant GH as GitHub (CodeStar)
    participant CP as CodePipeline
    participant CB as CodeBuild
    participant ECR as ECR
    participant K8s as Kubernetes (EC2)

    GH-->>CP: push em main
    CP->>CB: source + build
    CB->>ECR: docker push :$COMMIT / :latest
    CB->>K8s: kubectl set image + rollout status
```

---

## 7. Convenções de nomenclatura

| Recurso | Padrão | Exemplo (prod) |
| --- | --- | --- |
| RDS instance | `aira-{env}` | `aira-prod` |
| Buckets S3 | `aira-{tipo}-{env}` | `aira-assets-prod` |
| ECR repos | `aira/{serviço}` | `aira/api-gateway` |
| Filas SQS | `sqs-{tipo}-{env}` (`-dlq`) | `sqs-events-prod` |
| Lambda | `aira_{serviço}_{env}` | `aira_ai_document_prod` |
| Step Functions | `aira-{env}-{máquina}` | `aira-prod-vectorize-asset` |
| CodePipelines | `aira-{env}-{serviço}` | `aira-prod-api-app` |
| Log groups | `/aws/aira/{env}/{serviço}` | `/aws/aira/prod/api-app` |
| WebSocket API | `aira-{env}-ws-api` | `aira-prod-ws-api` |
| SNS topics | `aira-{env}-{propósito}` | `aira-prod-ops-alerts` |

---

## 8. Diferenças staging × prod

| Aspecto | Staging | Prod |
| --- | --- | --- |
| RDS Multi-AZ | não | sim |
| RDS instance type | `t4g.small` (no `bin`) | `t4g.large` (modelo comentado) |
| Redis nós / node type | 1 × `t4g.micro` | 2 × `t4g.small` |
| Redis Multi-AZ / failover | desligado | ligado |
| Pipeline / deploy de prod | automático em staging | requer aprovação manual (environment `prod` no GitHub) |
| Demais recursos | idênticos | idênticos |

---

## 9. Segurança e compliance

- **cdk-nag** trata violações como erro no `synth`; exceções intencionais são
  registradas via `NagSuppressions` com justificativa inline.
- **Criptografia**: S3 (KMS com rotação), RDS (KMS), Redis (TLS + at-rest), SES (TLS
  obrigatório), SQS (SecureTransport). TLS forçado em SNS topics.
- **Isolamento de rede**: RDS só aceita do SG do ECS; Redis só aceita do CIDR da VPC;
  ambos em subnets privadas. ALB exposto apenas em HTTPS 443.
- **Secrets**: RDS com rotação automática (30 dias); Anthropic/Keycloak/JWT geridos
  manualmente (JWT auto-gerado na criação).
- **Tags obrigatórias** em todos os recursos: `Project=aira`, `Environment`,
  `ManagedBy=cdk`, `CostCenter`, `aira-v2=true`.
- **Sem mudanças manuais no console** após o go-live.

---

## 10. Referências

- Código: [`infra/cdk/`](../infra/cdk/)
- Deploy e comandos: [`infra/cdk/README.md`](../infra/cdk/README.md)
- ASLs das Step Functions: `infra/stepfunctions/`
- Código das Lambdas: `infra/lambdas/`
- Pipeline CI: [`.github/workflows/cdk.yml`](../.github/workflows/cdk.yml)
- Manifests K8s: [`infra/k8s/`](../infra/k8s/) · CI GitLab: [`.gitlab-ci.yml`](../.gitlab-ci.yml)
- Histórico de correções/migrações de deploy: [`modificacoes-deploy-cdk.md`](./modificacoes-deploy-cdk.md)

---

## 11. EKS (Kubernetes gerenciado) — `AiraEksStaging`

A partir de 2026-05-30, o Kubernetes é **Amazon EKS provisionado via CDK**, numa stack
**separada** da `AiraPlatformStack` (não a altera). Arquivos:
`infra/cdk/bin/eks.ts` + `infra/cdk/lib/eks-stack.ts`.

- **Cluster** (L1 `CfnCluster`) **Kubernetes 1.33**, importando a **mesma VPC** do `.env`.
  `AuthenticationMode=API` (access entries — sem `aws-auth` configmap), endpoint
  público+privado, logging do control plane, `bootstrapClusterCreatorAdminPermissions`.
- **Managed node group** ARM64 (`AL2023_ARM_64_STANDARD`), **t4g.medium SPOT** nas subnets
  privadas (scaling 1/1/2) — alinhado às imagens Graviton publicadas no ECR.
- **Addons gerenciados**: `coredns`, `kube-proxy`, `vpc-cni`, `aws-ebs-csi-driver`.
- **IRSA**: OIDC provider + roles por service account —
  `aira/api-app` (acesso a S3 documents / SQS / Secrets, equivalente EKS da `ApiAppRole`)
  e `kube-system/ebs-csi-controller-sa` (EBS CSI).
- **Access entries de admin**: `CfnAccessEntry` (prop `clusterAdminArns`) concede
  `AmazonEKSClusterAdminPolicy` aos operadores humanos. **Necessário** porque o
  `bootstrapClusterCreatorAdminPermissions` dá admin ao **role do CloudFormation/CDK**
  (o creator real), não ao `user`/role que roda o `kubectl`.
- **AWS Load Balancer Controller**: role IRSA (`iam_policy.json` oficial do upstream) no
  CDK; o controller é instalado por **Helm** (`eks/aws-load-balancer-controller`, v3.3.0)
  no service account `kube-system/aws-load-balancer-controller`. Expõe o `api-gateway` via
  **Ingress → ALB internet-facing** (subnets públicas tagueadas `kubernetes.io/role/elb=1`).
- **Fluent Bit → CloudWatch**: role IRSA (`FluentBitRole`, CloudWatch Logs) no CDK +
  DaemonSet `aws-for-fluent-bit` (Helm). O EKS **não** encaminha logs de pod por padrão;
  o Fluent Bit envia o stdout dos pods para `/aws/aira/staging/eks/<namespace>` (stream
  `<pod>.<container>`). Sem ele, os log groups do `ObservabilityConstruct` (desenhados para
  EC2/ECS) ficam vazios.
- **L1** de propósito: evita o `kubectlLayer`/`KubectlProvider` do L2 `eks.Cluster`. O
  deploy das cargas é por `kubectl` (manifests em `infra/k8s/`) e CI (`.gitlab-ci.yml`).

Por que **L1 + access entries**: criar o cluster sem que o CDK precise rodar `kubectl`
(sem Lambda KubectlProvider) e sem gerenciar o `aws-auth` configmap.

**Estado operacional (2026-05-30):** cluster, node group, addons, IRSA, LB Controller e
**ALB ativo** roteando ao `api-gateway`. Pods `api-gateway` e `api-personas` **Running**;
`api-app` (precisa do Prisma client no stage *runner* da imagem), `api-auth` (faltam env
`GOOGLE_CLIENT_ID`/`SES_SMTP_*`) e `keycloak` (config de DB) dependem de **fixes de
app/imagem**, não de infra. Manifests aplicados de `infra/k8s/`; secret `aira-db` (creds do
RDS) criado via `kubectl` (fora do git).

> **Gotcha do `kubectl` local:** o `aws-cli` 2.5.4 emite o token em `client.authentication.k8s.io/v1alpha1`,
> rejeitado pelo `kubectl` 1.34. Solução: atualizar o `aws-cli`, **ou** um wrapper que
> reescreve a saída do `eks get-token` para `v1beta1` (apontado no `exec.command` do
> `~/.kube/config`).

Comandos:
```bash
cd infra/cdk
cdk --app "npx ts-node --prefer-ts-exts bin/eks.ts" deploy AiraEksStaging
aws eks update-kubeconfig --name aira-staging --region us-east-1
```

> A `AiraPlatformStack` ainda contém a `ApiAppRole` (assumida por EC2), do design
> anterior. Com EKS/IRSA, os pods usam a role IRSA do EKS; a `ApiAppRole` fica vestigial
> (pode ser removida num passo futuro).

---

## 12. Tarefas da próxima etapa

> Estado atual (2026-05-30): infra periférica (`AiraPlatformStaging`) e cluster EKS
> (`AiraEksStaging` — cluster + node group + addons + IRSA) **deployados**; imagens dos 5
> serviços **no ECR** (ARM64, Node 24.16); frontend **buildado e publicado** no CloudFront.
> Falta colocar as **cargas no cluster** e fechar os pontos abaixo.

### A. Subir as cargas no EKS — ✅ infra concluída (2026-05-30)
- [x] **A1 — ConfigMap + Secret**: `aira-config` (endpoints RDS/Redis) aplicado; secret
  `aira-db` (creds reais do RDS) criado via `kubectl` (fora do git). *Valores fake de
  Anthropic/Keycloak ainda em B1.*
- [x] **A2 — Apply inicial**: `kubectl apply -f infra/k8s/` aplicado (namespace, SA, 5
  Deployments/Services, ConfigMap, Ingress). Wrapper de token resolveu o `v1alpha1`.
- [x] **A3 — Ingress / exposição**: AWS LB Controller (Helm + IRSA) instalado; **ALB ativo**
  roteando ao `api-gateway`.
- [x] **A4 — Pods (app)**: **5/5 Running** (`api-gateway`, `api-app`, `api-auth`,
  `api-personas`, `keycloak`). `api-app`/keycloak conectam no RDS (SG via D6). Keycloak no
  schema dedicado `keycloak` do DB `aira`. Realm `aira` importado (OIDC HTTP 200).

### B. Dados / secrets reais
- [ ] **B1 — Secrets reais**: substituir os valores **fake** de `aira/staging/anthropic-api-key`
  e `aira/staging/keycloak/client-secret` (`aws secretsmanager put-secret-value`).
- [ ] **B2 — Migrations do RDS**: schema + extensões `pgcrypto`/`uuid-ossp`, rodadas **de
  dentro da VPC** (bastion ou um Job no próprio EKS). *Bloqueado fora da VPC.*

### C. CI/CD (GitLab)
- [ ] **C1 — Variáveis de CI**: configurar `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` (ou OIDC
  do GitLab) + `AWS_DEFAULT_REGION` no projeto GitLab (protegidas/masked).
- [ ] **C2 — Runners**: garantir runner com Docker (buildx/QEMU p/ arm64) e acesso a ECR/EKS.
- [ ] **C3 — Validar pipeline**: push em `main` dispara `.gitlab-ci.yml` (build→ECR + `kubectl set image`).

### D. Limpeza pós-migração para EKS
- [ ] **D1 — Remover `ApiAppRole`** vestigial da `AiraPlatformStack` (substituída pela IRSA do EKS).
- [ ] **D2 — Remover/arquivar o `PipelineConstruct`** (GitHub CodeStar) — não se aplica ao GitLab.
- [ ] **D3 — Dar `roleName` fixo** à `ApiAppIrsaRole` (hoje auto-gerado) para o ARN no
  service account ser estável entre recriações da stack.
- [x] **D4 — Fix da imagem `api-app`** *(feito, commit 3527eee)*: o stage *runner* agora
  instala `openssl`, copia o schema e roda `prisma generate` (CLI é devDep, fora do `--prod`).
  Pod `api-app` sobe. `DATABASE_URL` adicionado ao secret `aira-db` (criado via kubectl).
- [x] **D5 — Keycloak + api-auth configurados** *(feito, commit 07ba165)*: keycloak no RDS
  (`KC_DB_SCHEMA=keycloak`), realm importado, SES SMTP (IAM user `aira-ses-smtp-staging`),
  Google client_id. Secrets sensíveis no Secret `aira-kc` (kubectl, fora do git).
  Admin Keycloak: `admin` / (no Secret `aira-kc`, key `KC_ADMIN_PASSWORD`).
- [x] **D7 — Frontend Google SSO end-to-end** *(feito, commit bfa781d)*: resolvido o
  *mixed content* roteando a **API pelo próprio CloudFront** — behavior `/api/*` → origin
  ALB (HTTP) com CloudFront Function que **strip** o `/api` (gateway roteia em root); SPA
  via Function (não errorResponses, p/ não mascarar erros da API). **Mesma origem ⇒ sem
  CORS.** Frontend rebuildado com `VITE_GOOGLE_CLIENT_ID` + `VITE_API_URL=https://<cf>/api`.
  Gateway com URLs upstream (`API_AUTH_URL` etc.) → services k8s. Validado: `GET /`=200 e
  `POST /api/auth/google/verify`=401 `INVALID_GOOGLE_TOKEN` (cadeia completa OK).
  > A prop `apiAlbDomain` do WebConstruct vem de `AIRA_API_ALB_DOMAIN` no deploy do platform
  > stack — **exportar essa env** (DNS do ALB) ao rodar `cdk deploy AiraPlatformStaging`,
  > senão o behavior `/api/*` some. Codificar o DNS do ALB de forma estável é um follow-up.
  > **Fix pós-D7 (502 no login com token Google válido):** a validação original só exercitou
  > `POST /api/auth/google/verify`=401 com token *falso* (1º passo), nunca o caminho de sucesso.
  > Com token **válido** o fluxo (`GoogleVerifyUseCase`) percorre 5 passos e falhava em dois,
  > ambos corrigidos:
  > - **(causa primária) 4º passo `provisionUser` → api-app 500.** O RDS subiu **sem as tabelas**
  >   (Prisma `migrate deploy` nunca rodou no schema `public`): `The table public.tenants does not
  >   exist`. O api-app retornava 500, empacotado como `GOOGLE_PROVISIONING_ERROR` (502).
  >   Fix: migrations aplicadas + Job durável `infra/k8s/05-migrate-job.yaml`.
  > - **(latente) 5º passo `exchangeTokenForUser` → token exchange no Keycloak.** Falharia com
  >   `SSO_EXCHANGE_ERROR` (502): a feature `token-exchange` não estava ativa em runtime (o
  >   `start-dev` refaz o auto-build e descarta o `KC_FEATURES` bakeado no Dockerfile → declarada
  >   como env em `infra/k8s/keycloak.yaml`) e faltava a role `impersonation` no
  >   `service-account-aira-auth` (`realm-aira.json` + reconciliada no realm vivo via Admin API).
  > Validado e2e: `POST /api/auth/google/verify` com token real → **200** com access+refresh token.
  > Ver `docs/keycloak-setup.md` (troubleshooting "502 SSO_EXCHANGE_ERROR").
- [x] **D8 — SES SMTP codificado no CDK** *(feito, commit 8675241)*: o `SesConstruct` cria o
  IAM user `aira-<env>-ses-smtp` (`ses:SendRawEmail`) + um Lambda custom resource que gera a
  access key, deriva a senha SMTP (HMAC SigV4) e grava em `aira/<env>/ses-smtp` (Secrets
  Manager) — a secret key nunca aparece no CloudFormation. IAM user imperativo removido.
  *(Follow-up: usar External Secrets/CSI para o k8s puxar `aira/<env>/ses-smtp` direto, em
  vez do sync manual no Secret `aira-kc`.)*
- [x] **D6 — Regra de SG RDS↔EKS codificada** *(feito, commit 497ffc7)*: `CfnSecurityGroupIngress`
  na `AiraEksStack` (prop `rdsSecurityGroupId`, default via `AIRA_RDS_SG_ID`) libera `5432`
  no SG do RDS a partir do cluster SG do EKS. Sem mais drift.

### E. Produção
- [ ] **E1 — Rede prod**: `AiraNetworkProd` (descomentar em `bin/network.ts`, 1 NAT por AZ).
- [ ] **E2 — Plataforma prod**: `AiraPlatformProd` (multi-AZ, instâncias maiores) — aplicar os
  mesmos fixes já validados.
- [ ] **E3 — EKS prod**: `AiraEksProd` (node group maior, possivelmente ON_DEMAND, endpoint privado).

### F. Hardening
- [ ] **F1 — WAF** no CloudFront (`AwsSolutions-CFR2`).
- [ ] **F2 — Redis AUTH** (hoje só TLS + restrição por CIDR).
- [ ] **F3 — Domínio + ACM** (`webCertificateArn`) e **SES** fora do sandbox (`sesEmailDomain`).
- [ ] **F4 — Code-splitting do web** (chunks > 500 kB: `SettingsView` ~984 kB, `index` ~1,5 MB).

### G. Versionamento
- [ ] **G1 — Push** da `feat/admin` + abrir MR no GitLab (`gitlab.mjv.com.br/mjv-aira/aira-plataform`).
</content>
</invoke>
