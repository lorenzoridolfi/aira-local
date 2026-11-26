# 009 — O quality gate do Sonar trava o deploy do API-SQUAD

**Data:** 2026-07-30
**Status:** patch pronto, **APLICAÇÃO BLOQUEADA** por permissão (ver "Bloqueio")

---

## Sintoma relatado

```
[ERROR] Bootstrapper: An error occurred: Error: Scanner engine failed with code 1

[Container] 2026/07/30 16:55:23 Command did not exit successfully sonar-scanner ... exit status 1
[Container] 2026/07/30 16:55:23 Phase complete: PRE_BUILD State: FAILED
```

## Causa-raiz — CONFIRMADA no log, não inferida

A linha que o relato trazia é o **epílogo**. A causa está na linha imediatamente acima,
no build `API-SQUAD:d32b9abe-bd51-4d79-83d4-4141436c0533`:

```
[INFO]  ScannerEngine: Analysis report uploaded in 130ms
[INFO]  ScannerEngine: ------------- Check Quality Gate status
[INFO]  ScannerEngine: Waiting for the analysis report to be processed (max 300s)
[ERROR] ScannerEngine: QUALITY GATE STATUS: FAILED - View details on ***/dashboard?id=Aira-Platform-Dev-API-Squad
[ERROR] Bootstrapper: An error occurred: Error: Scanner engine failed with code 1
```

**O scanner não quebrou.** Ele rodou por completo, indexou 108 arquivos Python e
**publicou** o relatório no `sonarlab`. O `exit 1` é o comportamento documentado de
`-Dsonar.qualitygate.wait=true` quando o gate reprova.

Como o `sonar-scanner` roda na fase `pre_build`, ele derruba a fase **antes** do
`docker build` da fase `build` — o deploy nunca acontece. O gate não está sinalizando
um problema de código introduzido: ele é o **portão** que fecha o pipeline.

Este é o MESMO mecanismo que parou o deploy do front e que a decisão **D3** já removeu
de lá em 2026-07-29. O buildspec do `API-SQUAD` é um copy-paste do `FRONTEND` que ainda
carrega a flag — inclusive `-Dsonar.javascript.lcov.reportPaths`, uma propriedade de
**JavaScript** num serviço 100% Python.

Ver `.specs/features/sonar-quality-gate-conditions/buildspec.patch.yml:26-35`.

## ⚠️ NÃO é regressão do `sonar-project.properties`

Suspeita natural, porque `apps/api-ai-squad/sonar-project.properties` foi commitado
hoje (`174e8fbd`, 2026-07-30 08:21) e já está em `origin/homolog` — a branch que os
pipelines leem. **Descartada por medição:**

| Build | Data | Commit | Falha |
|---|---|---|---|
| `d32b9abe` | 2026-07-30 13:53 | `cba46274` | `QUALITY GATE STATUS: FAILED` |
| `30cb477c` | 2026-07-28 21:11 | `75f51930` | `QUALITY GATE STATUS: FAILED` |
| `5db720f8` | 2026-07-28 21:03 | `75f51930` | idem |
| `adf9bc1d` | 2026-07-28 20:56 | `75f51930` | idem |

Os builds de 28/07 falharam com a linha **idêntica**, dois dias antes do arquivo existir.
A falha é antiga; o arquivo novo não a causou nem a agravou.

Outra suspeita descartada: `sonar.python.version=3.13` inválido no remoto. O `sonarlab`
roda **SonarQube 26.2**, a mesma versão do compose local, e o sensor Python aceitou o
valor sem reclamar (`Sensor Python Sensor [python] (done) | time=17123ms`).

## Por que o gate reprova

Duas contribuições medidas, ambas independentes de qualquer regressão:

1. **Cobertura publicada = 0,0%.** Nenhuma fase do buildspec roda testes. Do mesmo log:

   ```
   [WARN] ScannerEngine: No report was found for sonar.python.coverage.reportPaths using pattern coverage.xml
   ```

   O valor real, medido no Sonar local, é **85,3%**
   (`.specs/features/sonar-local-api-ai-squad/spec.md:267`). O painel do `sonarlab`
   reporta zero sobre uma suíte que cobre 85% do serviço.

2. **63 issues HIGH** na baseline do serviço — nunca houve análise estática dele em
   lugar nenhum até 2026-07-30.

Com o `Sonar way (legacy)` (8 condições New Code + 8 Overall), qualquer um dos dois
basta para reprovar.

**Não foi possível listar quais das 16 condições reprovaram:** o secret `sonar/auth`
(que guarda `SONAR_URL` e `SONAR_TOKEN`) é negado ao papel SSO —
`AccessDeniedException` em `secretsmanager:GetSecretValue`. Isso não afeta o
diagnóstico: com a flag presente, **qualquer** reprovação derruba o build.

## Correção — escopo mínimo

Remover do comando do `sonar-scanner`:

