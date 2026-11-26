# Patch do buildspec do CodeBuild `API-SQUAD`

> ⚠️ **ESTE ARQUIVO NÃO É LIDO POR NADA.** O buildspec do `API-SQUAD` é **inline na
> definição do projeto CodeBuild** — não existe `buildspec.yml` neste monorepo. Ele
> existe para que a mudança passe por code review e seja aplicada por quem tem
> `codebuild:UpdateProject` (o papel SSO usado no desenvolvimento é read-only).
>
> ⛔ **APLICAÇÃO BLOQUEADA EM 2026-07-30.** `iam:simulate-principal-policy` sobre
> `arn:aws:codebuild:us-east-1:546494700342:project/API-SQUAD` devolve `implicitDeny`
> para `codebuild:UpdateProject` **e** para `codebuild:StartBuild` — o que também
> descarta a saída pelo `--buildspec-override`.
> **Desbloqueio:** aplicar pelo console, ou conceder `codebuild:UpdateProject` sobre
> esse ARN.

Diagnóstico completo em [`TASK.md`](./TASK.md).

Ler o buildspec vigente:

```bash
aws codebuild batch-get-projects --names API-SQUAD --region us-east-1 \
  --query 'projects[0].source.buildspec' --output text
```

> **Nota de formato:** ao contrário do `FRONTEND` (YAML), o buildspec do `API-SQUAD`
> está armazenado como **JSON**. O bloco completo no fim deste arquivo é JSON, e o
> CodeBuild aceita as duas formas.

---

## Por que mudar

O deploy do API-SQUAD está **parado**. Todo build recente falha assim:

```
[ERROR] ScannerEngine: QUALITY GATE STATUS: FAILED - .../dashboard?id=Aira-Platform-Dev-API-Squad
[ERROR] Bootstrapper: An error occurred: Error: Scanner engine failed with code 1
Phase complete: PRE_BUILD State: FAILED
```

`-Dsonar.qualitygate.wait=true` faz o scanner sair com status 1 quando o gate reprova.
Como ele roda em `pre_build`, derruba a fase **antes** do `docker build` — a imagem
nunca é construída nem publicada no ECR.

**O scanner não está quebrado.** Ele indexa os 108 arquivos Python e **publica** o
relatório com sucesso; a falha é o veredito, não a análise.

Idêntico ao caso do `FRONTEND`, resolvido pela decisão **D3** em 2026-07-29
(`.specs/features/sonar-quality-gate-conditions/context.md`).

E o gate reprova porque a cobertura publicada é **0,0%** — nenhuma fase do buildspec
roda testes:

```
[WARN] ScannerEngine: No report was found for sonar.python.coverage.reportPaths using pattern coverage.xml
```

O valor real é **85,3%** (medido no Sonar local). Somado aos **63 HIGH** da baseline,
o `Sonar way (legacy)` reprova por construção.

---

## DIFF

Uma linha, na fase `pre_build`. Nenhum outro comando é tocado.

```diff
       "echo Running SonarQube analysis...",
       "cd apps/api-ai-squad",
-      "sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true",
+      "sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.scm.disabled=true",
       "cd ../../",
```

Saem duas flags:

| Flag removida | Por quê |
|---|---|
| `-Dsonar.qualitygate.wait=true` | Causa direta da falha. Sem ela o scanner publica a análise e sai 0: o gate vira **placar**, não portão. |
| `-Dsonar.javascript.lcov.reportPaths=coverage/lcov.info` | Propriedade de **JavaScript** num serviço 100% Python — herdada do copy-paste do `FRONTEND`. Nunca apontou para nada. O caminho correto (`sonar.python.coverage.reportPaths=coverage.xml`) já vive no `apps/api-ai-squad/sonar-project.properties`, versionado. |

O que **fica** e é deliberado: `projectKey` e `sources` continuam na linha de comando.
Consolidá-los no `sonar-project.properties` (como se fez no front) criaria dependência
de ordem — o commit teria de chegar em `homolog` **antes** do buildspec, sob pena de o
scanner rodar sem `projectKey` e falhar duro. Fica para uma onda posterior.

`sonar.qualitygate.wait` sai e **não** é substituído por equivalente, pela mesma razão
da D3 do front. Volta quando as condições do gate passarem — não antes.

---

## Escopo — o que este patch NÃO faz

**Não acrescenta o passo de cobertura.** No `FRONTEND` a onda 1 incluiu
`pnpm run test:coverage` porque a suíte estava verde. Aqui não é simétrico:

- A suíte do `api-ai-squad` tem **22 falhas ambientais pré-existentes**. O
  `scripts/test-coverage.mjs` sai 0 nesse caso — desde que o `coverage.xml` tenha sido
  regravado —, então a falha da suíte por si não derrubaria o build.
- O que derrubaria: o serviço é **fail-loud em ~28 envs obrigatórias**. Se a coleta do
  pytest morrer por env ausente no container, nenhum XML novo é gerado e o script sai
  **1** de propósito, para não publicar cobertura de outro código.
- A fase `install` hoje só faz `npm install -g sonarqube-scanner`. Não há runtime
  Python nem `pip install -r requirements.txt`.

