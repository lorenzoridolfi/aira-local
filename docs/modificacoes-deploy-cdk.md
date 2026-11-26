# Modificações para o Deploy da Plataforma (CDK + Imagens)

> Registro das alterações feitas para **subir a `AiraPlatformStack` no CloudFormation**
> (conta `465004565677`, região `us-east-1`, profile `conta-pessoal`) e **publicar as
> imagens dos serviços no ECR**. O código existente tinha vários bloqueios que só
> aparecem em tempo de deploy; cada correção abaixo é mínima e sem mudança de
> comportamento. Última atualização: 2026-05-30.

---

## 1. Contexto

A infra foi aplicada em **4 fases**, descomentando os constructs em
`infra/cdk/lib/aira-platform-stack.ts` e fazendo `cdk deploy` a cada fase:

| Fase | Conteúdo | Status |
| --- | --- | --- |
| 1 | Network / Security Groups | ✅ |
| 2 | Dados (RDS, Redis, S3+KMS, ECR, Secrets, SQS) | ✅ |
| 3 | Aplicação (CloudFront, Lambda, Step Functions, WebSocket, SES) | ✅ |
| 4 | Observability + ApiAppRole | ✅ |
| — | Pipeline (CI/CD GitHub) | ⏸️ fora — repo está no **GitLab** (`gitlab.mjv.com.br/mjv-aira/aira-plataform`) |

A VPC **não** é criada pela `AiraPlatformStack` (ela apenas importa por ID). Foi criada
por uma stack separada `AiraNetworkStaging` — ver [`procedimento-rede-vpc.md`](./procedimento-rede-vpc.md).

---

## 2. Correções nos constructs do CDK (bloqueios de deploy)

Commit: `fix(cdk): corrige bloqueios de deploy nos constructs da plataforma` (`3636a4c`).

| Arquivo | Mudança | Motivo |
| --- | --- | --- |
| `lib/network-construct.ts` | Descrições de SG e regras de ingress só com ASCII (`público`→`publico`, `só`→`so`, `→`→`to`) | EC2 rejeita acento/seta em `GroupDescription`; regras de ingress só aceitam o conjunto `a-zA-Z0-9. _-:/()#,@[]+=&;{}!$*` (sem `>`) |
| `lib/elasticache-construct.ts` | `'K8s pods → Redis'` → `'K8s pods to Redis'` | Mesma restrição de ASCII na descrição da regra de ingress do SG do Redis |
| `lib/rds-construct.ts` | `functionName: aira-${env}-rds-rotation` na `HostedRotation` | O nome auto-gerado (`RdsInstanceSecretAttachmentRotation…-Lambda`) estourava o limite de **64 chars** do nome de função Lambda |
| `lib/websocket-api-construct.ts` | `accessLogSettings` ganhou `format` (JSON) além do `destinationArn` | API Gateway v2 exige **`destinationArn` E `format`** quando há access log; só com o ARN retorna `BadRequestException` |
| `lib/s3-buckets-construct.ts` | Bucket de access-logs com `objectOwnership: BUCKET_OWNER_PREFERRED` | CloudFront (logging legado) entrega logs **via ACL**; o padrão moderno `BucketOwnerEnforced` (ACLs off) é rejeitado |
| `lib/lambda-construct.ts` | Descrição da função em ASCII | Preventivo (descrição de Lambda aceita UTF-8, mas normalizado por consistência) |

> No `aira-platform-stack.ts`, ao ativar o Lambda (fase 3) foi necessário **descomentar
> a supressão do `BucketNotificationsHandler`** (cdk-nag `IAM4`) — esse handler interno
> do CDK só é criado quando o `addEventNotification` do Lambda entra na stack. O arquivo
> em si voltou idêntico ao HEAD ao final (o comentar/descomentar foi só mecanismo de
> faseamento).

---

## 3. Novos arquivos — provisionamento de rede

Commit: `feat(cdk): adiciona stack de provisionamento de rede (VPC) e procedimento` (`92a8c57`).

| Arquivo | Conteúdo |
| --- | --- |
| `infra/cdk/lib/network-provisioning-stack.ts` | `NetworkProvisioningStack`: VPC `172.18.32.0/24`, 2 subnets públicas + 2 privadas `/26`, IGW, NAT, route tables, VPC endpoints, flow logs. AZs fixas (`us-east-1a/1b`) para alinhamento determinístico com a importação |
| `infra/cdk/bin/network.ts` | Entry point separado. Roda via `cdk --app "npx ts-node bin/network.ts" deploy` (não altera `cdk.json`/`bin/aira.ts`) |
| `docs/procedimento-rede-vpc.md` | Passo a passo da criação da rede e a relação import-vs-create entre as duas stacks |

---

## 4. Correções no build das imagens (Docker → ECR)

