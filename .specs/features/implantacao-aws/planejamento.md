# Plano de Implantação em Fases — Plataforma Aira

> Versão: 1.0  
> Data: 27/05/2026  
> Aprovação de recursos: E-mail formal enviado à diretoria (13/05/2026)  
> Referência de custo: AWS Pricing Calculator — USD 255,80/mês

---

## Visão Geral

A implantação da Plataforma Aira é organizada em **4 fases sequenciais**, priorizando:
1. A fundação de rede e dados antes de qualquer aplicação
2. A validação de cada camada antes de avançar
3. Zero downtime no ambiente de produção após o staging validado

```
FASE 1            FASE 2            FASE 3            FASE 4
Fundação    →   Aplicação     →   Serviços IA   →   Produção
(Infra base)    (CDN + CI/CD)     (Bedrock + SF)    (Go-live)
~1 semana       ~1 semana         ~1 semana          ~3 dias
```

**Premissas:**
- Cluster Kubernetes em EC2 já está provisionado ou será provisionado em paralelo pelo time de infra
- A conta AWS está disponível e o time de infra tem permissões para executar `cdk deploy`
- O código CDK em `infra/cdk/` está revisado e aprovado pelo time de infra antes do deploy
- Staging é validado antes de qualquer ação em produção

---

## FASE 1 — Fundação de Infraestrutura

**Duração estimada:** 3–5 dias úteis  
**Responsável:** Time de Infraestrutura AWS  
**Pré-requisito:** Conta AWS ativa, IAM com permissões CDK bootstrap

### Objetivo

Provisionar a espinha dorsal da plataforma: rede isolada, banco de dados, armazenamento, filas e segredos. Esta fase não tem impacto visível ao usuário — é a base sobre a qual tudo mais opera.

### Recursos Provisionados

| # | Recurso | Construct CDK | Custo alocado |
|---|---------|--------------|---------------|
| 1.1 | VPC 3 AZs + subnets + NAT Gateways | `NetworkConstruct` | incluso no item 1 |
| 1.2 | Security Groups (ALB, ECS/K8s, RDS) | `NetworkConstruct` | — |
| 1.3 | VPC Endpoints (S3, SQS, Secrets Manager) | `NetworkConstruct` | — |
| 1.4 | VPC Flow Logs (CloudWatch) | `NetworkConstruct` | incluso no item 3 |
| 1.5 | RDS PostgreSQL 16 (staging: t4g.small) | `RdsConstruct` | USD 48,00/mês |
| 1.6 | Secrets Manager (Anthropic key, Keycloak secret, JWT) | `SecretsConstruct` | — |
| 1.7 | S3 Buckets (assets, exports, backups, access-logs) | `S3BucketsConstruct` | incluso no item 9 |
| 1.8 | S3 Bucket documentos (upload multipart) | `DocumentsBucketConstruct` | incluso no item 9 |
| 1.9 | SQS Filas (events, ai) + DLQs | `SqsConstruct` | USD 5,10/mês |
| 1.10 | ECR Repositórios (5 imagens) | `EcrConstruct` | incluso no item 1 |
| 1.11 | IAM Role api-app (K8s pods) | `AiraPlatformStack` | — |

### Passos de Execução

```bash
# 1. Bootstrap CDK na conta (uma única vez)
cd infra/cdk
npx cdk bootstrap aws://ACCOUNT_ID/REGION

# 2. Deploy staging — apenas constructs da Fase 1
npx cdk deploy AiraPlatformStaging \
  --exclusively \
  --context deploy_phase=1

# Ou deploy completo (CDK cria na ordem correta por dependências)
npx cdk deploy AiraPlatformStaging
```

> **Nota:** O CDK resolve dependências automaticamente. O deploy completo da stack é seguro — constructs são criados na ordem correta. O time de infra pode validar o `cdk diff` antes do deploy para revisar todos os recursos.

### Critérios de Aceite da Fase 1

- [ ] VPC criada com 3 AZs, subnets públicas e privadas visíveis no console AWS
- [ ] RDS PostgreSQL acessível via endpoint interno (testar conexão de dentro da VPC)
- [ ] Secrets Manager com os 3 segredos provisionados (valores precisam ser preenchidos)
- [ ] Buckets S3 criados com bloqueio público ativo
- [ ] Filas SQS criadas e acessíveis
- [ ] Repositórios ECR criados e prontos para push de imagens
- [ ] VPC Endpoints ativos (S3 gateway, SQS e Secrets interface)

### Ações Manuais Requeridas (pós-deploy fase 1)

