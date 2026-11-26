# Estimativa de custo AWS — homologação → produção

**Conta:** AIRA-DEV `546494700342` · **Região:** us-east-1 · **Data:** 2026-07-29
**Fonte:** AWS Cost Explorer + inventário via AWS CLI (perfil `aws_aira_plataform`, somente leitura)
**Restrição respeitada:** nenhum recurso foi modificado. Nenhum IaC/documentação do repositório foi usado como referência — todo o inventário vem da conta viva.

---

## 0. Resumo executivo

| | Valor |
|---|---:|
| Homolog hoje (run-rate normalizado, com imposto) | **~$490/mês** |
| Produção piloto — cenário base (com Savings Plan) | **~$1.057/mês** |
| Cenário otimista (−20%) | ~$845/mês |
| Cenário pessimista (+20%) | ~$1.268/mês |
| **Fator real homolog → produção** | **2,15×** |

O número **não** é um multiplicador arbitrário: cada linha tem um driver técnico
(Multi-AZ, réplica, retenção, autoscaling) e um preço unitário. Dos 2,15×, mais da
metade vem de **três** decisões — duplicar tasks do Fargate, Multi-AZ no RDS e o
segundo NAT Gateway.

> ⚠️ **Este número não inclui o custo de LLM.** A inferência principal da plataforma
> roda em **Azure OpenAI**, fora desta fatura AWS. Na AWS aparecem apenas $0,11/mês de
> embeddings (Cohere Embed 4 via Bedrock). Para um produto LLM-native, o custo de
> inferência tem grande chance de **superar toda a infraestrutura** — trate-o como uma
> linha orçamentária separada. Ver §7.

---

## 1. Calibração: o que a conta gasta hoje, de verdade

Antes de projetar, ancorei o modelo no faturamento real (Cost Explorer, jul/2026, dias 1–28):

| Mês | Custo | Observação |
|---|---:|---|
| mai/2026 | $8 | conta praticamente vazia |
| jun/2026 | $219 | plataforma sobe |
| jul/2026 (28 dias) | $404 | run-rate ~**$433/mês** |

Normalizando para 730 h e as 6 tasks de fato configuradas: **~$432 líquido + 13,4% de
imposto = ~$490/mês**. Isso bate com o "~$500/mês" que você informou — ou seja, o modelo
está calibrado contra a realidade antes de extrapolar.

**Descoberta que muda a lógica da extrapolação:** o ambiente custa $490/mês
praticamente **sem tráfego nenhum**.

| Métrica de carga | Valor medido (jul) |
|---|---:|
| LCU do ALB | $0,0165 |
| Bytes processados pelo NAT | 18,2 GB |
| Transferência de saída para internet | **0,91 GB** |
| Requisições no WAF | ~33 mil |

Quase 100% do custo atual é **fixo de plataforma**, não variável por usuário. Por isso
escalar por "multiplicador de usuários" daria um número errado: o que cresce de homolog
para produção é a **redundância**, não o consumo.

---

## 2. Inventário real (AWS CLI, somente leitura)

### Compute — ECS Fargate, cluster `Aira-Cluster`

| Serviço | Tasks | CPU/RAM | Autoscaling | Arquitetura |
|---|---:|---|---|---|
| AIRA-APP-SERVICE | 1 | 1 vCPU / 2 GB | min 1 / max 2 | x86_64 (padrão) |
| AIRA-PERSONAS-SERVICE | 1 | 1 vCPU / 2 GB | min 1 / max 2 | x86_64 |
| AIRA-AUTH-SERVICE | 1 | 1 vCPU / 2 GB | min 1 / max 2 | x86_64 |
| AIRA-SQUAD-SERVICE | 1 | 1 vCPU / 2 GB | min 1 / max 2 | x86_64 |
| AIRA-GATEWAY-SERVICE | 1 | 1 vCPU / 2 GB | min 1 / max 2 | x86_64 |
| AIRA-FRONT-SERVICE | 1 | 1 vCPU / 2 GB | min 1 / max 2 | x86_64 |

Nenhuma instância EC2 — o compute é 100% Fargate, tudo on-demand (sem Spot, sem Savings Plan).

