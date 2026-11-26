# Deploy das lambdas de personas na AWS dev — Tasks

**Spec**: `.specs/features/personas-lambdas-deploy-aws/spec.md`
**Status**: **T1 executada e o gate dela parou a spec.** A role SSO é somente leitura: todas as
escritas que o deploy SAM precisa foram negadas. T2–T9 ficam **não executáveis** por esta via.
T10 (corrigir o `PEDIDO-INFRA.md`) foi feita, e é o que sobrou de entregável.

## Relatório de T1 — o que a role SSO permite (medido em 27/08/2026)

Perfil `aws_aira_plataform`, conta 546494700342,
`arn:aws:sts::546494700342:assumed-role/AWSReservedSSO_AIRA-DEV_4bfe24fde1476427/diogo.miranda@mjv.com.br`.
Cada linha é **chamada real**, não simulação — nenhum recurso foi criado, então não houve o que
apagar.

| Ação | Resultado |
| --- | --- |
| `lambda:PublishLayerVersion` | 🔴 `AccessDeniedException` |
| `lambda:CreateFunction` | 🔴 negado |
| `cloudformation:CreateChangeSet` | 🔴 `AccessDenied` |
| `cloudformation:CreateStack` | 🔴 negado |
| `secretsmanager:CreateSecret` | 🔴 `AccessDeniedException` |
| `sqs:CreateQueue` | 🔴 negado |
| `iam:CreateRole` | 🔴 negado |
| `s3:CreateBucket` | 🔴 negado |
| `cloudformation:DescribeStacks` | 🟢 permitido |
| `lambda:GetFunction` | 🟢 permitido |
| `secretsmanager:GetSecretValue` | 🟢 permitido |

A mensagem é sempre a mesma forma: *"is not authorized to perform: X because **no identity-based
policy allows** the X action"* — não é condição de recurso nem boundary, é ausência de permissão
no permission set. Não há como contornar do lado do cliente.

⚠️ `iam:SimulatePrincipalPolicy` devolveu `implicitDeny` para tudo **antes** dos probes. Estava
certo, mas por acaso: para role de permission set do SSO o simulador não enxerga a política
efetiva, e devolveria o mesmo `implicitDeny` se a permissão existisse. **Não use o simulador para
concluir nada nesta conta — chame de verdade.**

### O que isso confirma e o que corrige

