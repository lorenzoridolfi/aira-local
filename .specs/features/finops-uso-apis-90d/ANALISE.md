# Uso das APIs nos últimos 90 dias × custo AWS — conta AIRA-DEV

> **Conta:** `546494700342` · `us-east-1` · perfil `aws_aira_plataform` (SSO read-only)
> **Janela:** 2026-07-04 → 2026-10-02 (90 dias) · **Coleta:** 2026-10-02
> **Fontes:** Cost Explorer, CloudWatch (ALB, ECS, RDS, ElastiCache, NAT; granularidade 1 h),
> CloudWatch Logs Insights do `api-gateway`. Preço unitário **derivado da própria fatura**
> (custo ÷ quantidade no CE), salvo onde marcado *(preço público, não verificado)*.
> Complementa o inventário de 29/09 em `.specs/features/aws-inventario-custos/ANALISE.md`.

---

## 1. Resumo executivo

| | |
|---|---|
| Custo set/2026 | **US$ 301 antes de impostos · US$ 341 faturado** (imposto 13,4%) |
| Tráfego total das APIs (ALB01, 90 d) | 499 k requisições, pico de 8,8 req/s numa única hora |
| **Tráfego útil** (sem laço de ticket, preflight e health) | **≤ 84 k em 90 d ≈ 930/dia ≈ 0,01 req/s** |
| Horas com ECS ligado × horas com ≥ 20 req de API | 1.598 h × **424 h** → **73% do tempo ligado está ocioso** |
| CPU média das 6 tasks (90 d) | 0,06% – 0,25% · memória máxima 0,5% – 16% |
| Custo por requisição útil | ~US$ 0,011 (US$ 1 a cada ~90 chamadas) |

**Conclusão:** o custo é **~100% fixo**, porque a infraestrutura fica ligada mesmo sem uso. Por isso
otimizar código não reduz a fatura de forma relevante. O que reduz é **desligar, encolher e
consolidar** recursos. As ações da Onda 1 (só configuração) cortam **~US$ 76/mês (25%)**. Somando a
Onda 2, o corte chega a **~US$ 104/mês (35%)**, ou **~US$ 118 com imposto**.

Três achados de 90 dias que o inventário de 29/09 não mostrava:

1. **O RDS nunca é desligado por causa de um erro de IAM, não de configuração.** O
   `aira-dev-work-hours-controller` falha a cada execução com
   `AccessDenied ... rds:DescribeDBInstances on aira-postgres-dev` (role
   `AiraPlatformDevStack-WorkHoursControllerServiceRole-iNxUcE81rvNb`). O ECS é escalado antes do
   erro, por isso só o banco fica de fora. Resultado: 2.172 h de RDS ligado contra 1.598 h de ECS.
2. **61% de todo o tráfego do gateway é um laço de retry do front.** Foram 229 k
   `POST /personas/grupos/stream/ticket` + 83 k `OPTIONS` do mesmo endpoint, quase todos com
   **401**. Em 30/09 foram 114.802 POSTs em um dia, com 117 k respostas 401. Causa em
   `apps/web/src/providers/PersonaGruposProvider.tsx:103-145`: o backoff (1/2/5/15 s) **retenta
   para sempre, inclusive em 401**, e não para quando a aba fica oculta. Cada aba esquecida aberta
   gera ~240 chamadas por hora. Fora do horário, essas abas batem num ALB sem target, o que explica
   parte dos **39,9 k ELB 5xx** do ALB01.
3. **22% das requisições são preflight CORS.** O gateway registra `@fastify/cors` sem `maxAge`
   (`apps/api-gateway/src/app.ts:59`). Sem esse valor, o navegador refaz o `OPTIONS` antes de quase
   toda chamada.

Os achados 2 e 3 **quase não custam dinheiro hoje**: Fargate cobra por hora, não por requisição, e
o LCU do ALB fica perto de zero. Mesmo assim, eles inflam logs e métricas, mascaram o uso real e
vão custar em produção (WAF a US$ 0,60 por milhão de requisições, LCU, ingestão de logs). Também
**impedem qualquer modelo que escale a zero**, porque o laço mantém o serviço "ocupado".

---

## 2. Custo dos 90 dias

| Serviço (US$) | jul* | ago | set | Tendência |
|---|---:|---:|---:|---|
| ECS Fargate | 184,92 | 131,77 | 78,31 | ↓ work-hours controller desde 10/08 |
| VPC (TGW + IPv4 + endpoint) | 57,30 | 62,29 | 59,50 | fixo |
| EC2-Other (NAT) | 31,51 | 36,03 | 34,14 | fixo |
| ELB (2 ALBs) | 30,26 | 33,50 | 32,38 | fixo |
| RDS | 26,53 | 29,38 | 28,50 | fixo (não desliga, §1.1) |
| **CloudWatch** | 1,03 | 18,81 | **24,34** | **↑ Container Insights *enhanced*** |
| ElastiCache | 21,50 | 23,81 | 23,01 | fixo |
| Inspector + WAF + CI/CD + resto | ~18 | ~26 | ~20 | — |
| Imposto | — | 48,55 | 40,33 | 13,4% |
| **Total** | 371,85 | 410,58 | **341,34** | |

