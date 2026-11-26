# Solicitação à Infraestrutura — versionar o buildspec do CodeBuild `API-SQUAD`

**Gerado em:** 2026-07-31
**Spec:** [`spec.md`](./spec.md) · **Decisões:** [`design.md`](./design.md)
**Arquivo a ser referenciado:** `apps/api-ai-squad/buildspec.yml` (neste monorepo)

Duas partes: o **e-mail** (parte 1, para copiar e enviar) e o **procedimento** (parte 2).

---

## 🔴 Leia isto primeiro — a integração com o Sonar hoje é DRIFT

Não é opinião, é medição feita em 31/07/2026 comparando o template implantado da stack
com o projeto vivo:

```bash
aws cloudformation get-template --stack-name AiraPlatformDevStack --region us-east-1
# → Resources.AiraSquadBuildProject29D75030.Properties.Source.BuildSpec
```

|                         | Template (IaC)                     | Projeto vivo                                  |
| ----------------------- | ---------------------------------- | --------------------------------------------- |
| Fases                   | `pre_build`, `build`, `post_build` | `install`, `pre_build`, `build`, `post_build` |
| `env.secrets-manager`   | **ausente**                        | `SONAR_TOKEN`, `SONAR_URL`                    |
| Comandos em `pre_build` | 2                                  | 6                                             |
| `sonar-scanner`         | **não existe**                     | existe                                        |

Os 4 comandos que existem no projeto vivo e **não** no template:

```
echo Running SonarQube analysis...
cd apps/api-ai-squad
sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src ...
cd ../../
```

**Consequência:** a análise do SonarQube inteira — não só a correção de 31/07 — foi
aplicada à mão no projeto e **não existe na fonte de infraestrutura**. O próximo
`cdk deploy` / `update-stack` da `AiraPlatformDevStack` remove tudo isso em silêncio, e a
análise de qualidade do serviço some sem nenhum erro aparecer.

Cópia do template implantado, como evidência:
[`buildspec.template-cfn.json`](./buildspec.template-cfn.json).
Cópia do que está vivo hoje: [`buildspec.inline-vigente.json`](./buildspec.inline-vigente.json).

**Por isso esta solicitação pede a mudança na FONTE IaC, e não pelo console.** Uma
alteração pelo console resolveria por alguns dias e seria revertida — repetindo o
problema que já existe.

---

# PARTE 1 — E-mail

**ASSUNTO:**

```
[INFRA] Configuração: apontar o BuildSpec do CodeBuild API-SQUAD para arquivo versionado — dev/homolog — Urgência: média
```

**Corpo:**

```
Olá, time de infraestrutura,

Solicitação de alteração de configuração em um projeto CodeBuild. É uma única propriedade,
mas ela precisa ser alterada na fonte de IaC — não pelo console — e o motivo está detalhado
abaixo.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
DADOS DA SOLICITAÇÃO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Solicitante:         Diogo Miranda — Squad AIRA
Data da solicitação: 31/07/2026
Tipo:                Configuração (CloudFormation / CDK)
Custo adicional:     nenhum — não há provisionamento de recurso

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RECURSO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Conta:           546494700342 (AIRA-DEV), região us-east-1
Serviço:         AWS CodeBuild
Projeto:         API-SQUAD
ARN:             arn:aws:codebuild:us-east-1:546494700342:project/API-SQUAD
Stack:           AiraPlatformDevStack
Logical ID:      AiraSquadBuildProject29D75030
Ambiente:        dev / homolog (branch lida pelo pipeline: homolog)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
O QUE MUDA — uma propriedade
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Source.BuildSpec deixa de ser o conteúdo inline e passa a ser o CAMINHO do arquivo
versionado no repositório:

    apps/api-ai-squad/buildspec.yml

Em CDK:
    buildSpec: codebuild.BuildSpec.fromSourceFilename('apps/api-ai-squad/buildspec.yml')

Em CloudFormation puro:
    Source:
      BuildSpec: apps/api-ai-squad/buildspec.yml

Nenhuma outra propriedade do projeto muda: imagem, compute, role, privilegedMode, timeout,
artefatos e o pipeline seguem exatamente como estão.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
POR QUE — dois motivos, ambos medidos
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1) A análise do SonarQube deste projeto hoje é DRIFT.

   Comparando o template implantado da AiraPlatformDevStack com o projeto vivo: o template
   NÃO tem a fase 'install', NÃO tem env.secrets-manager (SONAR_TOKEN/SONAR_URL) e NÃO tem
   nenhum comando 'sonar-scanner'. Tudo isso foi aplicado à mão no projeto.

   Ou seja: o próximo deploy da stack apaga a análise de qualidade do serviço inteira, sem
   erro nenhum aparecer. Apontar o BuildSpec para um arquivo do repositório encerra essa
   classe de problema de vez — o conteúdo passa a viver no git, sob code review, e não há
   mais o que divergir.

2) Toda mudança de CI deste serviço vira um pedido a vocês.

   O papel SSO usado no desenvolvimento tem implicitDeny em codebuild:UpdateProject sobre
   esse ARN (verificado com iam:simulate-principal-policy). Em julho isso custou duas ondas
   de espera para remover uma única flag, com o deploy do serviço parado entre 28/07 e
   31/07. Com o buildspec versionado, esta é a ÚLTIMA vez que precisamos incomodá-los com
   isso: da próxima em diante, mudança de CI é commit + code review.

O arquivo já está pronto e revisado no monorepo, e reproduz o buildspec vivo comando a
comando, com três acréscimos: execução da suíte de testes para publicar cobertura real
(hoje o painel mostra 0,0% sobre um serviço com 85,3% de cobertura), a declaração dos
runtimes (Python 3.13 e Node 24) e a exclusão do virtualenv do artefato S3.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚠️ ORDEM DE APLICAÇÃO — inverter quebra todos os builds
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. O commit com apps/api-ai-squad/buildspec.yml precisa estar na branch homolog PRIMEIRO.
2. Só então a alteração do Source.BuildSpec pode ser aplicada.

Se a ordem for invertida, todo build falha com "buildspec file not found" até o merge
chegar. Avisaremos quando o passo 1 estiver concluído.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ROLLBACK
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Restaurar o Source.BuildSpec para o conteúdo inline atual, que está preservado em
.specs/features/buildspec-versionado-api-ai-squad/buildspec.inline-vigente.json no
monorepo. O rollback devolve exatamente o estado de hoje.

Fico à disposição para dúvidas ou para acompanhar a aplicação.

Atenciosamente,
Diogo Miranda — Squad AIRA
```