**Confirma** a afirmação central do `PEDIDO-INFRA.md` ("nenhum item pode ser executado com a role
SSO atual") — que até agora nunca tinha sido medida.

**Não muda** o fato de que o resto do documento pede coisas que já existem, ou valores que estão
na própria conta. Isso foi para T10.

---


## Execution Plan

Estritamente sequencial. Não há trilha `[P]`: T1 decide se as demais existem, e de T5 em diante a
ordem é dependência real de CloudFormation.

```mermaid
flowchart LR
  T1[T1 permissões] --> T2[T2 ferramental]
  T2 --> T3[T3 secrets]
  T1 --> T4[T4 preencher samconfig]
  T3 --> T4
  T4 --> T5[T5 layers]
  T5 --> T6[T6 generate]
  T6 --> T7[T7 orchestration]
  T7 --> T8[T8 aira-orchestration]
  T8 --> T9[T9 prova real]
  T9 --> T10[T10 corrigir PEDIDO-INFRA]
```

---

### T1: Medir o que a role SSO permite

**Requisitos**: DEPL-07
**What**: Descobrir, por chamada real e reversível, se a role SSO deploya. `simulate-principal-policy`
devolveu `implicitDeny` para tudo — resultado não confiável para role de permission set.
**Where**: nenhum arquivo. Só chamadas à AWS.
**Depends on**: —
**Done when**:
- [ ] `lambda:PublishLayerVersion` testado com um layer descartável
      (`aira-probe-permissao-delete-me`), e o layer **apagado** em seguida.
- [ ] `cloudformation:CreateChangeSet` testado num template mínimo, **sem executar** o change set,
      e o change set apagado.
- [ ] `secretsmanager:CreateSecret` testado com um secret descartável, apagado com
      `--force-delete-without-recovery`.
- [ ] Cada negativa registrada com a chamada e a mensagem de erro **literais**.
**Tests**: none (probe)
**Gate**: tabela permitido/negado por ação, colada no relatório. Se CloudFormation for negado, pular
para T10 — o resto da spec não é executável e o `PEDIDO-INFRA.md` precisa ser reescrito com o que
de fato falta.

### T2: Ferramental local (SAM CLI + cfn-lint)

**Requisitos**: DEPL-03
**What**: O CodeBuild instala `aws-sam-cli` e `cfn-lint` no build. Aqui não há CodeBuild: o deploy
sai desta máquina, então o ferramental precisa existir localmente.
**Where**: venv em `.venv-sam/` na raiz (gitignorar se ainda não estiver).
**Depends on**: T1 (não vale instalar nada se o deploy é impossível)
**Reuses**: as versões do `apps/microservices/buildspec.yml` — `python: '3.13'`, `pip install
aws-sam-cli cfn-lint`.
**Done when**:
- [ ] `sam --version` e `cfn-lint --version` respondem.
- [ ] ⚠️ Homebrew está quebrado nesta máquina: instalar por venv/pip, não por `brew`.
- [ ] O venv NÃO é commitado.
**Tests**: none
**Gate**: as duas versões impressas.

### T3: Criar os 2 secrets

**Requisitos**: DEPL-05
**What**: `aira/dev/orchestration-config` e `aira/dev/orchestration-internal-token`. Os templates os
consomem por ARN completa (com o sufixo de 6 caracteres) — ARN sem sufixo é origem recorrente de
`AccessDenied`.
**Where**: AWS Secrets Manager, conta de dev.
**Depends on**: T1
**Done when**:
- [ ] `aira/dev/orchestration-config` com `PERSONA_ORCHESTRATION_FUNCTION_NAME =
      aira-persona-orchestration-dev` — o mesmo valor que `dev/aira/app` já traz.
- [ ] `aira/dev/orchestration-internal-token` com `token` = valor aleatório de ≥32 bytes, gerado
      uma vez.
- [ ] O token é registrado onde a api-personas possa consumi-lo depois. ⚠️ Gravar em `dev/aira/app`
      está **fora do escopo** desta spec — então T10 tem de dizer que enquanto isso não acontecer o
      callback do job responde 401 e as personas não chegam ao Postgres.
- [ ] As duas ARNs **completas** anotadas para T4.
**Tests**: none
**Gate**: `get-secret-value` devolve as duas, com as chaves certas.

### T4: Preencher os `samconfig.toml` do ambiente dev

**Requisitos**: DEPL-02
**What**: Trocar os `<<PEDIR-INFRA>>` do `[dev.deploy.parameters]` pelos valores REAIS da conta.
**Where**: `apps/microservices/persona/aira-persona-generate/samconfig.toml`,
`apps/microservices/persona/aira-persona-orchestration/samconfig.toml`,
`apps/microservices/aira-orchestration/samconfig.toml`.
**Depends on**: T1, T3
**Reuses**: a tabela "Valores descobertos" da spec.
**Done when**:
- [ ] Só o bloco `dev` é tocado. **`staging` e `prod` continuam com `<<PEDIR-INFRA>>`** — não temos
      esses valores, e preencher com palpite mataria a rede de segurança do buildspec.
- [ ] `ApiInternalBaseUrl` **confirmada**, não presumida: precisa resolver de dentro da VPC e chegar
      à api-personas na 5802 sem passar pelo gateway (o callback usa token interno, não JWT).
- [ ] Nenhum segredo em texto claro entra no arquivo — só ARNs.
**Tests**: `grep -c "<<PEDIR-INFRA>>"` nos blocos `[dev.*]` = 0; nos de staging/prod, inalterado.
**Gate**: `grep -rn "<<PEDIR-INFRA>>" apps/microservices/*/samconfig.toml apps/microservices/*/*/samconfig.toml`
só mostra linhas de staging/prod e comentários.

### T5: Deploy das 2 layers

**Requisitos**: DEPL-01, DEPL-03
**What**: `aira-deps-layer-dev` e `aira-persona-domain-layer-dev`. Vão primeiro porque as funções
de persona importam os exports delas por `!ImportValue`, e o CloudFormation **recusa** a stack da
função enquanto o export não existir.
**Where**: `apps/microservices/layers/*/`
**Depends on**: T2, T4
**Done when**:
- [ ] Pré-voo do buildspec reproduzido: `cfn-lint` nos 5 templates + varredura de placeholder,
      ANTES do primeiro `sam deploy`. Quebrar na 4ª stack deixa o ambiente pela metade.
- [ ] `sam build --use-container` na `aira-deps-layer` (é o que o buildspec faz — a wheel binária
      tem de ser a do runtime, não a do macOS). ⚠️ Exige Docker; já está de pé nesta máquina.
- [ ] As 2 stacks em `CREATE_COMPLETE`, com os exports publicados.
**Tests**: none
**Gate**: `list-exports` mostra os 2 exports que as funções importam, pelo nome exato.

### T6: Deploy da `aira-persona-generate`

**Requisitos**: DEPL-01
**Depends on**: T5
**Done when**:
- [ ] Stack `aira-persona-generate-dev` em `CREATE_COMPLETE`.
- [ ] A função tem as 2 layers anexadas e está nas subnets/SG de T4.
- [ ] O runtime é o do template (3.13), **não** o `python3.14` dos stubs do CDK.
**Gate**: `get-function-configuration` com Layers preenchido e `CodeSize` muito acima dos 515 B do
stub.

### T7: Deploy da `aira-persona-orchestration`

**Requisitos**: DEPL-01, DEPL-03
**Depends on**: T6 — resolve o nome da generate por `!Sub`; fora de ordem a stack sobe **verde** e
só quebra no primeiro job real.
**Done when**:
- [ ] Stack em `CREATE_COMPLETE`.
- [ ] `PERSONA_GENERATE_FUNCTION_NAME` aponta para `aira-persona-generate-dev`, que existe.
**Gate**: o nome na env casa com uma função que responde a `get-function-configuration`.

### T8: Deploy da `aira-orchestration` (com fila + DLQ)

**Requisitos**: DEPL-01
**Depends on**: T7 — resolve o nome da (T7) via Secrets Manager, dependência também invisível ao
CloudFormation.
**Done when**:
- [ ] Stack `aira-orchestration-dev` em `CREATE_COMPLETE`.
- [ ] Filas `aira-orchestration-dev` e `aira-orchestration-dlq-dev` criadas, com
      `maxReceiveCount=5`.
- [ ] ESM da fila → função, `Enabled`, com `ReportBatchItemFailures`.
- [ ] ⚠️ Conferir que o ESM da `dev-aira-queue.fifo` → `aira-orchestration` (stub do CDK) **não foi
      tocado**: são fila e função diferentes (DEPL-04).
- [ ] Output `QueueUrl` anotado — é o que fecharia o circuito, e está fora do escopo.
**Gate**: `list-queues` mostra as duas novas; `list-event-source-mappings` mostra 2 mapeamentos, o
antigo intacto.

### T9: Prova de que subiu de verdade

**Requisitos**: DEPL-06
**What**: "A stack está verde" não é prova. Invocar a função e ver o efeito.
**Depends on**: T8
**Done when**:
- [ ] `Invoke` direto da `aira-persona-generate-dev` com payload sintético grava a persona no Redis
      de dev (`aira-redis-dev...`) — mesmo critério do gate T2 da spec da ministack.
- [ ] Se o Redis não for alcançável desta máquina (está na VPC), a leitura sai do CloudWatch da
      própria função, ou de uma 2ª invocação que leia de volta. Registrar qual dos dois foi usado.
- [ ] O callback à api-personas: registrar o que aconteceu. Espera-se **401**, porque o token de T3
      ainda não está em `dev/aira/app` — e é justamente o sintoma de DEPL-05.
**Tests**: none (verificação real)
**Gate**: log da invocação colado no relatório, com o que falhou nomeado.

### T10: Corrigir o `PEDIDO-INFRA.md` — ✅ FEITA

**Executada em 27/08.** O documento passou a abrir com a revisão: as 3 lambdas que já existem (com
o alerta de não trocar o código por fora, por serem do CloudFormation), os 5 parâmetros resolvidos
e validados, a tabela de permissões medida, e o pedido reduzido a 3 itens — projeto CodeBuild (ou
role de escrita), 2 secrets, e **1** parâmetro (`ApiInternalBaseUrl`). A tabela da seção 3 ganhou
coluna de status, e a ordem de execução da seção 4 não manda mais esperar por 8 valores.



**Requisitos**: DEPL-07
**What**: O documento pede coisas que já existem e afirma bloqueios que não foram medidos. Deixá-lo
como está faz a infra provisionar de novo o que já está lá.
**Where**: `.specs/features/personas-orquestracao-rollout/PEDIDO-INFRA.md`
**Depends on**: T9 (ou T1, se o deploy for negado)
**Done when**:
- [ ] O que a role SSO faz e não faz, medido em T1, substitui "nenhum item pode ser executado".
- [ ] Os 5 valores descobertos saem da lista de pedidos; ficam só os que sobraram.
- [ ] Os 3 stubs do CDK são registrados: quem os criou, que estão ativos, e que a `aira-orchestration`
      antiga segue ligada à `dev-aira-queue.fifo`.
- [ ] O que continua faltando para o fluxo funcionar de ponta a ponta fica explícito:
      `SQS_ORCHESTRATION_QUEUE_URL` + `INTERNAL_ORCHESTRATION_TOKEN` em `dev/aira/app`, restart do
      `AIRA-PERSONAS-SERVICE`, e o projeto CodeBuild para staging/prod.
**Gate**: nenhuma afirmação sem data e sem como foi medida.

## Cobertura de Requisitos

| Requisito | Tasks |
| --- | --- |
| DEPL-01 | T5, T6, T7, T8 |
| DEPL-02 | T4 |
| DEPL-03 | T4, T5, T7, T8 |
| DEPL-04 | T8 |
| DEPL-05 | T3, T9 |
| DEPL-06 | T9 |
| DEPL-07 | T1, T10 |
