# Solicitação à Infraestrutura — destravar o deploy dos 6 CodeBuild

**Gerado em:** 2026-07-31
**Origem:** [`TASK.md`](./TASK.md) — diagnóstico completo
**Patch:** [`buildspec.proposto.json`](./buildspec.proposto.json)

Este documento tem duas partes: o **e-mail** (parte 1, para copiar e enviar) e o
**procedimento de execução** (parte 2, anexo — o passo a passo que a infra vai seguir).

---

# PARTE 1 — E-mail

**ASSUNTO:**

```
[INFRA] Configuração: remover -Dsonar.qualitygate.wait=true dos 6 CodeBuild — dev/homolog — Urgência: alta
```

**Corpo:**

```
Olá, time de infraestrutura,

Abrindo esta solicitação formal para alteração de configuração nos projetos CodeBuild da
plataforma Aira. O deploy de todos os 6 serviços está parado desde 29/07 pelo mesmo motivo,
e a correção é de uma linha por projeto.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
DADOS DA SOLICITAÇÃO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Solicitante:         Diogo Miranda — Squad AIRA
Data da solicitação: 31/07/2026
Tipo:                Configuração (buildspec inline) + CDK/IaC (para o API-SQUAD)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RECURSO SOLICITADO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Serviço AWS:     AWS CodeBuild (conta 546494700342, us-east-1)
Especificação:   remover a flag -Dsonar.qualitygate.wait=true do comando do sonar-scanner
                 no buildspec inline dos 6 projetos
Ambiente(s):     dev / homolog (branch lida pelos pipelines: homolog)
Projetos:        API-SQUAD, FRONTEND, API-APP, API-AUTH, API-GATEWAY, API-PERSONAS
Cost Center:     AiraPlatformDev
Custo adicional: nenhum — é alteração de configuração, não há provisionamento

⚠️ Atenção: os 6 NÃO são homogêneos. O API-SQUAD é gerenciado por CloudFormation
(stack AiraPlatformDevStack, logical-id AiraSquadBuildProject29D75030) e precisa ser
corrigido no código CDK — alterá-lo pelo console gera drift e a mudança será revertida
no próximo deploy da stack. Os outros 5 não têm tags de CloudFormation (foram criados
manualmente em 09/06) e podem ser corrigidos direto pelo console. O procedimento anexo
trata os dois casos separadamente.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
JUSTIFICATIVA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Técnica:
O comando do sonar-scanner nos 6 projetos carrega -Dsonar.qualitygate.wait=true. Com essa
flag, o scanner sai com código 1 sempre que o quality gate reprova — mesmo tendo executado
a análise por completo e publicado o relatório no SonarQube com sucesso.

Como o scanner roda antes do docker build (na fase pre_build nos backends, e na fase build
do FRONTEND, posicionado antes do pnpm run build), o exit 1 derruba a fase e o build morre
ali. A imagem nunca é gerada e nunca chega ao ECR.

O gate está reprovando por dívida acumulada, não por regressão nova: a cobertura publicada
é 0,0% porque nenhum buildspec roda a suíte de testes (no API-SQUAD a cobertura real medida
é 85,3%), somada às issues HIGH da baseline — a análise estática desses serviços nunca havia
rodado antes. Ou seja: o gate hoje bloqueia o deploy sem proteger contra nada.

Log do build mais recente do API-SQUAD (e1f0fed4, 31/07 00:28):

  [INFO]  ScannerEngine: Analysis report uploaded in 117ms
  [ERROR] ScannerEngine: QUALITY GATE STATUS: FAILED
  [ERROR] Bootstrapper: An error occurred: Error: Scanner engine failed with code 1
  [Container] Phase complete: PRE_BUILD State: FAILED

De negócio:
Nenhuma entrega da plataforma chega a dev/homolog enquanto isso durar — o que inclui as
correções de segurança e as remediações de CVE já mergeadas e aguardando deploy. Toda
validação de QA e toda UAT pendente estão represadas.

Impacto se não aprovado:
Os 6 serviços seguem sem caminho de deploy. Cada novo merge aumenta a fila de mudanças não
validadas em ambiente, e o risco do primeiro deploy após o destravamento cresce junto.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
POR QUE NÃO RESOLVEMOS DIRETAMENTE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Dois bloqueios, ambos verificados:

1. O buildspec é inline na definição de cada projeto CodeBuild. Não existe buildspec.yml no
   monorepo, então nenhum commit nosso altera esse CI. E a stack AiraPlatformDevStack, que
   define o API-SQUAD, não vive neste repositório — está no repositório de infraestrutura.

2. O papel SSO de desenvolvimento (AWSReservedSSO_AIRA-DEV) tem implicitDeny em
   codebuild:UpdateProject e codebuild:StartBuild. Confirmado por iam:simulate-principal-policy
   sobre arn:aws:codebuild:us-east-1:546494700342:project/API-SQUAD.

Também não conseguimos consultar quais das condições do gate reprovaram: o secret sonar/auth
(SONAR_URL e SONAR_TOKEN) é negado ao papel SSO. Isso não afeta o diagnóstico — com a flag
presente, qualquer reprovação derruba o build.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
URGÊNCIA E PRAZO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Urgência:       alta
Prazo desejado: até 04/08/2026
Observações:    não há incidente ativo em produção — o que está parado é o fluxo de deploy
                para dev/homolog. Mas está parado para os 6 serviços simultaneamente, e já
                são três dias.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CUSTO ESTIMADO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Nenhum custo adicional. A alteração é de configuração e não provisiona nem redimensiona
recurso algum. Efeito colateral no custo é levemente negativo (favorável): builds deixam de
gastar os até 300s de espera do gate antes de falhar.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
REFERÊNCIAS TÉCNICAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

- Procedimento de execução passo a passo: anexo a este e-mail (parte 2)
- Diagnóstico completo: .specs/quick/009-sonar-api-squad-gate-trava-deploy/TASK.md
- Buildspec proposto do API-SQUAD: .specs/quick/009-.../buildspec.proposto.json
- Build com a falha: API-SQUAD:e1f0fed4-2c0f-41b7-bd36-267941605c4d (31/07 00:28)
- Build do FRONTEND: FRONTEND:00915a3d-8569-447e-9a6f-a27b9e739a70 (30/07 21:01)
- Stack do API-SQUAD: AiraPlatformDevStack (UPDATE_COMPLETE, último update 17/07/2026)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
O QUE ESTA MUDANÇA NÃO FAZ
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Registrando para que não haja expectativa equivocada: a análise do SonarQube continua
rodando e continua publicando no painel. O que muda é que o resultado do gate deixa de
interromper o build — vira placar, não portão.

Os 6 projetos ficam sem portão de qualidade automático até que a cobertura seja publicada
e a dívida da baseline seja tratada. Assumimos isso conscientemente: hoje o gate reprova
por ausência de cobertura e por dívida pré-existente, não por regressão introduzida, então
ele bloqueia entrega sem oferecer proteção. O retorno da flag é trabalho de fechamento
dessas condições, que fica do nosso lado e não depende desta solicitação.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
APROVAÇÃO SOLICITADA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Aguardo aprovação ou retorno com estimativa de prazo para execução. O procedimento anexo
traz o passo a passo por projeto, incluindo o texto exato de cada linha antes e depois, e
a validação de que a correção funcionou.

Em caso de bloqueio ou necessidade de mais informações, estou disponível para alinhar.

Atenciosamente,
Diogo Miranda
Desenvolvedor — Squad AIRA
diogo.miranda@mjv.com.br
```