- `-Dsonar.qualitygate.wait=true` — a causa direta da falha
- `-Dsonar.javascript.lcov.reportPaths=coverage/lcov.info` — propriedade de JS num
  projeto Python; nunca apontou para nada e nunca apontará. O caminho correto
  (`sonar.python.coverage.reportPaths=coverage.xml`) já vive no
  `sonar-project.properties` versionado.

Tudo o mais fica intacto. `projectKey` e `sources` **continuam na linha de comando**:
foi decisão explícita de escopo, para que o patch não crie dependência de ordem com o
que está em `homolog`. Consolidar a configuração no `sonar-project.properties`, como
foi feito no front, é candidato a uma onda posterior.

Efeito: o scanner passa a **publicar** a análise e a sair 0. O gate vira placar, não
portão — exatamente o que a D3 estabeleceu para o front.

O patch completo está em [`buildspec.patch.md`](./buildspec.patch.md), e o buildspec
proposto, pronto para aplicar, em [`buildspec.proposto.json`](./buildspec.proposto.json).

## 🛑 Bloqueio — a correção NÃO cabe num commit

O buildspec do `API-SQUAD` é **inline na definição do projeto CodeBuild**. Não existe
`buildspec.yml` neste monorepo (confirmado: `find . -name "buildspec*"` só encontra
patches de spec). Nenhum commit altera este CI.

E o papel SSO de desenvolvimento não pode alterá-lo. Medido com
`iam:simulate-principal-policy` sobre
`arn:aws:codebuild:us-east-1:546494700342:project/API-SQUAD`:

| Ação | Decisão |
|---|---|
| `codebuild:UpdateProject` | `implicitDeny` |
| `codebuild:StartBuild` | `implicitDeny` |

Mesma parede do B-SONAR-01 (que era sobre o projeto `FRONTEND`), agora confirmada
também para o `API-SQUAD`.

**Desbloqueio:** aplicar pelo console da AWS, ou conceder `codebuild:UpdateProject`
sobre esse ARN a quem for aplicar.

## O que NÃO entra nesta correção, e por quê

**Rodar a suíte no CI para alimentar a cobertura.** É o que se fez no front na mesma
situação, mas aqui o risco é diferente e não é simétrico:

- A suíte do `api-ai-squad` tem **22 falhas ambientais pré-existentes**
  (`.specs/codebase/TESTING.md`). O `scripts/test-coverage.mjs` sai 0 quando isso
  acontece **desde que o `coverage.xml` tenha sido regravado** — então a falha da suíte,
  por si, não derrubaria o build.
