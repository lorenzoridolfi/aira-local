# Registro de Operações Imperativas — EKS `aira-staging`

> **O que é este documento.** Um registro das **manipulações imperativas** feitas no
> cluster EKS de staging — comandos `kubectl` / `helm` / `kcadm` executados à mão que
> **não vivem no IaC** (CDK em `infra/cdk`) nem nos manifestos versionados
> (`infra/k8s/`). Até aqui esses passos só existiam em histórico de sessão; este doc os
> torna versionados, auditáveis e reexecutáveis pelo time.
>
> **Escopo.** Cobre o caminho EKS de **2026-05-30 a 2026-06-01**. A criação do cluster,
> node group, addons e IRSA é IaC (`infra/cdk/lib/eks-stack.ts`) — aqui registramos o
> que foi aplicado **por fora** do `cdk deploy`.
>
> Fontes de verdade relacionadas:
> [`infra/k8s/README.md`](../infra/k8s/README.md) ·
> [`docs/arquitetura-cdk.md`](./arquitetura-cdk.md) ·
> [`docs/keycloak-setup.md`](./keycloak-setup.md) ·
> [`docs/modificacoes-deploy-cdk.md`](./modificacoes-deploy-cdk.md)

---

## 1. Por que este documento existe

Boa parte do que põe a plataforma de pé no EKS foi feita **imperativamente**: secrets
criados via `kubectl`, componentes instalados via `helm`, roles concedidas no Keycloak
via `kcadm`, e regras de rede habilitadas fora do deploy. Esses passos:

- **não aparecem em `git`** (secrets e operações ad-hoc são, por definição, fora do repo);
- são **pré-requisito** para o cluster funcionar (sem eles, login quebra, logs não saem,
  rede não bloqueia);
- precisam ser **refeitos** se o cluster/stack for recriado.

> ⚠️ **Meta de longo prazo:** migrar o máximo destas operações para IaC ou para um gestor
> de segredos (External Secrets / Secrets Store CSI). A §12 lista o que ainda é drift.

---

## 2. Identidade do ambiente

| Item | Valor |
| --- | --- |
| Conta AWS | `465004565677` · profile local **`conta-pessoal`** |
| Região | `us-east-1` |
| Cluster EKS | `aira-staging` · Kubernetes **1.33** · node group ARM64 `t4g.medium` SPOT |
| VPC | `vpc-0aa6bb68488e614e6` · CIDR `172.18.32.0/24` |
| Namespace da app | `aira` |
| Serviços | `api-gateway` (3000), `api-app` (3001), `api-auth` (3002), `api-personas` (8000), `keycloak` (8080) |
| Stack CDK do cluster | `AiraEksStaging` (`infra/cdk/bin/eks.ts` + `lib/eks-stack.ts`) |

> 💸 **Custo:** control plane EKS (~US$0,10/h) + ALB + nó são cobrados por hora enquanto
> ativos. `cdk destroy AiraEksStaging` + remoção do ALB/ingress interrompe a cobrança.

---

## 3. Acesso ao cluster

### 3.1 kubeconfig e contexto

```bash
export AWS_PROFILE=conta-pessoal
aws eks update-kubeconfig --name aira-staging --region us-east-1

# O contexto criado tem nome longo (ARN). Selecione-o explicitamente:
kubectl config use-context arn:aws:eks:us-east-1:465004565677:cluster/aira-staging
kubectl config current-context
```

> 🐛 **Gotcha (token de auth):** o `aws-cli` 2.5.4 emite token no formato
> `client.authentication.k8s.io/v1alpha1`, que o `kubectl` recente rejeita. Há um wrapper
> no `~/.kube/config` que reescreve para `v1beta1`. Se aparecer erro `v1alpha1`, atualize
> o `aws-cli`/`kubectl` **ou** ajuste a `apiVersion` do exec credential no kubeconfig.

### 3.2 Acesso de admin (access entry)

O bootstrap do EKS dá `cluster-admin` apenas ao **role que criou o cluster** (o role do
CloudFormation), **não ao usuário IAM**. Para o usuário `aira` operar o cluster, foi
adicionada uma **`CfnAccessEntry`** na stack (`eks-stack.ts`, commit `af83d0f`).

```bash
# Conferir as access entries existentes:
aws eks list-access-entries --cluster-name aira-staging --region us-east-1
```

> Isto é **IaC**, não imperativo — registrado aqui porque é pré-condição para todo o
> resto. Se a stack for recriada, a access entry volta junto.

