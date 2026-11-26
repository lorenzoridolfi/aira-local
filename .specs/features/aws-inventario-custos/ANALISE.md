# Análise da conta AWS da AIRA — recursos, configuração e custo

> **Conta:** `546494700342` · **Região:** `us-east-1` (outras regiões só têm a VPC default, custo 0)
> **Acesso:** SSO `AWSReservedSSO_AIRA-DEV` (somente leitura) via perfil `aws_aira_plataform`
> **Coleta:** 2026-09-29 · **Stack IaC:** CloudFormation/CDK `AiraPlatformDevStack` (+ `CDKToolkit`)
> **Moeda:** USD, preço on-demand us-east-1. "Custo/mês" = 30 dias na configuração atual,
> conferido com o Cost Explorer (CE). Impostos à parte (ver §1).

---

## 1. Resumo executivo

| Mês | Total faturado (com imposto) | Imposto |
|-----|-----------------------------:|--------:|
| 2026-05 | 8,32 | 0,00 |
| 2026-06 | 219,42 | 25,95 |
| 2026-07 | 455,60 | 53,85 |
| 2026-08 | **410,58** | 48,55 |
| 2026-09 (até 28/09) | 312,40 | 37,14 |
| **2026-09 (previsão CE)** | **333,28** | — |

- **Custo recorrente atual: ~US$ 305/mês antes de impostos, ~US$ 345/mês com impostos** (o item
  `Tax` é ~13,4% da fatura).
- A queda de jul→set vem do **`aira-dev-work-hours-controller`** (desde 10/08): as 6 tasks ECS
  rodam ~16 h por dia útil e param no fim de semana (ECS: US$ 195 em jul → ~US$ 77/mês agora).
- **62% da conta (~US$ 189/mês) é infraestrutura que fica ligada 24/7 e não escala com uso**:
  Transit Gateway, NAT, 2 ALBs, IPv4 público, RDS, Redis, WAF, VPC endpoint.
- Utilização é muito baixa: tasks ECS com CPU média < 1% e memória < 10%; Redis com 0,9% de
  memória; RDS com 4% de CPU; fila SQS com **0 mensagens em 30 dias**.
- **Economia possível: ~US$ 100/mês (~30%)** sem mudar arquitetura (§9).

### Custo mensal por categoria (config atual)

| Categoria | Recursos | US$/mês | % |
|-----------|----------|--------:|--:|
| APIs + Web (compute) | 6 serviços ECS Fargate | 78,20 | 26% |
| Rede | TGW attachment, NAT, 5 IPv4, VPC endpoint | 97,45 | 32% |
| Entrada HTTP | 2 ALBs + WAF | 38,90 | 13% |
| Banco de dados | RDS Postgres + ElastiCache Redis | 52,30 | 17% |
| Observabilidade | CloudWatch (Container Insights *enhanced*, alarmes, logs) | 22,00 | 7% |
| CI/CD e segurança | CodeBuild, CodePipeline, Inspector, ECR, S3, Secrets, KMS, Route 53 | 16,00 | 5% |
| Lambdas | 10 funções | 0,00 | 0% |
| SQS | 1 fila FIFO | 0,10 | 0% |
| **Subtotal** | | **~305** | |
| Impostos (~13,4%) | | ~41 | |
| **Total** | | **~345** | |

---

## 2. Topologia

```mermaid
flowchart LR
  U((Internet)) -->|443| ALB2[ALB loadBalancer02<br/>+ WAF AiraPlataforma]
  U -->|443| ALB1[ALB loadBalancer01<br/>sem WAF]
  ALB2 --> FRONT[ECS AIRA-FRONT :80]
  ALB1 -->|/api/*| GW[ECS AIRA-GATEWAY :3000]
  ALB1 -->|/app/*| APP[ECS AIRA-APP :3001]
  ALB1 -->|/auth| AUTH[ECS AIRA-AUTH :3002]
  ALB1 -->|/personas/*| PER[ECS AIRA-PERSONAS :5802]
  ALB1 -->|/squad/*| SQ[ECS AIRA-SQUAD :5802]
  subgraph VPC 172.18.32.0/24 - subnets privadas
    GW & APP & AUTH & PER & SQ --> RDS[(RDS Postgres 18.4<br/>db.t3.small)]
    GW & APP & AUTH & PER & SQ --> REDIS[(Redis 7.1<br/>cache.t4g.small)]
    SQS[[dev-aira-queue.fifo]] --> LORC[λ aira-orchestration]
    LAMBDAS[λ persona / interview / embedding] --> RDS
  end
  VPC -->|0.0.0.0/0| NAT[NAT Gateway] --> U
  VPC -->|10.212.21.0/24, 172.19/21/22.x| TGW[Transit Gateway<br/>da conta MJV 286776650372]
```

