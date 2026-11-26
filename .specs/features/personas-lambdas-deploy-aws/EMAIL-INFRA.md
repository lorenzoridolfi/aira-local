ASSUNTO: [INFRA] Solicitação de Novo Recurso: projeto CodeBuild dedicado MICROSERVICES-LAMBDAS (Python 3.13 / arm64) + 2 secrets — dev — Urgência: alta

---

Olá, time de infraestrutura,

Abrindo esta solicitação formal para provisionamento de recurso na plataforma Aira.

Antes dos dados: **este pedido substitui uma versão anterior mais longa.** Fizemos hoje um
levantamento na conta de dev e descobrimos que parte do que íamos pedir já existe, e que a maioria
dos valores que íamos pedir estava na própria conta. O pedido caiu de oito parâmetros para **um**.
O que sobrou está abaixo.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
DADOS DA SOLICITAÇÃO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Solicitante:         Diogo Miranda — Squad Aira
Cargo:               Tech Lead
Data da solicitação: 27/08/2026
Tipo:                CDK/IaC (projeto CodeBuild) + Configuração (2 secrets) + 1 parâmetro de rede
Conta / região:      546494700342 (AIRA-DEV) — us-east-1

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ITEM 1 — PROJETO CODEBUILD DEDICADO  (principal)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Serviço AWS:      AWS CodeBuild
Nome do projeto:  MICROSERVICES-LAMBDAS
Escopo:           projeto DEDICADO a estas lambdas — não reaproveitar nenhum dos 6 projetos
                  existentes. O buildspec é próprio e a ordem de deploy é específica.
Cost Center:      Aira-Platform-dev

  Linguagem:          Python
  Versão:             3.13   (o buildspec pina `runtime-versions: python: '3.13'`, e é o
                             `Runtime:` declarado nos 5 templates)
  Arquitetura:        arm64 / aarch64
  Imagem sugerida:    aws/codebuild/amazonlinux2-aarch64-standard (última disponível)
  Tipo de compute:    ARM_CONTAINER
  Buildspec:          ARQUIVO do repositório — `apps/microservices/buildspec.yml`
                      (não inline; mesmo padrão já adotado no api-personas e no api-squad)
  Branch de disparo:  homolog — como os 6 projetos atuais
  Variável exigida:   ENVIRONMENT = dev | staging | prod, vinda do override da ação do CodePipeline

🔴 A IMAGEM PRECISA SER ARM (aarch64), NÃO x86_64.
Se vocês receberam a versão anterior deste pedido, ela dizia "Amazon Linux 2023 x86_64". Estava
errado e pedimos desculpas pelo retrabalho. Os cinco templates declaram `Architectures: [arm64]`,
e o layer `aira-deps-layer` tem `BuildArchitecture: arm64` e carrega wheels BINÁRIAS
(`psycopg2`, `pydantic-core`). Num build x86_64 o `sam build --use-container` gera artefato que a
função arm64 não consegue carregar — e o erro que chega em runtime é
`No module named 'pydantic_core._pydantic_core'`, que não menciona arquitetura nenhuma e manda
procurar no lugar errado. Já perdemos tempo com esta exata classe de falha em ambiente local.

⚠️ AMBIENTE ≠ BRANCH.
Os templates aceitam apenas `dev`, `staging` e `prod` (`AllowedValues`). Não existe ambiente
`homolog`. A branch `homolog` deve construir o ambiente `staging`. Passar `ENVIRONMENT=homolog`
faz o CloudFormation recusar o parâmetro, com erro longe da causa.

Permissões necessárias na role do build (princípio de menor privilégio, escopo = estas 5 stacks):

  CloudFormation   criar/atualizar as 5 stacks (`aira-deps-layer-*`, `aira-persona-domain-layer-*`,
                   `aira-persona-generate-*`, `aira-persona-orchestration-*`, `aira-orchestration-*`)
  Lambda           criar/atualizar função, publicar versão de layer, criar event source mapping
  IAM              criar a role de execução de cada função + `iam:PassRole` — é o SAM que as cria
  S3               bucket de artefato do SAM (`resolve_s3 = true` usa o bucket gerenciado)
  SQS              criar `aira-orchestration-${env}` e a DLQ
  Secrets Manager  `GetSecretValue` — os templates usam dynamic reference no deploy
  EC2              `describe` de subnets e security groups, para validar a `VpcConfig`

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ITEM 2 — DOIS SECRETS NOVOS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Serviço AWS: AWS Secrets Manager · Tipo de valor: JSON · Rotação automática: não

  Caminho:   aira/dev/orchestration-config
  Conteúdo:  {"PERSONA_ORCHESTRATION_FUNCTION_NAME": "aira-persona-orchestration-dev"}
  Consome:   lambda aira-orchestration, via ORCHESTRATION_CONFIG_SECRET_ARN
  Valor inicial: já definido acima — não precisamos preencher depois

  Caminho:   aira/dev/orchestration-internal-token
  Conteúdo:  {"token": "<gerar aleatório, >= 32 bytes>"}
  Consome:   lambda aira-persona-generate (dynamic reference no template) E o serviço api-personas
  Valor inicial: gerado por vocês; não precisamos conhecê-lo, só que seja o MESMO nos dois lugares

