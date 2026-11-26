# Chamado de Solicitação — Time de Infraestrutura
## Implantação da Plataforma Aira na AWS

> **Tipo:** Provisionamento de Infraestrutura + Validação de IaC  
> **Prioridade:** Alta  
> **Data de abertura:** 27/05/2026  
> **Solicitante:** Time de Desenvolvimento — Plataforma Aira

---

## Contexto e Histórico de Aprovação

Em **13 de maio de 2026**, foi enviado e-mail formal à diretoria solicitando aprovação para provisionamento dos recursos AWS necessários à implantação da Plataforma Aira. O e-mail detalhou 9 categorias de recursos com custo mensal estimado de **USD 255,80/mês** (USD 3.069,60/ano), com custo de implantação (upfront) de **USD 0,00**, calculado com base na **Calculadora Oficial AWS** (exportada em 13/05/2026).

A aprovação formal foi concedida. Com base nisso, abrimos este chamado solicitando ao time de infraestrutura:

1. **Estimativa de prazo** para início e conclusão do provisionamento
2. **Execução do deploy CDK** da infraestrutura já implementada como código (IaC)
3. **Validação técnica** dos constructs CDK antes do deploy

---

## Solicitação 1 — Estimativa de Prazo

Precisamos de uma estimativa para as seguintes entregas:

| Entrega | Descrição | Prazo esperado |
|---------|-----------|----------------|
| Acesso à conta AWS | Credenciais / IAM role com permissões para CDK deploy | ? |
| CDK Bootstrap | Execução do bootstrap na conta/região alvo | ? |
| Deploy Fase 1 (Fundação) | VPC, RDS, S3, SQS, ECR, Secrets | ? |
| Deploy Fase 2 (Aplicação) | CloudFront, Redis, API GW, Observabilidade | ? |
| Deploy Fase 3 (IA) | Lambda, Step Functions (+ habilitar Bedrock) | ? |
| Deploy Fase 4 (Produção) | Réplica de produção com Multi-AZ | ? |

> Solicitamos que o time de infra preencha as datas estimadas acima e retorne até **[DATA]** para que o time de desenvolvimento possa alinhar o cronograma de entrega dos artefatos dependentes (imagens Docker, migrations, ASLs das Step Functions).

**Dependências que o time de desenvolvimento já está preparando:**
- Imagens Docker (api-gateway, api-app, api-auth, api-personas, keycloak)
- Migrations do banco de dados
- Build do front-end web
- ASLs das Step Functions (pipeline RAG de IA)

---

## Solicitação 2 — Validação dos Recursos IaC

O time de desenvolvimento implementou toda a infraestrutura da plataforma como código usando **AWS CDK (TypeScript)**. O código está em `infra/cdk/` no repositório e cobre **100% dos recursos aprovados**.

**Solicitamos que o time de infraestrutura:**

- [ ] Revisar e validar os constructs CDK listados abaixo
- [ ] Confirmar que os recursos estão alinhados com as políticas e padrões da empresa
- [ ] Identificar eventuais ajustes antes do deploy (IAM, tagging, naming conventions, etc.)
- [ ] Confirmar a região AWS onde será feito o deploy
- [ ] Confirmar o Account ID para o bootstrap CDK

---

## Recursos IaC Implementados — Lista Completa

Todos os constructs abaixo estão implementados, testados (16 testes automatizados passando) e prontos para `cdk deploy`.

### Fundação (Fase 1)

| Construct | Arquivo | Recursos criados |
|-----------|---------|-----------------|
| `NetworkConstruct` | `infra/cdk/lib/network-construct.ts` | VPC (10.0.0.0/16, 3 AZs), subnets públicas/privadas, 3 NAT Gateways, Security Groups (ALB/K8s/RDS), VPC Endpoints (S3 gateway, SQS interface, Secrets interface), VPC Flow Logs |
| `RdsConstruct` | `infra/cdk/lib/rds-construct.ts` | PostgreSQL 16.4, staging: `t4g.small` Single-AZ / prod: `t4g.large` Multi-AZ, 100 GB storage (autoscaling até 400 GB), criptografia KMS, backup 7 dias, rotação automática de credenciais 30 dias, Performance Insights, logs CloudWatch |
| `S3BucketsConstruct` | `infra/cdk/lib/s3-buckets-construct.ts` | Buckets: `aira-assets-{env}`, `aira-exports-{env}`, `aira-backups-{env}`, `aira-access-logs-{env}` — todos com BlockPublicAccess e SSL enforced |
| `DocumentsBucketConstruct` | `infra/cdk/lib/documents-bucket-construct.ts` | Bucket `aira-documents-{env}` para upload multipart de PDFs, trigger S3 → Lambda |
| `SqsConstruct` | `infra/cdk/lib/sqs-construct.ts` | Filas: `sqs-events-{env}`, `sqs-ai-{env}` + DLQs dedicadas, retenção 4 dias (DLQ 14 dias), TLS enforced via resource policy |
| `EcrConstruct` | `infra/cdk/lib/ecr-construct.ts` | 5 repositórios: `aira-api-gateway`, `aira-api-app`, `aira-api-auth`, `aira-api-personas`, `aira-keycloak` |
| `SecretsConstruct` | `infra/cdk/lib/secrets-construct.ts` | Secrets Manager: `aira/{env}/anthropic/api-key`, `aira/{env}/keycloak/client-secret`, `aira/{env}/jwt/secret` |