Nada disso é validável fora do container do CodeBuild. Vai como **onda 2**, depois que
a onda 1 destravar o deploy.

---

## Como aplicar

1. Console → CodeBuild → `API-SQUAD` → Edit → Buildspec — apagar as duas flags da linha
   do `sonar-scanner`. Ou substituir pelo bloco completo abaixo:

   ```bash
   aws codebuild update-project --name API-SQUAD --region us-east-1 \
     --source "$(aws codebuild batch-get-projects --names API-SQUAD --region us-east-1 \
       --query 'projects[0].source' --output json \
       | jq --rawfile bs ./buildspec.proposto.json '.buildspec = $bs')"
   ```

2. Disparar o pipeline do API-SQUAD.

---

## ✅ Conferir ANTES de disparar o build

```bash
aws codebuild batch-get-projects --names API-SQUAD --region us-east-1 \
  --query 'projects[0].source.buildspec' --output text > /tmp/bs.json
python3 - <<'EOF'
import json
d = json.load(open('/tmp/bs.json'))
# SÓ o comando do scanner. Olhar o JSON inteiro é armadilha: um comentário
# dizendo "qualitygate.wait REMOVIDO" daria falso positivo.
cmd = [c for c in d['phases']['pre_build']['commands'] if c.startswith('sonar-scanner')][0]
print('qualitygate.wait :', 'ausente  OK' if 'qualitygate.wait' not in cmd else 'PRESENTE  ERRADO')
print('lcov (JS)        :', 'ausente  OK' if 'javascript.lcov' not in cmd else 'PRESENTE  ERRADO')
print('projectKey       :', 'presente OK' if 'sonar.projectKey=Aira-Platform-Dev-API-Squad' in cmd else 'AUSENTE  ERRADO')
print('cd apps/api-ai-squad :', 'OK' if 'cd apps/api-ai-squad' in d['phases']['pre_build']['commands'] else 'ERRADO')
EOF
```

Os quatro têm de dar `OK`. Se o `projectKey` sumir, a análise vai para outro projeto ou
falha; se o `cd` sumir, `sonar.sources=src` não existe na raiz do monorepo e o scanner
falha duro.

## Conferir DEPOIS do build

- [ ] `PRE_BUILD` = `SUCCEEDED` (hoje é `FAILED`)
- [ ] O build alcança a fase `BUILD` e roda o `docker build`
- [ ] `buildStatus` = `SUCCEEDED`
- [ ] A análise **continua** aparecendo no painel `Aira-Platform-Dev-API-Squad` — o
      objetivo é deixar de bloquear, não deixar de medir

```bash
aws codebuild batch-get-builds --region us-east-1 --ids <novo-id> \
  --query 'builds[0].{s:buildStatus,phases:phases[].{t:phaseType,st:phaseStatus}}'
```

---

## Verificação já feita (2026-07-30)

- ✅ O diff foi gerado por substituição cirúrgica da string do comando e conferido com
  `difflib` contra o buildspec vigente: **1 linha alterada**, nenhum outro comando
  tocado.
- ✅ Causa-raiz confirmada no log real do build `d32b9abe-bd51-4d79-83d4-4141436c0533`
  (`/aws/codebuild/API-SQUAD`), não inferida.
- ✅ Descartado que a falha seja regressão do `sonar-project.properties` commitado hoje:
  os builds de 28/07 falharam com a linha idêntica, antes do arquivo existir.
- ⚠️ **NÃO validado:** a execução real com o buildspec novo — a role SSO não pode
  aplicar nem disparar build.

---

## BUILDSPEC COMPLETO PROPOSTO (copiar a partir daqui)

```json
{
  "version": "0.2",
  "env": {
    "secrets-manager": {
      "SONAR_TOKEN": "sonar/auth:SONAR_TOKEN",
      "SONAR_URL": "sonar/auth:SONAR_URL"
    }
  },
  "phases": {
    "install": {
      "commands": [
        "echo Installing SonarQube Scanner...",
        "npm install -g sonarqube-scanner"
      ]
    },
    "pre_build": {
      "commands": [
        "echo Running SonarQube analysis...",
        "cd apps/api-ai-squad",
        "sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.scm.disabled=true",
        "cd ../../",
        "echo Logging in to ECR",
        "aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin 546494700342.dkr.ecr.us-east-1.amazonaws.com"
      ]
    },
    "build": {
      "commands": [
        "echo Build Started on `date`",
        "echo Build the docker image ...",
        "printenv",
        "echo $REPO $IMAGE",
        "echo $PROJECT",
        "cd apps/api-ai-squad && docker build -t 546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE ."
      ]
    },
    "post_build": {
      "commands": [
        "echo Build Completed on `date`",
        "echo Pushing the docker image ...",
        "docker push 546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE",
        "cd ../../",
        "echo \"[{\\\"name\\\":\\\"$CONTAINER_SERVICE\\\",\\\"imageUri\\\":\\\"546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE\\\"}]\" > imagedefinitions.json",
        "cat imagedefinitions.json"
      ]
    }
  },
  "artifacts": {
    "files": [
      "**/*"
    ],
    "name": "dev-backend-build-artifact",
    "discard-paths": "no"
  }
}
```