---

## 3. Web e APIs — ECS Fargate (`Aira-Cluster`)

Cluster com **Container Insights = `enhanced`**. Todas as tasks em `private1-us-east-1a` e
`private2-us-east-1b`, sem IP público, 1 container cada, imagem única `repo:<serviço>` no ECR.
Autoscaling por target tracking **min 1 / max 2** em todos (12 alarmes; os 6 `AlarmLow` vivem em
`ALARM` — sinal de sobredimensionamento).

Preço Fargate: US$ 0,04048/vCPU-h + US$ 0,004445/GB-h. Horário atual ≈ **352 h/mês** (16 h × 22
dias úteis), confirmado no CE (US$ 3,56/dia útil, ~0 no fim de semana).

| Serviço | Task def (rev) | vCPU / RAM | Porta · rota no ALB | CPU média / máx (15 d) | Mem média / máx | US$/mês atual | US$/mês se 24/7 |
|---------|----------------|-----------|---------------------|-----------------------:|----------------:|--------------:|----------------:|
| AIRA-FRONT-SERVICE | AiraFront (108) | 1 / 2 GB | 80 · ALB02 default | 0,06% / 0,8% | 0,3% / 0,4% | 17,38 | 36,04 |
| AIRA-GATEWAY-SERVICE | AiraGateway (38) | 0,5 / 1 GB | 3000 · `/api/*` | 0,14% / 17,7% | 4,8% / 5,7% | 8,69 | 18,02 |
| AIRA-APP-SERVICE | AiraApp (51) | 0,5 / 1 GB | 3001 · `/app/*` | 0,23% / 65,4% | 9,7% / 12,7% | 8,69 | 18,02 |
| AIRA-AUTH-SERVICE | AiraAuth (34) | 0,5 / 1 GB | 3002 · `/auth` | 0,06% / 30,5% | 5,1% / 6,6% | 8,69 | 18,02 |
| AIRA-PERSONAS-SERVICE | AiraPersonas (59) | 1 / 2 GB | 5802 · `/personas/*` | 0,15% / 39,5% | 7,3% / 9,1% | 17,38 | 36,04 |
| AIRA-SQUAD-SERVICE | AiraSquad (41) | 1 / 2 GB | 5802 · `/squad/*` | 0,62% / 21,4% | 5,1% / 6,0% | 17,38 | 36,04 |
| **Total** | | **4,5 vCPU / 9 GB** | | | | **78,21** | **162,18** |

**Work-hours controller** (`aira-dev-work-hours-controller`, Python 3.12, 256 MB, 120 s, fora da
VPC, 164 invocações/30 d): env `SERVICE_NAMES` = os 6 serviços, `ECS_MIN_CAPACITY=1`,
`ECS_MAX_CAPACITY=2`, **`DATABASE_IDENTIFIER=aira-postgres-dev`** — mas o RDS foi cobrado 744 h
em agosto, ou seja, **o banco não está sendo parado** (causa não verificada: sem acesso aos logs
nesta análise). O gatilho não aparece em EventBridge Rules; provavelmente EventBridge Scheduler
(a CLI 2.5.4 local não tem o comando `scheduler` — não verificado).

### Web estático alternativo (desligado)
- **CloudFront `E346MMB5KDUPG0`** (`aira-plataform.mjvmobile.com.br`) → origem S3
  `frontend-aira-plataform-dev` (3,9 MB), `PriceClass_All`, **`Enabled=false`** → US$ 0.
- Web ACL `CreatedByCloudFront-a3925ae4` (escopo CloudFront) e Lambda
  `RemoveCloudFrontCacheMJVLAB` (0 invocações) são resíduos desse caminho.

---

## 4. Entrada HTTP — ALB, WAF, certificado