| Ação | Responsável | Prazo |
|------|-------------|-------|
| Preencher secret `aira/staging/anthropic/api-key` com chave real | Time de produto/dev | Antes da Fase 3 |
| Preencher secret `aira/staging/keycloak/client-secret` | Time de produto/dev | Antes da Fase 2 |
| Preencher secret `aira/staging/jwt/secret` | Time de produto/dev | Antes da Fase 2 |
| Instalar extensão `pgvector` no PostgreSQL | DBA / Time infra | Antes da Fase 3 |
| Executar migrations do banco de dados | Time de desenvolvimento | Antes da Fase 2 |

---

## FASE 2 — Camada de Aplicação e Entrega

**Duração estimada:** 3–5 dias úteis  
**Responsável:** Time de Infraestrutura AWS + Time de Desenvolvimento  
**Pré-requisito:** Fase 1 concluída e validada, imagens Docker buildadas e prontas para push

### Objetivo

Disponibilizar a interface web aos usuários, configurar o CDN, subir os containers no Kubernetes e ativar o pipeline de CI/CD para entregas automáticas.

### Recursos Provisionados

| # | Recurso | Construct CDK | Custo alocado |
|---|---------|--------------|---------------|
| 2.1 | S3 + CloudFront (SPA web) | `WebConstruct` | USD 20,50/mês |
| 2.2 | Redis ElastiCache (staging: t4g.micro) | `ElastiCacheConstruct` | USD 11,68/mês |
| 2.3 | API Gateway HTTP (REST APIs) | `api-gateway-construct` | incluso no item 9 |
| 2.4 | API Gateway WebSocket (tempo real) | `WebSocketApiConstruct` | incluso no item 9 |
| 2.5 | SES (ConfigurationSet + bounce topic) | `SesConstruct` | — |
| 2.6 | CodePipeline CI/CD (6 pipelines) | `PipelineConstruct` | — |
| 2.7 | Observabilidade (CloudWatch, X-Ray, SNS, Dashboards) | `ObservabilityConstruct` | USD 60,85/mês |

### Passos de Execução

```bash
# 1. Push das imagens Docker para o ECR
aws ecr get-login-password --region REGION | docker login --username AWS \
  --password-stdin ACCOUNT.dkr.ecr.REGION.amazonaws.com

docker push ACCOUNT.dkr.ecr.REGION.amazonaws.com/aira-api-gateway:latest
docker push ACCOUNT.dkr.ecr.REGION.amazonaws.com/aira-api-app:latest
docker push ACCOUNT.dkr.ecr.REGION.amazonaws.com/aira-api-auth:latest
docker push ACCOUNT.dkr.ecr.REGION.amazonaws.com/aira-api-personas:latest
docker push ACCOUNT.dkr.ecr.REGION.amazonaws.com/aira-keycloak:latest

# 2. Deploy dos manifests Kubernetes (fora do CDK — cluster EC2 existente)
kubectl apply -f docker/k8s/staging/

# 3. Deploy front-end para o S3 + invalidar CloudFront
pnpm run build --filter=web
aws s3 sync apps/web/dist s3://aira-web-staging --delete
aws cloudfront create-invalidation --distribution-id DIST_ID --paths "/*"

# 4. Configurar pipelines (requer GitHub connection ARN e kubeconfig secret ARN)
# Passar parâmetros no cdk deploy ou no bin/aira.ts
```

### Ações Manuais Requeridas (pós-deploy fase 2)

| Ação | Responsável | Prazo |
|------|-------------|-------|
| Criar CodeStar Connection com o GitHub | Time infra | Antes do pipeline |
| Salvar kubeconfig no Secrets Manager | Time infra | Antes do pipeline |
| Verificar domínio de e-mail no SES | Time infra | Antes do go-live |
| Solicitar saída do sandbox SES (produção) | Time infra | Antes do go-live |
| Configurar DNS para CloudFront (se domínio próprio) | Time infra | Antes do go-live |
| Provisionar certificado ACM (us-east-1) | Time infra | Antes do go-live |

### Critérios de Aceite da Fase 2

- [ ] Front-end acessível via URL do CloudFront (HTTPS)
- [ ] Redis acessível internamente pela aplicação
- [ ] API Gateway HTTP respondendo (health check dos containers K8s)
- [ ] WebSocket API conectando (teste com wscat ou Postman)
- [ ] Dashboard CloudWatch `aira-staging-overview` exibindo métricas
- [ ] Alarme SNS ops configurado (testar disparo manual)
- [ ] Login de usuário funcional (Keycloak + api-auth)

---

## FASE 3 — Inteligência Artificial e Processamentos Assíncronos

**Duração estimada:** 3–5 dias úteis  
**Responsável:** Time de Desenvolvimento + Time de Infraestrutura AWS  
**Pré-requisito:** Fase 2 concluída, extensão `pgvector` instalada no RDS, chave Anthropic/Bedrock preenchida

### Objetivo