\* julho a partir de 04/07.

**Set/2026 por tipo de uso**, com preço unitário derivado da fatura:

| Usage type | US$ | Qtd | Preço unitário |
|---|---:|---:|---|
| Fargate vCPU-h | 64,20 | 1.585,9 | 0,04048/vCPU-h |
| TransitGateway-Hours | 35,90 | 718 | 0,05/h |
| LoadBalancerUsage | 32,35 | 1.438 | 0,0225/h por ALB |
| NatGateway-Hours | 32,35 | 719 | 0,045/h |
| db.t3.small | 25,88 | 719 | 0,036/h |
| CW:MetricsUsage | 23,01 | 328,7 | 0,07/métrica |
| cache.t4g.small | 23,01 | 719 | 0,032/h |
| PublicIPv4 | 16,38 | 3.277 | 0,005/h (5 IPs) |
| Fargate GB-h | 14,10 | 3.171,7 | 0,004445/GB-h |
| VpcEndpoint-Hours | 7,20 | 720 | 0,01/h |

---

## 3. Uso por API (90 dias)

### 3.1 Volume e qualidade

| API (target group) | Req 90 d | jul | ago | set | Pico/h | Horas com tráfego | 5xx | 4xx | p90 latência méd / máx |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| gateway `/api/*` | 421.406 | 74,9 k | 17,1 k | **324,9 k** | 31.770 | 653 | 9.123 | **254.648** | 0,57 s / 35,9 s |
| front (ALB02) | 38.907 | 11,4 k | 19,2 k | 7,4 k | 1.511 | 1.565 | 2 | 144 | ~0 |
| personas `/personas/*` | 31.470 | 22,3 k | 2,7 k | 6,0 k | 4.460 | 328 | **3.382** | 5.388 | 1,20 s / 47 s |
| auth `/auth` | 24.889 | 3,1 k | 1,5 k | 19,9 k | 2.601 | 441 | 0 | 18.930 | 0,27 s / 0,9 s |
| app `/app/*` | 18.152 | 5,4 k | 1,1 k | 10,2 k | 1.316 | 514 | 70 | 587 | 0,09 s / 0,7 s |
| squad `/squad/*` | 3.527 | 0,4 k | 2,3 k | 0,8 k | 105 | 168 | 23 | 76 | 0,37 s / 2,9 s |

Observações:

- Os 5xx de personas se concentram em 04–06/07 (2.554 só em 06/07). Foi um incidente pontual.
- Os 4xx do auth acompanham os dias do laço de ticket (30/09: 7.175), por causa das tentativas de
  `/auth/refresh`. Em 30/09 também houve **3.038 respostas 429** (ver memória do throttle por IP
  do `/auth/refresh`).
- Squad é a API mais cara por uso: 1 vCPU/2 GB ligados (US$ 17,38/mês) para **3,5 k requisições em
  90 dias**.

### 3.2 O que de fato passa pelo gateway (Logs Insights, 90 d, 514,8 k requisições)

| Rota | Req | % |
|---|---:|---:|
| `POST /personas/grupos/stream/ticket` | 229.299 | 44,5% |
| `GET /health` | 93.738 | 18,2% |
| `OPTIONS` (todas as rotas, só o top 8) | ≥ 107.793 | ≥ 20,9% |
| `POST /auth/refresh` | 24.316 | 4,7% |
| `GET /app/documents/events` (SSE) | 21.241 | 4,1% |
| `GET /personas/grupos/stream` (SSE) | 12.111 | 2,4% |
| todo o resto (uso de negócio) | ~26 k | ~5% |

Status em 30/09 (dia de pico, 150 k): 401 = 117.394 · 204 (preflight) = 24.880 · 429 = 3.038 ·
503 = 1.831 · **200 = 1.658**. Ou seja, **~1% das respostas foram sucesso de negócio.**

### 3.3 Quando as APIs são usadas (horário de Brasília)

```
00 1.0  01 0.8  02 0.7  03 0.1  04 0.0  05 0.1  06 0.8  07 1.7  08 1.4  09 5.6  10 10.5  11 11.9
12 11.1 13 9.5  14 5.3  15 11.6 16 4.8  17 6.8  18 5.1  19 3.2  20 2.6  21 1.1  22 4.2   23 0.1   (% das req)
seg 5.4 · ter 9.1 · qua 42.8 · qui 8.5 · sex 17.3 · sáb 11.9 · dom 4.9
```

