# Recursos AWS — Aira Platform

> Documento gerado a partir dos constructs CDK em `infra/cdk/lib/`.
> Os nomes de recursos seguem o padrão `aira-{env}` onde `{env}` é `staging` ou `prod`.
> Todos os recursos são taggeados com: `Project=aira`, `Environment`, `ManagedBy=cdk`, `CostCenter`, `aira-v2=true`.

---

## Visão Geral

| Serviço AWS | Quantidade | Propósito |
|---|---|---|
| VPC + Subnets + NAT Gateways | 1 VPC, 3 NAT | Isolamento de rede, conectividade privada |
| Security Groups | 3 | Controle de tráfego entre camadas |
| VPC Endpoints | 3 | Acesso privado a S3, SQS, Secrets Manager |
| RDS PostgreSQL | 1 instância | Banco de dados principal (Multi-AZ) |
| ElastiCache Redis | 1 cluster | Cache de sessão e pub/sub |
| S3 Buckets | 7 | Assets, documentos, logs, web, CI/CD |
| KMS Keys | 1 | Criptografia dos buckets de dados |
| SQS Queues | 6 (3 + 3 DLQs) | Mensageria assíncrona entre serviços |
| Lambda Functions | 1 | AI Document (trigger S3 → Step Functions) |
| Step Functions | 3 | Vetorização RAG, Personas, Pesquisa |
| API Gateway WebSocket | 1 | Comunicação em tempo real |
| CloudFront Distribution | 1 | CDN para a SPA |
| ECR Repositories | 5 | Imagens Docker dos serviços |
| Secrets Manager | 4 | Credenciais e chaves de API |
| SES ConfigurationSet | 1 | Envio de e-mail transacional |
| SNS Topics | 3 | Alertas de ops, bounces SES |
| CodePipelines | 6 | CI/CD por serviço |
| CodeBuild Projects | 6 | Build Docker, deploy K8s/Lambda/S3 |
| CloudWatch Log Groups | 15+ | Logs de todos os serviços |
| CloudWatch Alarms | 5+ | RDS, Step Functions, SQS DLQs |
| CloudWatch Dashboard | 1 | Visão geral de saúde da plataforma |
| X-Ray Sampling Rule | 1 | Rastreamento distribuído |
| IAM Roles | 3+ | api-app, Step Functions, CodeBuild |

---

## 1. Rede (VPC)

**Construct:** `infra/cdk/lib/network-construct.ts`

### VPC

| Recurso | Nome | Configuração |
|---|---|---|
| VPC | `aira-{env}-vpc` | CIDR: `10.0.0.0/16`, 3 Availability Zones |
| Subnets públicas | `aira-{env}-vpc/PublicSubnet{1,2,3}` | Máscara `/24`, uma por AZ |
| Subnets privadas | `aira-{env}-vpc/PrivateSubnet{1,2,3}` | Máscara `/24`, uma por AZ |
| NAT Gateways | — | 3 (um por AZ), nas subnets públicas |
| Internet Gateway | — | Anexado à VPC |
| VPC Flow Logs | `/aws/aira/{env}/vpc-flow-logs` | Destino: CloudWatch Logs, retenção 30 dias |

### Security Groups

| Security Group | Regras de Entrada | Regras de Saída | Uso |
|---|---|---|---|
| `sg-alb` | TCP 443 de `0.0.0.0/0` | Sem restrição | Balanceador de carga / ingress Kubernetes |
| `sg-ecs` | Todo TCP do `sg-alb` | Sem restrição | Pods Kubernetes / containers |
| `sg-rds` | TCP 5432 do `sg-ecs` | Nenhuma | RDS PostgreSQL |
| `sg-redis` | TCP 6379 do CIDR da VPC | Nenhuma | ElastiCache Redis |

### VPC Endpoints

| Endpoint | Tipo | Serviço | Security Group |
|---|---|---|---|
| S3 Gateway | Gateway | `com.amazonaws.{region}.s3` | — (política de rota) |
| SQS Interface | Interface | `com.amazonaws.{region}.sqs` | `sg-ecs` |
| Secrets Manager Interface | Interface | `com.amazonaws.{region}.secretsmanager` | `sg-ecs` |

---

## 2. Banco de Dados (RDS PostgreSQL)

**Construct:** `infra/cdk/lib/rds-construct.ts`