---

# PARTE 2 — Procedimento de execução (anexo)

> Para o time de infraestrutura. Conta `546494700342`, região `us-east-1`.
> Tempo estimado: ~20 min para os 5 do Grupo B, mais o ciclo de deploy da stack no Grupo A.

## Resumo da mudança

Em cada projeto, uma única linha do buildspec inline — a que invoca o `sonar-scanner`.
**Remover o trecho `-Dsonar.qualitygate.wait=true`.** Nada mais na linha muda, e nenhuma
outra linha do buildspec é tocada.

## Os 6 projetos, em dois grupos

| Projeto | Gerenciado por CloudFormation? | Via de correção |
|---|---|---|
| **API-SQUAD** | **Sim** — `AiraPlatformDevStack`, logical-id `AiraSquadBuildProject29D75030` | **Grupo A** — código CDK |
| FRONTEND | Não (sem tags CFN, criado 09/06) | Grupo B — console |
| API-APP | Não | Grupo B — console |
| API-AUTH | Não | Grupo B — console |
| API-GATEWAY | Não | Grupo B — console |
| API-PERSONAS | Não | Grupo B — console |

Verificação da procedência, se quiserem reconferir:

```bash
aws codebuild batch-get-projects --names API-SQUAD FRONTEND API-APP API-AUTH API-GATEWAY API-PERSONAS \
  --region us-east-1 \
  --query 'projects[*].{name:name,stack:tags[?key==`aws:cloudformation:stack-name`].value|[0]}' \
  --output table
```

---

## Grupo A — API-SQUAD (via CDK)

⚠️ **Não alterar pelo console.** O projeto é gerenciado pela stack `AiraPlatformDevStack`;
uma alteração manual vira drift e é revertida no próximo `cdk deploy`, fazendo o problema
voltar sem aviso.

**A1.** No repositório de infraestrutura, localizar o construct que gera o logical-id
`AiraSquadBuildProject29D75030` — o nome do construct é `AiraSquadBuildProject`.