- O ECS fica ligado das **06h às 22h BRT** em dias úteis (controller). **88,5% do tráfego cai entre
  07h e 19h.**
- Só **32 dos 90 dias** tiveram mais de 500 requisições de API. O padrão é de uso em rajadas:
  demos, homologação e testes.
- "Quarta = 42,8%" é distorcido pelo laço de 30/09. Sem ele, o uso fica distribuído entre ter e sex.

### 3.4 Dimensionamento (90 d, CloudWatch 1 h)

| Serviço | vCPU/GB atual | CPU méd | CPU máx (p99 / abs) | Mem máx | Recomendação |
|---|---|---:|---:|---:|---|
| front | 1 / 2 | 0,06% | 0,8% / 1,0% | 0,5% | **0,25 / 0,5** (ou sair do ECS, ação O2-1) |
| gateway | 0,5 / 1 | 0,07% | 10,9% / 24,8% | 8,9% | **0,25 / 0,5** |
| auth | 0,5 / 1 | 0,09% | 14,5% / 31,1% | 6,7% | **0,25 / 0,5**, com teste de carga de login (argon2id) |
| squad | 1 / 2 | 0,25% | 19,3% / 25,1% | 6,3% | **0,5 / 1** |
| personas | 1 / 2 | 0,16% | 33,9% / 69,5% | 10,7% | manter (pico viraria 139% em 0,5 vCPU) |
| app | 0,5 / 1 | 0,09% | 58,8% / 67,6% | 16,3% | manter |

| Dados | Uso 90 d | Leitura |
|---|---|---|
| RDS db.t3.small | CPU méd 3,9% / máx diária ≤ 6,8%; ≤ 24 conexões; 1,0–1,15 GB livres; créditos de CPU no teto (576) | sobra CPU; a memória é o que limita descer para t3.micro (1 GB) |
| Redis cache.t4g.small | memória **0,9%** (~12 MB); ~257 GET e ~101 SET **por dia** | cabe em t4g.micro com folga de 40× |
| NAT | 124,6 GB entrada / 14,6 GB saída em 90 d (picos de 9–10 GB em dias de deploy = pull de imagem do ECR) | US$ 0,045/GB, irrelevante; o custo é a hora do NAT |

---

## 4. Plano de redução

Valores mensais antes de impostos. Multiplique por 1,134 para o valor faturado.
ECS a 352 h/mês (janela atual).

### Onda 1: só configuração, risco baixo (~US$ 76/mês, −25%)

| # | Ação | Evidência | US$/mês |
|---|---|---|---:|
| O1-1 | **Dar à role do work-hours controller `rds:DescribeDBInstances`, `rds:StopDBInstance` e `rds:StartDBInstance`** em `aira-postgres-dev`. O código já tenta parar o banco. | `AccessDenied` em todas as execuções; RDS com 2.172 h ligadas | **−13,25** |
| O1-2 | Container Insights `enhanced` → `disabled` no `Aira-Cluster` (ou `standard`, com economia menor e não medida). As métricas de serviço do `AWS/ECS` continuam grátis. | CW subiu de US$ 1 para 24 depois do enhanced; 329 métricas a US$ 0,07 | **−21** |
| O1-3 | Redimensionar front, gateway e auth para 0,25/0,5 e squad para 0,5/1 | §3.4 | **−30,43** |
| O1-4 | Redis `cache.t4g.small` → `cache.t4g.micro` (Valkey t4g.micro é ~20% mais barato) *(preço público, não verificado)* | memória 0,9% | **−11,50** |
| O1-5 | AWS Budget com alerta em US$ 300 e detecção de anomalia | nenhum orçamento existe | 0 (prevenção) |
| O1-6 | Higiene: retenção de 30 d nos log groups `NEVER`, lifecycle no ECR (`repo`: 81 imagens) e no bucket de artefatos (34 GB) | inventário 29/09 | < 1 |

**Atenção na O1-1:** o banco local é uma réplica do RDS e é usado por devs via VPN. Desligar o RDS
fora das 06–22h afeta quem trabalha à noite e as Lambdas de personas, entrevistas e embedding. Fora
da janela, a réplica (`pnpm db:replicate-rds`) e as Lambdas falham. Também é preciso confirmar se o
controller agenda o `StartDBInstance` antes do ECS: as tasks não sobem sem banco. A AWS religa
sozinha uma instância parada por 7 dias, mas o agendamento de dias úteis cobre isso.

### Onda 2: pequena mudança de arquitetura (+US$ 28/mês, total ~US$ 104, −35%)

