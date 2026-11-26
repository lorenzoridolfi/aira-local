# Design — EKS → ECS Fargate (espelhando a conta aira-*) + deploy na ministack

## Topologia-alvo (espelha o trace dev §3.1/3.2)

```mermaid
graph TD
    subgraph PUB["Internet"]
      U["Browser"]
    end
    U -->|"host front"| ALBF["ALB front (internet-facing)<br/>:80 default → front TG"]
    U -->|"host gateway / API"| ALBA["ALB API (internet-facing) :80<br/>path rules"]
    ALBF --> FRONT["Fargate front :80 (Apache + SPA)"]
    ALBA -->|"/api/app*"| APP["Fargate api-app :3001"]
    ALBA -->|"/api/personas*"| PERS["Fargate api-personas :5802"]
    ALBA -->|"/api/auth*"| AUTH["Fargate api-auth :3002"]
    ALBA -->|"/api/*"| GW["Fargate api-gateway :3000"]
    ALBA -.->|"default"| F404["fixed-response 404"]
    GW --> APP; GW --> AUTH; GW --> PERS
    FRONT & GW & APP & AUTH & PERS --> SEC["Secrets Manager (AWS_SECRET_NAME)"]
    APP --> RDS["RDS Postgres"]; GW --> RDS; AUTH --> RDS; PERS --> RDS
    APP --> REDIS["Redis"]; GW --> REDIS; APP --> SQS["SQS"]
```

> Espelha o real: **path-routing direto a serviços** (gateway contornável — bypass
> documentado, adotado por decisão explícita). 256 CPU / 512 MB, desired=1, sem IP
> público, subnets privadas, **task role compartilhada** + **execution role**.

---

## Componente novo: `lib/ecs-construct.ts`

**Props** (`EcsProps`): `environment`, `vpc`, `repositories` (incl. `frontend`),
`appSecret` (runtime), `authInjectedSecrets` (GOOGLE_CLIENT_ID, SES_SMTP_*),
`certificateArn?` (ALB :443 quando presente; senão :80), SGs (de `NetworkConstruct`
ou criadas aqui), e os recursos a conceder (queues, documents, redis endpoint).

**Cria:**
1. **Cluster** `ecs.Cluster` (`aira-${env}`, ou `Aira-Cluster`), `containerInsights`.
2. **Execution role** (`AiraExecutionRole`): `AmazonECSTaskExecutionRolePolicy` +
   `GetSecretValue` nos secrets injetados/boot.
3. **Task role compartilhada** (`AiraTaskRole`): `GetSecretValue`/`DescribeSecret`
   no `appSecret`, `sqs:*` nas filas, S3 documents (multipart) — reusa os grants
   hoje em `apiAppRole` (que é absorvida aqui).
4. **Log groups** por serviço (`/aira/${env}/<svc>`, 30d).
5. **5 task defs Fargate** (256/512), 1 container cada, imagem
   `repositoryUriForTag('latest')`, portMapping da porta do serviço, env
   `{ AWS_SECRET_NAME, AWS_REGION, NODE_ENV }`; **auth** com `secrets:` (ECS) p/
   GOOGLE_CLIENT_ID/SES_SMTP_*; logging → log group.
6. **5 Fargate services** (`desiredCount:1`, subnets privadas, `assignPublicIp:false`,
   SG por serviço), associados aos TGs:
   - `front` → ALB front (TG :80, health `/`).
   - `gateway` → ALB API TG :3000 (regra `/api/*`, health `/health`).
   - `app` → ALB API TG :3001 (regras `/api/app`,`/api/app/*`).
   - `auth` → ALB API TG :3002 (regras `/api/auth`,`/api/auth/*`).
   - `personas` → ALB API TG :5802 (regras `/api/personas`,`/api/personas/*`).
7. **2 ALBs** `elbv2.ApplicationLoadBalancer` internet-facing:
   - **front**: listener (cert? :443 : :80) → default forward front TG.
   - **API**: listener com `addAction` por prioridade (path patterns acima) e
     `defaultAction` = fixed-response 404.
   Expostos: `albFrontDnsName`, `albApiDnsName`.
8. **SGs**: ALB SGs (443/80 de 0.0.0.0/0); SG por serviço aceitando do ALB
   correspondente; ingress 5432 no RDS SG e 6379 no Redis SG a partir das SGs de
   serviço (reusar `network.rdsSecurityGroup`/`ecsSecurityGroup` onde fizer sentido).

**cdk-nag** (suprimir com justificativa no caminho real): `ECS2` (env não-secreta),
`ELB2` (access logs ALB), `EC23` (ALB público — já tratado no Network), e o
**bypass de path-routing** é decisão de produto (documentado na spec).