| Atributo | Staging | Prod |
|---|---|---|
| Identificador | `aira-staging` | `aira-prod` |
| Engine | PostgreSQL 16.4 | PostgreSQL 16.4 |
| Tipo de instância | `db.t4g.medium` | `db.t4g.large` |
| Storage inicial | 100 GB | 100 GB |
| Auto-scaling storage | Até 400 GB | Até 400 GB |
| Multi-AZ | Sim | Sim |
| Criptografia | KMS (gerenciada pelo RDS) | KMS (gerenciada pelo RDS) |
| Backup retention | 7 dias | 7 dias |
| Janela de backup | 03:00–04:00 UTC | 03:00–04:00 UTC |
| Janela de manutenção | Segunda 04:00–05:00 UTC | Segunda 04:00–05:00 UTC |
| Performance Insights | Habilitado | Habilitado |
| CloudWatch Logs | `postgresql` exportado | `postgresql` exportado |
| Deletion protection | Habilitado | Habilitado |
| Removal policy | SNAPSHOT | SNAPSHOT |
| Database | `aira` | `aira` |
| Usuário admin | `aira_admin` | `aira_admin` |

**Credenciais:** Gerenciadas automaticamente pelo Secrets Manager em `aira/{env}/rds/master` com rotação a cada 30 dias.

### Justificativa da Configuração

1. **PostgreSQL é obrigatório**: o schema usa Row-Level Security (RLS) para isolamento multi-tenant no nível do banco — nenhum outro serviço AWS oferece isso nativamente.
2. **Multi-AZ em produção**: failover automático em menos de 60 segundos sem intervenção humana — WebSocket e pipelines de IA não toleram downtime.
3. **`db.t4g.large` (Graviton 2)**: ARM64 é ~20% mais barato que t3 equivalente e suporta a concorrência de múltiplos pods K8s com pool de conexões Prisma.
4. **100 GB + autoscale até 400 GB**: `upload_parts` cresce com cada tenant ativo; autoscale evita travamento total por disco cheio sem intervenção manual.
5. **KMS + rotação de credenciais a cada 30 dias**: elimina credenciais estáticas (vetor de ataque frequente) com rotação automática e sem downtime via Secrets Manager.
6. **Subnets privadas + `sg-rds` restrito**: RDS sem IP público, aceita conexão TCP 5432 apenas dos pods da aplicação — superfície de ataque mínima.
7. **7 dias de backup (PITR)**: cobre bugs de migration descobertos dias depois do deploy; janela 03h–04h UTC = menor tráfego no Brasil.
8. **Deletion protection + `RemovalPolicy.SNAPSHOT`**: impede exclusão acidental do banco em produção — dado de cliente perdido é irreversível.
9. **Performance Insights**: diagnóstico de queries lentas e lock contention sem acesso SSH, gratuito por 7 dias de retenção.
10. **Staging enxuto (`db.t4g.small` Single-AZ)**: 73% mais barato que a configuração de médio porte — downtime aceitável em não-produção.

---

## 3. Cache (ElastiCache Redis)

**Construct:** `infra/cdk/lib/elasticache-construct.ts`

| Atributo | Staging | Prod |
|---|---|---|
| Engine | Redis 7.1 | Redis 7.1 |
| Tipo de nó | `cache.t4g.micro` | `cache.t4g.small` |
| Número de nós | 1 | 2 (Multi-AZ) |
| Failover automático | Não | Sim |
| Subnet group | `aira-staging-redis` | `aira-prod-redis` |
| Subnets | Privadas da VPC | Privadas da VPC |
| Encryption at-rest | Sim | Sim |
| Encryption in-transit | Sim | Sim |
| Auto minor version upgrade | Sim | Sim |

**Porta:** 6379 (acesso restrito ao CIDR da VPC via security group)

---

## 4. Armazenamento (S3)

**Constructs:** `s3-buckets-construct.ts`, `documents-bucket-construct.ts`, `web-construct.ts`, `pipeline-construct.ts`

Todos os buckets têm `BlockPublicAccess` total habilitado e exigem SSL (política de bucket).

### Buckets de Dados

| Bucket | Criptografia | Versionamento | Lifecycle | Removal |
|---|---|---|---|---|
| `aira-access-logs-{env}` | S3-Managed | Não | Expirar objetos após 90 dias | RETAIN |
| `aira-assets-{env}` | KMS (`alias/aira-{env}-s3`) | Sim | Versões antigas → DEEP_ARCHIVE após 180 dias | RETAIN |
| `aira-exports-{env}` | KMS (`alias/aira-{env}-s3`) | Sim | — | RETAIN |
| `aira-backups-{env}` | KMS (`alias/aira-{env}-s3`) | Não | — | RETAIN |
| `aira-documents-{env}` | S3-Managed (chave isolada) | Sim | Abort multipart uploads incompletos após 1 dia | RETAIN |

