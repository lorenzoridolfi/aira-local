# Procedimento — Criação dos Recursos de Rede (VPC) para o CDK Aira

> Procedimento operacional para **criar manualmente a VPC e os recursos de rede**
> que o CDK da plataforma Aira **apenas importa** (não cria). Deve ser executado
> **antes** do `cdk synth` / `cdk deploy`.
>
> Fonte de verdade: [`docs/arquitetura-cdk.md`](./arquitetura-cdk.md) e o código em
> [`infra/cdk/lib/network-construct.ts`](../infra/cdk/lib/network-construct.ts).
> **O código do CDK NÃO pode ser alterado** — este procedimento existe justamente
> para satisfazer o contrato de importação que o código já espera.

---

## 1. Por que este procedimento existe

A decisão de arquitetura central da Aira é: **a VPC é importada, não criada pelo CDK**
(ver `arquitetura-cdk.md`, §1 e §5.1). O `NetworkConstruct` faz:

```ts
this.vpc = ec2.Vpc.fromVpcAttributes(this, 'Vpc', {
  vpcId,
  vpcCidrBlock,
  availabilityZones: ['us-east-1a', 'us-east-1b'],
  privateSubnetIds: [privateSubnet1Id, privateSubnet2Id],
  publicSubnetIds:  [publicSubnet1Id,  publicSubnet2Id],
});
```

E é explícito no comentário do construct:

> *"NÃO cria VPC, subnets, NAT, Flow Logs nem VPC Endpoints — esses recursos pertencem
> a quem gerencia a VPC. Cria apenas os Security Groups por tier (ALB, ECS, RDS)."*

Portanto, **tudo que está abaixo precisa existir na conta AWS antes do deploy**, e seus
IDs precisam ser preenchidos no arquivo `infra/cdk/.env`.

---

## 2. O que o CDK cria × o que este procedimento cria

| Recurso de rede | Quem cria | Observação |
| --- | --- | --- |
| **VPC** | 🔧 Este procedimento | CIDR `172.18.32.0/24` |
| **Subnets públicas (2)** | 🔧 Este procedimento | `us-east-1a` / `us-east-1b` |
| **Subnets privadas (2)** | 🔧 Este procedimento | `us-east-1a` / `us-east-1b` |
| **Internet Gateway** | 🔧 Este procedimento | egress das subnets públicas |
| **NAT Gateway + Elastic IP** | 🔧 Este procedimento | egress das subnets privadas — **obrigatório** (ver §3) |
| **Route tables + associações** | 🔧 Este procedimento | pública→IGW, privada→NAT |
| **DNS hostnames / DNS resolution** | 🔧 Este procedimento | exigido por RDS/Redis/endpoints |
| **VPC Endpoints (S3, Secrets, ECR, Logs)** | 🔧 Este procedimento *(recomendado)* | alternativa/complemento ao NAT |
| **VPC Flow Logs** | 🔧 Este procedimento *(recomendado)* | auditoria de rede |
| **Tags de rede** | 🔧 Este procedimento | alinhar com `Project/Environment/ManagedBy` |
| **Security Groups (ALB / ECS / RDS / Redis)** | ✅ CDK | criados pelo `NetworkConstruct` / `ElastiCacheConstruct` — **não criar à mão** |

---

## 3. Por que NAT (ou VPC Endpoints) é obrigatório, não opcional

O `RdsConstruct` posiciona o RDS em subnets do tipo **`PRIVATE_WITH_EGRESS`** e configura
**rotação automática do secret a cada 30 dias** com uma *hosted rotation Lambda* colocada
**dentro das subnets privadas**:

```ts
vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
...
this.instance.secret.addRotationSchedule('Rotation', {
  hostedRotation: secretsmanager.HostedRotation.postgreSqlSingleUser({
    vpc: props.vpc,
    vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
  }),
});
```

Consequências práticas para a rede importada:

1. As subnets passadas em `AIRA_PRIVATE_SUBNET_*` **serão tratadas como
   `PRIVATE_WITH_EGRESS`** pelo CDK. Para que a semântica esteja correta, elas
   **precisam ter rota de saída para a internet via NAT Gateway**.
