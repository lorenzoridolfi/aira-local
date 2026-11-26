# Deploy das lambdas de personas na AWS dev — Spec

**Pedido**: "suba a implementação SOMENTE das lambdas para a AWS."
**Ambiente alvo**: `dev` — conta **546494700342** (AIRA-DEV), região `us-east-1`, perfil SSO
`aws_aira_plataform`.
**Depende de**: `.specs/features/personas-orquestracao-rollout/` (T1–T14, código pronto e
commitado) e `.specs/features/personas-orquestracao-ministack/` (cadeia provada em Lambda local).

## Contexto: a premissa do PEDIDO-INFRA mudou

O `PEDIDO-INFRA.md` do rollout afirma que **nada está provisionado** e que **nenhum item pode ser
executado com a role SSO atual**. A primeira afirmação está errada e a segunda nunca foi medida.

Levantamento em 27/08/2026 na conta de dev:

| O que o PEDIDO diz | O que existe de fato |
| --- | --- |
| nenhuma das 3 lambdas provisionada | as 3 **existem**, criadas pelo `AiraPlatformDevStack` (CDK) |
| — | o código deployado é **stub de 515 B** (`return {"message": "Lambda Orquestration executada com sucesso"}`) |
| — | runtime `python3.14`, **sem layer nenhuma**, env só com `CLUSTER_NAME`/`SECRET_ARN` |
| — | já estão em VPC: `vpc-05944af3b3a064db7` |
| fila a criar | existe `dev-aira-queue.fifo` com ESM ativo → `aira-orchestration` (é outra fila, FIFO, de outro fluxo) |
| 8 valores só a infra conhece | **5 são descobríveis** na própria conta (tabela abaixo) |

As 3 funções são recursos **gerenciados pelo CloudFormation** (`AiraPlatformDevStack`,
`CREATE_COMPLETE`), não órfãs. Por isso `UpdateFunctionCode` nelas foi **descartado**: seria drift,
e o próximo deploy da stack CDK devolveria o stub sem aviso — mesmo padrão já registrado para a
integração Sonar↔CodeBuild.

Os templates SAM criam funções com sufixo `-${Environment}` (`aira-persona-generate-dev`), ou seja,
**nomes distintos dos stubs do CDK**: não há colisão. E `dev/aira/app` já traz
`PERSONA_ORCHESTRATION_FUNCTION_NAME = aira-persona-orchestration-dev`, com o sufixo — indício de
que o esquema de nomes do SAM é o pretendido.

## Escopo

**Dentro**: as 5 stacks SAM versionadas — `aira-deps-layer`, `aira-persona-domain-layer`,
`aira-persona-generate`, `aira-persona-orchestration`, `aira-orchestration` (esta traz fila + DLQ
próprias, inseparáveis do template) — mais os 2 secrets que os templates exigem como pré-condição.

**Fora** (decisão do usuário, 27/08): gravar `SQS_ORCHESTRATION_QUEUE_URL` /
`INTERNAL_ORCHESTRATION_TOKEN` em `dev/aira/app`, reiniciar o `AIRA-PERSONAS-SERVICE`, ligar
`VITE_PERSONAS_ASYNC` no front, criar o projeto CodeBuild `MICROSERVICES-LAMBDAS`, e remover os 3
stubs do CDK. Consequência aceita: **`POST /personas/orquestracao` continua respondendo 503** —
as lambdas sobem e ficam prontas, mas ninguém publica na fila nova.

## Requisitos

| ID | Requisito |
| --- | --- |
| **DEPL-01** | As 5 stacks existem em `dev` com status `CREATE_COMPLETE`/`UPDATE_COMPLETE`. |
| **DEPL-02** | Nenhum `<<PEDIR-INFRA>>` sobrevive nos `samconfig.toml` do ambiente `dev`, e os valores gravados são os REAIS da conta — não inventados. |
| **DEPL-03** | A ordem de deploy do `buildspec.yml` é respeitada: as 2 layers antes das funções (`!ImportValue`), e generate → orchestration → aira-orchestration (dependência invisível ao CloudFormation). |
| **DEPL-04** | Nenhum recurso do `AiraPlatformDevStack` é alterado. Os 3 stubs do CDK ficam intactos. |
| **DEPL-05** | O `INTERNAL_ORCHESTRATION_TOKEN` é gerado uma vez e fica registrado onde a api-personas possa consumi-lo depois — divergência entre os dois lados dá 401 no callback, sem erro visível. |
| **DEPL-06** | Prova de que subiu: `aira-persona-generate-dev` invocada com payload sintético grava a persona no Redis de dev. Não vale "a stack está verde". |
| **DEPL-07** | Se a role SSO não permitir algum passo, o bloqueio é registrado com a chamada e a mensagem de erro exatas — e o `PEDIDO-INFRA.md` é corrigido para pedir só o que de fato falta. |

## Valores descobertos (substituem `<<PEDIR-INFRA>>` em dev)

| Parâmetro | Valor | Origem |
| --- | --- | --- |
| `VpcSubnetIds` | `subnet-0ac6546bedaf1e234,subnet-0d9e97a0a978638e5` | `VpcConfig` das 3 funções do CDK |
| `VpcSecurityGroupIds` | `sg-05ad5c8d72d2a6e57` | idem |
| `RedisHost` | `aira-redis-dev.jbbop0.0001.use1.cache.amazonaws.com` | `REDIS_HOST` de `dev/aira/app` |
| `RedisPort` | `6379` | já preenchido no samconfig |
| `LlmSecretArn` | `arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet` | é onde estão `AZURE_OPENAI_*`/`LLM_*` |
| `ApiInternalBaseUrl` | a confirmar — `AIRA-PERSONAS-SERVICE`, target group `AiraPl-Perso-ENF5UQHLVYKM` na porta **5802** | ECS + ELBv2 |
| `OrchestrationConfigSecretArn` | **a criar** (`aira/dev/orchestration-config`) | — |
| `InternalOrchestrationTokenSecretArn` | **a criar** (`aira/dev/orchestration-internal-token`) | — |

## Riscos

1. **A role SSO pode não deployar.** É a incógnita central; `simulate-principal-policy` devolveu
   `implicitDeny` para tudo, mas o resultado é pouco confiável para role SSO (política vem do
   permission set). Só chamada real decide — é a T1.
2. **Subir metade das stacks.** As funções de persona dependem dos exports das layers por
   `!ImportValue`. Ordem errada, ou parada no meio, deixa o ambiente inconsistente. Mitigação: o
   pré-voo do buildspec (cfn-lint das 5 + varredura de placeholder) roda ANTES do primeiro deploy.
3. **`ApiInternalBaseUrl` errada.** Os dois ALBs da conta são `internet-facing`; o callback tem de
   sair da lambda, atravessar o NAT e voltar. Se a URL não resolver de dentro da VPC, o job
   completa no Redis e **nunca chega ao Postgres** — exatamente o sintoma "gerou e sumiu" já
   diagnosticado. Verificar em DEPL-06, não presumir.
4. **Custo.** Desprezível: 3 funções por invocação, 2 versões de layer, 1 fila + DLQ. Sem RDS,
   ElastiCache ou NAT novos.