🔴 O MESMO VALOR DE TOKEN PRECISA ENTRAR TAMBÉM EM `dev/aira/app`, na chave
   `INTERNAL_ORCHESTRATION_TOKEN`.
Se os dois divergirem, o callback de conclusão da lambda bate 401 na api-personas, o job fica
marcado como concluído no Redis e as personas nunca chegam ao Postgres — sem erro visível para
quem usa, que só vê a geração "sumir". Reproduzimos esse sintoma exato em ambiente local, e ele
não aparece em nenhum log de infraestrutura.

Retornem por favor as DUAS ARNs COMPLETAS (com o sufixo de 6 caracteres que o Secrets Manager
acrescenta). ARN sem sufixo é origem recorrente de AccessDenied em política restrita por recurso.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ITEM 3 — UM VALOR: ApiInternalBaseUrl
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Precisamos da URL interna do serviço api-personas, alcançável DE DENTRO da VPC
`vpc-05944af3b3a064db7`, chegando ao container na porta 5802 SEM passar pelo gateway — o callback
autentica por token interno, não por JWT de usuário.

O que já sabemos: serviço ECS `AIRA-PERSONAS-SERVICE` no cluster `Aira-Cluster`, target group
`AiraPl-Perso-ENF5UQHLVYKM` na porta 5802. Os dois ALBs da conta são `internet-facing`; não
sabemos se existe DNS interno (Service Connect / Cloud Map) preferível. É a pergunta.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
O QUE **NÃO** PRECISA SER FEITO (já existe / já resolvido)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Levantamento na conta em 27/08. Por favor não provisionem nada disto de novo:

1) As três lambdas JÁ EXISTEM em dev — `aira-orchestration`, `aira-persona-orchestration` e
   `aira-persona-generate`, criadas pelo stack `AiraPlatformDevStack` (CDK), rodando um código
   placeholder de 515 bytes, sem layer, runtime python3.14.

   Elas NÃO devem ser alteradas por este pedido. Os templates SAM criam funções com sufixo
   (`aira-persona-generate-dev`), então os dois conjuntos coexistem sem colisão de nome. A limpeza
   dos placeholders é assunto separado, e é de vocês — são recursos do CloudFormation.

   Aproveitando: vocês sabem de onde vem o `AiraPlatformDevStack`? O `infra/cdk/` do nosso
   repositório não define essas três funções. Não é bloqueio para este pedido, mas é uma
   divergência que vale rastrear.

2) Também não mexer na fila `dev-aira-queue.fifo` nem no event source mapping dela para
   `aira-orchestration`. É outro fluxo. As filas deste pedido são novas e nascem do template
   (`aira-orchestration-dev` + DLQ, `maxReceiveCount=5`).

3) Cinco dos oito parâmetros que a versão anterior pedia já foram resolvidos por nós, lendo a
   conta — e VALIDADOS, não só lidos:

     VpcSubnetIds         subnet-0ac6546bedaf1e234, subnet-0d9e97a0a978638e5
                          (privadas, `MapPublicIpOnLaunch=false`, rota 0.0.0.0/0 ->
                           nat-03f49dd18e2968e55 — ou seja, já têm a saída pelo NAT que as
                           chamadas ao provider de LLM exigem)
     VpcSecurityGroupIds  sg-05ad5c8d72d2a6e57  (egress irrestrito)
     RedisHost            aira-redis-dev.jbbop0.0001.use1.cache.amazonaws.com
                          (o mesmo ElastiCache que a api-personas já usa — o job store é
                           compartilhado de propósito)
     RedisPort            6379
     LlmSecretArn         arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet

   É a mesma rede em que as lambdas de persona já rodam hoje. Se algum desses valores estiver
   errado na visão de vocês, avisem — foi leitura nossa da conta, não decisão de arquitetura.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
JUSTIFICATIVA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Técnica:
A geração de personas roda hoje inteira dentro do request HTTP da api-personas. Isso limita o
tamanho do lote ao que couber no timeout do request: cada persona custa 5 chamadas de LLM, e o
custo total cresce linearmente com a quantidade pedida. O desenho assíncrono tira a geração do
request e distribui as personas em invocações concorrentes de Lambda — uma por persona — com o
estado do job no Redis e um callback de conclusão que persiste no Postgres.

