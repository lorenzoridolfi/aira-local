# Mapeamento de Recursos — Plataforma Aira

> Documento gerado em: 27/05/2026  
> Referência de aprovação: E-mail de solicitação formal enviado à diretoria  
> Referência de custo: AWS Pricing Calculator (exportado em 13/05/2026)

---

## Legenda

| Símbolo | Significado |
|---------|-------------|
| ✅ **APROVADO** | Recurso presente no e-mail de aprovação formal |
| 🔧 **IaC implementado** | Construct CDK já codificado em `infra/cdk/lib/` |
| ⚙️ **Dependência externa** | Requer provisionamento ou configuração fora do CDK |

---

## 1. Ambiente de Execução dos Serviços ✅ APROVADO — USD 73,00/mês

**Descrição aprovada:** Infraestrutura gerenciada para hospedar os serviços da plataforma com alta disponibilidade e escalabilidade conforme demanda.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `NetworkConstruct` 🔧 | `network-construct.ts` | VPC 3 AZs, CIDR 10.0.0.0/16, subnets públicas e privadas, NAT Gateway por AZ, VPC Flow Logs |
| `EcrConstruct` 🔧 | `ecr-construct.ts` | 5 repositórios ECR: `api-gateway`, `api-app`, `api-auth`, `api-personas`, `keycloak` |
| `SecretsConstruct` 🔧 | `secrets-construct.ts` | Secrets Manager: Anthropic API key, Keycloak client secret, JWT secret |
| VPC Endpoints 🔧 | `network-construct.ts` | Gateway endpoint S3, Interface endpoints SQS e Secrets Manager |

### Recursos Externos ao CDK

| Recurso | Tipo | Observação |
|---------|------|------------|
| Cluster Kubernetes | ⚙️ EC2 existente | Pods dos serviços (api-gateway, api-app, api-auth, api-personas, keycloak) |
| Kubeconfig Secret | ⚙️ Secrets Manager manual | ARN necessário para habilitar os pipelines de deploy CDK |
| Domínio / DNS | ⚙️ Route 53 / externo | Roteamento para o CloudFront e APIs |

**Constructs de suporte criados no CDK:**
- `IAM Role aira-api-app-{env}` — permissões para pods api-app: S3 multipart upload, SQS send, Secrets read

---

## 2. Banco de Dados Principal ✅ APROVADO — USD 48,00/mês

**Descrição aprovada:** Base de dados relacional e vetorial para armazenar todas as informações da plataforma com segurança e integridade.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `RdsConstruct` 🔧 | `rds-construct.ts` | PostgreSQL 16.4 Multi-AZ (prod) / Single-AZ (staging) |

**Detalhes técnicos do RDS:**
- **Engine:** PostgreSQL 16.4 (suporte nativo a `pgvector` — banco vetorial)
- **Instância staging:** `db.t4g.small`, Single-AZ
- **Instância prod:** `db.t4g.large`, Multi-AZ
- **Storage:** 100 GB inicial, autoscaling até 400 GB
- **Segurança:** criptografia em repouso (KMS), SSL obrigatório, subnet privada
- **Backup:** retenção 7 dias, janela 03:00–04:00 UTC
- **Credenciais:** rotação automática a cada 30 dias via Secrets Manager
- **Performance Insights:** habilitado
- **Logs:** exportação de logs PostgreSQL para CloudWatch

---

## 3. Monitoramento e Observabilidade ✅ APROVADO — USD 60,85/mês

**Descrição aprovada:** Ferramentas de monitoramento em tempo real, alertas automáticos e dashboards gerenciais.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `ObservabilityConstruct` 🔧 | `observability-construct.ts` | Pilha completa de observabilidade |

**Componentes:**
- **CloudWatch Log Groups:** `/aws/aira/{env}/api-gateway`, `/aws/aira/{env}/api-app`, `/aws/aira/{env}/api-ia`, `/aws/aira/{env}/upload-api` — retenção 30 dias
- **CloudWatch Dashboard:** `aira-{env}-overview` com métricas de HTTP API (requests, latência p50/p99, erros 4xx/5xx), SQS (mensagens visíveis, DLQs), Lambda (invocações, erros), RDS (conexões), Step Functions (execuções)
- **CloudWatch Alarms:**
  - `aira-{env}-rds-connections-high` — dispara quando conexões > 80
  - `aira-{env}-sfn-failed-{i}` — dispara em qualquer falha de Step Function
- **SNS Topic:** `aira-{env}-ops-alerts` — destino dos alarmes (TLS enforced)
- **X-Ray Sampling Rule:** `aira-{env}-default` — 10% de amostragem em todos os serviços
- **VPC Flow Logs:** `/aws/aira/{env}/vpc-flow-logs` — auditoria de tráfego de rede

---

## 4. Entrega do Sistema aos Usuários ✅ APROVADO — USD 20,50/mês

**Descrição aprovada:** Serviço de distribuição de conteúdo que garante entrega rápida e segura aos usuários.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `WebConstruct` 🔧 | `web-construct.ts` | S3 privado + CloudFront com OAC |
| `S3BucketsConstruct` 🔧 | `s3-buckets-construct.ts` | Buckets: assets, exports, backups, access-logs |