---

## 4. Componentes instalados via Helm

Ambos usam **IRSA** (a role IAM vem como *output* da stack EKS — o sufixo aleatório muda
se a stack for recriada; **reconfira o ARN**).

### 4.1 AWS Load Balancer Controller (Ingress → ALB)

```bash
export AWS_PROFILE=conta-pessoal
LBROLE="arn:aws:iam::465004565677:role/AiraEksStaging-LbControllerRole...."  # output da stack

helm repo add eks https://aws.github.io/eks-charts
helm repo update eks

# SA com a anotação de IRSA (criado fora do chart p/ controlar a role)
kubectl create serviceaccount aws-load-balancer-controller -n kube-system
kubectl annotate serviceaccount aws-load-balancer-controller -n kube-system \
  "eks.amazonaws.com/role-arn=$LBROLE" --overwrite

helm upgrade --install aws-load-balancer-controller eks/aws-load-balancer-controller \
  -n kube-system \
  --set clusterName=aira-staging \
  --set serviceAccount.create=false \
  --set serviceAccount.name=aws-load-balancer-controller \
  --set region=us-east-1 \
  --set vpcId=vpc-0aa6bb68488e614e6 \
  --wait --timeout 5m
```

O Ingress (`infra/k8s/10-ingress.yaml`) então provisiona um ALB que roteia **somente**
para o `api-gateway`.

### 4.2 Fluent Bit (logs dos pods → CloudWatch)

O EKS **não encaminha logs de pod por padrão**. Instalado `aws-for-fluent-bit` como
DaemonSet (commit `0215dfc` codifica a IRSA no CDK):

```bash
export AWS_PROFILE=conta-pessoal
FBROLE="arn:aws:iam::465004565677:role/AiraEksStaging-FluentBitRole...."  # output da stack

cat > /tmp/fluentbit-values.yaml <<EOF
serviceAccount:
  create: true
  name: aws-for-fluent-bit
  annotations:
    eks.amazonaws.com/role-arn: $FBROLE
cloudWatchLogs:
  enabled: true
  region: us-east-1
  autoCreateGroup: true
  logRetentionDays: 30
  logGroupTemplate: /aws/aira/staging/eks/\$kubernetes['namespace_name']
  logStreamTemplate: \$kubernetes['pod_name'].\$kubernetes['container_name']
firehose: { enabled: false }
kinesis:  { enabled: false }
elasticsearch: { enabled: false }
EOF

helm upgrade --install aws-for-fluent-bit eks/aws-for-fluent-bit \
  -n kube-system -f /tmp/fluentbit-values.yaml --wait --timeout 4m
```

Resultado: log group `/aws/aira/staging/eks/<namespace>`, stream `<pod>.<container>`.

---

## 5. Secrets criados imperativamente (fora do git)

> 🔒 **Nunca versionar valores reais.** Os blocos abaixo mostram o **procedimento**; os
> valores sensíveis são derivados em runtime (Secrets Manager / `openssl rand`) e **só**
> existem como `Secret` no cluster. Os placeholders aqui (`<...>`) não são segredos.

### 5.1 `aira-db` — credenciais do RDS

Lidas do Secrets Manager (`aira/staging/rds/master`) e materializadas como Secret:

```bash
export AWS_PROFILE=conta-pessoal
kubectl apply -f infra/k8s/00-namespace.yaml   # namespace + SA com IRSA

SJSON=$(aws secretsmanager get-secret-value \
  --secret-id aira/staging/rds/master --region us-east-1 \
  --query SecretString --output text)
U=$(node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).username))" <<<"$SJSON")
P=$(node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).password))" <<<"$SJSON")

kubectl create secret generic aira-db -n aira \
  --from-literal=DB_USERNAME="$U" \
  --from-literal=DB_PASSWORD="$P" \
  --from-literal=DATABASE_URL="postgresql://$U:$P@<rds-endpoint>:5432/aira?schema=public" \
  --dry-run=client -o yaml | kubectl apply -f -
```

### 5.2 `aira-kc` — segredos de Keycloak / Google / SES

Senhas e client secrets **gerados** com `openssl rand`; Google secret e credenciais SMTP
SES vêm de fora. Resumo dos campos (valores **não** documentados):

