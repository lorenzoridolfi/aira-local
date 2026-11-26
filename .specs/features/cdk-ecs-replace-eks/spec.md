# Substituir EKS por ECS Fargate no CDK (espelhando a conta aira-*) — Especificação

## Problem Statement

O CDK em `infra/cdk` declara a computação como **EKS** (stack separada
`AiraEksStack`), mas a conta real `546494700342` (AIRA-DEV) roda **ECS Fargate**
no cluster `Aira-Cluster` com 5 serviços atrás de 2 ALBs
(`docs/infra/aws-trace-dev-2026-06-17.md`). O CDK está desatualizado. Vamos
**remover o EKS** e **adicionar ECS Fargate espelhando a topologia real**, e
tornar o CDK **deployável na ministack** (emulador AWS local, `:4566`), **sem
deployar na conta real**.

## Goals

- [ ] Remover toda a pegada de EKS do CDK.
- [ ] Adicionar ECS Fargate que **espelha a conta aira-***: 5 serviços (front,
      gateway, app, auth, personas), 2 ALBs (front + API path-routing), task role
      compartilhada + execution role, ECR do front incluído.
- [ ] Front migrado para **container ECS** (como no real), saindo do CloudFront.
- [ ] CDK deployável na **ministack via `cdklocal`** (`bootstrap:local` +
      `deploy:local`), com rede provisionada por `AiraNetworkStaging`.
- [ ] **Definição de pronto:** `cdklocal deploy` verde na ministack (control-plane)
      **+ validação subindo os 5 containers** para confirmar que funciona.
- [ ] `cdk synth`/`test` verdes; `cdk deploy` na conta real continua existindo
      (mas **não** é executado).

## Out of Scope

| Item | Motivo |
| --- | --- |
| Demais divergências CDK↔AWS não relacionadas a computação (pg 16↔18.4, cripto Redis, single-AZ) | Foco é EKS→ECS + espelhar a topologia de compute; "mexa o necessário" se aplica ao que a migração exigir |
| Executar `cdk deploy` na conta aira-* real | Diretriz explícita: **NÃO executar na conta real** |
| Corrigir o bypass de auth do dev | Diretriz: **espelhar o formato real** (mantém path-routing direto a serviços) ⚠️ ver nota de segurança |
| Manifestos `infra/k8s/` e a emulação `kind` | Substituídos conceitualmente pelo ECS; remoção dos manifestos não é exigida nesta feature (só a parte CDK) |

> ⚠️ **Nota de segurança (decisão consciente do usuário):** espelhar o real implica
> reproduzir o roteamento `/api/app*`,`/api/auth*`,`/api/personas*` direto aos
> serviços (gateway contornável) — o bypass documentado na seção 6.6 do trace.
> Registrado aqui para rastreabilidade; adotado por escolha explícita.

---

## Decisões confirmadas

1. **Topologia:** espelha a conta aira-* — 5 serviços Fargate, 2 ALBs, path-routing.
2. **Front:** vira serviço ECS (container, ex.: Apache servindo a SPA), com ALB
   próprio. CloudFront sai do caminho ativo (no real está disabled/legado).
3. **Placement:** `EcsConstruct` integrado na `AiraPlatformStack`.
4. **Deploy local:** `cdklocal` apontando para a ministack (`:4566`), profile
   `ministack` (`test/test`); rede via `AiraNetworkStaging` (cria VPC) primeiro,
   outputs alimentam `infra/cdk/.env`.
5. **Pronto:** control-plane verde na ministack + containers subidos para validação.

---

## User Stories

### P1: Remover o EKS do CDK ⭐ MVP

**Acceptance Criteria**:
1. WHEN o repo é inspecionado THEN `bin/eks.ts`, `lib/eks-stack.ts`,
   `lib/aws-lb-controller-iam-policy.json` SHALL não existir.
2. WHEN `grep -ri "eks|kubectl|irsa|kubeconfig|k8s" infra/cdk` (fora de
   node_modules/cdk.out) THEN não SHALL haver referência funcional ativa.
3. WHEN `.env.example` é lido THEN não SHALL conter `AIRA_EKS_*`/`AIRA_RDS_SG_ID`.

**Independent Test**: `find infra/cdk -name 'eks*'` vazio; grep sem uso ativo.

---

### P1: ECS Fargate espelhando a conta real ⭐ MVP

**Acceptance Criteria**:
1. WHEN `cdk synth AiraPlatformStaging` roda THEN o template SHALL conter
   `AWS::ECS::Cluster` (1), `AWS::ECS::Service` (5), `AWS::ECS::TaskDefinition` (5)
   FARGATE — front(:80), gateway(:3000), app(:3001), auth(:3002), personas(:5802).
2. WHEN o template é inspecionado THEN SHALL existir **2** ALBs internet-facing:
   um para o **front** (default → front TG :80) e um para a **API** com regras de
   path `/api/app*`→app, `/api/personas*`→personas, `/api/auth*`→auth, `/api/*`→
   gateway e default→fixed-response 404.
3. WHEN as task defs são inspecionadas THEN cada uma SHALL referenciar a imagem do
   ECR correspondente (incl. `aira/frontend`), usar a **task role compartilhada**
   (com `GetSecretValue`+`sqs:*`) e a **execution role** (pull ECR + logs + inject).