- O que derrubaria: o serviço é **fail-loud em ~28 envs obrigatórias** (spec "nada
  default"). Se a coleta do pytest morrer no container por env ausente, nenhum
  `coverage.xml` novo é gerado e o script sai **1** — de propósito, para não publicar
  cobertura de outro código.
- A fase `install` do buildspec hoje só faz `npm install -g sonarqube-scanner`. Não há
  runtime Python nem `pip install -r requirements.txt`.

Nada disso é validável a partir daqui. Vai como onda 2, depois que a onda 1 destravar o
deploy.

---

## Reconfirmação — 2026-07-31 (build novo, mesma causa)

O chamado foi reaberto sobre o build `API-SQUAD:e1f0fed4` (31/07 00:28), disparado pelo
merge da MR `!263` (`64035f68`). **Nada mudou:** o log tem a mesma sequência —
`Analysis report uploaded in 117ms` → `QUALITY GATE STATUS: FAILED` →
`Bootstrapper: Scanner engine failed with code 1` → `Phase complete: PRE_BUILD State: FAILED`.
O scanner indexou 113 arquivos (108 Python) e publicou. A flag segue no buildspec inline,
verbatim, e o patch da onda 1 continua **sem aplicação**.

O `WARN: No report was found for sonar.python.coverage.reportPaths using pattern coverage.xml`
também se repete — cobertura publicada segue 0,0%.

### O `FRONTEND` agora TEM build recente — e falha igual

A tabela acima registrava "sem build recente". Isso venceu: `FRONTEND:00915a3d`
(30/07 21:01, commit `e7dd1adc`) rodou e falhou com
`ERROR: QUALITY GATE STATUS: FAILED - .../dashboard?id=Aira-Platform-Dev-Frontend`.
Confirma por medição o item 1 da seção anterior: a D3 **nunca chegou ao ar** no front.

Duas diferenças de forma que valem para quem for ler o log:

1. **A fase é `BUILD`, não `PRE_BUILD`.** No front o `sonar-scanner` está na fase `build`,
   posicionado **antes** do `pnpm run build`. A suíte roda no `pre_build` e passa
   (`176 arquivos / 1388 testes`, `Phase complete: PRE_BUILD State: SUCCEEDED`).
2. **Há um segundo erro em cascata, que não é causa:**
   `Phase complete: POST_BUILD State: FAILED ... Error while executing command: cp -a dist $CODEBUILD_SRC_DIR_devops`.
   Como o gate matou a fase antes do `pnpm run build`, a pasta `dist` nunca foi gerada.
   O `cp` é sintoma. Quem começar a investigação por ele persegue um problema inexistente.

### Achado lateral no front — cobertura do `packages/aira-ui` não resolve

Novo, e independente do gate:

```
WARN: Could not resolve 66 file paths in [.../apps/web/coverage/lcov.info]
WARN: First unresolved path: packages/aira-ui/src/components/accordion.tsx
```

O `lcov.info` gerado pelo workspace inclui arquivos do pacote irmão `packages/aira-ui`,
mas o scanner roda com base em `apps/web` e `-Dsonar.sources=src` — esses 66 caminhos caem
fora e a cobertura deles é descartada. Contribui para o número de cobertura baixo do
painel do front. Não é a causa da falha do build e não entra nesta onda.

## Verificação depois de aplicar

```bash
export AWS_PROFILE=aws_aira_plataform

# 1. A flag saiu do buildspec aplicado (tem de imprimir "ausente OK")
aws codebuild batch-get-projects --names API-SQUAD --region us-east-1 \
  --query 'projects[0].source.buildspec' --output text \
  | grep -q 'qualitygate.wait' && echo 'PRESENTE  ERRADO' || echo 'ausente  OK'

# 2. Disparar o pipeline e conferir que o PRE_BUILD passa
aws codebuild batch-get-builds --region us-east-1 --ids <novo-id> \
  --query 'builds[0].{s:buildStatus,p:phases[?phaseType==`PRE_BUILD`].phaseStatus}'
```

Critérios:

- [ ] `PRE_BUILD` = `SUCCEEDED` (hoje é `FAILED`)
- [ ] O build chega à fase `BUILD` e roda o `docker build`
- [ ] `buildStatus` = `SUCCEEDED`
- [ ] A análise continua aparecendo no painel `Aira-Platform-Dev-API-Squad` — o objetivo
      é **deixar de bloquear**, não deixar de medir

---

## 🔴 NÃO é só o API-SQUAD: os 6 projetos do CodeBuild estão com a mesma mina

Investigado ao fim da análise, porque o buildspec do API-SQUAD é claramente copy-paste.
**Os 6 projetos CodeBuild da conta carregam `-Dsonar.qualitygate.wait=true`**, e os 5
que têm build recente **falharam todos, todos em `PRE_BUILD`, todos no gate**:

| Projeto | Último build | Chave no sonarlab | Falha |
|---|---|---|---|
| `API-SQUAD` | 2026-07-30 13:53 | `Aira-Platform-Dev-API-Squad` | `QUALITY GATE STATUS: FAILED` |
| `API-PERSONAS` | 2026-07-30 01:06 | `Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` | idem |
| `API-GATEWAY` | 2026-07-30 00:57 | `Aira-Plataform-Dev-Api-Gateway` | idem |
| `API-APP` | 2026-07-29 23:08 | `Aira-Plataform-Dev-Api-App` | idem |
| `API-AUTH` | 2026-07-29 19:54 | `Aira-Plataform-Dev-Api-Auth` | idem |
| `FRONTEND` | sem build recente | `Aira-Platform-Dev-Frontend` | flag **ainda presente** |

Ou seja: **o deploy de toda a plataforma está parado pelo mesmo motivo**, e o relato
que abriu este chamado é a ponta visível disso.

Dois detalhes que valem registro:

1. **O `FRONTEND` nunca foi corrigido.** A decisão D3 previa remover a flag dele; o
   `buildspec.patch.yml` daquela feature registra duas aplicações **parciais**. O
   buildspec vigente hoje ainda tem a linha original, **com** `qualitygate.wait=true` e
   **sem** o passo `pnpm run test:coverage`. A onda 1 do front não chegou ao ar.

2. **Scanner diferente, sintoma diferente, causa igual.** O `API-SQUAD` usa
   `npm install -g sonarqube-scanner` (o bootstrapper novo, que produz a linha
   `[ERROR] Bootstrapper: ... Scanner engine failed with code 1` do relato). Os outros
   usam `sonar-scanner` (CLI Java antiga), cuja saída é só `ERROR: QUALITY GATE STATUS:
   FAILED`. Quem procurar pela mensagem do bootstrapper nos outros projetos não a acha —
   e pode concluir, errado, que o problema é outro.

**Correção:** idêntica à deste documento — remover a flag. Uma linha por projeto. Não
foi estendida aos outros 5 porque o escopo acordado com o usuário foi o `API-SQUAD`;
está pronta para ser replicada.

---

## Pendências que este fix deixa em aberto

1. **Cobertura do API-SQUAD no painel segue 0,0%** contra 85,3% reais — onda 2.
2. **63 HIGH sem tratamento** — a análise volta a publicar; o inventário continua de pé.
3. **Os outros 5 projetos CodeBuild seguem bloqueados** — ver a seção acima.
4. **Nenhum dos 6 projetos volta a ter portão de qualidade** depois deste fix. É a mesma
   decisão da D3: o gate reprova hoje por cobertura ausente e dívida acumulada, não por
   regressão nova; enquanto for assim ele bloqueia deploy sem proteger nada. O retorno
   da flag é tarefa de fechamento das condições, não deste chamado.