### Dados

| Recurso | Configuração atual |
|---|---|
| RDS `aira-postgres-dev` | db.t3.small · PostgreSQL 18.4 · **Single-AZ** · 20 GB gp2 · backup 7d · **deletion protection OFF** · Performance Insights OFF |
| ElastiCache `aira-redis-dev` | cache.t4g.small · Redis 7.1.0 · **1 nó, us-east-1a** · **sem replication group** (sem failover) |

### Rede

| Recurso | Configuração atual |
|---|---|
| VPC | `vpc-05944af3b3a064db7` — **172.18.32.0/24** (apenas 256 IPs) |
| ALB | 2 internet-facing: `loadBalancer01` (5 target groups: app/auth/gateway/personas/squad) e `loadBalancer02` (só front) |
| NAT Gateway | **1**, em uma única AZ |
| Transit Gateway | 1 attachment para `tgw-0ab4ce97a0fef0803`, **propriedade da conta 286776650372** (rede MJV) |
| VPC Endpoints | 1 gateway (S3, grátis) + 2 interface |
| IPv4 públicos | 5 |

### Segurança e observabilidade

| Recurso | Estado atual |
|---|---|
| WAF | 1 WebACL `AiraPlataforma` com **1 regra** |
| Inspector | ECR **habilitado**, EC2 desabilitado |
| GuardDuty | ❌ **não habilitado** |
| AWS Backup | ❌ nenhum plano (só o backup automático do RDS, 7d) |
| CloudWatch | 29 log groups, **15 com retenção "nunca expira"**; 12 alarmes |
| CloudFront | 1 distribuição — **desabilitada** |

---

## 3. Preços unitários — verificados na própria fatura

Em vez de citar tabela de memória, derivei cada preço dividindo custo por quantidade no
Cost Explorer de julho. Estes são **fatos da sua fatura**:

| Item | Preço unitário | Status |
|---|---:|---|
| Fargate vCPU-hora (x86) | $0,04048 | ✅ verificado |
| Fargate GB-hora | $0,004445 | ✅ verificado |
| Transit Gateway attachment-hora | $0,05 | ✅ verificado |
| NAT Gateway hora / GB | $0,045 / $0,045 | ✅ verificado |
| ALB hora | $0,0225 | ✅ verificado |
| RDS db.t3.small hora | $0,036 | ✅ verificado |
| ElastiCache cache.t4g.small hora | $0,032 | ✅ verificado |
| IPv4 público hora | $0,005 | ✅ verificado |
| VPC interface endpoint hora | $0,010 | ✅ verificado |
| RDS storage gp2 GB-mês | $0,115 | ✅ verificado |
| WAF WebACL / regra (mês) | $5,00 / $1,00 | ✅ verificado |
| CloudWatch alarme-mês | $0,10 | ✅ verificado |
| Secrets Manager segredo-mês | $0,40 | ✅ verificado |
| Route 53 hosted zone-mês | $0,50 | ✅ verificado |
| Inspector scan inicial / rescan | $0,09 / $0,01 | ✅ verificado |
| **Imposto (gross-up Brasil)** | **13,4%** | ✅ verificado em 2 faturas |

Preços **estimados** (não aparecem na sua fatura, vêm da tabela pública da AWS para
us-east-1 — fonte: aws.amazon.com/pricing, consultada para esta análise):
db.t4g.medium Multi-AZ $0,130/h · CloudWatch Logs ingestão $0,50/GB e storage $0,03/GB ·
backup RDS $0,095/GB · transferência de saída $0,09/GB após 100 GB grátis ·
tráfego entre AZs $0,01/GB por direção · WAF $0,60/milhão de requisições ·
GuardDuty ~$25/mês · descontos de Savings Plan/RI.

> O **imposto de 13,4%** é o item que quase toda estimativa esquece. Confirmei em duas
> faturas independentes: jun $25,95 sobre $193,47 e jul $47,75 sobre $356,44.

---

## 4. O que muda de homolog para produção