### Bucket Web (SPA)

| Bucket | Configuração |
|---|---|
| `aira-web-{env}` | Privado, sem versionamento, servido exclusivamente via CloudFront OAC. Removal: RETAIN |

### Bucket de Artefatos CI/CD

| Bucket | Configuração |
|---|---|
| `aira-pipeline-artifacts-{env}` | Privado, auto-delete objects habilitado. Removal: DESTROY |

### KMS Key

| Recurso | Alias | Uso |
|---|---|---|
| KMS Key | `alias/aira-{env}-s3` | Criptografia de `assets`, `exports`, `backups`. Rotação de chave habilitada. Removal: RETAIN |

---

## 5. Mensageria (SQS)

**Construct:** `infra/cdk/lib/sqs-construct.ts`

Todas as filas exigem TLS (DENY `aws:SecureTransport = false` via resource policy).

| Fila | Visibility Timeout | Retention | DLQ | Max Receive Count |
|---|---|---|---|---|
| `sqs-events-{env}` | 30 s | 4 dias | `sqs-events-{env}-dlq` | 3 |
| `sqs-ai-{env}` | 120 s | 4 dias | `sqs-ai-{env}-dlq` | 3 |
| `sqs-websocket-dispatch-{env}` | 30 s | 4 dias | `sqs-websocket-dispatch-{env}-dlq` | 3 |
| `sqs-events-{env}-dlq` | — | 14 dias | — | — |
| `sqs-ai-{env}-dlq` | — | 14 dias | — | — |
| `sqs-websocket-dispatch-{env}-dlq` | — | 14 dias | — | — |

**Alarmes:** Um alarme CloudWatch por DLQ — dispara quando `NumberOfMessagesVisible > 0`.

---

## 6. Computação Serverless (Lambda)

**Construct:** `infra/cdk/lib/lambda-construct.ts`

Todas as funções: Node.js 20.x, arquitetura ARM64, código em `infra/lambdas/{nome}/`.

| Função | Trigger | Variáveis de Ambiente | Permissões |
|---|---|---|---|
| `aira_ai_document_{env}` | S3 `aira-assets-{env}` (prefixo `tenant/`, evento `OBJECT_CREATED`) | `VECTORIZE_ASSET_STATE_MACHINE_ARN` | Step Functions StartExecution, S3 GetObject |

---

## 7. Orquestração (Step Functions)

**Construct:** `infra/cdk/lib/step-functions-construct.ts`

| State Machine | Nome | ASL | Log Group | Finalidade |
|---|---|---|---|---|
| VectorizeAsset | `aira-{env}-vectorize-asset` | `infra/stepfunctions/vectorize-asset.asl.json` | `/aws/states/aira-{env}/vectorize-asset` | Pipeline RAG: parse → chunk → embed → store |
| GenerateSyntheticPersonas | `aira-{env}-generate-synthetic-personas` | `infra/stepfunctions/generate-synthetic-personas.asl.json` | `/aws/states/aira-{env}/generate-synthetic-personas` | Geração de personas com LLM |
| RunResearch | `aira-{env}-run-research` | `infra/stepfunctions/run-research.asl.json` | `/aws/states/aira-{env}/run-research` | Pesquisa de mercado automatizada |

**Configuração comum:**
- X-Ray tracing habilitado
- Log level: ERROR
- Retention dos log groups: 30 dias (RemovalPolicy: DESTROY)
- IAM Role compartilhada: `aira-{env}-sfn-execution`

---

## 8. API Gateway (WebSocket)

**Construct:** `infra/cdk/lib/websocket-api-construct.ts`

| Atributo | Valor |
|---|---|
| Nome | `aira-{env}-ws-api` |
| Protocolo | WEBSOCKET |
| Route selection expression | `$request.body.action` |
| Stage | `ws` (auto-deploy) |
| Access logs | `/aws/aira/{env}/ws-api-access` (retenção 30 dias) |
| Logging level | INFO |
| Detailed metrics | Habilitado |

### Rotas

| Rota | Tipo de integração | Authorizer |
|---|---|---|
| `$connect` | MOCK (`{"statusCode":200}`) | CUSTOM — `aira-{env}-ws-authorizer` (REQUEST, token via querystring `?token=`) |
| `$disconnect` | MOCK (`{"statusCode":200}`) | NONE |
| `$default` | MOCK (`{"statusCode":200}`) | NONE |

