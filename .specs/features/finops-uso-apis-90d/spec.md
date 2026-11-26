# finops-uso-apis-90d — reduzir custo da conta AIRA-DEV pelo uso real das APIs

**Escopo:** Large (dividido em 3 ondas). **Status:** especificado, **não implementado**.
**Evidência:** [ANALISE.md](ANALISE.md) (90 d, coleta de 2026-10-02).

## Problema

A conta custa ~US$ 301/mês antes de impostos (US$ 341 faturado) para ≤ 84 k requisições úteis
em 90 dias (0,01 req/s). O custo é praticamente todo fixo. Em 73% das horas com ECS ligado, as
APIs recebem menos de 20 requisições.

## Requisitos

| ID | Requisito | Onde muda | Dono | Critério de aceite |
|---|---|---|---|---|
| FIN-01 | Work-hours controller para e liga o RDS | IAM da role `AiraPlatformDevStack-WorkHoursControllerServiceRole-*` (IaC fora deste repo) | infra | Log do controller sem `AccessDenied`; CE com `InstanceUsage:db.t3.small` < 400 h/mês |
| FIN-02 | Container Insights `disabled` (ou `standard`) no `Aira-Cluster` | config do cluster | infra | `USE1-CW:MetricsUsage` < US$ 3/mês |
| FIN-03 | Redimensionar tasks: front, gateway e auth → 0,25/0,5; squad → 0,5/1 | task defs (IaC) | infra + dev | 7 dias sem OOM/throttling; login (argon2id) com p95 < 1 s |
| FIN-04 | Redis → `cache.t4g.micro` (avaliar Valkey) | ElastiCache | infra | `NodeUsage:cache.t4g.micro` no CE; apps saudáveis |
| FIN-05 | AWS Budget de US$ 300 + Cost Anomaly Detection | Billing | infra | alerta recebido em e-mail de teste |
| FIN-06 | Front via CloudFront + S3; remover `AIRA-FRONT-SERVICE` + `loadBalancer02`; WAF no ALB01 | IaC + pipeline FRONTEND | infra + dev | `aira-plataform.mjvmobile.com.br` servido pelo CloudFront; ALB02 removido; WAF associado ao ALB01 |
| FIN-07 | `PersonaGruposProvider` não retenta em 401/403, limita tentativas e pausa com aba oculta | `apps/web/src/providers/PersonaGruposProvider.tsx` | dev (**este repo**) | teste unitário: 401 → 0 novas chamadas; logs do gateway com `POST .../stream/ticket` < 5% do total |
| FIN-08 | `maxAge` no CORS do gateway | `apps/api-gateway/src/app.ts:59` | dev (**este repo**) | resposta do preflight com `Access-Control-Max-Age`; `OPTIONS` < 5% do total |
| FIN-09 | Decidir o TGW attachment (rede MJV) | rede MJV | infra MJV | decisão registrada em STATE.md |
| FIN-10 | Decidir NAT instance em dev | VPC | infra | decisão registrada |
| FIN-11 | Decidir janela 07–20h e Fargate ARM64 | controller + builds | time | decisão registrada |

## Fora de escopo

- Savings Plans/RI em dev (conflitam com o desligamento fora do expediente).
- RDS t3.micro (memória insuficiente).
- Investigar os 200 k ELB 4xx do ALB01 (achado à parte).

## Restrição

O papel SSO `AWSReservedSSO_AIRA-DEV` é **read-only** para ECS, RDS e IAM. A IaC da conta
(`AiraPlatformDevStack`) **não está neste repositório**. FIN-01 a FIN-06 e FIN-09 a FIN-11 viram
pedido ao time de infra (formato de `finops-estimativa-producao/email-infra.md`). Só FIN-07 e
FIN-08 são código deste repo.