**Detalhes técnicos:**
- **S3 Bucket:** `aira-web-{env}` — privado, SSL enforced, sem acesso público, logs no bucket access-logs
- **CloudFront Distribution:** OAC (Origin Access Control), TLS 1.2+, compressão gzip habilitada
- **Cache Policy:** `CACHING_OPTIMIZED` para assets estáticos
- **SPA Routing:** 403/404 redirecionados para `index.html` (suporte ao React Router)
- **Domínio customizado:** suporte a ACM certificate (configurável via parâmetro `webCertificateArn`)
- **Logs CloudFront:** armazenados no bucket `access-logs` com prefixo `cloudfront/`

---

## 5. Motor de Inteligência Artificial ✅ APROVADO — Amazon Bedrock (pay-per-use)

**Descrição aprovada:** Amazon Bedrock para embeddings (Cohere Embed) e chatbot conversacional (Claude Haiku 4.5).

### Integração com o Projeto

| Componente | Modelo | Uso |
|------------|--------|-----|
| Embeddings de documentos | Cohere Embed | RAG pipeline — geração de vetores dos PDFs |
| Chatbot conversacional | Claude Haiku 4.5 | Interação com usuários no assistente Aira |

**Custos aprovados:**
- Cenário 1.000 consultas/mês: ~USD 0,006/mês (chatbot) + USD 0,10/1M tokens (embeddings)
- Bedrock Data Automation (extração PDF): USD 0,010 por página processada (se utilizado)

**Recursos IaC relacionados:**
- `SecretsConstruct` 🔧 — Anthropic API key armazenada no Secrets Manager (`aira/{env}/anthropic/api-key`)
- `StepFunctionsConstruct` 🔧 — State machine `VectorizeAsset` orquestra o pipeline RAG (parse → chunk → embed → upsert)
- `LambdaConstruct` 🔧 — `aira_ai_document_{env}` aciona o pipeline ao detectar upload no S3

> **Nota:** O Bedrock é um serviço gerenciado AWS, não requer IaC de provisionamento — apenas habilitação do modelo na conta AWS e configuração de permissões IAM.

---

## 6. Processamentos Automáticos e Integrações ✅ APROVADO — USD 14,07/mês

**Descrição aprovada:** Funções automatizadas para integrações com outros sistemas e processamentos sem servidores dedicados.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `LambdaConstruct` 🔧 | `lambda-construct.ts` | Lambda `aira_ai_document_{env}` — trigger S3 → Step Function |
| `StepFunctionsConstruct` 🔧 | `step-functions-construct.ts` | 3 state machines assíncronas |

**Lambdas:**
- `aira_ai_document_{env}` — Node.js 22 ARM64, trigger S3 `tenant/`, inicia VectorizeAsset
- `aira_websocket_dispatcher_{env}` — despacha eventos em tempo real via WebSocket API
- `aira_websocket_authorizer_{env}` — autoriza conexões WebSocket

**Step Functions:**
- `aira-{env}-vectorize-asset` — Pipeline RAG: parse PDF → chunk → embed (Cohere) → upsert pgvector
- `aira-{env}-generate-synthetic-personas` — Geração em batch de personas sintéticas
- `aira-{env}-run-research` — Execução de pesquisas com fan-out de entrevistas

---

## 7. Performance e Tempo de Resposta ✅ APROVADO — USD 11,68/mês

**Descrição aprovada:** Camada de cache para respostas rápidas e redução de sobrecarga do banco de dados.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `ElastiCacheConstruct` 🔧 | `elasticache-construct.ts` | Redis 7.1 em subnet privada |

**Detalhes técnicos:**
- **Engine:** Redis 7.1
- **Staging:** 1 nó `cache.t4g.micro`, Single-AZ
- **Prod:** 2 nós `cache.t4g.small`, Multi-AZ com failover automático
- **Segurança:** criptografia em repouso e em trânsito (TLS), acesso restrito ao CIDR da VPC (porta 6379)
- **Uso:** caching de sessões, dados temporários, redução de queries repetidas ao RDS

---

## 8. Filas de Processamento ✅ APROVADO — USD 5,10/mês

**Descrição aprovada:** Sistema de mensageria para processamento ordenado e seguro das requisições, mesmo em alta demanda.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `SqsConstruct` 🔧 | `sqs-construct.ts` | 2 filas principais + 2 DLQs |

**Filas:**
- `sqs-events-{env}` — eventos de domínio (visibility timeout 30s, retenção 4 dias, max 3 tentativas → DLQ)
- `sqs-ai-{env}` — processamento de IA (visibility timeout 120s, retenção 4 dias)
- `sqs-events-{env}-dlq` — dead letter queue de eventos (retenção 14 dias)
- `sqs-ai-{env}-dlq` — dead letter queue de IA (retenção 14 dias)

**Segurança:** todas as filas com política SecureTransport (TLS obrigatório), alarmes CloudWatch nas DLQs.

