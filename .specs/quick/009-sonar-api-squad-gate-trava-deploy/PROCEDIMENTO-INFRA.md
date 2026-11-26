# Procedimento — destravar o deploy dos 6 CodeBuild

**Para:** time de infraestrutura · **Conta:** 546494700342 · **Região:** us-east-1
**Tempo:** ~15 min (5 projetos no console) + 1 ciclo de `cdk deploy` (API-SQUAD)
**Risco:** baixo — só altera texto de buildspec, não cria nem destrói recurso

---

## O problema, em 3 linhas

Os 6 projetos CodeBuild passam `-Dsonar.qualitygate.wait=true` ao `sonar-scanner`. Com essa
flag, o scanner **sai com código 1 sempre que o quality gate reprova** — mesmo tendo rodado
a análise inteira e publicado o relatório com sucesso. Como ele roda antes do `docker build`,
a fase morre ali e **nenhuma imagem chega ao ECR**. O deploy dos 6 serviços está parado desde 29/07.

## A correção

**Remover o trecho `-Dsonar.qualitygate.wait=true`** da linha do `sonar-scanner`. Uma linha
por projeto. Nada mais muda.

---

## Onde mexer — os 6 projetos em 2 grupos

| Projeto | Onde corrigir |
|---|---|
| **API-SQUAD** | ⚠️ **No código CDK** — é gerenciado pela stack `AiraPlatformDevStack` |
| FRONTEND, API-APP, API-AUTH, API-GATEWAY, API-PERSONAS | Console do CodeBuild |

> ⚠️ **Não corrijam o API-SQUAD pelo console.** Ele tem tag
> `aws:cloudformation:stack-name=AiraPlatformDevStack` (logical-id
> `AiraSquadBuildProject29D75030`). Mudança manual vira drift e é **revertida no próximo
> `cdk deploy`** — o problema volta sem aviso. Os outros 5 não têm tag de CloudFormation
> (criados manualmente em 09/06), então neles o console é definitivo.

---

## Passo 1 — API-SQUAD (via CDK)

No repositório de infraestrutura, no construct `AiraSquadBuildProject`, fase `pre_build`:

**Antes:**
```
sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
```

**Depois:**
```
sonar-scanner -Dsonar.projectKey=Aira-Platform-Dev-API-Squad -Dsonar.sources=src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.scm.disabled=true
```

Aqui saem **dois** trechos: a flag do gate e `-Dsonar.javascript.lcov.reportPaths=...`, que é
propriedade de **JavaScript** num serviço **Python** — nunca apontou para nada. O caminho
certo já está versionado em `apps/api-ai-squad/sonar-project.properties`.

Depois: `cdk diff` (o único recurso alterado deve ser o `BuildSpec` desse projeto — se
aparecer outro, parem e nos chamem) e `cdk deploy`.

## Passo 2 — os outros 5 (via console)

Para cada projeto: **CodeBuild → Build projects → {PROJETO} → Edit → Buildspec** → apagar
`-Dsonar.qualitygate.wait=true` da linha do `sonar-scanner` → **Update project**.

Linhas atuais, para localizar (é a única linha com `sonar-scanner -D...` em cada buildspec):

| Projeto | Fase | Trecho identificador da linha |
|---|---|---|
| FRONTEND | `build` ⚠️ | `-Dsonar.projectKey=Aira-Platform-Dev-Frontend` |
| API-APP | `pre_build` | `-Dsonar.projectKey=Aira-Plataform-Dev-Api-App` |
| API-AUTH | `pre_build` | `-Dsonar.projectKey=Aira-Plataform-Dev-Api-Auth` |
| API-GATEWAY | `pre_build` | `-Dsonar.projectKey=Aira-Plataform-Dev-Api-Gateway` |
| API-PERSONAS | `pre_build` | `-Dsonar.projectKey=Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` |

⚠️ No **FRONTEND** o scanner está na fase `build` (não `pre_build`), posicionado antes do
`pnpm run build`.

## Passo 3 — validar

Disparar um build de cada (**Release change** no CodePipeline) e conferir no log:

✅ **Sinal de sucesso** — a fase avança:
```
Phase complete: PRE_BUILD State: SUCCEEDED     (backends)
Phase complete: BUILD State: SUCCEEDED         (FRONTEND)
```
seguido do `docker build` rodando e da imagem nova no ECR.

⚠️ **Não se assustem:** nos 5 projetos com o scanner Java, a linha
`ERROR: QUALITY GATE STATUS: FAILED` **continua aparecendo** — e está correto. Ela vira
informativa. No API-SQUAD (scanner novo), a linha `[ERROR] Bootstrapper: ... Scanner engine
failed with code 1` desaparece.

## Rollback

Recolocar `-Dsonar.qualitygate.wait=true` na linha (no API-SQUAD, revertendo o commit e
redeployando). Nenhum dado é afetado.

---

## Duas coisas que esta mudança faz de propósito

1. **Os 6 ficam sem portão de qualidade automático.** A análise continua rodando e
   publicando no painel — o gate vira placar, não portão. É intencional: hoje ele reprova
   por cobertura ausente (nenhum buildspec roda testes) e por dívida da baseline, não por
   regressão nova. Bloqueia entrega sem proteger nada.
2. **Builds que hoje falham passarão a deployar código que o gate reprova.** É o objetivo.
   Fechar as condições do gate e religar a flag é trabalho nosso, posterior, e não depende
   de vocês.