```bash
KC_ADMIN_PW=$(openssl rand -hex 16)        # admin do master do Keycloak
AUTH_SECRET=$(openssl rand -hex 24)        # client aira-auth
GW_SECRET=$(openssl rand -hex 24)          # client aira-gateway
ADMINCLI_SECRET=$(openssl rand -hex 24)    # client admin-cli

kubectl create secret generic aira-kc -n aira \
  --from-literal=KC_ADMIN_PASSWORD="$KC_ADMIN_PW" \
  --from-literal=GOOGLE_CLIENT_SECRET="<google-oauth-client-secret>" \
  --from-literal=KEYCLOAK_CLIENT_SECRET="$AUTH_SECRET" \
  --from-literal=KEYCLOAK_GATEWAY_CLIENT_SECRET="$GW_SECRET" \
  --from-literal=KEYCLOAK_ADMIN_CLIENT_SECRET="$ADMINCLI_SECRET" \
  --from-literal=SES_SMTP_USER="<ses-smtp-user>" \
  --from-literal=SES_SMTP_PASS="<ses-smtp-pass>" \
  --dry-run=client -o yaml | kubectl apply -f -
```

> As credenciais SMTP do SES são derivadas pelo `SesConstruct` (IAM user
> `aira-staging-ses-smtp`, senha SMTP via HMAC SigV4) e guardadas em
> `aira/staging/ses-smtp` no Secrets Manager — ver [[project_phased_deploy]] / D8.

### 5.3 `GOOGLE_CLIENT_ID` (público) na ConfigMap

O *client id* não é segredo — vai na ConfigMap, não no Secret:

```bash
kubectl patch configmap aira-config -n aira --type merge \
  -p '{"data":{"GOOGLE_CLIENT_ID":"<google-oauth-client-id>"}}'
```

---

## 6. Operações administrativas no Keycloak (`kcadm`)

Executadas **dentro** do pod do Keycloak (tem o `kcadm.sh`). O admin do **master** usa
`KEYCLOAK_ADMIN/KEYCLOAK_ADMIN_PASSWORD` na imagem **v25** (não `KC_BOOTSTRAP_ADMIN_*`,
que é v26 — gotcha que causou 403 na Admin API; ver [[project_phased_deploy]]).

```bash
KC=$(kubectl get pod -n aira -l app=keycloak -o jsonpath='{.items[0].metadata.name}')

# 1) Autenticar o kcadm contra o master
kubectl exec -n aira "$KC" -- /opt/keycloak/bin/kcadm.sh config credentials \
  --server http://localhost:8080 --realm master --user admin --password "$KC_ADMIN_PW"
```

### 6.1 Roles de realm-management na service account `aira-auth`

Sem elas o `api-auth` levava **403** ao provisionar usuário via Admin API (causa do 502 em
`/auth/google/verify`):

```bash
kubectl exec -n aira "$KC" -- /opt/keycloak/bin/kcadm.sh add-roles -r aira \
  --uusername service-account-aira-auth --cclientid realm-management \
  --rolename manage-users --rolename view-users --rolename query-users

# Conferir:
kubectl exec -n aira "$KC" -- /opt/keycloak/bin/kcadm.sh get-roles -r aira \
  --uusername service-account-aira-auth --cclientid realm-management
```

> Estas roles também foram refletidas no `realm-aira.json` (importado pelo Keycloak), de
> modo que um realm recriado já as traga. A concessão imperativa acima foi o hotfix.

### 6.2 Promover usuário a `mjv-admin`

```bash
USERID=$(kubectl exec -n aira "$KC" -- /opt/keycloak/bin/kcadm.sh get users -r aira \
  -q email=<email-do-usuario> --fields id)
kubectl exec -n aira "$KC" -- /opt/keycloak/bin/kcadm.sh add-roles -r aira \
  --uid "$USERID" --rolename mjv-admin
```

---

## 7. Migração do banco (Job Prisma)

O RDS sobe **vazio**; sem aplicar o schema, `POST /auth/google/verify` retorna 502
(`table public.tenants does not exist`). O `05-migrate-job.yaml` roda
`prisma migrate deploy` (idempotente):

```bash
kubectl delete job aira-migrate -n aira --ignore-not-found
kubectl apply -f infra/k8s/05-migrate-job.yaml
kubectl wait --for=condition=complete job/aira-migrate -n aira --timeout=300s
kubectl logs -n aira job/aira-migrate
```

> O Job tem **nome imutável** — recrie (delete + apply) a cada novo conjunto de migrations.

---

## 8. Enforcement de NetworkPolicy