2. A *rotation Lambda* roda nessas subnets privadas e precisa **alcançar a API do
   Secrets Manager** (e o RDS). Sem egress, **a rotação do secret falha silenciosamente**.

> ✅ **Atenda a esse requisito de uma das duas formas:**
> - **NAT Gateway** nas subnets privadas (procedimento padrão, §6.4–§6.5), **ou**
> - **VPC Interface Endpoints** para `secretsmanager` (+ `rds`/`rds-data`) — §6.6.
>
> O procedimento abaixo cria **NAT Gateway** (caminho mais simples e que também cobre
> ECR/Logs/SES). Os endpoints ficam como hardening recomendado.

---

## 4. Pré-requisitos

- **AWS CLI v2** instalada e autenticada na conta-alvo.
- Conta AWS: **`465004565677`** &nbsp;·&nbsp; Região: **`us-east-1`**
  (valores de `infra/cdk/.env`: `CDK_DEFAULT_ACCOUNT` / `CDK_DEFAULT_REGION`).
- Permissões IAM para `ec2:*` (VPC, subnets, IGW, NAT, route tables, EIP, endpoints, flow logs).
- Acesso de escrita ao arquivo `infra/cdk/.env`.

Confirme conta e região antes de começar:

```bash
aws sts get-caller-identity --query Account --output text   # deve retornar 465004565677
export AWS_DEFAULT_REGION=us-east-1
```

---

## 5. Plano de endereçamento

A `AIRA_VPC_CIDR` é **`172.18.32.0/24`** (256 IPs). Dividimos em **4 sub-redes `/26`**
(64 IPs cada), uma por tier × AZ:

| Subnet | Tier | AZ | CIDR | Faixa | Variável `.env` |
| --- | --- | --- | --- | --- | --- |
| Pública 1 | público | `us-east-1a` | `172.18.32.0/26`   | `.0 – .63`    | `AIRA_PUBLIC_SUBNET_1_ID` |
| Pública 2 | público | `us-east-1b` | `172.18.32.64/26`  | `.64 – .127`  | `AIRA_PUBLIC_SUBNET_2_ID` |
| Privada 1 | privado | `us-east-1a` | `172.18.32.128/26` | `.128 – .191` | `AIRA_PRIVATE_SUBNET_1_ID` |
| Privada 2 | privado | `us-east-1b` | `172.18.32.192/26` | `.192 – .255` | `AIRA_PRIVATE_SUBNET_2_ID` |

> ⚠️ **Alinhamento AZ ↔ índice é obrigatório.** O `NetworkConstruct` fixa
> `availabilityZones = ['us-east-1a', 'us-east-1b']` e alinha por **índice** com os
> IDs de subnet. O sufixo **`_1` tem que estar em `us-east-1a`** e o **`_2` em
> `us-east-1b`** — tanto nas públicas quanto nas privadas. Trocar a ordem coloca
> recursos na AZ errada sem erro de synth.

---

## 6. Procedimento (AWS CLI)

> As variáveis de shell (`VPC_ID`, `PUB1`, etc.) encadeiam os passos. Execute na mesma
> sessão de terminal. Cada bloco imprime o ID criado — guarde-os para o §7.

### 6.1 Criar a VPC e habilitar DNS

```bash
VPC_ID=$(aws ec2 create-vpc \
  --cidr-block 172.18.32.0/24 \
  --tag-specifications 'ResourceType=vpc,Tags=[{Key=Name,Value=aira-vpc},{Key=Project,Value=aira},{Key=ManagedBy,Value=manual},{Key=Environment,Value=staging}]' \
  --query 'Vpc.VpcId' --output text)
echo "VPC_ID=$VPC_ID"

# DNS é exigido por RDS, ElastiCache e Interface Endpoints
aws ec2 modify-vpc-attribute --vpc-id "$VPC_ID" --enable-dns-support   '{"Value":true}'
aws ec2 modify-vpc-attribute --vpc-id "$VPC_ID" --enable-dns-hostnames '{"Value":true}'
```

### 6.2 Internet Gateway