| Recurso | Configuração | Uso (30 d) | US$/mês |
|---------|--------------|-----------:|--------:|
| ALB `loadBalancer01` | internet-facing, 2 AZs, listener 443 HTTPS (ACM `*.mjvmobile.com.br`), SG 443 de 0.0.0.0/0; regras `/app/*`, `/personas/*`, `/auth`, `/api/*`, `/squad/*`; default sem destino. **Sem WAF.** | 195.916 req | 16,43 + 2 IPv4 (7,30) |
| ALB `loadBalancer02` | internet-facing, 2 AZs, 443 HTTPS mesmo certificado; default → front. **Com WAF.** | 6.679 req | 16,43 + 2 IPv4 (7,30) |
| WAF `AiraPlataforma` (regional) | 1 regra (`Rule01`), associada só ao ALB02 | — | ~6,00 (5 ACL + 1 regra + req) |
| ACM `*.mjvmobile.com.br` | wildcard, usado pelos 2 ALBs | — | 0 |

LCUs dos ALBs ≈ 0 (o CE fatura exatamente 1.488 h × US$ 0,0225).

---

## 5. Lambdas

Todas as `aira-*` (exceto o controller) rodam **dentro da VPC**, pacote Zip, logs com retenção de
731 dias. Custo real US$ 0,00 (volume coberto pelo free tier).

| Função | Runtime / arq. | Memória / timeout | Gatilho | Invocações 30 d | Último deploy |
|--------|----------------|-------------------|---------|----------------:|---------------|
| aira-orchestration | py3.13 / x86_64 | 512 MB / 60 s | SQS `dev-aira-queue.fifo` (batch 1, `ReportBatchItemFailures`) | 5 | 2026-08-31 |
| aira-persona-orchestration | py3.13 / arm64 | 1024 MB / 300 s | — | 8 | 2026-09-01 |
| aira-persona-generate | py3.13 / arm64 | 1024 MB / 300 s | — | 8 | 2026-09-01 |
| aira-interview-orchestration | py3.14 / x86_64 | 1024 MB / 300 s | — | 3 | 2026-08-31 |
| aira-interview-generate | py3.14 / x86_64 | 512 MB / 60 s | — | 3 | 2026-08-31 |
| aira-embedding-trigger | py3.14 / x86_64 | 1024 MB / 300 s | — | 3 | 2026-08-31 |
| aira-embedding-extract | py3.14 / x86_64 | 1024 MB / 300 s | — | 3 | 2026-08-31 |
| aira-embedding-ingestion | py3.14 / x86_64 | 1024 MB / 300 s | — | 3 | 2026-08-31 |
| aira-dev-work-hours-controller | py3.12 / x86_64 | 256 MB / 120 s | agendamento (§3) | 164 | 2026-08-10 |
| RemoveCloudFrontCacheMJVLAB | py3.14 / x86_64 | 128 MB / 3 s | — | 0 | 2026-06-10 |

Log groups órfãos de funções que não existem mais: `/aws/lambda/Generator`, `/aws/lambda/Orquestration`.

---

## 6. Banco de dados

### RDS PostgreSQL — `aira-postgres-dev`
| Item | Valor |
|------|-------|
| Engine | PostgreSQL **18.4**, auto minor upgrade ligado |
| Classe | **db.t3.small** (2 vCPU burst, 2 GB) |
| Storage | 20 GB **gp2**, autoscaling até 100 GB; 18,2 GB livres |
| Disponibilidade | **Single-AZ** (`us-east-1a`) |
| Rede | VPC da plataforma, **não público**; SG 5432 de `172.18.32.0/24`, `10.212.21.0/24`, `10.212.23.0/24` (via TGW/VPN) e 1 SG |
| Backup | 7 dias, janela 06:00–06:30 UTC; 10 snapshots automáticos; manutenção qua 07:36 UTC |
| Segurança | Criptografado (KMS); CA `rds-ca-rsa2048-g1`; **deletion protection OFF** |
| Observabilidade | Performance Insights OFF, Enhanced Monitoring OFF, sem export de logs |
| Uso (15 d) | CPU 4,2% méd / 8,9% máx; conexões 2,5 méd / 23 máx; ~1,1 GB RAM livre |
| **Custo** | instância 26,28 + storage 2,30 + backup excedente ~0,30 = **~US$ 28,90/mês** |