4. WHEN o auth é configurado THEN SHALL injetar `GOOGLE_CLIENT_ID`,`SES_SMTP_USER`,
   `SES_SMTP_PASS` via ECS secrets (como no real); demais leem o secret em runtime
   (`AWS_SECRET_NAME`).
5. WHEN as SGs são inspecionadas THEN os serviços SHALL receber tráfego dos ALBs e
   o RDS/Redis SHALL aceitar dos serviços (sem 0.0.0.0/0 nos dados).

**Independent Test**: asserts de contagem ECS/ALB/regras no teste unitário passam.

---

### P1: Front no ECS (remoção do CloudFront ativo) ⭐ MVP

**Acceptance Criteria**:
1. WHEN o front é servido THEN SHALL vir do serviço ECS `front` atrás do ALB de
   front (não mais do CloudFront/S3).
2. WHEN a stack é sintetizada THEN o `WebConstruct`/CloudFront SHALL ter sido
   removido do caminho ativo (sem behavior `/api/*`; sem dependência de `apiAlbDomain`).
3. WHEN o ECR é inspecionado THEN SHALL existir repositório `aira/frontend`.

**Independent Test**: template não tem `AWS::CloudFront::Distribution` ativa; front TG existe.

---

### P1: Pipeline integra com ECS ⭐ MVP

**Acceptance Criteria**:
1. WHEN o `PipelineConstruct` é lido THEN o deploy das APIs **e do front** SHALL
   usar `aws ecs update-service --force-new-deployment`; `kubeconfigSecretArn`
   SHALL ter sido removido e o front SHALL buildar imagem Docker (não S3 sync).
2. WHEN a `CodeBuildRole` é inspecionada THEN SHALL ter `ecs:UpdateService`/
   `DescribeServices` (escopado) + `iam:PassRole` das roles de task/exec.

**Independent Test**: synth do pipeline sem refs a kubeconfig/CloudFront-invalidation.

---

### P1: Deploy na ministack via cdklocal ⭐ MVP

**Acceptance Criteria**:
1. WHEN `infra/cdk/package.json` é lido THEN SHALL haver `aws-cdk-local` (devDep) e
   scripts `bootstrap:local`, `deploy:network:local`, `deploy:local` usando `cdklocal`.
2. WHEN `bin/aira.ts` roda com flag local THEN o cdk-nag SHALL poder ser desligado
   (`enableCdkNag:false`) para o caminho local, mantendo `true` no real.
3. WHEN o procedimento do README é seguido THEN `cdklocal deploy AiraNetworkStaging`
   e depois `cdklocal deploy AiraPlatformStaging` SHALL terminar verde na ministack.
4. WHEN a validação roda THEN os 5 containers SHALL subir localmente (mecanismo
   disponível) e o gateway SHALL responder em `/health` — confirmando o desenho.

**Independent Test**: `curl localhost:4566/_ministack/health` OK; `cdklocal deploy`
verde; smoke do gateway.

---

## Edge Cases

- WHEN a ministack não executa ECS data-plane THEN a feature SHALL entregar o
  control-plane verde e a validação de containers SHALL usar o caminho de container
  local disponível (kind/compose), documentando a limitação.
- WHEN `githubConnectionArn` é omitido THEN o ECS SHALL sintetizar sem o pipeline.
- WHEN não há cert ACM THEN os ALBs SHALL usar listener HTTP (:80) — TLS/:443 fica
  com cert opcional (real usa `*.mjvmobile.com.br`).
- WHEN o cdk-nag roda no caminho real THEN violações de ECS/ALB SHALL estar
  suprimidas com justificativa ou corrigidas; o synth não pode falhar.

---

## Requirement Traceability

| ID | Story | Phase | Status |
| --- | --- | --- | --- |
| ECS-01 | Remover EKS (arquivos) | Tasks | Pending |
| ECS-02 | Remover EKS (env/refs/README) | Tasks | Pending |
| ECS-03 | Cluster + 5 services Fargate | Tasks | Pending |
| ECS-04 | 2 ALBs (front + API path-routing) | Tasks | Pending |
| ECS-05 | Task/exec roles compartilhadas + secrets | Tasks | Pending |
| ECS-06 | SGs por tier/serviço | Tasks | Pending |
| ECS-07 | Front no ECS + ECR frontend | Tasks | Pending |
| ECS-08 | Remover CloudFront ativo | Tasks | Pending |
| ECS-09 | Pipeline deploy via ECS (incl. front) | Tasks | Pending |
| ECS-10 | cdklocal + scripts + bin toggle nag | Tasks | Pending |
| ECS-11 | AiraNetworkStaging → .env (rede local) | Tasks | Pending |
| ECS-12 | Testes + synth + lint verdes | Tasks | Pending |
| ECS-13 | Validação: deploy local + containers up | Tasks | Pending |

**Coverage:** 13 total.

---

## Success Criteria

- [ ] `pnpm --filter @aira/cdk synth AiraPlatformStaging` sem "Found errors".
- [ ] `pnpm --filter @aira/cdk test` passa (asserts ECS/2-ALB; sem refs EKS).
- [ ] Template: ECS Cluster + 5 Fargate services + 2 ALBs + regras de path.
- [ ] `cdklocal deploy` (network + platform) verde na ministack.
- [ ] 5 containers sobem localmente e gateway responde `/health`.
- [ ] Sem CloudFront ativo; front servido por ECS.
</content>