```bash
IGW_ID=$(aws ec2 create-internet-gateway \
  --tag-specifications 'ResourceType=internet-gateway,Tags=[{Key=Name,Value=aira-igw},{Key=Project,Value=aira}]' \
  --query 'InternetGateway.InternetGatewayId' --output text)
echo "IGW_ID=$IGW_ID"

aws ec2 attach-internet-gateway --internet-gateway-id "$IGW_ID" --vpc-id "$VPC_ID"
```

### 6.3 Subnets (2 públicas + 2 privadas)

```bash
# --- Públicas ---
PUB1=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block 172.18.32.0/26 \
  --availability-zone us-east-1a \
  --tag-specifications 'ResourceType=subnet,Tags=[{Key=Name,Value=aira-public-1a},{Key=Tier,Value=public}]' \
  --query 'Subnet.SubnetId' --output text)

PUB2=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block 172.18.32.64/26 \
  --availability-zone us-east-1b \
  --tag-specifications 'ResourceType=subnet,Tags=[{Key=Name,Value=aira-public-1b},{Key=Tier,Value=public}]' \
  --query 'Subnet.SubnetId' --output text)

# --- Privadas ---
PRIV1=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block 172.18.32.128/26 \
  --availability-zone us-east-1a \
  --tag-specifications 'ResourceType=subnet,Tags=[{Key=Name,Value=aira-private-1a},{Key=Tier,Value=private}]' \
  --query 'Subnet.SubnetId' --output text)

PRIV2=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block 172.18.32.192/26 \
  --availability-zone us-east-1b \
  --tag-specifications 'ResourceType=subnet,Tags=[{Key=Name,Value=aira-private-1b},{Key=Tier,Value=private}]' \
  --query 'Subnet.SubnetId' --output text)

echo "PUB1=$PUB1  PUB2=$PUB2"
echo "PRIV1=$PRIV1 PRIV2=$PRIV2"

# IP público automático nas subnets públicas (ALB/EC2 públicos)
aws ec2 modify-subnet-attribute --subnet-id "$PUB1" --map-public-ip-on-launch
aws ec2 modify-subnet-attribute --subnet-id "$PUB2" --map-public-ip-on-launch
```

### 6.4 NAT Gateway + Elastic IP

> Staging: **1 NAT** (na pública 1a) atende as duas subnets privadas — minimiza custo.
> Em produção, considere **1 NAT por AZ** para alta disponibilidade (criar um segundo
> NAT na pública 1b e uma route table privada por AZ).

```bash
EIP_ALLOC=$(aws ec2 allocate-address --domain vpc \
  --tag-specifications 'ResourceType=elastic-ip,Tags=[{Key=Name,Value=aira-nat-eip}]' \
  --query 'AllocationId' --output text)
echo "EIP_ALLOC=$EIP_ALLOC"

NAT_ID=$(aws ec2 create-nat-gateway --subnet-id "$PUB1" --allocation-id "$EIP_ALLOC" \
  --tag-specifications 'ResourceType=natgateway,Tags=[{Key=Name,Value=aira-nat}]' \
  --query 'NatGateway.NatGatewayId' --output text)
echo "NAT_ID=$NAT_ID"

# Aguarde o NAT ficar 'available' antes de criar as rotas privadas
aws ec2 wait nat-gateway-available --nat-gateway-ids "$NAT_ID"
```

### 6.5 Route tables e associações

```bash
# --- Route table PÚBLICA: 0.0.0.0/0 -> IGW ---
RTB_PUB=$(aws ec2 create-route-table --vpc-id "$VPC_ID" \
  --tag-specifications 'ResourceType=route-table,Tags=[{Key=Name,Value=aira-rtb-public}]' \
  --query 'RouteTable.RouteTableId' --output text)

aws ec2 create-route --route-table-id "$RTB_PUB" \
  --destination-cidr-block 0.0.0.0/0 --gateway-id "$IGW_ID"

aws ec2 associate-route-table --route-table-id "$RTB_PUB" --subnet-id "$PUB1"
aws ec2 associate-route-table --route-table-id "$RTB_PUB" --subnet-id "$PUB2"

# --- Route table PRIVADA: 0.0.0.0/0 -> NAT ---
RTB_PRIV=$(aws ec2 create-route-table --vpc-id "$VPC_ID" \
  --tag-specifications 'ResourceType=route-table,Tags=[{Key=Name,Value=aira-rtb-private}]' \
  --query 'RouteTable.RouteTableId' --output text)

aws ec2 create-route --route-table-id "$RTB_PRIV" \
  --destination-cidr-block 0.0.0.0/0 --nat-gateway-id "$NAT_ID"

aws ec2 associate-route-table --route-table-id "$RTB_PRIV" --subnet-id "$PRIV1"
aws ec2 associate-route-table --route-table-id "$RTB_PRIV" --subnet-id "$PRIV2"

echo "RTB_PUB=$RTB_PUB  RTB_PRIV=$RTB_PRIV"
```