Ativar o pipeline de IA: upload e vetorização de documentos, chatbot conversacional via Bedrock, processamentos assíncronos via Step Functions e filas SQS.

### Recursos Ativados

| # | Recurso | Construct CDK | Custo alocado |
|---|---------|--------------|---------------|
| 3.1 | Lambda `aira_ai_document` (trigger S3 → Step Functions) | `LambdaConstruct` | incluso no item 6 |
| 3.2 | Step Function VectorizeAsset (RAG pipeline) | `StepFunctionsConstruct` | incluso no item 6 |
| 3.3 | Step Function GeneratePersonas | `StepFunctionsConstruct` | incluso no item 6 |
| 3.4 | Step Function RunResearch | `StepFunctionsConstruct` | incluso no item 6 |
| 3.5 | Amazon Bedrock — Cohere Embed + Claude Haiku 4.5 | Serviço gerenciado | pay-per-use |

### Passos de Execução

```bash
# 1. Habilitar modelos no Amazon Bedrock (console AWS)
# - Cohere Embed (para embeddings)
# - Claude Haiku 4.5 (para chatbot)
# Caminho: AWS Console → Bedrock → Model access → Request access

# 2. Instalar pgvector no PostgreSQL (via migration ou psql)
# Conectar ao RDS e executar:
# CREATE EXTENSION IF NOT EXISTS vector;

# 3. Executar migrations do banco (adicionar tabelas vetoriais)
# pnpm run db:migrate --filter=api-app

# 4. Atualizar ASLs das Step Functions com lógica real
# (Atualmente são stubs em infra/stepfunctions/*.asl.json)
# Após atualizar os JSONs, fazer redeploy:
npx cdk deploy AiraPlatformStaging --exclusively StepFunctions

# 5. Testar pipeline completo:
# Upload de PDF → Lambda dispara → VectorizeAsset executa → pgvector atualizado
# Mensagem no chat → API app → Bedrock Claude Haiku → resposta
```

### Ações Manuais Requeridas

| Ação | Responsável | Prazo |
|------|-------------|-------|
| Solicitar acesso aos modelos Bedrock na conta AWS | Time infra | Antes do deploy |
| Instalar `pgvector` no RDS staging | DBA / Time infra | Antes do deploy |
| Finalizar ASLs das Step Functions (lógica real) | Time de desenvolvimento | Antes do deploy |
| Validar custo Bedrock com testes de carga leve | Time de desenvolvimento | Após deploy |

### Critérios de Aceite da Fase 3

- [ ] Upload de PDF aciona Lambda (verificar CloudWatch logs `aira_ai_document_staging`)
- [ ] Step Function VectorizeAsset executa com sucesso (sem falhas no dashboard)
- [ ] Embeddings persistidos no pgvector (consulta SQL de validação)
- [ ] Chatbot responde via API com Claude Haiku 4.5
- [ ] Filas SQS processando mensagens sem DLQ acumulando
- [ ] X-Ray mostrando traces end-to-end do pipeline de IA

---

## FASE 4 — Go-live em Produção

**Duração estimada:** 2–3 dias úteis  
**Responsável:** Time de Infraestrutura AWS + Tech Lead  
**Pré-requisito:** Staging 100% validado nas fases 1, 2 e 3; aprovação do responsável técnico

### Objetivo

Replicar a infraestrutura validada em staging para o ambiente de produção, com configurações de alta disponibilidade (Multi-AZ, Redis com failover) e domínio real configurado.

### Diferenças Produção vs Staging

| Recurso | Staging | Produção |
|---------|---------|----------|
| RDS | `t4g.small`, Single-AZ | `t4g.large`, Multi-AZ |
| Redis | `t4g.micro`, 1 nó | `t4g.small`, 2 nós + failover |
| CloudFront | URL `*.cloudfront.net` | Domínio customizado + ACM |
| SES | Sandbox | Produção (saída de sandbox solicitada) |
| RDS `deletionProtection` | `true` | `true` |
| RDS `removalPolicy` | `SNAPSHOT` | `SNAPSHOT` |

### Passos de Execução

```bash
# 1. Criar certificado ACM em us-east-1 para o domínio de produção
# (via console AWS ou CLI — deve ser validado via DNS antes do deploy)

# 2. Deploy de produção
npx cdk deploy AiraPlatformProd \
  --context webCertificateArn=arn:aws:acm:us-east-1:...:certificate/... \
  --context sesEmailDomain=aira.seudominio.com.br

# 3. Push de imagens de produção para ECR
docker push ACCOUNT.dkr.ecr.REGION.amazonaws.com/aira-api-gateway:prod
# (repetir para todos os serviços)

# 4. Deploy K8s em produção
kubectl apply -f docker/k8s/prod/

# 5. Deploy front-end produção
aws s3 sync apps/web/dist s3://aira-web-prod --delete
aws cloudfront create-invalidation --distribution-id DIST_ID_PROD --paths "/*"

# 6. Configurar DNS para apontar para CloudFront de produção
# CNAME: aira.seudominio.com.br → dist_id.cloudfront.net
```

