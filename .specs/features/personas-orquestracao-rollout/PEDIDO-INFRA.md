# Pedido à infra — orquestração assíncrona de personas

**Spec**: `.specs/features/personas-orquestracao-rollout/` · **Requisito**: ROLL-05
**Status**: **revisado em 28/08/2026** — o pedido encolheu para UM item. A infra atendeu o que
foi pedido em 27/08 (projeto CodeBuild, pipeline e os 2 secrets de dev); a revisão de 28/08
corrigiu um valor de rede que estava ERRADO neste documento (ver a seção logo abaixo). Levantamento e medições em `.specs/features/personas-lambdas-deploy-aws/`.

## O que mudou na revisão de 27/08

A versão anterior deste documento dizia que **nada estava provisionado** e pedia 8 valores de
rede/ARN. Verificado na conta 546494700342 (`us-east-1`), as duas coisas estavam erradas em parte:

**1. As 3 lambdas JÁ EXISTEM.** Foram criadas pelo `AiraPlatformDevStack` (CDK) e são recursos
`CREATE_COMPLETE` dele — não são órfãs:

| Função | Código deployado | Runtime | VPC | Layers |
| --- | --- | --- | --- | --- |
| `aira-orchestration` | **stub de 515 B** | python3.14 | ✅ `vpc-05944af3b3a064db7` | nenhuma |
| `aira-persona-orchestration` | **stub de 515 B** | python3.14 | ✅ | nenhuma |
| `aira-persona-generate` | **stub de 515 B** | python3.14 | ✅ | nenhuma |

O código é um placeholder que devolve `{"message": "Lambda Orquestration executada com sucesso"}`.
Existe também a fila `dev-aira-queue.fifo` com event source mapping **ativo** para
`aira-orchestration` — outra fila (FIFO), de outro fluxo, que não deve ser mexida.

🔴 **Não trocar o código dessas funções por fora.** Elas são gerenciadas pelo CloudFormation: o
próximo deploy do `AiraPlatformDevStack` devolveria o stub, e a cadeia morreria sem aviso. Os
templates SAM criam funções com sufixo (`aira-persona-generate-dev`), então **não há colisão de
nome** — os dois conjuntos coexistem, e a limpeza dos stubs é assunto separado.

**2. Cinco dos oito parâmetros estavam na própria conta** — e foram **validados**, não só lidos:

| Parâmetro | Valor | Como foi obtido | Validação |
| --- | --- | --- | --- |
| `VpcSubnetIds` | 🔴 **corrigido em 28/08** → `subnet-0d460c6b6a2e2a3b5,subnet-0f5d54dd7c3216183` (private1+private2) | subnets do serviço ECS `AIRA-PERSONAS-SERVICE` | rota `0.0.0.0/0 → nat-03f49dd18e2968e55` **e** dentro do ingress do Redis ✅ |
| `VpcSecurityGroupIds` | `sg-05ad5c8d72d2a6e57` (generate) · `sg-005a8ad4ceea30bae` (orchestration) | `VpcConfig` de cada função | egress `-1` (irrestrito) nos dois ✅ |
| `RedisHost` | `aira-redis-dev.jbbop0.0001.use1.cache.amazonaws.com` | `REDIS_HOST` de `dev/aira/app` | é o mesmo que a api-personas usa ✅ |
| `RedisPort` | `6379` | já preenchido | — |
| `LlmSecretArn` | `arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet` | onde estão `AZURE_OPENAI_*`/`LLM_*` | ✅ |

Ou seja: as subnets **já satisfazem** o requisito de "rota para o ElastiCache e saída pelo NAT" —
é a rede em que as próprias lambdas de persona já rodam hoje.

**2-bis. 🔴 O valor de `VpcSubnetIds` acima estava ERRADO — corrigido em 28/08.**

A revisão de 27/08 leu as subnets do `VpcConfig` das lambdas **stub do CDK**
(`subnet-0ac6546bedaf1e234` = private4 e `subnet-0d9e97a0a978638e5` = private3) e as validou
apenas quanto à **rota**: privadas, com default route para o NAT. A rota estava certa. O que não
foi verificado foi a outra ponta — o **ingress do security group do ElastiCache**:

```
sg-01617b04110bb3f91 (Redis aira-redis-dev), ingress tcp/6379:
  172.18.32.32/28  "Allow Redis access from private network 01"
  172.18.32.48/28  "Allow Redis access from private network 02"
```