**URL WebSocket:** `wss://{api-id}.execute-api.{region}.amazonaws.com/ws`

---

## 9. Frontend (CloudFront + S3)

**Construct:** `infra/cdk/lib/web-construct.ts`

| Atributo | Configuração |
|---|---|
| Origem | S3 `aira-web-{env}` via OAC (Origin Access Control) |
| TLS mínimo | TLS 1.2 |
| Viewer protocol | Redirect HTTP → HTTPS |
| Domínio customizado | Opcional (prop `certificateArn` em us-east-1) |
| Cache behavior padrão | `CACHING_OPTIMIZED` (managed policy) |
| Error pages | 403/404 → `/index.html` (HTTP 200) — suporte a React Router |
| Access logs | Bucket `aira-access-logs-{env}`, prefixo `web/` |
| Compress | Habilitado |

---

## 10. Containers (ECR)

**Construct:** `infra/cdk/lib/ecr-construct.ts`

| Repositório | Imagem | Porta |
|---|---|---|
| `aira/api-gateway` | Fastify BFF (TypeScript) | 3000 |
| `aira/api-app` | NestJS + Prisma (TypeScript) | 3001 |
| `aira/api-auth` | NestJS Auth (TypeScript) | 3002 |
| `aira/api-personas` | FastAPI (Python) | 8000 |

**Configuração comum:**
- Scan on push habilitado
- Criptografia: AES-256
- Lifecycle: manter 10 imagens mais recentes; remover untagged após 7 dias
- RemovalPolicy: RETAIN

---

## 11. Segredos (Secrets Manager)

**Constructs:** `infra/cdk/lib/secrets-construct.ts`, `infra/cdk/lib/rds-construct.ts`

| Secret | Configuração | Origem |
|---|---|---|
| `aira/{env}/anthropic-api-key` | Placeholder — requer configuração manual | Anthropic Console |
| `aira/{env}/app/jwt-secret` | Auto-gerado: 64 caracteres, sem pontuação | CDK (automático) |
| `aira/{env}/rds/master` | Auto-gerado: usuário `aira_admin` + senha aleatória | CDK — rotação automática a cada 30 dias |

> **Atenção:** O secret `anthropic-api-key` deve ser preenchido manualmente após o primeiro `cdk deploy`.

---

## 12. Email (SES)

**Construct:** `infra/cdk/lib/ses-construct.ts`

| Recurso | Nome | Configuração |
|---|---|---|
| ConfigurationSet | `aira-{env}-ses` | TLS obrigatório (`REQUIRE`), supressão de bounces e complaints |
| SNS Topic | `aira-{env}-ses-bounces` | Recebe notificações de bounce e complaint via SES event destination |
| EmailIdentity | (domínio fornecido) | **Opcional** — criado apenas se `sesEmailDomain` for passado na stack |

> O domínio de e-mail deve estar verificado no Route 53 antes do deploy da EmailIdentity.

---

## 13. CI/CD (CodePipeline + CodeBuild)

**Construct:** `infra/cdk/lib/pipeline-construct.ts`

> O bloco de Pipeline só é criado quando `githubConnectionArn`, `githubOwner`, `githubRepo` e `kubeconfigSecretArn` forem passados na stack.

### Bucket de Artefatos

| Recurso | Nome |
|---|---|
| S3 Bucket | `aira-pipeline-artifacts-{env}` |

### IAM Role Compartilhada

| Role | Principal | Permissões |
|---|---|---|
| `aira-codebuild-{env}` | `codebuild.amazonaws.com` | ECR GetAuthorizationToken, BatchGetImage, PutImage; Secrets Manager GetSecretValue; Lambda UpdateFunctionCode; CloudFront CreateInvalidation; S3 sync |

### CodeBuild Projects