O código está pronto, commitado e com testes verdes, e a cadeia foi exercitada de ponta a ponta em
Lambda emulada localmente (fila real, fan-out concorrente, callback, persistência). Falta
exclusivamente o deploy.

De negócio:
Permitir lotes maiores de personas por pesquisa. É o limite que hoje mais restringe o
dimensionamento de amostra nas pesquisas qualitativas, e o caminho síncrono não tem como
acompanhar esse crescimento.

Impacto se não aprovado:
O rollout inteiro fica parado. Concretamente:
 - a verificação de aceite em ambiente real (T15) não pode ser executada — o critério central é
   contar as invocações da lambda no CloudWatch, o que exige a função deployada;
 - a funcionalidade continua indisponível para o usuário: `POST /personas/orquestracao` responde
   503 de propósito enquanto a fila não existir, em vez de aceitar um job que ninguém processaria;
 - o repositório segue acumulando divergência entre o que está escrito e o que roda.

Tentamos executar o deploy por conta própria antes de abrir este pedido. Não é possível: a role
SSO de desenvolvimento (`AWSReservedSSO_AIRA-DEV`) é somente leitura. Medimos por chamada real —
`lambda:PublishLayerVersion`, `lambda:CreateFunction`, `cloudformation:CreateStack`,
`cloudformation:CreateChangeSet`, `secretsmanager:CreateSecret`, `sqs:CreateQueue`,
`iam:CreateRole` e `s3:CreateBucket` foram todas negadas com "no identity-based policy allows the
action". Nenhum recurso foi criado nesses testes.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
URGÊNCIA E PRAZO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Urgência:       alta
Prazo desejado: hoje, 27/08/2026
Observações:    não há incidente ativo em produção — por isso não classificamos como crítica.
                A urgência é de cronograma: o item está bloqueado e é o último da entrega.
                Envio aviso paralelo pelo canal rápido com o link deste e-mail.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ORDEM DE EXECUÇÃO SUGERIDA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. Criar os 2 secrets (item 2) e nos devolver as ARNs completas.
2. Nos informar a ApiInternalBaseUrl (item 3).
   -> Com 1 e 2 preenchemos os `samconfig.toml` e commitamos. Os outros 5 valores já temos.
3. Criar o projeto CodeBuild (item 1).
4. Rodar o build com ENVIRONMENT=dev. As 5 stacks sobem na ordem definida no buildspec — não é
   estética: as funções importam os exports dos layers por `!ImportValue`, e o CloudFormation
   recusa a stack da função enquanto o export não existir.
5. Ler o output `QueueUrl` da stack `aira-orchestration-dev` e gravar, em `dev/aira/app`:
      SQS_ORCHESTRATION_QUEUE_URL = <output QueueUrl>
      INTERNAL_ORCHESTRATION_TOKEN = <o mesmo token do item 2>
6. Reiniciar o serviço AIRA-PERSONAS-SERVICE.
7. Verificação de aceite por nossa conta.

Os passos 5 e 6 são o que de fato liga a funcionalidade — sem eles as lambdas sobem, ficam
prontas, e o endpoint continua em 503.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CUSTO ESTIMADO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Desprezível, e sem custo fixo relevante:
 - 3 funções Lambda arm64, 256 MB, cobradas por invocação (timeouts: 30 s, 90 s e 300 s);
 - 2 versões de layer (armazenamento);
 - 1 fila SQS + 1 DLQ.

Não há RDS, ElastiCache, NAT Gateway nem VPC novos — as funções reaproveitam a rede e o Redis que
já existem. O custo variável acompanha o uso da funcionalidade.

Valor mensal: a estimar pelo time de infra.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
REFERÊNCIAS TÉCNICAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

 - .specs/features/personas-orquestracao-rollout/PEDIDO-INFRA.md  — pedido detalhado, revisado
   em 27/08 com o levantamento da conta
 - .specs/features/personas-lambdas-deploy-aws/                   — levantamento, tabela de
   permissões medidas e valores descobertos
 - apps/microservices/buildspec.yml                               — o buildspec a apontar no
   projeto CodeBuild, com a ordem de deploy comentada
 - apps/microservices/*/samconfig.toml                            — parâmetros por ambiente
 - apps/microservices/*/template.yaml                             — os 5 templates SAM

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
APROVAÇÃO SOLICITADA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Aguardo aprovação ou retorno com estimativa de prazo para execução.
Em caso de bloqueio ou necessidade de mais informações, estou disponível para alinhar — inclusive
para acompanhar o primeiro build junto de vocês.

Atenciosamente,

Diogo Miranda
Tech Lead — Squad Aira
diogo.miranda@mjv.com.br
