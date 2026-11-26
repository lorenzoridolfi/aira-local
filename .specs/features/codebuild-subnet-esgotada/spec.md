# Build do API-PERSONAS morre em `INSUFFICIENT_SUBNET`

O build do pipeline `API-PERSONAS` falha em ~0,6 s, **antes de baixar o fonte**, com
`CLIENT_ERROR / INSUFFICIENT_SUBNET — "The subnets have insufficient free addresses"`.

Não é buildspec, não é código, não é Sonar, não é cobertura: é **esgotamento de
endereços IP** na única subnet a que o projeto CodeBuild está preso. O `buildspec.yml`
do serviço está íntegro e não é tocado por esta entrega.

## O que foi medido (02/09/2026, conta AIRA-DEV 546494700342, us-east-1)

Um merge `develop → homolog` (commit `0aac04d3`) disparou os pipelines de aplicação
em rajada. Os quatro que rodaram na janela:

| Projeto | Início | Fim | Resultado |
|---|---|---|---|
| FRONTEND | 13:43:50 | 13:46:48 | SUCCEEDED |
| API-APP | 13:43:51 | 13:48:58 | SUCCEEDED |
| API-SQUAD | 13:44:23 | 13:47:37 | SUCCEEDED |
| **API-PERSONAS** | 13:44:27 | 13:44:39 | **FAILED — INSUFFICIENT_SUBNET** |
| **API-PERSONAS** (retentativa) | 13:45:26 | 13:45:27 | **FAILED — INSUFFICIENT_SUBNET** |

Os três primeiros ainda estavam **em execução** nas duas tentativas do API-PERSONAS.
Havia exatamente **3 endereços livres** na subnet; três builds os tomaram; o quarto
morreu. A retentativa às 13:45:26 caiu na mesma parede, com os mesmos três ocupando.

O API-PERSONAS não tem nada de errado — ele foi o **último a chegar**. Na próxima
rajada o perdedor pode ser qualquer um dos seis.

### Por que só há 3 endereços

Os **6 projetos CodeBuild de aplicação** — `API-PERSONAS`, `API-APP`, `API-AUTH`,
`API-GATEWAY`, `API-SQUAD`, `FRONTEND` — estão configurados com **uma única subnet**:

```
vpcConfig.subnets = [ subnet-0d460c6b6a2e2a3b5 ]   # private1-us-east-1a, 172.18.32.32/28
```

Um `/28` tem 16 endereços, 5 reservados pela AWS ⇒ **11 utilizáveis**. E a subnet não
é só do CI: ela hospeda o runtime.

| ENI em `private1-1a` | Qtde |
|---|---|
| Tarefas ECS Fargate (AIRA-*-SERVICE) | 4 |
| RDS `airadb` | 1 |
| ElastiCache `aira-redis-dev` | 1 |
| Transit Gateway (`tgw-attach-02b7f37a4298fa7de`) | 1 |
| **Ocupados** | **7–8** |
| **Livres** | **3–4** |

A folga oscila entre 3 e 4 conforme as tarefas ECS rotacionam — foi medida em 3 às
13:45 e em 4 às 13:58. **O teto de builds simultâneos é essa folga.** Com 6 pipelines
disparando do mesmo merge em `homolog`, o estouro não é acidente: é o comportamento
esperado.

E piora no deploy: os 6 serviços ECS usam `private1-1a` + `private2-1b` com
`maximumPercent = 200` — um rolling deploy **dobra** as tarefas e come exatamente os
mesmos endereços que o build seguinte vai pedir.

### O mesmo defeito, pior, nos pipelines de lambda

Dos 10 projetos `AIRA-*`, **8 têm `vpcConfig`** — os dois de layer (`AIRA-DEPS-LAYER`,
`AIRA-PERSONA-DOMAIN-LAYER`) rodam fora da VPC e não consomem ENI. Os 8 apontam para
`private3-1c` + `private4-1d`:

| Subnet | CIDR | Utilizáveis | Livres | Ocupação |
|---|---|---|---|---|
| private1-1a | 172.18.32.32/28 | 11 | **3–4** | 4 ECS, RDS, Redis, TGW |
| private2-1b | 172.18.32.48/28 | 11 | 8 | 2 ECS, TGW |
| private3-1c | 172.18.32.64/28 | 11 | **0** | 8 ENIs de Lambda, 2 VPC endpoints, 1 CodeStar Connections |
| private4-1d | 172.18.32.80/28 | 11 | 3 | 8 ENIs de Lambda |

`private3-1c` está **cheia**. Os 8 pipelines de lambda operam hoje sobre os 3
endereços de `private4-1d` — folga 3 para um mínimo de 8 — e ninguém foi avisado.

### Espaço de endereçamento: sobra metade da VPC

A VPC `vpc-05944af3b3a064db7` é `172.18.32.0/24` (256 endereços). As 7 subnets
existentes são todas `/28` e ocupam `.0`–`.111`. **Livres: `172.18.32.112/28` e
`172.18.32.128/25` — 144 endereços, 56% da VPC, sem uso.** Não falta espaço; falta
alocação.

## Quem pode consertar

Nem o recurso nem a permissão estão deste lado:

- A role SSO `AWSReservedSSO_AIRA-DEV` é **read-only** para as ações necessárias.
  `simulate-principal-policy` devolve `implicitDeny` para `codebuild:UpdateProject`,
  `ec2:CreateSubnet`, `ec2:CreateNatGateway` e `codepipeline:StartPipelineExecution`.
- Os 6 projetos de aplicação **não pertencem a nenhuma stack deste repositório**.
  A `AiraPlatformDevStack` (a única stack CDK da conta, fora do CDKToolkit) contém
  11 projetos CodeBuild, e os 6 de aplicação — exceto `API-SQUAD` — não estão entre
  eles. O `infra/cdk/lib/pipeline-construct.ts` deste repo nomeia projetos como
  `aira-<env>-build-<svc>`, grafia que não existe na conta: o CDK local **não é** a
  origem do que está implantado.
- A VPC e as subnets não têm tag `aws:cloudformation:stack-name` — foram criadas fora
  de IaC.

Portanto: **esta entrega é um pedido formal à infraestrutura, mais o instrumento que
faz a próxima ocorrência aparecer antes do build vermelho.** Ver
[[project_codebuild_buildspec_inline_sem_permissao]] e
[[project_lambdas_persona_stubs_do_cdk_em_dev]] para o mesmo padrão.

## Requisitos

- **R1** — Um merge em `homolog` que dispare os 6 pipelines de aplicação em rajada
  conclui os **6 builds** sem nenhum `INSUFFICIENT_SUBNET`.
- **R2** — O pool de endereços disponível ao CI comporta **≥ 6 builds simultâneos**
  *durante* um rolling deploy do ECS (`maximumPercent = 200`, até +6 ENIs
  transitórias), não apenas com o cluster em repouso.
- **R3** — Os 8 pipelines de lambda com VPC deixam de depender de `private3-1c`, que está com
  **0 endereços livres**, e passam a ter folga própria auditável.
- **R4** — Nenhum recurso de runtime (tarefas ECS, RDS, ElastiCache, TGW, VPC
  endpoints, CodeStar Connections) perde endereço ou conectividade por causa da
  mudança. Nenhuma subnet existente é redimensionada ou removida.
- **R5** — O repositório passa a ter um comando de diagnóstico que mede a folga real
  das subnets de CI e **reprova alto** quando ela cai abaixo do mínimo definido em R2,
  para que o sintoma apareça em auditoria e não em pipeline vermelho.
- **R6** — A solicitação à infra é registrada por escrito, com os números medidos
  aqui, os IDs dos recursos e o CIDR proposto — não como "a subnet está cheia".

## Opções avaliadas

### Opção A — acrescentar `private2-1b` ao `vpcConfig` dos 6 projetos *(paliativo)*

`aws codebuild update-project --vpc-config subnets=subnet-0d460c6b6a2e2a3b5,subnet-0f5d54dd7c3216183`

- **Custo:** zero. **Prazo:** minutos. **Risco:** baixo.
- Leva o pool de ~4 para ~12 endereços.
- **Não fecha R2:** `private2-1b` também é subnet de tarefa ECS. Um rolling deploy dos
  6 serviços consome até 6 ENIs do mesmo pool, deixando ~6 — sem margem alguma.