| Project | Imagem | Modo privilegiado | O que faz |
|---|---|---|---|
| `aira-{env}-build-api-gateway` | `LinuxArmBuildImage AMAZON_LINUX_2_STANDARD_3_0` | Sim (Docker) | Build Docker → push ECR → `kubectl set image` |
| `aira-{env}-build-api-app` | `LinuxArmBuildImage AMAZON_LINUX_2_STANDARD_3_0` | Sim (Docker) | Build Docker → push ECR → `kubectl set image` |
| `aira-{env}-build-api-auth` | `LinuxArmBuildImage AMAZON_LINUX_2_STANDARD_3_0` | Sim (Docker) | Build Docker → push ECR → `kubectl set image` |
| `aira-{env}-build-api-personas` | `LinuxArmBuildImage AMAZON_LINUX_2_STANDARD_3_0` | Sim (Docker) | Build Docker → push ECR → `kubectl set image` |
| `aira-{env}-build-web` | `LinuxArmBuildImage AMAZON_LINUX_2_STANDARD_3_0` | Não | `pnpm build` Vite → `aws s3 sync` → `cloudfront create-invalidation` |
| `aira-{env}-build-lambdas` | `LinuxArmBuildImage AMAZON_LINUX_2_STANDARD_3_0` | Não | Build cada lambda → `aws lambda update-function-code` |

### CodePipelines

| Pipeline | Source (GitHub) | Stage Build+Deploy |
|---|---|---|
| `aira-{env}-api-gateway` | `apps/api-gateway/**` — branch `main` | CodeBuild `aira-{env}-build-api-gateway` |
| `aira-{env}-api-app` | `apps/api-app/**` — branch `main` | CodeBuild `aira-{env}-build-api-app` |
| `aira-{env}-api-auth` | `apps/api-auth/**` — branch `main` | CodeBuild `aira-{env}-build-api-auth` |
| `aira-{env}-api-personas` | `apps/api-personas-sinteticas-quali-legacy/**` — branch `main` | CodeBuild `aira-{env}-build-api-personas` |
| `aira-{env}-web` | `apps/web/**` — branch `main` | CodeBuild `aira-{env}-build-web` |
| `aira-{env}-lambdas` | `infra/lambdas/**` — branch `main` | CodeBuild `aira-{env}-build-lambdas` |

**GitHub Source:** CodeStar Connection (ARN fornecido via prop `githubConnectionArn`)

---

## 14. Observabilidade (CloudWatch + X-Ray + SNS)

**Construct:** `infra/cdk/lib/observability-construct.ts`

### Log Groups de Serviços

| Log Group | Retenção |
|---|---|
| `/aws/aira/{env}/api-gateway` | 30 dias |
| `/aws/aira/{env}/api-app` | 30 dias |
| `/aws/aira/{env}/api-ia` | 30 dias |
| `/aws/aira/{env}/upload-api` | 30 dias |
| `/aws/aira/{env}/vpc-flow-logs` | 30 dias |
| `/aws/aira/{env}/ws-api-access` | 30 dias |
| `/aws/states/aira-{env}/vectorize-asset` | 30 dias |
| `/aws/states/aira-{env}/generate-synthetic-personas` | 30 dias |
| `/aws/states/aira-{env}/run-research` | 30 dias |

### X-Ray

| Recurso | Nome | Configuração |
|---|---|---|
| Sampling Rule | `aira-{env}-default` | Priority: 1000, Fixed rate: 10%, Reservoir: 1 req/s |

### SNS Topics

| Topic | Nome | Uso |
|---|---|---|
| Ops Alerts | `aira-{env}-ops-alerts` | Destino de todos os alarmes CloudWatch |
| SES Bounces | `aira-{env}-ses-bounces` | Notificações de bounce/complaint de e-mail |

### Alarmes CloudWatch

| Alarme | Métrica | Threshold | Periodos | Ação |
|---|---|---|---|---|
| `aira-{env}-rds-connections-high` | `DatabaseConnections` (RDS) | > 80 | 2 × 5 min | SNS `ops-alerts` |
| `aira-{env}-sfn-failed-0` | `ExecutionsFailed` (VectorizeAsset) | > 0 | 1 × 5 min | SNS `ops-alerts` |
| `aira-{env}-sfn-failed-1` | `ExecutionsFailed` (GeneratePersonas) | > 0 | 1 × 5 min | SNS `ops-alerts` |
| `aira-{env}-sfn-failed-2` | `ExecutionsFailed` (RunResearch) | > 0 | 1 × 5 min | SNS `ops-alerts` |
| `aira-{env}-sqs-*-dlq` | `NumberOfMessagesVisible` (3 DLQs) | > 0 | 1 × 5 min | SNS `ops-alerts` |

### Dashboard

| Dashboard | Nome | Widgets |
|---|---|---|
| Overview | `aira-{env}-overview` | HTTP API (requests, latência p50/p99, erros 4xx/5xx), SQS visible messages, SQS DLQs, Step Functions execuções, Lambda invocações, Lambda erros, RDS connections |

---

## 15. IAM (Roles e Policies)