---

# PARTE 2 — Procedimento de execução

### Pré-requisito

```bash
# Confirmar que o arquivo já chegou em homolog. TEM de imprimir o caminho.
git ls-tree --name-only origin/homolog -- apps/api-ai-squad/buildspec.yml
```

Se não imprimir nada, **pare**: o passo 1 da ordem de aplicação ainda não aconteceu.

### Passo 1 — Alterar na fonte IaC

No repositório que define a `AiraPlatformDevStack`, no recurso
`AiraSquadBuildProject29D75030`, trocar o `BuildSpec` inline pelo caminho:

```diff
- buildSpec: codebuild.BuildSpec.fromObject({ /* ...conteúdo inline... */ })
+ buildSpec: codebuild.BuildSpec.fromSourceFilename('apps/api-ai-squad/buildspec.yml')
```

> ⚠️ O template implantado hoje **não contém** a parte do Sonar (ver a seção de drift no
> topo). Ao aplicar esta mudança, todo o conteúdo passa a vir do arquivo do repositório —
> o que **restaura** a análise e encerra a divergência. Não é preciso replicar os comandos
> do Sonar no IaC.

### Passo 2 — Deploy da stack

```bash
cdk deploy AiraPlatformDevStack     # ou o update-stack equivalente
```

### Passo 3 — Conferir antes de disparar build

```bash
export AWS_PROFILE=aws_aira_plataform

# TEM de imprimir exatamente o caminho, e não um JSON
aws codebuild batch-get-projects --names API-SQUAD --region us-east-1 \
  --query 'projects[0].source.buildspec' --output text
# esperado: apps/api-ai-squad/buildspec.yml
```

### Passo 4 — Disparar o pipeline e conferir

```bash
aws codepipeline start-pipeline-execution --name API-SQUAD --region us-east-1
```

Conferir no build resultante:

- [ ] `PRE_BUILD` = `SUCCEEDED`
- [ ] O log mostra a suíte do pytest rodando e `[test-coverage] coverage.xml gerado`
- [ ] O log **não** contém `No report was found for sonar.python.coverage.reportPaths`
- [ ] O painel `Aira-Platform-Dev-API-Squad` mostra cobertura **> 0%**
- [ ] `buildStatus` = `SUCCEEDED` e a fase `deploy` conclui

```bash
aws codebuild batch-get-builds --region us-east-1 --ids <novo-id> \
  --query 'builds[0].{s:buildStatus,phases:phases[].{t:phaseType,st:phaseStatus}}'
```

### Rollback

Restaurar `Source.BuildSpec` para o conteúdo de
[`buildspec.inline-vigente.json`](./buildspec.inline-vigente.json) — que é o estado exato
de hoje, 31/07/2026, já com a correção da onda 1 aplicada.

---

## Observação separada, fora do escopo deste pedido

A fase `build` tem um `printenv`, herdado do buildspec original e **mantido verbatim** aqui
para que este pedido não misture assuntos. Ele imprime o ambiente inteiro no log do build.
O CodeBuild mascara valores vindos do Secrets Manager, então `SONAR_TOKEN` não aparece em
claro — mas o comando é ruído de depuração num log de CI, e removê-lo é candidato natural
a uma limpeza posterior. **Depois** desta mudança, isso vira um commit no monorepo, não um
novo pedido a vocês.