Imagens **ARM64** (nós Graviton), build local via `docker buildx` + QEMU, push para
`465004565677.dkr.ecr.us-east-1.amazonaws.com`. Mapeamento:

| Repo ECR | Dockerfile |
| --- | --- |
| `aira/api-gateway` | `apps/api-gateway/Dockerfile` |
| `aira/api-app` | `apps/api-app/Dockerfile` |
| `aira/api-auth` | `apps/api-auth/Dockerfile` |
| `aira/api-personas` | `apps/api-personas-sinteticas-quali-legacy/Dockerfile` |
| `aira/keycloak` | `docker/keycloak/Dockerfile` |

Correções aplicadas (ainda **não commitadas**):

| Arquivo | Mudança | Motivo |
| --- | --- | --- |
| `package.json` (raiz) | `"prepare": "node scripts/setup-hooks.mjs \|\| true"` | No build Docker o `pnpm install` dispara o `prepare`, que roda `scripts/setup-hooks.mjs`; os Dockerfiles não copiam `scripts/` → `Cannot find module` → install falha. O `\|\| true` torna o passo tolerante (alinhado ao comentário do script: "falha silenciosamente em CI") |
| `apps/api-personas-sinteticas-quali-legacy/Dockerfile` | Paths `apps/api-ia/` → `apps/api-personas-sinteticas-quali-legacy/` | O diretório `apps/api-ia` não existe (rename não propagado); o Dockerfile copiava de um caminho inexistente |
| `apps/api-app/Dockerfile` | `RUN pnpm prisma:generate` antes do `pnpm build` (nest build) | O `prisma generate` roda no `pnpm install`, **antes** de o `schema.prisma` ser copiado → gera um Client stub sem os tipos dos modelos (`InputJsonValue`/`JsonNull`) → `nest build` quebra com 14 erros de TypeScript |
| `apps/api-{gateway,app,auth}/Dockerfile` | `FROM node:20-alpine` → `FROM node:24.16-alpine` | Padronização para **Node.js 24.16** nas imagens dos serviços Node |
| `.dockerignore` (novo, raiz) | Ignora `node_modules`, `.git`, `dist`, `cdk.out`, etc. | Sem ele, o contexto de build (raiz do monorepo) subia `node_modules` inteiro, inviabilizando o build |

**Status das imagens (ARM64, no ECR):** `api-gateway`, `api-app`, `api-auth` (Node 24.16), `api-personas` (Python), `keycloak` — todas com tags `:latest` e `:<git-sha>`.

> ⚠️ Gotcha de shell: em **zsh**, `$var:latest` (sem chaves) aplica o modificador `:l` e
> vira `${var:l}atest` (ex.: push para `api-personasatest`). Use sempre `${var}:latest`
> com chaves nos comandos de tag/push.

**Comandos de referência:**

```bash
export AWS_PROFILE=conta-pessoal
REG=465004565677.dkr.ecr.us-east-1.amazonaws.com
# QEMU + buildx (uma vez)
docker run --privileged --rm tonistiigi/binfmt --install arm64
docker buildx create --name airabuilder --driver docker-container --use --bootstrap
# login + build/push (contexto = raiz do repo p/ os serviços Node)
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin "$REG"
docker buildx build --platform linux/arm64 \
  -t "$REG/aira/api-gateway:latest" -f apps/api-gateway/Dockerfile . --push
```

---

## 5. Configuração operacional (fora do git)

Não são alterações de código, mas fazem parte do deploy:

- **`infra/cdk/.env`** (gitignored): preenchido com os IDs **reais** da VPC criada —
  `AIRA_VPC_ID=vpc-0aa6bb68488e614e6`, subnets correspondentes, `AIRA_VPC_CIDR=172.18.32.0/24`.
  Atenção ao **alinhamento AZ↔índice**: `_1`→`us-east-1a`, `_2`→`us-east-1b`.
- **Secrets** (`aira/staging/anthropic-api-key`, `aira/staging/keycloak/client-secret`):
  preenchidos com **valores fake** por enquanto (substituir pelos reais). O
  `app/jwt-secret` é auto-gerado.
- **Limpeza de órfãos**: deploys que falham deixam órfãos por causa de
  `RemovalPolicy.RETAIN`/`deletionProtection` (RDS, buckets, ECR, KMS, bucket web).
  Esses recursos precisam ser deletados manualmente antes de cada retry (senão
  conflitam por nome).

---

## 6. Padrões e aprendizados (para evitar reincidência)

- **ASCII em recursos EC2**: descrição de Security Group e de regra de ingress **não
  aceitam** acento/seta/`>`. Manter ASCII.
- **Limite de 64 chars em nomes de Lambda**: rotação hosted do Secrets Manager pode
  estourar — passar `functionName` explícito.