**Constructs:** `aira-platform-stack.ts`, `step-functions-construct.ts`, `pipeline-construct.ts`

| Role | Principal | Permissões Concedidas |
|---|---|---|
| `aira-api-app-{env}` | `ec2.amazonaws.com` | S3 documents (multipart upload + list), SQS events/ai (SendMessage), Secrets Manager (anthropic-api-key, rds/master — GetSecretValue) |
| `aira-{env}-sfn-execution` | `states.amazonaws.com` | CloudWatch Logs CreateLogDelivery, PutLogEvents; X-Ray PutTraceSegments |
| `aira-codebuild-{env}` | `codebuild.amazonaws.com` | ECR GetAuthorizationToken + BatchGetImage + PutImage; Secrets Manager GetSecretValue; Lambda UpdateFunctionCode; CloudFront CreateInvalidation; S3 sync (artifacts + web) |

**Policies inline geradas pelo CDK (grants):**
- Lambda AI Document → Step Functions `states:StartExecution` (VectorizeAsset)
- Lambda AI Document → S3 GetObject (`aira-assets-{env}`)

---

## Configuração Manual Pós-Deploy

Após o primeiro `cdk deploy`, os seguintes passos são necessários:

### 1. Anthropic API Key

```bash
aws secretsmanager put-secret-value \
  --secret-id "aira/{env}/anthropic-api-key" \
  --secret-string '{"api_key":"sk-ant-..."}'
```

### 2. Domínio SES (se `sesEmailDomain` for configurado)

- Verificar registros DNS (DKIM, DMARC) no Route 53
- Solicitar saída do sandbox SES via AWS Support (para produção)

### 3. GitHub CodeStar Connection

- Acessar AWS Developer Tools > Connections
- Completar o handshake OAuth com o GitHub (a conexão é criada pelo CDK, mas precisa ser aprovada manualmente)

### 4. Kubeconfig no Secrets Manager

```bash
aws secretsmanager put-secret-value \
  --secret-id "{kubeconfigSecretArn}" \
  --secret-string "$(cat ~/.kube/config)"
```

### 5. Certificado ACM para CloudFront (opcional)

- O certificado deve ser criado **na região `us-east-1`** (obrigatório para CloudFront)
- Passar o ARN via prop `webCertificateArn` na stack

---

## Variáveis de Ambiente dos Serviços

### api-app (NestJS)

| Variável | Valor / Fonte |
|---|---|
| `DATABASE_URL` | Secret `aira/{env}/rds/master` → connection string PostgreSQL |
| `REDIS_URL` | Endpoint ElastiCache Redis (port 6379) |
| `SQS_EVENTS_QUEUE_URL` | Output CDK `EventsQueueUrl` |
| `SQS_AI_QUEUE_URL` | URL da fila `sqs-ai-{env}` |
| `ANTHROPIC_API_KEY` | Secret `aira/{env}/anthropic-api-key` |
| `JWT_SECRET` | Secret `aira/{env}/app/jwt-secret` |
| `DOCUMENTS_BUCKET` | Output CDK `DocumentsBucket` |
| `ASSETS_BUCKET` | Output CDK `AssetsBucket` |

### api-gateway (Fastify BFF)

| Variável | Valor / Fonte |
|---|---|
| `API_APP_URL` | URL interna do serviço api-app (Kubernetes service) |
| `API_AUTH_URL` | URL interna do serviço api-auth |
| `WEBSOCKET_URL` | Output CDK `WebSocketUrl` |
| `JWT_SECRET` | Secret `aira/{env}/app/jwt-secret` |

### Lambdas

| Lambda | Variável | Fonte |
|---|---|---|
| `aira_ai_document_{env}` | `VECTORIZE_ASSET_STATE_MACHINE_ARN` | Injetado pelo stack após criação do Step Functions |

---

## Ambientes Disponíveis

| Parâmetro | Staging | Prod |
|---|---|---|
| `environment` | `staging` | `prod` |
| `costCenter` | `platform-staging` | `platform-prod` |
| Região | `us-east-1` | `us-east-1` |
| RDS instance type | `db.t4g.medium` | `db.t4g.large` |
| Redis node type | `cache.t4g.micro` (1 nó) | `cache.t4g.small` (2 nós, Multi-AZ) |

**Deploy:**
```bash
# Staging
pnpm --filter @aira/cdk cdk deploy AiraPlatformStaging

# Prod
pnpm --filter @aira/cdk cdk deploy AiraPlatformProd
```