### ElastiCache Redis — `aira-redis-dev`
| Item | Valor |
|------|-------|
| Engine | Redis **7.1.0**, 1 nó, sem réplica, sem replication group |
| Classe | **cache.t4g.small** (1,37 GB) em `us-east-1a` |
| Rede | SG 6379 de `private1`/`private2` e 2 SGs |
| Segurança | **Sem criptografia em trânsito nem em repouso**; snapshot retention 0 |
| Uso (15 d) | CPU 0,24%; **memória 0,9%**; 6 conexões méd / 28 máx |
| **Custo** | 0,032 × 730 = **US$ 23,36/mês** |

---

## 7. Rede interna

### VPC `Aira-Plataform-Dev-vpc` — `vpc-05944af3b3a064db7` — **172.18.32.0/24** (256 IPs no total)

| Subnet | CIDR | AZ | IPs livres |
|--------|------|----|-----------:|
| public1 | 172.18.32.0/28 | 1a | 8 |
| public2 | 172.18.32.16/28 | 1b | 9 |
| public3 | 172.18.32.96/28 | 1c | 11 |
| private1 | 172.18.32.32/28 | 1a | 4 |
| private2 | 172.18.32.48/28 | 1b | 7 |
| private3 | 172.18.32.64/28 | 1c | **0** |
| private4 | 172.18.32.80/28 | 1d | **3** |

Subnets /28 praticamente esgotadas — é o que já derrubou builds com `INSUFFICIENT_SUBNET`.
A VPC default `172.31.0.0/16` existe, sem recursos da plataforma.

**Rotas privadas:** `0.0.0.0/0` → NAT; S3 → gateway endpoint; `10.212.21.0/24`, `172.19.0.0/24`,
`172.21.0.0/24`, `172.22.8.0/24`, `172.22.10.0/24` → Transit Gateway (redes MJV/VPN/GitLab).

| Recurso | Configuração | US$/mês |
|---------|--------------|--------:|
| **Transit Gateway attachment** `tgw-attach-02b7f37a4298fa7de` | TGW `tgw-0ab4ce97a0fef0803` **pertence à conta 286776650372** (MJV); o anexo é cobrado aqui | **36,50** |
| **NAT Gateway** `nat-03f49dd18e2968e55` | público, em `public1-1a`, IP 34.198.48.155; ~56 GB/mês processados | 32,85 + ~2,50 |
| **IPv4 público** (5 EIPs) | 4 dos ALBs + 1 do NAT, US$ 0,005/h cada | 18,25 |
| VPC endpoint S3 (gateway) | `vpce-07f093c161287aa1e` | 0 |
| VPC endpoint interface `gitendpoint` | para `vpce-svc-0bd905ab14a1b75f4` (GitLab MJV) | ~7,40 (CE) |
| VPC endpoint interface codestar-connections.webhooks | 1 subnet | incluído acima (CE fatura 744 h) |
| Internet Gateway | `igw-00df3e92c1e846f25` | 0 |
| Route 53 zona privada `gitlab.mjv.com.br` | 3 registros | 0,50 |
| **Total rede** | | **~98** |

Sem EC2, EBS, VPN própria ou Client VPN na conta.

---

## 8. SQS e mensageria

| Item | Valor |
|------|-------|
| Fila | `dev-aira-queue.fifo` (única fila da conta) |
| Config | FIFO; visibility timeout 300 s; retenção 14 dias; SSE-SQS; **sem DLQ** |
| Consumidor | Lambda `aira-orchestration` (event source mapping, batch 1) |
| Uso 30 d | **0 mensagens enviadas**; 258.739 *receives* vazios (polling do event source mapping) |
| **Custo** | ~US$ 0,10/mês (os receives vazios são o custo inteiro) |

Não há SNS, Step Functions, DynamoDB, Cognito, API Gateway, EFS ou EKS na conta. EventBridge tem
só a regra gerenciada do Inspector.

---

## 9. Suporte: CI/CD, segurança, observabilidade