### Aplicação (Fase 2)

| Construct | Arquivo | Recursos criados |
|-----------|---------|-----------------|
| `ElastiCacheConstruct` | `infra/cdk/lib/elasticache-construct.ts` | Redis 7.1, staging: `cache.t4g.micro` (1 nó) / prod: `cache.t4g.small` (2 nós, Multi-AZ, failover automático), TLS em trânsito e repouso, subnet privada |
| `WebConstruct` | `infra/cdk/lib/web-construct.ts` | S3 privado (`aira-web-{env}`) + CloudFront Distribution com OAC, TLS 1.2+, HTTPS redirect, cache otimizado, SPA routing (404→index.html), suporte a domínio customizado + ACM |
| `SesConstruct` | `infra/cdk/lib/ses-construct.ts` | SES ConfigurationSet, SNS topic para bounce/complaints, EmailIdentity opcional (domínio verificado) |
| `WebSocketApiConstruct` | `infra/cdk/lib/websocket-api-construct.ts` | API Gateway WebSocket (`aira-{env}-ws-api`), rotas `$connect`/`$disconnect`/`$default`, logs de acesso, métricas detalhadas |
| `api-gateway-construct` | `infra/cdk/lib/api-gateway-construct.ts` | API Gateway HTTP v2 (`aira-{env}-http-api`), throttling, CORS configurado |
| `ObservabilityConstruct` | `infra/cdk/lib/observability-construct.ts` | Log Groups por serviço (`/aws/aira/{env}/...`), X-Ray sampling rule (10%), SNS ops topic (`aira-{env}-ops-alerts`), CloudWatch Dashboard (`aira-{env}-overview`) com métricas API/RDS/SQS/Lambda/StepFunctions, alarmes RDS connections + Step Functions failures |
| `PipelineConstruct` | `infra/cdk/lib/pipeline-construct.ts` | 6 CodePipelines (api-gateway, api-app, api-auth, api-personas, web, lambdas) — CI/CD automático via GitHub connection + deploy K8s via kubeconfig |

### Inteligência Artificial e Processamentos (Fase 3)

| Construct | Arquivo | Recursos criados |
|-----------|---------|-----------------|
| `LambdaConstruct` | `infra/cdk/lib/lambda-construct.ts` | Lambda `aira_ai_document_{env}` (Node.js 22, ARM64), trigger S3 `tenant/` → inicia Step Function VectorizeAsset |
| `StepFunctionsConstruct` | `infra/cdk/lib/step-functions-construct.ts` | 3 State Machines: `aira-{env}-vectorize-asset` (pipeline RAG: parse→chunk→embed→upsert pgvector), `aira-{env}-generate-synthetic-personas`, `aira-{env}-run-research`. IAM role dedicada, logs CloudWatch, X-Ray tracing |

> **Nota sobre Bedrock:** Amazon Bedrock (Cohere Embed + Claude Haiku 4.5) não requer IaC de provisionamento — é um serviço gerenciado. Necessário apenas **habilitar o acesso aos modelos na conta AWS** (AWS Console → Bedrock → Model access).

### IAM e Segurança

| Recurso | Arquivo | Descrição |
|---------|---------|-----------|
| IAM Role `aira-api-app-{env}` | `aira-platform-stack.ts` | Role para pods K8s (api-app): S3 multipart upload, SQS send, Secrets Manager read |
| cdk-nag compliance | Todos os constructs | Todos os constructs passam pelo `AwsSolutionsChecks` com supressões justificadas |

---

## Parâmetros Necessários para o Deploy

O time de infra precisará informar os seguintes valores antes do deploy completo:

| Parâmetro | Onde usar | Status |
|-----------|-----------|--------|
| `CDK_DEFAULT_ACCOUNT` (Account ID AWS) | `infra/cdk/bin/aira.ts` | ⏳ Aguardando infra |
| `CDK_DEFAULT_REGION` (região AWS) | `infra/cdk/bin/aira.ts` | ⏳ Aguardando infra |
| `githubConnectionArn` (CodeStar Connection) | `PipelineConstruct` | ⏳ Aguardando infra |
| `kubeconfigSecretArn` (Secrets Manager ARN) | `PipelineConstruct` | ⏳ Aguardando infra |
| `webCertificateArn` (ACM us-east-1) | `WebConstruct` | ⏳ Aguardando infra |
| `sesEmailDomain` (domínio SES) | `SesConstruct` | ⏳ Aguardando infra |

> Os pipelines de CI/CD só são criados se `githubConnectionArn`, `githubOwner`, `githubRepo` e `kubeconfigSecretArn` forem fornecidos. O deploy funciona sem eles (recursos core são provisionados normalmente).

---

## Ações Adicionais Requeridas do Time de Infra

Além do deploy CDK, solicitamos as seguintes ações que não fazem parte do código IaC:

| # | Ação | Prioridade | Fase |
|---|------|-----------|------|
| 1 | Habilitar modelos Bedrock na conta: **Cohere Embed** e **Claude Haiku 4.5** (AWS Console → Bedrock → Model access) | Alta | Fase 3 |
| 2 | Instalar extensão `pgvector` no PostgreSQL RDS após Fase 1 | Alta | Fase 1→3 |
| 3 | Criar CodeStar Connection com o GitHub (para CI/CD) | Média | Fase 2 |
| 4 | Solicitar saída do sandbox SES (para e-mails em produção) | Média | Fase 2 |
| 5 | Provisionar certificado ACM em `us-east-1` para o domínio web | Média | Fase 2/4 |
| 6 | Configurar DNS (Route 53 ou externo) para apontar ao CloudFront | Média | Fase 4 |
| 7 | Adicionar destinatários de alerta ao SNS topic `aira-{env}-ops-alerts` | Baixa | Fase 2 |

---

## Como Executar o Deploy CDK

```bash
# Pré-requisito: Node.js 22+ e AWS CLI configurado
cd infra/cdk
npm install   # ou pnpm install

# Visualizar o que será criado (sem deploy)
npx cdk diff AiraPlatformStaging

# Deploy staging
npx cdk deploy AiraPlatformStaging

# Deploy produção (após staging validado)
npx cdk deploy AiraPlatformProd

# Executar testes CDK (verificar que os constructs estão corretos)
npm test
# Resultado esperado: 16 testes passando
```

---

## Fases do Plano de Implantação (Resumo)

Para referência completa, ver `.specs/features/implantacao-aws/planejamento.md`.

| Fase | Conteúdo | Duração | Entregável |
|------|----------|---------|-----------|
| **Fase 1 — Fundação** | VPC, RDS, S3, SQS, ECR, Secrets | ~5 dias úteis | Infraestrutura base provisionada |
| **Fase 2 — Aplicação** | CloudFront, Redis, API GW, Obs., CI/CD | ~5 dias úteis | Plataforma acessível (sem IA) |
| **Fase 3 — IA** | Lambda, Step Functions, Bedrock | ~5 dias úteis | IA funcional em staging |
| **Fase 4 — Produção** | Réplica prod com Multi-AZ, DNS, go-live | ~3 dias úteis | Plataforma em produção |
| **Total** | | **~18 dias úteis (~4 semanas)** | |

---

## Referências Técnicas

| Documento | Local |
|-----------|-------|
| Mapeamento completo de recursos | `.specs/features/implantacao-aws/recursos.md` |
| Plano detalhado de implantação | `.specs/features/implantacao-aws/planejamento.md` |
| CDK Stack principal | `infra/cdk/lib/aira-platform-stack.ts` |
| CDK bin (ambientes staging/prod) | `infra/cdk/bin/aira.ts` |
| Testes CDK | `infra/cdk/test/aira-platform-stack.test.ts` |
| AWS Pricing Calculator | https://calculator.aws/#/estimate?id=ecd46ead0ed959cd197b7619087fba87be6353d9 |

---

## Custo Aprovado (Referência)

| Descrição | Valor |
|-----------|-------|
| Custo mensal estimado | USD 255,80 |
| Custo anual estimado | USD 3.069,60 |
| Custo de implantação (upfront) | USD 0,00 |
| Base de cálculo | AWS Pricing Calculator, exportado em 13/05/2026 |

---

*Documento gerado em 27/05/2026 pelo time de desenvolvimento — Plataforma Aira.*  
*Em caso de dúvidas técnicas sobre os constructs CDK, entrar em contato com o Tech Lead da plataforma.*