- **Não fecha R3.**
- ⚠️ A distribuição do CodeBuild entre múltiplas subnets é o comportamento recomendado
  pela AWS, mas **não confirmamos** que ele tenta outra subnet quando a primeira
  esgota. Isso precisa ser observado no primeiro build após a mudança.

### Opção B — subnets `/26` dedicadas a CI no espaço livre *(recomendada)*

Criar, no espaço não alocado da VPC, duas subnets privadas exclusivas de build:

| Nome proposto | CIDR | AZ | Utilizáveis |
|---|---|---|---|
| `Aira-Plataform-Dev-subnet-build1-us-east-1a` | `172.18.32.128/26` | us-east-1a | 59 |
| `Aira-Plataform-Dev-subnet-build2-us-east-1b` | `172.18.32.192/26` | us-east-1b | 59 |

Com a mesma route table de `private1-1a` — NAT `nat-03f49dd18e2968e55` para saída,
as 5 rotas de TGW (`172.19.0.0/24`, `172.21.0.0/24`, `172.22.8.0/24`,
`172.22.10.0/24`, `10.212.21.0/24`) e o endpoint S3 `vpce-07f093c161287aa1e` — e o
mesmo SG `sg-0c2ed840d25e399f1`.

Depois, repontar os **14** projetos CodeBuild com VPC (6 de aplicação + 8 de lambda).
Os 2 de layer seguem fora da VPC.

- **Custo adicional:** zero (reutiliza o NAT existente; não cria NAT novo).
- Fecha R1, R2, R3 e R4: **118 endereços** só para CI, e o runtime deixa de competir
  com o build por endereço.
- Consome `172.18.32.128/25`, metade do espaço livre; sobram `172.18.32.112/28` e
  nenhuma outra faixa contígua grande — decisão a validar com a infra se houver plano
  de crescimento para a VPC.

### Opção C — remover o `vpcConfig` dos projetos de build *(descartada por ora)*

Se o build não precisar de nada dentro da VPC, a solução mais barata é **desanexar**:
CodeBuild sem VPC não consome ENI da VPC e o problema desaparece de graça.

O fonte **não** é obstáculo: o CodePipeline entrega o código via artefato S3
(`CodeStarSourceConnection`, `mjv-aira/aira-plataform`), então o build não fala com o
GitLab. ECR, S3, Secrets Manager, npm e yum saem por NAT ou por endpoint público.

**A incógnita é o SonarQube.** O `SONAR_URL` vem do secret `sonar/auth`, que a role SSO
não pode ler (`AccessDeniedException` em `secretsmanager:GetSecretValue`), e o
CodeBuild **mascara** o valor no log — o de sucesso mostra
`ANALYSIS SUCCESSFUL … ***/dashboard?id=…`. `sonar.mjv.com.br`, `sonarqube.mjv.com.br`
e `sonar.aira.mjv.com.br` não resolvem publicamente, e a subnet do build tem rotas de
TGW para faixas corporativas — o indício é forte de que o Sonar só é alcançável por
dentro. **Não é conclusivo**, e a linha `sonar-scanner` do buildspec não tem `|| true`:
se o host ficar inalcançável, o `pre_build` cai e o deploy para.

Esta opção só volta à mesa se a infra confirmar que o `SONAR_URL` é público.

### Opção D — serializar os pipelines / aumentar retentativas *(rejeitada)*

Escalonar os disparos ou repetir o build esconde o sintoma sem criar um endereço
sequer, e transforma um deploy de 5 minutos numa fila de 30. A retentativa
automática **já aconteceu** hoje às 13:45 e falhou pelo mesmo motivo.

## Recomendação

**Opção B**, com a **Opção A aplicada imediatamente como ponte** — ela custa um
comando e tira o API-PERSONAS do vermelho hoje, enquanto as subnets dedicadas são
criadas.

## Fora de escopo

- Alterar `apps/api-personas-sinteticas-quali/buildspec.yml`. O arquivo está correto;
  o build morre antes de ser lido.