**A2.** Na definição do `buildSpec`, fase `pre_build`, localizar o comando do `sonar-scanner`.

Linha atual (verbatim, como está na stack hoje):

```
sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
```

Linha corrigida:

```
sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.scm.disabled=true
```

Foram removidos **dois** trechos neste projeto:

- `-Dsonar.qualitygate.wait=true` — a causa da falha;
- `-Dsonar.javascript.lcov.reportPaths=coverage/lcov.info` — propriedade de **JavaScript**
  num serviço 100% **Python**. Nunca apontou para arquivo algum e nunca vai apontar. O
  caminho correto (`sonar.python.coverage.reportPaths=coverage.xml`) já está versionado em
  `apps/api-ai-squad/sonar-project.properties`, que o scanner lê automaticamente.

**A3.** `cdk diff` e conferir que a única mudança é no `BuildSpec` do
`AiraSquadBuildProject`. Se aparecer qualquer outro recurso no diff, parar e nos acionar —
a stack pode ter drift acumulado de outra origem.

**A4.** `cdk deploy` da `AiraPlatformDevStack`.

> O buildspec completo já corrigido, pronto para conferência lado a lado, está em
> `.specs/quick/009-sonar-api-squad-gate-trava-deploy/buildspec.proposto.json`.

---

## Grupo B — os outros 5 (via console)

Para cada projeto: **CodeBuild → Build projects → {PROJETO} → Edit → Buildspec**, remover
o trecho `-Dsonar.qualitygate.wait=true` da linha do `sonar-scanner` e salvar (`Update
project`).

As linhas exatas, por projeto — **remover apenas o trecho em destaque**, preservando todo
o resto:

**FRONTEND** — fase `build` (atenção: aqui o scanner está na fase `build`, não `pre_build`):
```
sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-Frontend -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
                                                                                                                                                                                          ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ remover
```

**API-APP** — fase `pre_build`:
```
sonar-scanner -Dsonar.projectKey=Aira-Plataform-Dev-Api-App -Dsonar.sources=apps/api-app/src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=apps/api-app/coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
```

**API-AUTH** — fase `pre_build`:
```
sonar-scanner -Dsonar.projectKey=Aira-Plataform-Dev-Api-Auth -Dsonar.sources=apps/api-auth/src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=apps/api-auth/coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
```

**API-GATEWAY** — fase `pre_build`:
```
sonar-scanner -Dsonar.projectKey=Aira-Plataform-Dev-Api-Gateway -Dsonar.sources=apps/api-gateway/src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=apps/api-gateway/coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
```

**API-PERSONAS** — fase `pre_build`:
```
sonar-scanner -Dsonar.projectKey=Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali -Dsonar.sources=apps/api-personas-sinteticas-quali/src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=apps/api-personas-sinteticas-quali/coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
```

> Observação, **fora do escopo deste pedido**: o `API-PERSONAS` também é um serviço Python
> carregando a propriedade de JavaScript `-Dsonar.javascript.lcov.reportPaths`, igual ao
> API-SQUAD. É inofensiva (só não faz nada) e pode ser limpa numa próxima passagem. Não
> mexer nela agora mantém a mudança mínima e reversível.

---

## Validação — como saber que funcionou

**V1.** Disparar um build em cada projeto (`Release change` no CodePipeline, ou
`aws codepipeline start-pipeline-execution --name {PROJETO}`).

**V2.** No log do CodeBuild, a assinatura de sucesso é o scanner **terminar sem derrubar a
fase**. Duas formas, conforme o scanner do projeto:

- API-SQUAD (bootstrapper novo): a linha `[ERROR] Bootstrapper: ... Scanner engine failed
  with code 1` **desaparece**.
- Os outros 5 (CLI Java): a linha `ERROR: QUALITY GATE STATUS: FAILED` pode **continuar
  aparecendo** — e está tudo certo. Ela vira informativa. O que importa é a fase seguir.

**V3.** O sinal definitivo é a fase avançar. Procurar no log:

```
Phase complete: PRE_BUILD State: SUCCEEDED     (nos backends)
Phase complete: BUILD State: SUCCEEDED         (no FRONTEND)
```

seguido do `docker build` executando.

**V4.** Confirmar a imagem nova no ECR e o pipeline chegando ao estágio `deploy`.

## Se algo der errado

A mudança é reversível: basta recolocar `-Dsonar.qualitygate.wait=true` na linha (no Grupo A,
revertendo o commit e redeployando a stack). Nenhum recurso é criado ou destruído, e nenhum
dado é afetado.

Um resultado esperado que **não** é erro: builds que antes falhavam agora vão passar e
**deployar código que o gate reprova**. É exatamente a intenção — ver a seção "O que esta
mudança não faz", no e-mail.