As policies (`infra/k8s/15-network-policy.yaml`) estavam aplicadas mas **inertes** — o
VPC CNI **não enforça por default**. Habilitado via CDK (commit `68b1558`):

```ts
// infra/cdk/lib/eks-stack.ts — addon vpc-cni
configurationValues: JSON.stringify({ enableNetworkPolicy: 'true' })
```

```bash
cdk deploy AiraEksStaging   # addon vpc-cni → UPDATE_COMPLETE, rollout do daemonset aws-node
```

Sinal de que o controller ficou ativo: surgem `PolicyEndpoints` no namespace `aira`.

Topologia enforçada:

| Policy | Ingress permitido |
| --- | --- |
| `api-app-allow-gateway-auth` | `api-app:3001` só de `api-gateway` + `api-auth` |
| `api-personas-allow-gateway` | `api-personas:8000` só de `api-gateway` |

---

## 9. Build e publicação de imagens + rollout

Os 5 serviços são buildados em **ARM64** (cluster é ARM) via buildx+QEMU e publicados no
ECR (`:latest` + `:<sha>`):

```bash
docker buildx create --name airabuilder --driver docker-container --use --bootstrap
docker buildx build --platform linux/arm64 --builder airabuilder \
  -t <ecr-repo>:latest -t <ecr-repo>:<sha> --push <contexto>

# Forçar o cluster a puxar a nova imagem :latest:
kubectl rollout restart deployment/api-gateway -n aira
kubectl rollout status  deployment/api-gateway -n aira --timeout=120s
```

> 🐛 **Gotcha (tag via variável de shell):** `-t $REPO:latest` pode corromper a tag — numa
> execução o `$REPO:latest` virou `api-appatest` (o `:l` foi consumido na expansão) e o push
> falhou com *"The repository with name 'aira/api-appatest' does not exist"*. **Use tag
> literal**: `--tag "465004565677.dkr.ecr.us-east-1.amazonaws.com/aira/api-app:latest"`.

### 9.1 Registro — rebuild da `api-app` (2026-06-02, commit `e8ec25b`)

Correção da feature `internalizar-shared-types-api-app` (ver `STATE.md` D-SHT-01). **Sintoma:**
pod `api-app` em **CrashLoopBackOff** (`0/1`) com `ERR_MODULE_NOT_FOUND` de
`/repo/packages/shared-types/src/schemas/index.js` — `@aira/shared-types` é ESM apontando
para fonte `.ts` sem build, que o runtime CJS da api-app não resolve. Fix: tipos
internalizados na api-app + remoção da dep. Comandos executados:

```bash
export AWS_PROFILE=conta-pessoal
aws ecr get-login-password --region us-east-1 \
  | docker login --username AWS --password-stdin 465004565677.dkr.ecr.us-east-1.amazonaws.com

docker buildx build --platform linux/arm64 --builder airabuilder \
  --tag "465004565677.dkr.ecr.us-east-1.amazonaws.com/aira/api-app:latest" \
  --tag "465004565677.dkr.ecr.us-east-1.amazonaws.com/aira/api-app:e8ec25b" \
  --file apps/api-app/Dockerfile --push .          # contexto = raiz do repo

kubectl rollout restart deployment/api-app -n aira
kubectl rollout status  deployment/api-app  -n aira --timeout=180s
```

**Resultado:** imagem `:latest`+`:e8ec25b` (digest `sha256:874d8f11…`) no ECR; pod
`api-app-646dd674cd-* 1/1 Running`, log `Nest application successfully started`. Os
ReplicaSets antigos (em crashloop) foram terminados no rollout.

> 💡 Máquina de build é **x86_64** (Intel) → o `--platform linux/arm64` é cross-build via
> QEMU; a etapa lenta é o `pnpm install` no estágio *builder* (sem cache arm64, ~minutos).

---

## 10. Validação / testes de conectividade

### 10.1 Teste TCP entre pods (verificar NetworkPolicy)