---

## 9. Ponto de Entrada das APIs e Armazenamento ✅ APROVADO — USD 2,23/mês

**Descrição aprovada:** Gateway seguro para APIs da plataforma e armazenamento de arquivos e documentos.

### Recursos IaC Implementados

| Construct | Arquivo | Descrição |
|-----------|---------|-----------|
| `WebSocketApiConstruct` 🔧 | `websocket-api-construct.ts` | API Gateway WebSocket (`aira-{env}-ws-api`) |
| `DocumentsBucketConstruct` 🔧 | `documents-bucket-construct.ts` | Bucket para uploads de documentos (multipart) |
| `S3BucketsConstruct` 🔧 | `s3-buckets-construct.ts` | Buckets: assets, exports, backups, access-logs |
| `SesConstruct` 🔧 | `ses-construct.ts` | SES para envio de e-mails transacionais |

**API Gateway WebSocket:**
- Protocolo WebSocket com rota por `$request.body.action`
- Rotas: `$connect`, `$disconnect`, `$default` (stubs MOCK para MVP; lógica no K8s)
- Logs de acesso habilitados, métricas detalhadas

**S3 Documentos:**
- Upload multipart para PDFs e documentos da plataforma
- Trigger S3 → Lambda → Step Function VectorizeAsset ao receber novos documentos

> **Nota:** O HTTP API Gateway (api-gateway-construct.ts) é o ponto de entrada REST das APIs — complementa o WebSocket e está incluído neste item de custo.

---

## Recursos Adicionais (Suporte e CI/CD)

Estes recursos são implementados no CDK mas não mapeados diretamente nos itens de custo do e-mail (custos incluídos nos itens acima ou sem custo adicional):

| Recurso | Construct | Observação |
|---------|-----------|------------|
| **CodePipeline** 🔧 | `pipeline-construct.ts` | 6 pipelines (api-gateway, api-app, api-auth, api-personas, web, lambdas) — CI/CD automático |
| **ECR** 🔧 | `ecr-construct.ts` | Registros de imagens Docker — custo incluído no item 1 |
| **SES** 🔧 | `ses-construct.ts` | E-mails transacionais (redefinição de senha, notificações) |
| **Secrets Manager** 🔧 | `secrets-construct.ts` | Chaves de API e segredos — custo incluído nos itens relevantes |

---

## Resumo Financeiro Aprovado

| Item | Recurso | Custo Mensal |
|------|---------|-------------|
| 1 | Ambiente de Execução (VPC + EC2 K8s + ECR) | USD 73,00 |
| 2 | Banco de Dados (RDS PostgreSQL + pgvector) | USD 48,00 |
| 3 | Monitoramento (CloudWatch + X-Ray + SNS) | USD 60,85 |
| 4 | Entrega (CloudFront + S3 Web) | USD 20,50 |
| 5 | Motor IA (Amazon Bedrock — pay-per-use) | variável* |
| 6 | Processamentos (Lambda + Step Functions) | USD 14,07 |
| 7 | Cache (ElastiCache Redis) | USD 11,68 |
| 8 | Filas (SQS) | USD 5,10 |
| 9 | APIs e Armazenamento (API Gateway + S3 docs) | USD 2,23 |
| **Total** | | **USD 235,43 + Bedrock*** |

*Bedrock: cenário 1.000 consultas/mês ≈ USD 0,006 + embeddings conforme volume de PDFs  
**Total aprovado (conforme e-mail):** USD 255,80/mês | USD 3.069,60/ano

---

## Status de Implementação IaC

| Construct | Status | Arquivo |
|-----------|--------|---------|
| NetworkConstruct | ✅ Implementado e testado | `network-construct.ts` |
| RdsConstruct | ✅ Implementado e testado | `rds-construct.ts` |
| S3BucketsConstruct | ✅ Implementado e testado | `s3-buckets-construct.ts` |
| DocumentsBucketConstruct | ✅ Implementado e testado | `documents-bucket-construct.ts` |
| SqsConstruct | ✅ Implementado e testado | `sqs-construct.ts` |
| EcrConstruct | ✅ Implementado e testado | `ecr-construct.ts` |
| SecretsConstruct | ✅ Implementado e testado | `secrets-construct.ts` |
| ElastiCacheConstruct | ✅ Implementado e testado | `elasticache-construct.ts` |
| WebConstruct | ✅ Implementado e testado | `web-construct.ts` |
| LambdaConstruct | ✅ Implementado e testado | `lambda-construct.ts` |
| StepFunctionsConstruct | ✅ Implementado e testado | `step-functions-construct.ts` |
| WebSocketApiConstruct | ✅ Implementado e testado | `websocket-api-construct.ts` |
| SesConstruct | ✅ Implementado e testado | `ses-construct.ts` |
| ObservabilityConstruct | ✅ Implementado e testado | `observability-construct.ts` |
| PipelineConstruct | ✅ Implementado e testado | `pipeline-construct.ts` |

**Todos os 15 constructs CDK estão implementados e cobertos por testes automatizados (16 testes passando).**