### Critérios de Aceite da Fase 4 (Go-live)

- [ ] Domínio de produção acessível via HTTPS com certificado válido
- [ ] Login de usuário funcional em produção
- [ ] Upload de documento e vetorização funcionando
- [ ] Chatbot IA respondendo em produção
- [ ] Multi-AZ do RDS confirmado no console
- [ ] Redis com 2 nós e failover habilitado
- [ ] Alarmes CloudWatch ativos e destinatários do SNS configurados
- [ ] Pipeline CI/CD disparando commits em `main` para produção
- [ ] Rollback testado (deploy de versão anterior via pipeline)

---

## Cronograma Resumido

```
Semana 1        Semana 2        Semana 3        Semana 4
┌─────────────┐ ┌─────────────┐ ┌─────────────┐ ┌──────────┐
│   FASE 1    │ │   FASE 2    │ │   FASE 3    │ │  FASE 4  │
│  Fundação   │ │  Aplicação  │ │    IA + SF  │ │ Produção │
│             │ │             │ │             │ │          │
│ VPC, RDS,   │ │ CloudFront, │ │ Bedrock,    │ │ Deploy   │
│ S3, SQS,    │ │ Redis, K8s, │ │ Lambda,     │ │ prod,    │
│ ECR,        │ │ API GW,     │ │ Step Func., │ │ DNS,     │
│ Secrets     │ │ Obs., CI/CD │ │ pgvector    │ │ go-live  │
└─────────────┘ └─────────────┘ └─────────────┘ └──────────┘
     ~5 dias         ~5 dias         ~5 dias         ~3 dias
```

**Prazo total estimado: 3–4 semanas** (a partir do início do provisionamento pelo time de infra)

---

## Dependências Críticas entre Fases

```
FASE 1 (Fundação)
  ├── VPC + subnets → obrigatório para RDS, Redis, Lambda (VPC)
  ├── RDS → obrigatório para deploy dos containers (migrations)
  ├── Secrets Manager → obrigatório para containers rodarem
  └── ECR → obrigatório para push de imagens (Fase 2)

FASE 2 (Aplicação)
  ├── ECR com imagens → deploy K8s
  ├── Redis → api-app (cache de sessão)
  ├── API GW HTTP → containers K8s respondendo
  └── CloudFront → front-end acessível

FASE 3 (IA)
  ├── pgvector instalado → VectorizeAsset funciona
  ├── Bedrock habilitado → Lambda + chatbot
  └── Secrets Anthropic → Lambda + api-app

FASE 4 (Produção)
  └── Staging 100% validado em todas as fases anteriores
```

---

## Riscos e Mitigações

| Risco | Probabilidade | Impacto | Mitigação |
|-------|--------------|---------|-----------|
| Permissões IAM insuficientes para CDK deploy | Média | Alto | Revisar IAM role antes do deploy; usar `cdk diff` para antecipar |
| Tempo de provisão RDS Multi-AZ > estimado | Baixa | Médio | Iniciar Fase 1 mais cedo; Multi-AZ só em produção |
| Acesso Bedrock negado / em análise | Média | Alto | Solicitar acesso aos modelos com antecedência de 3–5 dias úteis |
| ASLs das Step Functions (stubs) não finalizadas | Alta | Médio | Desenvolvimento deve priorizar finalização antes da Fase 3 |
| SES em sandbox bloqueia e-mails | Alta | Médio | Solicitar saída do sandbox imediatamente após Fase 2 |
| kubeconfig secret não disponível para pipelines | Média | Médio | Time infra provisionar e compartilhar ARN antes da Fase 2 |

---

## Contatos e Responsabilidades

| Área | Responsabilidade | Fases |
|------|-----------------|-------|
| Time de Infraestrutura AWS | CDK deploy, IAM, VPC, RDS, DNS, SES | Todas |
| Time de Desenvolvimento | Migrations, imagens Docker, ASLs, front-end build | 1, 2, 3 |
| DBA | pgvector, tuning RDS, rotação de credenciais | 1, 3 |
| Tech Lead / Responsável Técnico | Aprovação go-live, validação pós-deploy | 4 |

---

## Referências

- Documento de Recursos: `.specs/features/implantacao-aws/recursos.md`
- CDK Stack principal: `infra/cdk/lib/aira-platform-stack.ts`
- CDK bin (ambientes): `infra/cdk/bin/aira.ts`
- AWS Pricing Calculator: https://calculator.aws/#/estimate?id=ecd46ead0ed959cd197b7619087fba87be6353d9