```bash
# Caminho legítimo (deve PASSAR): gateway -> app/personas
GW=$(kubectl get pod -n aira -l app=api-gateway -o jsonpath='{.items[0].metadata.name}')
kubectl exec -n aira "$GW" -- sh -c \
  'for h in api-app:3001 api-personas:8000; do (timeout 5 sh -c "echo > /dev/tcp/${h%:*}/${h#*:}" 2>/dev/null && echo "OK  $h") || echo "FAIL $h"; done'

# Caminho ilegítimo (deve ser BLOCKED): keycloak -> app/personas
KC=$(kubectl get pod -n aira -l app=keycloak -o jsonpath='{.items[0].metadata.name}')
APP_IP=$(kubectl get pod -n aira -l app=api-app -o jsonpath='{.items[0].status.podIP}')
kubectl exec -n aira "$KC" -- sh -c \
  "timeout 5 sh -c 'echo > /dev/tcp/$APP_IP/3001' 2>/dev/null && echo OPEN || echo BLOCKED"
```

> 🐛 **Gotcha (shell do pod):** o pod `api-gateway` usa **busybox `ash`**, que **não tem**
> `/dev/tcp`. Para testes TCP use um pod com **`bash`** (ex.: `keycloak`). Daí o teste
> "ilegítimo" rodar a partir do Keycloak.

### 10.2 Validação end-to-end via CloudFront

```bash
CF=https://dmadof6seszi5.cloudfront.net
curl -s -o /dev/null -w '%{http_code}\n' "$CF/"                       # 200 (SPA)
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$CF/api/auth/google/verify" \
  -H 'content-type: application/json' -d '{"credential":"fake"}'      # 401 (token inválido — esperado)
curl -s -o /dev/null -w '%{http_code}\n' "$CF/api/app/"               # 401 (auth-reject — rede OK)
```

> `401` aqui é **sucesso de rede**: a requisição atravessou front → CloudFront → gateway →
> app/auth; o `401` é a rejeição de auth esperada, não falha de roteamento/policy.

---

## 11. Sequência completa (recriação do zero)

Se o cluster for recriado, a ordem dos passos imperativos é:

1. `cdk deploy AiraEksStaging` (cluster, node group, addons, IRSA, access entry, enforcement)
2. `aws eks update-kubeconfig` + selecionar contexto (§3)
3. Helm: LB Controller (§4.1) e Fluent Bit (§4.2) — **reconferir ARNs das roles**
4. `kubectl apply -f infra/k8s/00-namespace.yaml`
5. Secrets: `aira-db` (§5.1) e `aira-kc` (§5.2) + patch da ConfigMap (§5.3)
6. `kubectl apply -f infra/k8s/` (manifestos restantes, incluindo policies)
7. Job de migração Prisma (§7)
8. `kcadm`: roles da SA `aira-auth` (§6.1) — se o realm não as trouxer
9. Build/push das imagens ARM64 + `rollout restart` (§9)
10. Validação §10

---

## 12. Drift conhecido (imperativo que deveria virar IaC)

| Operação | Hoje | Alvo |
| --- | --- | --- |
| Secrets `aira-db` / `aira-kc` | `kubectl create secret` à mão | **External Secrets** / Secrets Store CSI puxando do Secrets Manager |
| Roles `realm-management` na SA `aira-auth` | `kcadm` (hotfix) + `realm-aira.json` | apenas via `realm-aira.json` importado |
| Helm LB Controller / Fluent Bit | `helm install` manual | Helm provider no CDK ou GitOps (Argo/Flux) |
| SA do LB Controller | `kubectl create/annotate` | gerenciado pelo chart com IRSA via values |
| Ingress RDS 5432 ← cluster SG | já codificado (commit `497ffc7`) | ✅ resolvido |
| Enforcement NetworkPolicy | já codificado (commit `68b1558`) | ✅ resolvido |

---

## 13. Referências

- Manifestos e fluxo de apply: [`infra/k8s/README.md`](../infra/k8s/README.md)
- Stack EKS (IaC): [`infra/cdk/lib/eks-stack.ts`](../infra/cdk/lib/eks-stack.ts) · `bin/eks.ts`
- Arquitetura geral: [`docs/arquitetura-cdk.md`](./arquitetura-cdk.md)
- Keycloak: [`docs/keycloak-setup.md`](./keycloak-setup.md)
- Modificações de deploy: [`docs/modificacoes-deploy-cdk.md`](./modificacoes-deploy-cdk.md)
- Rede/VPC (pré-CDK): [`docs/procedimento-rede-vpc.md`](./procedimento-rede-vpc.md)

> **Convenção de segredos:** este documento **nunca** contém valores reais de senha, client
> secret ou credencial. Tudo sensível vive apenas como `Secret` no cluster e/ou no AWS
> Secrets Manager. Ao atualizar este doc, mantenha os `<placeholders>`.
</content>
</invoke>