### 6.6 VPC Endpoints — *recomendado (hardening / economia de NAT)*

Reduz tráfego pelo NAT e mantém o acesso à AWS dentro da rede. **Mínimo recomendado**
dado o uso do código: **S3 (gateway)** + **Secrets Manager (interface)**. ECR, Logs e
STS são úteis para os pipelines/rotação.

```bash
# Gateway endpoint S3 (gratuito) — associado às route tables
aws ec2 create-vpc-endpoint --vpc-id "$VPC_ID" --vpc-endpoint-type Gateway \
  --service-name com.amazonaws.us-east-1.s3 \
  --route-table-ids "$RTB_PRIV" "$RTB_PUB"

# Interface endpoints (cobram por hora; habilitam rotação de secret sem depender só do NAT)
for SVC in secretsmanager ecr.api ecr.dkr logs sts; do
  aws ec2 create-vpc-endpoint --vpc-id "$VPC_ID" --vpc-endpoint-type Interface \
    --service-name "com.amazonaws.us-east-1.$SVC" \
    --subnet-ids "$PRIV1" "$PRIV2" \
    --private-dns-enabled
done
```

> Os interface endpoints precisam de um Security Group que permita `tcp/443` a partir do
> CIDR da VPC. Se omitir o `--security-group-ids`, a AWS usa o SG default da VPC — ajuste
> o ingress 443 conforme sua política. Se optar por endpoints **no lugar** do NAT, garanta
> ao menos `secretsmanager` para a rotação do RDS.

### 6.7 VPC Flow Logs — *recomendado*

```bash
# Requer um log group e uma role; exemplo apontando para CloudWatch Logs.
aws logs create-log-group --log-group-name /aws/aira/vpc/flowlogs
# (criar IAM role 'aira-vpc-flowlogs' com permissão de publicar nesse log group)
aws ec2 create-flow-logs --resource-type VPC --resource-ids "$VPC_ID" \
  --traffic-type ALL --log-destination-type cloud-watch-logs \
  --log-group-name /aws/aira/vpc/flowlogs \
  --deliver-logs-permission-arn arn:aws:iam::465004565677:role/aira-vpc-flowlogs
```

### 6.8 Conferir os IDs gerados

```bash
echo "AIRA_VPC_ID=$VPC_ID"
echo "AIRA_VPC_CIDR=172.18.32.0/24"
echo "AIRA_PUBLIC_SUBNET_1_ID=$PUB1   # us-east-1a"
echo "AIRA_PUBLIC_SUBNET_2_ID=$PUB2   # us-east-1b"
echo "AIRA_PRIVATE_SUBNET_1_ID=$PRIV1 # us-east-1a"
echo "AIRA_PRIVATE_SUBNET_2_ID=$PRIV2 # us-east-1b"
```

---

## 7. Atualizar `infra/cdk/.env`

Preencha o `.env` com os IDs **reais** gerados no §6 (substitua os valores existentes).
Respeite o **alinhamento AZ ↔ índice** do §5:

```dotenv
AIRA_VPC_ID=<VPC_ID>
AIRA_PRIVATE_SUBNET_1_ID=<PRIV1 — us-east-1a>
AIRA_PRIVATE_SUBNET_2_ID=<PRIV2 — us-east-1b>
AIRA_PUBLIC_SUBNET_1_ID=<PUB1 — us-east-1a>
AIRA_PUBLIC_SUBNET_2_ID=<PUB2 — us-east-1b>
AIRA_VPC_CIDR=172.18.32.0/24

CDK_DEFAULT_ACCOUNT=465004565677
CDK_DEFAULT_REGION=us-east-1
```