| Recurso | Configuração | US$/mês |
|---------|--------------|--------:|
| CloudWatch métricas | Container Insights **enhanced** → ~290 métricas (subiu de US$ 1 em jul para ~US$ 20) | ~20,30 |
| CloudWatch alarmes | 12 alarmes de target tracking | 1,20 |
| CloudWatch Logs | ECS e CodeBuild **sem retenção** (`NEVER`); ~0,3 GB armazenados; vários log groups duplicados de redeploys | ~0,10 |
| Amazon Inspector | scan de ECR ligado (EC2 desligado) | 4–9 |
| CodePipeline (16 pipelines) | 10 de Lambdas/layers + 6 de apps (API-APP, API-AUTH, API-GATEWAY, API-PERSONAS, API-SQUAD, FRONTEND) | 1–4 |
| CodeBuild (16 projetos) | Linux medium/small + 1 ARM large | 2–5 |
| ECR | `repo` com **81 imagens, sem lifecycle**; `cdk-…-container-assets` | 0,20 |
| S3 (20 buckets) | ~35 GB, dos quais **34 GB no bucket de artefatos do CodePipeline**; `logs-balancer-s3` 163 MB | 0,80 |
| Secrets Manager | 5 segredos: `dev/aira/app`, `aira-postgres-credentials`, `sonar/auth`, `aira/dev/orchestration-config`, `aira/dev/orchestration-internal-token` | 2,00 |
| KMS | 1 CMK `Aira-Dev-KMS` + 5 chaves AWS-managed (grátis) | 1,00 |
| AWS Budgets | **nenhum orçamento/alerta configurado** | — |

---

## 10. Onde economizar (ambiente dev)

| # | Ação | Evidência | Economia US$/mês |
|---|------|-----------|-----------------:|
| 1 | Servir o front pelo **CloudFront + S3 já existentes** (hoje desligados) e remover `AIRA-FRONT-SERVICE` + ALB02 (movendo o WAF para o ALB01) | front é nginx estático, 0,06% CPU, 6,7 k req/mês | **~41** (task 17,38 + ALB 16,43 + 2 IPv4 7,30) |
| 1b | Alternativa menor: manter o front no ECS mas como regra de host no ALB01, removendo o ALB02 | idem | ~24 |
| 2 | Container Insights `enhanced` → desligado ou `standard` | métricas saltaram de US$ 1 para ~US$ 20 após ligar | 15–20 |
| 3 | Redimensionar tasks: front 1/2 GB → 0,25/0,5 GB; squad e personas 1/2 GB → 0,5/1 GB | memória máx 0,4–9%; CPU máx 21–39% de 1 vCPU (personas ficaria ~80% no pico — testar) | ~13 (front) + ~17 |
| 4 | Fazer o work-hours controller **parar também o RDS** (a env já aponta o banco, mas ele roda 744 h/mês) | CE: `InstanceUsage:db.t3.small` 744 h em ago | ~13,60 |
| 5 | Redis `cache.t4g.small` → `cache.t4g.micro` | 0,9% de memória, 0,24% CPU | 11,68 |
| 6 | Lifecycle no bucket do CodePipeline, no ECR `repo` e retenção nos log groups | 34 GB / 81 imagens / `NEVER` | < 1 (higiene) |
| 7 | Criar AWS Budget com alerta (ex.: US$ 350) | nenhum existe | 0 (prevenção) |

Aplicando 1+2+3+4+5: **~US$ 100/mês a menos (~30%)**, levando a conta para ~US$ 205 + impostos.
O que **não** dá para cortar sem decisão de rede: Transit Gateway (acesso VPN/GitLab da MJV) e o
NAT (Lambdas e tasks na VPC precisam sair para LLM/APIs externas).

## 11. Achados de configuração (não-custo)

1. **ALB01, que recebe todas as APIs (196 k req/mês), não tem WAF**; o WAF protege só o ALB02 (front, 6,7 k req).
2. Redis sem TLS e sem criptografia em repouso.
3. RDS com deletion protection desligado, Single-AZ, sem Performance Insights.
4. Fila SQS sem DLQ e sem mensagens há 30 dias — orquestração assíncrona sem tráfego.
5. VPC /24 com subnets /28 esgotadas (private3 = 0 IPs) — limita escala do ECS e builds em VPC.
6. Log groups sem retenção e duplicados; bucket de artefatos e ECR sem lifecycle.

---

### Como reproduzir

```bash
export AWS_PROFILE=aws_aira_plataform AWS_REGION=us-east-1
aws ce get-cost-and-usage --time-period Start=2026-08-01,End=2026-09-01 --granularity MONTHLY \
  --metrics UnblendedCost UsageQuantity --group-by Type=DIMENSION,Key=SERVICE Type=DIMENSION,Key=USAGE_TYPE
aws ecs describe-services --cluster Aira-Cluster --services AIRA-FRONT-SERVICE ...
aws cloudwatch get-metric-statistics --namespace AWS/ECS --metric-name CPUUtilization ...
```
Dados brutos da coleta ficaram no scratchpad da sessão (não versionados).