| Driver | Homolog | Produção | Por quê |
|---|---|---|---|
| Réplicas de task | 1 por serviço | **2 por serviço, em AZs distintas** | Com 1 task, um deploy ou falha de AZ = downtime. Impossível sustentar 99,9% |
| Dimensionamento | 1 vCPU / 2 GB uniforme | squad e personas → **2 vCPU / 4 GB** | Mantêm sessões SSE longas e fazem síntese; os demais são I/O-bound |
| Autoscaling | min 1 / max 2 | **min 2 / max 4** | max 2 não dá margem sobre um piso de 2 |
| RDS | Single-AZ t3.small | **Multi-AZ t4g.medium, gp3** | Multi-AZ é a premissa; t3.small tem só 60 IOPS em gp2 |
| Cache | 1 nó, sem failover | **primary + réplica com failover** | Hoje a perda do nó é perda total de cache |
| NAT | 1 (single-AZ) | **2 (um por AZ)** | Com 1 NAT, falha da AZ dele derruba o egress das duas AZs — anula o Multi-AZ |
| Logs | retenção infinita | **90 dias** | Sua premissa; hoje o custo é oculto porque o volume ainda é pequeno |
| Backups | 7 dias | **30 dias** | Sua premissa (backup-restore como DR) |
| WAF | 1 regra | **4 managed rule groups + rate limit** | 1 regra não é postura de produção |
| GuardDuty | ausente | **habilitado** | Item novo, exigido por ambiente com dados reais |
| Tráfego entre AZs | inexistente | **~200 GB/mês** | Custo *criado* pelo Multi-AZ — não existe hoje |

---

## 5. Estimativa consolidada

Planilha completa em [`estimativa.csv`](estimativa.csv). Resumo por bloco:

| Bloco | On-demand | Com Savings Plan 1a |
|---|---:|---:|
| Compute (Fargate, 12 tasks + burst) | $663,14 | $547,81 |
| Banco de dados (RDS Multi-AZ) | $122,65 | $96,08 |
| Cache (ElastiCache 2 nós) | $46,72 | $32,70 |
| Rede (NAT ×2, TGW, ALB, IPv4, endpoints) | $165,90 | $165,90 |
| Segurança (WAF, GuardDuty, Inspector, Secrets, KMS) | $46,80 | $46,80 |
| Observabilidade (CloudWatch) | $18,75 | $18,75 |
| Transferência de dados (saída + entre AZs) | $8,50 | $8,50 |
| Outros (S3, ECR, Route 53, CI/CD, Bedrock) | $15,00 | $15,00 |
| **Subtotal líquido** | **$1.087,46** | **$931,54** |
| Imposto 13,4% | $145,72 | $124,83 |
| **TOTAL** | **$1.233,18** | **$1.056,37** |

### Cenários

| Cenário | Mensal | Anual |
|---|---:|---:|
| Otimista (−20%) | **$845** | $10.144 |
| **Base** | **$1.057** | **$12.680** |
| Pessimista (+20%) | **$1.268** | $15.216 |

O Savings Plan de 1 ano sem upfront economiza **$177/mês (~$2.126/ano)**, já com imposto.

---

## 6. Itens cronicamente subestimados

Os cinco que você pediu para destacar, com o número **real** medido na sua conta:

| Item | Hoje (medido) | Produção (estimado) | Risco |
|---|---:|---:|---|
| **Saída para internet** | 0,91 GB → $0 | ~150 GB → $4,50 | 🟡 Ainda dentro/perto do free tier de 100 GB. **A 10× o piloto vira ~$135/mês.** É o item que mais surpreende quando o produto pega tração |
| **Tráfego entre AZs** | ~$0 (tudo em 1 AZ) | ~200 GB → $4,00 | 🟠 **Custo criado pelo próprio Multi-AZ.** Cobrado nas duas direções e invisível até ficar grande. Cresce linearmente com o chat/SSE |
| **Ingestão CloudWatch Logs** | ~190 MB, dentro do free tier | ~25 GB → $14,75 | 🔴 **15 log groups estão com retenção "nunca expira".** Hoje é barato porque é novo; sem política, cresce para sempre. Um bug em loop de log vira conta de centenas de dólares |
| **Snapshots e backups** | 7d, $0,24/mês | 30d, $4,75/mês | 🟡 Cresce com o banco. Sem AWS Backup configurado — só o automático do RDS |
| **Crescimento de storage** | RDS 20 GB, S3 26 GB, ECR ~6 GB | RDS 100 GB, S3 100 GB, ECR 20 GB | 🟠 **ECR sem lifecycle policy**: cada build empilha imagem. Storage é o custo que ninguém revisa |