- **API Gateway v2 access log**: `destinationArn` **e** `format` são obrigatórios juntos.
- **CloudFront logging legado** exige bucket com ACLs (`BUCKET_OWNER_PREFERRED`).
- **`RETAIN`/`deletionProtection`** protegem dados em produção, mas num 1º deploy que
  falha geram órfãos que bloqueiam o retry — limpar antes de re-deployar.
- **`prepare` na raiz** deve ser tolerante a ambientes sem `scripts/`/git (Docker/CI).

---

## 7. EKS (migração do K8s para o CDK)

> ⚠️ **Mudança de arquitetura:** o `arquitetura-cdk.md` documentava "K8s self-managed em
> EC2, fora do CDK, sem EKS". Por decisão do time, migramos para **EKS gerenciado via CDK**.
> O `arquitetura-cdk.md` deve ser atualizado para refletir isso.

Stack **separada** `AiraEksStaging` (`infra/cdk/bin/eks.ts` + `lib/eks-stack.ts`) — não
toca na `AiraPlatformStack`. Commit `6ef5e2c`. Deployada com sucesso (~14 min).

- **Cluster** (L1 `CfnCluster`) Kubernetes **1.33**, importando a mesma VPC do `.env`;
  `AuthenticationMode=API` (access entries, sem `aws-auth` configmap), endpoint
  público+privado, logging do control plane, `bootstrapClusterCreatorAdminPermissions`.
- **Managed node group** ARM64 (`AL2023_ARM_64_STANDARD`), **t4g.medium SPOT** nas subnets
  privadas, scaling 1/1/2 — casa com as imagens Graviton publicadas no ECR.
- **IAM**: roles de cluster e de nó (managed policies oficiais do EKS) + **OIDC provider**
  (habilita IRSA).
- **L1** de propósito: evita o `kubectlLayer`/`KubectlProvider` exigidos pelo L2
  `eks.Cluster` (não instalados); o deploy das cargas continua por `kubectl`/pipeline.

Rodar: `cd infra/cdk && cdk --app "npx ts-node --prefer-ts-exts bin/eks.ts" deploy AiraEksStaging`.
Acessar: `aws eks update-kubeconfig --name aira-staging --region us-east-1`.

**Custo:** control plane ~US$0,10/h (~US$73/mês se 24×7) + nó SPOT t4g.medium (~centavos/h).
Cobrança é horária — `cdk destroy` para a cobrança.

**Gotcha kubectl:** se o `kubectl` local der `invalid apiVersion client.authentication.k8s.io/v1alpha1`,
atualize o `aws-cli`/`kubectl` ou troque `v1alpha1`→`v1beta1` no `~/.kube/config` (problema local, não do cluster).

**Próximos passos do EKS:** wiring de IRSA (trust da `ApiAppRole`/roles de service account
ao OIDC provider), addons (CoreDNS/kube-proxy/vpc-cni/EBS CSI), deploy dos manifests dos 5
serviços, e `kubectl set image` no CI (GitLab).

## 8. Pendências

- **CI/CD no GitLab**: o `PipelineConstruct` é GitHub-CodeStar — não serve. Avaliar
  GitLab CI nativo (`.gitlab-ci.yml`) ou CodeStar GitLab self-managed.
- **Secrets reais**: trocar os valores fake de Anthropic/Keycloak.
- **Migrations no RDS**: schema + extensões `pgcrypto`/`uuid-ossp` (rodar de dentro da
  VPC — bastion ou pods K8s).
- **Frontend (A3 — RESOLVIDO)**: o app `web` passou de **378 → 0 erros** de TypeScript e
  foi publicado (`s3 sync` em `aira-web-staging` + invalidação CloudFront
  `dmadof6seszi5.cloudfront.net`). As causas eram quase todas **config de resolução de
  tipos com pnpm**, não bugs de código:
  - `apps/web/tsconfig.json`: faltava `skipLibCheck` (tsc checava `.d.ts` de
    node_modules → 219 erros transitivos) e tinha **`preserveSymlinks: true`**, que com
    pnpm quebra a resolução via symlink (identidade dupla de `@types/react` no `@aira/ui`
    → 63 erros; `@tiptap/pm`→`prosemirror`; `framer-motion`). Remover `preserveSymlinks`
    afeta só o typecheck (o Vite tem resolução própria).
  - TipTap v3: `@tiptap/react` não re-exporta `Editor`/`NodeViewProps`/`Extension` →
    adicionado `@tiptap/core@3.23.1` e imports movidos.
  - Radix Accordion (`type` obrigatório), recharts v3 (`payload`/`label`) e alguns
    tipos/handlers ajustados. Commit `56e6aee`.
- **Commit das correções de build**: `package.json`, `.dockerignore`,
  `apps/api-personas-sinteticas-quali-legacy/Dockerfile` ainda não commitados.
- **Produção**: `AiraNetworkProd` + `AiraPlatformProd` (multi-AZ).