- Redimensionar, mover ou remover qualquer subnet existente, ou mexer nas subnets do
  ECS/RDS/ElastiCache (R4).
- Criar NAT Gateway novo. As subnets propostas reutilizam `nat-03f49dd18e2968e55`.
  Um NAT por AZ é a prática recomendada da AWS, mas é decisão de custo da infra
  (ver [[project_finops_baseline_custo_aws]]), não desta entrega.
- Trazer os 6 projetos CodeBuild de aplicação para IaC neste repositório. É a dívida
  de fundo — hoje eles são ClickOps e qualquer correção manual pode ser perdida — mas
  é uma entrega própria, com risco próprio.
- Homolog e produção. O diagnóstico aqui é da conta **AIRA-DEV**; as outras contas
  precisam da mesma medição antes de qualquer conclusão.
- A drift de VPC do `API-SQUAD` e dos 8 projetos `AIRA-*` com VPC: eles estão na
  `AiraPlatformDevStack` mas seu `vpcConfig` **não aparece** no
  `pipeline-construct.ts` do repo. Um `cdk deploy` pode apagá-lo. Registrado como
  risco; ver [[project_codebuild_sonar_e_drift_do_cfn]].

## Critério de aceite

- **A1 (R1)** — Após a mudança, disparar os 6 pipelines de aplicação na mesma janela
  (merge em `homolog`, ou `StartPipelineExecution` nos 6). `batch-get-builds` dos 6
  builds resultantes devolve `buildStatus = SUCCEEDED` para os seis, e **nenhum**
  `phases[].contexts[].statusCode == INSUFFICIENT_SUBNET`.
- **A2 (R1)** — Especificamente, o build de `API-PERSONAS` sobre o commit
  `0aac04d3` (ou posterior de `homolog`) conclui `SUCCEEDED` e o deploy no serviço
  ECS `AIRA-PERSONAS-SERVICE` do cluster `Aira-Cluster` chega a `PRIMARY / COMPLETED`.
- **A3 (R2)** — Com os 6 builds **em execução** e um `update-service
  --force-new-deployment` em curso, `describe-subnets` das subnets de CI devolve
  `AvailableIpAddressCount ≥ 6` somado.
- **A4 (R3)** — `describe-subnets` das subnets usadas pelos 8 projetos `AIRA-*` com VPC
  devolve soma de `AvailableIpAddressCount ≥ 8`, e nenhuma delas em 0.
- **A5 (R4)** — Antes e depois: `describe-services` do `Aira-Cluster` mostra os 6
  serviços com `runningCount == desiredCount`; `describe-network-interfaces` das
  subnets `private1`–`private4` mostra as ENIs de RDS, ElastiCache, TGW, VPC endpoint
  e CodeStar Connections **presentes e `in-use`**, com os mesmos IDs de antes.
- **A6 (R5)** — `node scripts/dev/ci-subnet-headroom.mjs` sai 0 quando a folga
  satisfaz A3/A4 e sai 1, nomeando a subnet e o número medido, quando não satisfaz.
  Provado nos dois sentidos: rodando contra o estado atual (**deve reprovar hoje**,
  `private3-1c = 0`) e contra o estado corrigido.
- **A7 (R6)** — O e-mail de solicitação existe, cita os IDs
  `subnet-0d460c6b6a2e2a3b5` / `subnet-0d9e97a0a978638e5`, os CIDRs propostos
  `172.18.32.128/26` e `172.18.32.192/26`, e a lista dos 14 projetos a repontar.

## Questões em aberto

1. **O `SONAR_URL` é público ou corporativo?** Decide se a Opção C — a mais barata de
   todas — é viável. Só a infra pode responder: o secret é ilegível daqui.
2. **O CodeBuild faz failover entre subnets configuradas** quando a primeira esgota, ou
   escolhe uma e desiste? A eficácia da Opção A depende disso. Observável no primeiro
   build após a mudança.
3. **Há plano de crescimento para `172.18.32.0/24`?** A Opção B consome metade do
   espaço livre. Se a VPC precisar de mais subnets de runtime, `/26` pode ser generoso
   demais e um par de `/27` (29 utilizáveis cada) já fecha R2.