Dois alertas extras que só aparecem olhando a conta viva:

- 🔴 **VPC com /24 (256 IPs).** Cada task Fargate consome um IP de ENI. Com 12 tasks,
  2 NATs, endpoints e ALBs em 2 AZs, o espaço aperta — e um evento de autoscaling pode
  falhar por exaustão de IP. Não é custo, é **risco de indisponibilidade**, e corrigir
  depois exige recriar a VPC.
- 🟠 **`deletion protection = OFF`** no RDS de produção seria inaceitável. Custa $0 arrumar.

---

## 7. Top 5 itens de custo e como otimizar

### 1. ECS Fargate — $547,81/mês (52% da conta)

- **Migrar para ARM64/Graviton.** As task definitions não declaram `runtimePlatform`,
  então rodam em x86_64 por padrão. ARM custa $0,03238/vCPU-h contra $0,04048 —
  **20% de desconto**, algo como **$95–110/mês**. É a maior alavanca isolada e o custo é
  rebuildar as imagens em ARM.
- **Right-sizing antes de dobrar.** Antes de comprometer 12 tasks, habilite Container
  Insights e meça: se as tasks rodam a 15% de CPU, 0,5 vCPU já serve e isso corta o bloco
  pela metade. Hoje **não há métrica** para justificar 1 vCPU.
- **Fargate Spot para o front** (stateless, atrás de CDN): até 70% de desconto.
  **Não** use Spot em `squad`/`personas` — eles seguram sessões SSE longas e uma
  interrupção derruba a execução do usuário.

### 2. RDS Multi-AZ — $96,08/mês

- **gp3 em vez de gp2: upgrade grátis.** Mesmo $0,115/GB, mas gp3 entrega 3.000 IOPS de
  baseline. O gp2 atual, com 20 GB, entrega **60 IOPS** — é gargalo antes de ser custo.
- **Graviton (t4g) em vez de t3:** ~10% mais barato com performance igual ou melhor.
- **Cuidado com créditos de burst.** Classe `t` acumula crédito de CPU; sob carga
  sustentada ela é estrangulada. Se o piloto crescer, `m7g.large` é o próximo degrau —
  monitore `CPUCreditBalance` antes que vire incidente.
- Reserved Instance de 1 ano sem upfront: ~28% (~$27/mês).

### 3. NAT Gateway — $70,20/mês

- **O segundo NAT não é desperdício, é a premissa.** Com um único NAT, a falha da AZ dele
  derruba o egress das duas AZs — o Multi-AZ do resto vira teatro. Manter 1 NAT economiza
  $33/mês e **quebra o SLA de 99,9%**.
- **VPC endpoints não ajudam aqui.** O egress dominante é a chamada para a API de LLM
  (Azure OpenAI), que é internet — endpoints não cobrem. E a $0,01/h por AZ, endpoints de
  ECR/Logs/Secrets custariam mais do que o NAT que economizariam neste volume.
- Alavanca real: **reduzir o volume**, não o preço. Cache de respostas de LLM corta NAT e
  custo de inferência ao mesmo tempo.

### 4. Transit Gateway — $36,50/mês

- **É a economia mais fácil da lista.** O TGW pertence à conta `286776650372` (rede MJV) e
  você paga $0,05/h pelo attachment. Se a plataforma é 100% internet-facing e o Keycloak é
  acessado por endpoint público, esse attachment pode ser legado.
- Ação: uma conversa com o time de rede. Se não houver dependência de rede corporativa,
  são **$36,50/mês (~$438/ano) de corte imediato**, sem impacto arquitetural.

### 5. ElastiCache — $32,70/mês

- **A réplica é exigência do 99,9%.** Hoje há **um nó sem replication group**: perder o nó
  é perder todo o cache de uma vez, com stampede no RDS logo em seguida.
