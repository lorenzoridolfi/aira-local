# Tasks — EKS → ECS Fargate (espelha aira-*) + ministack

> Convenções: cada task = commit atômico. Gate global: `pnpm --filter @aira/cdk
> typecheck && lint && synth AiraPlatformStaging && test` verde ao final das tasks
> de código. cdk-nag desligável só no caminho local (`CDK_LOCAL=1`).

---

## T1 — Remover a pegada do EKS  `[ECS-01, ECS-02]`

- **What**: Deletar EKS e limpar referências.
- **Where**: `bin/eks.ts`, `lib/eks-stack.ts`, `lib/aws-lb-controller-iam-policy.json`
  (delete); `bin/aira.ts` (remover `apiAlbDomain`/comentário EKS);
  `.env`/`.env.example` (remover `AIRA_API_ALB_DOMAIN`, `AIRA_EKS_ADMIN_ARNS`,
  `AIRA_RDS_SG_ID`); `README.md` (menções EKS/kubectl/IRSA — atualizadas em T5).
- **Depends on**: —
- **Done when**: `find infra/cdk -name 'eks*'` vazio; `grep -ri "eks\|kubectl\|irsa\|kubeconfig" infra/cdk/bin infra/cdk/lib` sem uso ativo.
- **Gate**: `pnpm --filter @aira/cdk typecheck` (pode quebrar refs a remover — resolvidas em T4).

## T2 — `EcsConstruct`: cluster, 5 serviços, 2 ALBs, roles, SGs  `[ECS-03, ECS-04, ECS-05, ECS-06]`

- **What**: Criar `lib/ecs-construct.ts` espelhando o trace §3.1/3.2.
- **Where**: novo `lib/ecs-construct.ts`.
- **Reuses**: `EcrConstruct.repositories`, `NetworkConstruct` SGs/vpc, secret de runtime.
- **Done when**: construct exporta `albFrontDnsName`/`albApiDnsName`; cria cluster,
  5 task defs Fargate (256/512), 5 services (front:80, gw:3000, app:3001, auth:3002,
  personas:5802), 2 ALBs (front default + API path-routing + 404), task role
  compartilhada (`ecs-tasks`, GetSecretValue+sqs+s3) e execution role; auth com
  `secrets:` ECS. cdk-nag suprimido/justificado.
- **Tests**: cobertos em T6.
- **Gate**: compila isolado (`typecheck`).

## T3 — Front no ECS + ECR `frontend` + remover CloudFront  `[ECS-07, ECS-08]`

- **What**: Adicionar repo `frontend` ao ECR; garantir service `front` no `EcsConstruct`;
  remover `WebConstruct`/CloudFront do caminho ativo.
- **Where**: `lib/ecr-construct.ts` (+`frontend`); `lib/web-construct.ts` (delete);
  `lib/aira-platform-stack.ts` (remover instanciação do `web`).
- **Depends on**: T2.
- **Done when**: ECR tem `aira/frontend`; sem `AWS::CloudFront::Distribution` ativa;
  front servido pelo ALB de front.
- **Gate**: `typecheck`.

## T4 — Integrar na `AiraPlatformStack` + pipeline ECS  `[ECS-03, ECS-05, ECS-09]`

- **What**: Instanciar `EcsConstruct`; absorver `apiAppRole` como task role
  (`ec2`→`ecs-tasks`); atualizar `PipelineConstruct` (kubectl→`ecs update-service`,
  front via Docker, role com `ecs:*`/`iam:PassRole`, remover `kubeconfigSecretArn`);
  outputs novos; comentário de cabeçalho.
- **Where**: `lib/aira-platform-stack.ts`, `lib/pipeline-construct.ts`.
- **Depends on**: T2, T3.
- **Done when**: `cdk synth AiraPlatformStaging` gera o template completo sem erro de
  referência; pipeline sem refs a kubeconfig/S3-web.
- **Gate**: `pnpm --filter @aira/cdk synth AiraPlatformStaging` verde.

## T5 — cdklocal + scripts + bin toggle + README + .env  `[ECS-10, ECS-11, ECS-02]`

- **What**: Habilitar deploy na ministack.
- **Where**: `package.json` (@aira/cdk: devDep `aws-cdk-local`, scripts
  `bootstrap:local`/`deploy:network:local`/`deploy:local`); `bin/aira.ts`
  (`enableCdkNag` via `CDK_LOCAL`); `README.md` (procedimento cdklocal+ministack+rede,
  trocar EKS→ECS); `.env.example` (vars de VPC do deploy de rede).
- **Depends on**: T4.
- **Done when**: scripts presentes; `bin/aira.ts` desliga nag em `CDK_LOCAL=1`;
  README descreve o passo a passo (network→.env→platform).
- **Gate**: `pnpm --filter @aira/cdk synth` (real e `CDK_LOCAL=1`) verde.

## T6 — Testes + lint  `[ECS-12]`

- **What**: Atualizar `test/aira-platform-stack.test.ts` para a nova realidade.
- **Where**: `test/aira-platform-stack.test.ts`.
- **Depends on**: T4, T5.
- **Done when**: asserts: ECS Cluster=1, Service=5, TaskDefinition=5 (FARGATE), 2 ALBs
  internet-facing + regras de path; remover asserts de CloudFront; ajustar contagem S3
  (sem bucket web).
- **Gate**: `pnpm --filter @aira/cdk test && lint` verde.

## T7 — Deploy local + validação de containers  `[ECS-13]`

- **What**: Executar o procedimento na ministack e validar.
- **Where**: ambiente local (não altera código, salvo correções que surgirem).
- **Depends on**: T5, T6.
- **Status / achados (2026-06-18):**
  - ✅ `cdklocal bootstrap` na ministack.
  - ✅ `cdklocal deploy AiraNetworkStaging` (com `localMode`): VPC/subnets criadas.
    Foi preciso pular VPC Endpoints + Flow Logs e usar subnets isoladas
    (natGateways=0) — a CFN da ministack não emula `AWS::EC2::VPCEndpoint`/`EIP`/NAT.
  - ⚠️ `cdklocal deploy AiraPlatformStaging` (com `localMode`): cria ECR/IAM/Secrets
    e avança até a rede (19/96), mas **a CFN da ministack não emula vários tipos**:
    `AWS::ElasticLoadBalancingV2::*` (gateado), `AWS::StepFunctions::StateMachine`
    (gateado), `AWS::ApiGatewayV2::*` (gateado) e `AWS::EC2::SecurityGroupIngress`
    (regras cross-SG — **não gateado**, bloqueia o deploy completo). Além disso a
    ministack **não executa o data-plane de ECS** (containers não sobem nela).
  - ➡️ Por isso a validação de **containers de fato** é via **kind**
    (`pnpm eks:local:up`): kind v0.31 instalado, Dockerfiles dos 5 apps presentes.
- **Done when**: control-plane parcial deployado na ministack (ECR/IAM/Secrets +
  synth-local limpo) + containers sobem via kind e gateway responde `/health`;
  limitações da ministack documentadas (acima e no README).
- **Gate**: synth local 0 erros (✅) + containers via kind respondendo.

---

## Ordem de execução
T1 → T2 → T3 → T4 → T5 → T6 → T7 (sequencial; T2/T3 podem sobrepor mas T3 depende dos
tipos de T2). Commit por task.
</content>