O ingress é por **CIDR**, não por security group. E as duas subnets que estavam neste documento são
`172.18.32.80/28` (private4) e `172.18.32.64/28` (private3) — **nenhuma das duas está liberada**.
As lambdas subiriam verdes e dariam **timeout ao conectar no Redis**, sem erro de deploy e sem
mensagem que citasse rede: exatamente a falha que o `RedisHost` "✅ validado" sugeria estar coberta.

Como o ingress é por CIDR, trocar o SG não resolveria; o que resolve é a **subnet**. As corretas são
as que a própria `api-personas` usa (ela fala com o mesmo Redis, e o job store é compartilhado):

| Subnet | CIDR | Liberada no Redis | NAT |
| --- | --- | --- | --- |
| `subnet-0d460c6b6a2e2a3b5` (private1, us-east-1a) | `172.18.32.32/28` | ✅ | ✅ |
| `subnet-0f5d54dd7c3216183` (private2, us-east-1b) | `172.18.32.48/28` | ✅ | ✅ |

⚠️ Lição para os próximos: **rota e permissão são checagens diferentes.** Confirmar a route table
prova que o pacote sai; só o ingress do destino prova que ele entra.

**3. `dev/aira/app` já traz `PERSONA_ORCHESTRATION_FUNCTION_NAME = aira-persona-orchestration-dev`**,
com o sufixo `-dev` do esquema SAM. Faltam ali só `SQS_ORCHESTRATION_QUEUE_URL` e
`INTERNAL_ORCHESTRATION_TOKEN`.

**4. A role SSO é somente leitura — agora medido.** Nove chamadas reais, nenhuma criou nada:

| Ação | | Ação | |
| --- | --- | --- | --- |
| `lambda:PublishLayerVersion` | 🔴 | `sqs:CreateQueue` | 🔴 |
| `lambda:CreateFunction` | 🔴 | `iam:CreateRole` | 🔴 |
| `cloudformation:CreateStack` | 🔴 | `s3:CreateBucket` | 🔴 |
| `cloudformation:CreateChangeSet` | 🔴 | `secretsmanager:CreateSecret` | 🔴 |
| `cloudformation:DescribeStacks` · `lambda:GetFunction` · `secretsmanager:GetSecretValue` | 🟢 | | |

Sempre a mesma forma de erro: *"no identity-based policy allows the action"* — ausência de
permissão no permission set, não condição de recurso. Confirma a afirmação original do documento,
que até então nunca tinha sido verificada.

⚠️ `iam:SimulatePrincipalPolicy` **não serve** para checar isto: para role de permission set do SSO
ele devolve `implicitDeny` para tudo, inclusive para ações permitidas.

---

## O que ainda é preciso pedir

**Nada bloqueia o deploy.** Os 3 itens desta seção foram atendidos em 27/08 e o último parâmetro
foi resolvido em 28/08:

| Item pedido | Status |
| --- | --- |
| 1. Projeto CodeBuild `MICROSERVICES-LAMBDAS` | ✅ criado, e **exatamente** como a seção 1 pediu: `amazonlinux2-aarch64-standard:4.0`, `ARM_CONTAINER`, `privilegedMode`, buildspec do repositório. O build de 28/08 confirmou Python **3.13.12** e os 5 `cfn-lint` passando |
| 2. Os 2 secrets de dev | ✅ `aira/dev/orchestration-config` (`-Ez8DHD`) e `aira/dev/orchestration-internal-token` (`-BrEcPN`), ambos de 27/08 19:32 |
| 3. `ApiInternalBaseUrl` | ✅ resolvido na conta (seção 3), sem depender de ninguém |

### O que sobra para a infra — depois que as stacks subirem

Nada disso bloqueia o build; são os passos 5 e 6 da seção 4, que exigem **escrita** no Secrets
Manager (a role SSO só lê):

1. gravar `SQS_ORCHESTRATION_QUEUE_URL` (output `QueueUrl` da stack `aira-orchestration-dev`) em
   `dev/aira/app`;
2. gravar `INTERNAL_ORCHESTRATION_TOKEN` em `dev/aira/app` com **exatamente** o mesmo valor de
   `aira/dev/orchestration-internal-token:token` (ver o 🔴 da seção 2);
3. reiniciar o serviço `AIRA-PERSONAS-SERVICE`.

### Pendência conhecida — `ENVIRONMENT=staging` na ação do pipeline