- Avalie **ElastiCache Serverless** — no volume de um piloto, pagar por uso pode sair
  abaixo de dois nós fixos. *(Precisa ser medido; não consigo verificar pela sua fatura.)*
- Reserved Node de 1 ano: ~30% (~$14/mês).

### Bônus — desperdício já existente em homolog

| Achado | Economia | Esforço |
|---|---:|---|
| **2º ALB** (`loadBalancer02` atende só o target group do front) — consolidar com host-based routing | **$16,43/mês** | Baixo |
| Retenção de logs "nunca expira" em 15 grupos → definir 90d | cresce com o tempo | Trivial |
| ~10 log groups vazios/órfãos | ~$0 | Trivial |
| CloudFront desabilitado com `PriceClass_All` — se for para usar, habilitar corta saída do ALB | variável | Médio |
| ECR sem lifecycle policy | cresce com o tempo | Baixo |

---

## 8. Premissas assumidas

**Confirmadas por você:**
1. Região us-east-1 (mantém a atual)
2. Piloto: ~500 usuários/dia, 20–50 execuções concorrentes no pico
3. Multi-AZ + DR backup-restore, SLA alvo 99,9%
4. Savings Plan 1 ano sem upfront

**Assumidas por mim** (você não marcou; sinalizo para validação):
5. Retenção: **backups 30 dias, logs 90 dias** (default do seu prompt)
6. Produção na **mesma conta AWS**. Se for conta separada, some ~$36/mês de attachment
   TGW próprio e perde-se consolidação de free tier
7. **2 AZs** (não 3) — 3 AZs adicionam um terceiro NAT (+$33/mês) e mais tráfego cross-AZ
8. Burst médio de autoscaling em **+15%** sobre o piso
9. Sessão média de ~5 MB de saída (SSE + assets)
10. Imposto de 13,4% mantém-se estável
11. Homolog **continua existindo** em paralelo — este é o custo *incremental* de produção,
    não um substituto. Conta total ≈ **$1.057 + $490 = ~$1.547/mês**

**Informações que faltaram para refinar:**

| Falta | Impacto na estimativa |
|---|---|
| **Métricas reais de CPU/memória das tasks** | ±40% no maior bloco. Sem Container Insights, "1 vCPU" é chute herdado, não dimensionamento |
| **Custo de LLM (Azure OpenAI) e volume de tokens** | Provavelmente o maior item do produto, e está **fora** desta conta |
| Produção é conta AWS separada? | ±$40/mês e muda a estratégia de Savings Plan (SP é por conta/organização) |
| Volume real de logs por request | ±$30/mês; é o item que mais estoura na prática |
| Precisa de conectividade com a rede MJV? | $36,50/mês |
| RPO/RTO formais do "backup-restore" | Se RTO < 1h, backup-restore não entrega e o desenho vira pilot light (+~$150/mês) |
| Janela de uso (horário comercial?) | Se o piloto usa 12h/dia úteis, desligar não-produtivo corta até 30% do Fargate |

---

## 9. Como reproduzir

Todos os números vêm de chamadas somente-leitura com o perfil `aws_aira_plataform`:

```bash
export AWS_PROFILE=aws_aira_plataform AWS_REGION=us-east-1

# Custo por serviço
aws ce get-cost-and-usage --time-period Start=2026-07-01,End=2026-07-29 \
  --granularity MONTHLY --metrics UnblendedCost \
  --group-by Type=DIMENSION,Key=SERVICE

# Preços unitários efetivos (custo ÷ quantidade)
aws ce get-cost-and-usage --time-period Start=2026-07-01,End=2026-07-29 \
  --granularity MONTHLY --metrics UnblendedCost UsageQuantity \
  --group-by Type=DIMENSION,Key=USAGE_TYPE

# Inventário
aws ecs describe-services --cluster Aira-Cluster --services <nome>
aws rds describe-db-instances
aws elasticache describe-cache-clusters --show-cache-node-info
aws ec2 describe-nat-gateways --filter Name=state,Values=available
aws logs describe-log-groups --query 'logGroups[].[logGroupName,retentionInDays]'
```