| # | Ação | Evidência | US$/mês |
|---|---|---|---:|
| O2-1 | Servir o front pelo **CloudFront `E346MMB5KDUPG0` + S3 `frontend-aira-plataform-dev` que já existem** (estão `Enabled=false`). Depois, remover `AIRA-FRONT-SERVICE`, o `loadBalancer02` e 2 IPv4, e **mover o WAF para o ALB01** (que hoje recebe todas as APIs sem WAF). | front = nginx estático, CPU máx 1%, 39 k req em 90 d | **−27,71** além da O1-3 (ALB 16,18 + IPv4 7,19 + task 4,34) |
| O2-2 | Corrigir o laço do ticket no front: **não retentar em 401/403**, limitar tentativas e pausar em `document.hidden` | §1.2 | ~0 hoje; tira 61% do tráfego e é pré-requisito para escalar a zero |
| O2-3 | `maxAge: 7200` no `@fastify/cors` do gateway | 22% de preflight | ~0 hoje; reduz LCU/WAF em produção |

### Onda 3: decisões de rede e de operação (até mais ~US$ 85/mês)

| # | Ação | Trade-off | US$/mês |
|---|---|---|---:|
| O3-1 | **Transit Gateway attachment** (TGW da conta MJV 286776650372). Verificar se o `gitendpoint` (PrivateLink do GitLab, US$ 7,20) já cobre o que as tasks precisam da rede MJV. Se o TGW só serve VPN de dev para o RDS, avaliar SSM port-forward ou bastion sob demanda. | depende do time de rede da MJV | até **−35,90** |
| O3-2 | NAT Gateway → NAT instance `t4g.nano` (ex.: fck-nat) **só em dev** *(preço público, não verificado)* | perde HA gerenciada; mais um ponto para patch | **~−31** |
| O3-3 | Encurtar a janela do controller de 06–22h para 07–20h (88,5% do tráfego), valendo para ECS e RDS | 22h BRT concentra 4,2% (alguém trabalha tarde) | ~−10,60 |
| O3-4 | Fargate **ARM64 (Graviton)**, ~20% mais barato *(preço público, não verificado)*; o CodeBuild já tem projeto ARM | build multi-arch; imagens Python e Node com wheels nativas | ~−7 (sobre o ECS já reduzido) |

### Fora de cogitação para dev

- **Savings Plans / Reserved Instances:** o compromisso é por hora, 24/7, e conflita com o desligamento
  fora do expediente (o RDS e o ECS ficam parados 55% do mês). Reavaliar em produção, que roda 24/7.
- **Reduzir o RDS para t3.micro:** só sobram 1,0–1,15 GB livres dos 2 GB, então 1 GB fica no limite
  com Postgres 18 e pgvector.

### Quadro de economia

| Cenário | US$/mês (pré-imposto) | Com imposto | Redução |
|---|---:|---:|---:|
| Hoje (set/26) | 301 | 341 | — |
| + Onda 1 | ~225 | ~255 | −25% |
| + Onda 2 | ~197 | ~223 | −35% |
| + Onda 3 (tudo) | ~112 | ~127 | −63% |

---

## 5. Achados de qualidade que apareceram na medição

1. **O ALB01 (todas as APIs) continua sem WAF.** A O2-1 corrige isso de graça, porque o WAF só muda de ALB.
2. **200 k ELB 4xx e 39,9 k ELB 5xx no ALB01 em 90 d.** Os 5xx coincidem com horários sem target
   (abas em laço fora do expediente). Os 4xx não foram investigados nesta análise; a suspeita, não
   verificada, é scanner da internet batendo na regra default sem destino.
3. A latência p90 do gateway chega a 35,9 s e a de personas a 47 s em alguns dias, com SSE e geração
   síncrona no caminho. Não afeta o custo, mas deve entrar no dimensionamento de produção.

---

### Como reproduzir

```bash
export AWS_PROFILE=aws_aira_plataform AWS_REGION=us-east-1
aws ce get-cost-and-usage --time-period Start=2026-07-04,End=2026-10-02 --granularity MONTHLY \
  --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE
aws cloudwatch get-metric-data --metric-data-queries file://queries.json \
  --start-time 2026-07-04T00:00:00Z --end-time 2026-10-02T12:00:00Z   # RequestCount/5xx/4xx por TG, CPU/Mem por serviço
aws logs start-query --log-group-name <gateway-log-group> --query-string \
  'filter msg="incoming request" | parse req.url /^(?<p>[^?]*)/ | stats count(*) as n by req.method, p | sort n desc'
aws logs filter-log-events --log-group-name /aws/lambda/aira-dev-work-hours-controller   # AccessDenied do RDS
```