> ℹ️ O `.env` já versionado contém IDs de uma VPC pré-existente. **Se esses recursos já
> existirem na conta**, valide-os contra os critérios do §8 em vez de recriar; só execute
> o §6 se a VPC ainda não existe ou precisa ser refeita.

---

## 8. Validação

### 8.1 Conferir a rede na AWS

```bash
# A VPC e o CIDR
aws ec2 describe-vpcs --vpc-ids "$AIRA_VPC_ID" \
  --query 'Vpcs[0].{Cidr:CidrBlock,DnsHostnames:DnsHostnamesEnabled}'

# As 4 subnets, AZ e CIDR
aws ec2 describe-subnets --filters "Name=vpc-id,Values=$AIRA_VPC_ID" \
  --query 'Subnets[].{Id:SubnetId,AZ:AvailabilityZone,Cidr:CidrBlock}' --output table

# Rota de saída das subnets privadas deve apontar para o NAT
aws ec2 describe-route-tables --filters "Name=vpc-id,Values=$AIRA_VPC_ID" \
  --query 'RouteTables[].Routes[?DestinationCidrBlock==`0.0.0.0/0`]'
```

### 8.2 Conferir via CDK (sem alterar código)

```bash
cd infra/cdk
nvm use 24            # node default v16 quebra o pnpm (ver memória do projeto)
pnpm install
pnpm cdk synth        # deve sintetizar sem erro de "Variável de ambiente obrigatória ausente"
```

Um synth bem-sucedido confirma que o `NetworkConstruct` conseguiu importar a VPC com os
valores do `.env`.

### 8.3 Checklist final

- [ ] VPC `172.18.32.0/24` criada, com **DNS support** e **DNS hostnames** habilitados.
- [ ] 4 subnets criadas, **`_1` em `us-east-1a`** e **`_2` em `us-east-1b`** (públicas e privadas).
- [ ] Internet Gateway anexado; route table pública com `0.0.0.0/0 → IGW`.
- [ ] NAT Gateway `available`; route table privada com `0.0.0.0/0 → NAT`.
- [ ] (Recomendado) S3 gateway endpoint + Secrets Manager interface endpoint.
- [ ] (Recomendado) Flow Logs ativos.
- [ ] `infra/cdk/.env` atualizado com os IDs reais e CIDR.
- [ ] `pnpm cdk synth` executa sem erro.

---

## 9. Limpeza / rollback (se precisar refazer)

A ordem importa por causa das dependências:

```bash
# 1) remover endpoints e flow logs
# 2) desassociar e deletar route tables (exceto a 'main')
# 3) deletar NAT Gateway e aguardar; liberar o EIP
aws ec2 delete-nat-gateway --nat-gateway-id "$NAT_ID"
aws ec2 wait nat-gateway-deleted --nat-gateway-ids "$NAT_ID"
aws ec2 release-address --allocation-id "$EIP_ALLOC"
# 4) detach + delete do Internet Gateway
aws ec2 detach-internet-gateway --internet-gateway-id "$IGW_ID" --vpc-id "$VPC_ID"
aws ec2 delete-internet-gateway --internet-gateway-id "$IGW_ID"
# 5) deletar subnets
# 6) deletar a VPC
aws ec2 delete-vpc --vpc-id "$VPC_ID"
```

---

## 10. Referências

- Arquitetura: [`docs/arquitetura-cdk.md`](./arquitetura-cdk.md) (§1, §4, §5.1, §9)
- Construct de rede: [`infra/cdk/lib/network-construct.ts`](../infra/cdk/lib/network-construct.ts)
- RDS (rotação / PRIVATE_WITH_EGRESS): [`infra/cdk/lib/rds-construct.ts`](../infra/cdk/lib/rds-construct.ts)
- Redis (subnet group / CIDR): [`infra/cdk/lib/elasticache-construct.ts`](../infra/cdk/lib/elasticache-construct.ts)
- Variáveis: [`infra/cdk/.env.example`](../infra/cdk/.env.example)
- Deploy: [`infra/cdk/README.md`](../infra/cdk/README.md)