A ação de Build passa `ENVIRONMENT=staging` (branch `homolog`), mas **não existe infra de staging**
nesta conta. Enquanto isso não mudar, o buildspec **normaliza `staging` → `dev`** no `pre_build` e
o `sam deploy` usa o valor normalizado. Consequência a saber: a variável do pipeline diz `staging`
e as stacks criadas se chamam `*-dev`.

Quando quiserem alinhar, é 1 alteração na ação do pipeline (`ENVIRONMENT=dev`) — a role SSO não a
faz. Aí o mapeamento do buildspec vira no-op e pode ser removido. Se em vez disso homolog ganhar
ambiente próprio, o caminho é o oposto: criar `aira/staging/*` e preencher os blocos `[staging]`
dos 5 `samconfig.toml`, que continuam com `<<PEDIR-INFRA>>` de propósito.

---

## 1. Projeto CodeBuild

| Item | Valor |
| --- | --- |
| Nome do projeto | `MICROSERVICES-LAMBDAS` |
| Buildspec | **arquivo do repositório**: `apps/microservices/buildspec.yml` (não inline) |
| Branch de disparo | `homolog` — como os 6 projetos atuais |
| Imagem | 🔴 **aarch64**, não x86_64 — `aws/codebuild/amazonlinux2-aarch64-standard`, compute `ARM_CONTAINER` |
| Linguagem | Python **3.13** (o buildspec pina `runtime-versions: python: '3.13'`) |
| Arquitetura | **arm64** |
| Variável de ambiente | `ENVIRONMENT` = `dev` \| `staging` \| `prod`, vinda do override da ação do CodePipeline |

🔴 **CORREÇÃO de 27/08 — a imagem tem de ser ARM.** Esta tabela dizia "Amazon Linux 2023 x86_64".
Os 5 templates declaram `Architectures: [arm64]` e o `aira-deps-layer` tem `BuildArchitecture: arm64`
com wheels **binárias** (`psycopg2`, `pydantic-core`). Em build x86_64 o `sam build --use-container`
gera artefato que a função arm64 não carrega, e o erro que chega é
`No module named 'pydantic_core._pydantic_core'` — que não menciona arquitetura nenhuma. É a mesma
classe de falha do musl×glibc já registrada em `personas-orquestracao-ministack`.

⚠️ **`homolog` é branch, não ambiente.** Os 5 templates declaram
`AllowedValues: [dev, staging, prod]`; não existe ambiente `homolog`. A branch `homolog` deve
construir o ambiente **`staging`**. Passar `ENVIRONMENT=homolog` faz o CloudFormation recusar o
parâmetro, com erro longe da causa.

### Permissões da role do build

| Serviço | Para quê |
| --- | --- |
| CloudFormation | criar/atualizar as 5 stacks |
| Lambda | criar/atualizar funções, publicar versões de layer, criar event source mapping |
| IAM (`iam:PassRole`, criar role de execução) | o SAM cria o papel de execução de cada função |
| S3 | bucket de artefato do SAM (`resolve_s3 = true` cria/usa o bucket gerenciado) |
| SQS | criar a fila `aira-orchestration-${env}` e a DLQ |
| Secrets Manager (`GetSecretValue`) | os templates usam dynamic reference no deploy |
| EC2 (describe subnets/SGs) | validação da `VpcConfig` das duas funções de persona |

---

## 2. Secrets a criar

| Secret | Chaves | Quem consome |
| --- | --- | --- |
| `aira/{env}/orchestration-config` (**novo**) | `PERSONA_ORCHESTRATION_FUNCTION_NAME` = `aira-persona-orchestration-{env}` | `aira-orchestration`, via `ORCHESTRATION_CONFIG_SECRET_ARN` |
| `aira/{env}/orchestration-internal-token` (**novo**) | `token` | `aira-persona-generate` (dynamic reference no template) **e** `api-personas` (`INTERNAL_ORCHESTRATION_TOKEN`) |
| `aira/{env}/app` (**existente**) | acrescentar `SQS_ORCHESTRATION_QUEUE_URL` e `INTERNAL_ORCHESTRATION_TOKEN` | `api-personas` |

🔴 **`INTERNAL_ORCHESTRATION_TOKEN` precisa ser exatamente o mesmo valor nos dois lugares**
(`aira/{env}/orchestration-internal-token:token` e a chave homônima em `aira/{env}/app`). Se
divergirem, o callback de conclusão da lambda bate 401 na api-personas, o job fica marcado como
`concluido` no Redis e **as personas nunca chegam ao Postgres** — sem erro visível para o usuário,
que só vê a geração "sumir".