---

## Mudanças em arquivos existentes

| Arquivo | Mudança | ID |
| --- | --- | --- |
| `lib/aira-platform-stack.ts` | Instanciar `EcsConstruct`; absorver `apiAppRole` na task role compartilhada (`ecs-tasks`); **remover** `WebConstruct`; outputs `AlbFrontDns`/`AlbApiDns`; comentário de cabeçalho → ECS | ECS-03,05,08 |
| `lib/ecr-construct.ts` | Adicionar repo `frontend` (`aira/frontend`) | ECS-07 |
| `lib/pipeline-construct.ts` | Remover `kubeconfigSecretArn`; APIs+front via `aws ecs update-service --force-new-deployment`; front passa a buildar Docker (não Vite/S3); role com `ecs:UpdateService`/`DescribeServices`+`iam:PassRole` | ECS-09 |
| `lib/network-construct.ts` | Ajustar SGs se necessário (per-service / 2 ALB SGs) | ECS-06 |
| `bin/aira.ts` | Remover `apiAlbDomain` (EKS); toggle `enableCdkNag` por env local (`CDK_LOCAL`) | ECS-02,10 |
| `bin/network.ts` | Já cria VPC (`NetworkProvisioningStack`) — usado no deploy local; revisar p/ ministack | ECS-11 |
| `README.md` | Trocar K8s/EKS/kubectl→ECS; documentar procedimento `cdklocal`/ministack + rede | ECS-02,10 |
| `package.json` (@aira/cdk) | devDep `aws-cdk-local`; scripts `bootstrap:local`,`deploy:network:local`,`deploy:local` | ECS-10 |
| `.env.example`/`.env` | Remover `AIRA_API_ALB_DOMAIN`/`AIRA_EKS_*`/`AIRA_RDS_SG_ID`; documentar vars de VPC vindas do deploy de rede | ECS-02,11 |
| `test/aira-platform-stack.test.ts` | Asserts ECS (cluster=1, services=5, taskdefs=5 FARGATE), 2 ALBs + regras; remover asserts de CloudFront; ajustar contagem S3 (sem bucket web) | ECS-12 |

### Arquivos a deletar
- `bin/eks.ts`, `lib/eks-stack.ts`, `lib/aws-lb-controller-iam-policy.json`
- `lib/web-construct.ts` (front sai do CloudFront) — confirmar nenhum outro uso

---

## Deploy na ministack (cdklocal) — procedimento

**Setup (uma vez):** `docker compose up -d ministack` → `curl :4566/_ministack/health`;
profile `ministack` (já criado por `infra:bootstrap`); `aws-cdk-local` instalado;
`cdklocal bootstrap aws://000000000000/us-east-1`.

**Rede primeiro:** `cdklocal deploy AiraNetworkStaging` → capturar outputs (VPC ID,
subnets) → gravar em `infra/cdk/.env` (`AIRA_VPC_ID`, `AIRA_*_SUBNET_*`, `AIRA_VPC_CIDR`).

**Plataforma:** `CDK_LOCAL=1 cdklocal deploy AiraPlatformStaging` (cdk-nag off no
caminho local) → cria cluster/serviços/task-defs/2 ALBs/TGs/regras (control-plane).

**Validação (containers):** buildar as 5 imagens e subir via o mecanismo de
container local disponível (kind `pnpm eks:local:up` / compose) e `curl` no
gateway `/health`. Documentar limitação se a ministack não tiver ECS data-plane.

---

## Riscos & mitigação

- **ministack sem ECS/ECR data-plane:** entregar control-plane verde; validar
  containers pelo caminho local existente; documentar. (não confirmado — valido ao rodar)
- **cdk-nag bloqueando synth:** toggle local + supressões justificadas no real.
- **VPC importada vs criada:** rede via `AiraNetworkStaging` primeiro; outputs→.env.
- **Remoção do `WebConstruct`:** verificar referências (apiAlbDomain, outputs, testes).
- **Ordem de constructs:** ECS depende de network/ecr/secrets/rds/redis/sqs/documents.

## Plano de tasks (detalhe em tasks.md)
T1 Remover EKS + limpeza refs (ECS-01,02) · T2 `EcsConstruct` 5 svc/2 ALB/roles/SG
(ECS-03..06) · T3 Front no ECS + ECR frontend + remover CloudFront (ECS-07,08) ·
T4 Integrar na stack + pipeline ECS (ECS-09) · T5 cdklocal/scripts/bin/README/.env
(ECS-10,11) · T6 Testes+synth+lint (ECS-12) · T7 Deploy local + validação containers
(ECS-13).
</content>