🔴 **`SQS_ORCHESTRATION_QUEUE_URL` só existe depois do deploy** da stack `aira-orchestration`
(é o output `QueueUrl`). Ordem: deployar as 5 stacks → ler o output → gravar no secret
`aira/{env}/app` → reiniciar o serviço `api-personas`. Antes disso, `POST /personas/orquestracao`
responde **503** de propósito (ROLL-06) em vez de aceitar um job que ninguém processaria.

---

## 3. Parâmetros por ambiente (placeholders `<<PEDIR-INFRA>>`)

Todos os `samconfig.toml` estão versionados com o marcador `<<PEDIR-INFRA>>` nos valores abaixo.
O buildspec **aborta o build** se algum sobreviver — é a rede de segurança contra subir stack pela
metade.

✅ = resolvido na revisão de 27/08, valor no topo deste documento. Só a linha ⬜ continua sendo
pedido.

| Parâmetro | Stacks que usam | O que é | |
| --- | --- | --- | --- |
| `VpcSubnetIds` | `aira-persona-generate`, `aira-persona-orchestration` | subnets privadas com rota para o ElastiCache **e** saída para a internet (NAT) — as funções chamam o provider de LLM. 🔴 Ver 2-bis: o valor de 27/08 tinha rota mas **não** passava no ingress do Redis | ✅ |
| `VpcSecurityGroupIds` | `aira-persona-generate`, `aira-persona-orchestration` | SG com egress para o Redis (6379) e HTTPS de saída | ✅ |
| `RedisHost` | `aira-persona-generate`, `aira-persona-orchestration` | endpoint do ElastiCache (`infra/cdk/lib/elasticache-construct.ts`); o mesmo que a `api-personas` já usa — o job store é compartilhado | ✅ |
| `RedisPort` | idem | `6379` (já preenchido, não é placeholder) | ✅ |
| `ApiInternalBaseUrl` | `aira-persona-generate` | `https://aira-plataform-gateway.mjvmobile.com.br` — resolvido em 28/08: a regra de prioridade 7 do `loadBalancer01` manda `/personas/*` direto ao TG `AiraPl-Perso` (porta 5802), **sem** passar pelo gateway, que é o que o callback interno precisa | ✅ |
| `LlmSecretArn` | `aira-persona-generate`, `aira-persona-orchestration` | ARN **completa** do secret com as credenciais do provider de LLM | ✅ |
| `InternalOrchestrationTokenSecretArn` | `aira-persona-generate` | ARN completa de `aira/{env}/orchestration-internal-token` | sai do secret da seção 2 |
| `OrchestrationConfigSecretArn` | `aira-orchestration` | ARN completa de `aira/{env}/orchestration-config` | sai do secret da seção 2 |

Toda ARN deve ser **completa** (com o sufixo de 6 caracteres que o Secrets Manager acrescenta) —
ARN sem sufixo é a origem recorrente de `AccessDenied` em política que restringe por recurso.

---

## 4. Ordem de execução

1. Criar os 2 secrets (`orchestration-config`, `orchestration-internal-token`).
2. Informar **a `ApiInternalBaseUrl`** e as 2 ARNs do passo 1; os outros 5 valores já estão no topo
   deste documento e podem ser preenchidos nos `samconfig.toml` sem esperar ninguém.
3. Criar o projeto CodeBuild `MICROSERVICES-LAMBDAS` com as permissões da seção 1.
4. Rodar o build para `ENVIRONMENT=dev` — as 5 stacks sobem na ordem do buildspec.
5. Ler o output `QueueUrl` da stack `aira-orchestration-dev` e gravar
   `SQS_ORCHESTRATION_QUEUE_URL` + `INTERNAL_ORCHESTRATION_TOKEN` em `aira/dev/app`.
6. Reiniciar o serviço `api-personas` em dev.
7. Verificação ponta a ponta (T15 da spec): um job de 10 personas precisa produzir
   **10 invocações** da `aira-persona-generate-dev` no CloudWatch.

## 5. Custo

Cinco stacks novas, sem recursos de custo fixo relevante: 3 funções Lambda (cobradas por
invocação), 2 versões de layer (armazenamento), 1 fila SQS + 1 DLQ. Não há RDS, ElastiCache nem
NAT novos — as funções reaproveitam a rede e o Redis existentes.
