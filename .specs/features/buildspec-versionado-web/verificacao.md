# Verificação — buildspec versionado do apps/web

**Data:** 2026-08-03
**Estado:** verificação local COMPLETA. Critérios A1–A8 do CI **pendentes** — dependem do
merge em `homolog`.

---

## O que foi verificado localmente

### V1 — YAML válido, com os tipos certos

Parser real (`yaml@2.8.3`, do próprio `node_modules`), não leitura visual:

```
== apps/web/buildspec.yml
  fases: install, pre_build, build, post_build | comandos: 26
  version: "0.2" | nodejs: "24" | discard-paths: "no"
  secrets-manager: SONAR_TOKEN, SONAR_URL
  todo comando e string (nenhum virou MAPA): true
  exclude-paths: ["**/node_modules/**/*","**/dist/**/*","**/coverage/**/*","**/.turbo/**/*"]
```

**4 fases** é o número que o log do CodeBuild vai imprimir em `DOWNLOAD_SOURCE`
(`Phases found in YAML: 4`) — é o oposto direto do `YAML_FILE_ERROR` de hoje, e por isso
serve de A1.

`todo comando e string` é a checagem que importa: um `: ` (dois-pontos + espaço) num
escalar sem aspas transformaria o comando inteiro num **mapa**, e o CodeBuild
simplesmente não o executaria — falha silenciosa, sem erro de sintaxe. Os três comandos
com `AVISO: ` estão entre aspas simples exatamente por isso.

O mesmo parser foi rodado contra `apps/api-ai-squad/buildspec.yml`: 4 fases, 24 comandos,
mesmos tipos. Nenhuma regressão no alvo que já estava no ar.

### V2 — A guarda reprova por mutação, não só passa verde

`node scripts/dev/sonar-buildspec-check.mjs` → **22/22 OK em 2 alvos** (11 checagens por
alvo), e `--self-test` → **18/18 OK**.

Mas gate verde não prova nada sozinho — a guarda deu `8/8 OK` no build que morreu 60 s
depois, em 31/07. Então cada checagem foi provada por mutação do arquivo real, com
restauração garantida por `trap`:

| Mutação                                             | Resultado           |
| ---------------------------------------------------- | ------------------- |
| M1 `-Dsonar.qualitygate.wait=true` de volta          | REPROVOU (esperado) |
| M2 pin do scanner removido                           | REPROVOU (esperado) |
| M3 `sonar-scanner@1.0.1` (versão sem binário)        | REPROVOU (esperado) |
| M4 passo de cobertura sumiu                          | REPROVOU (esperado) |
| M5 `-Dsonar.projectKey=Projeto-Errado` na CLI        | REPROVOU (esperado) |
| M6 `cd apps/web` removido                            | REPROVOU (esperado) |
| M7 **buildspec ausente** (o bug de 31/07)            | REPROVOU (esperado) |
| controle — arquivo intacto                           | passou              |

Integridade conferida depois: `diff -q` contra a cópia original — arquivo idêntico.

Duas checagens novas que a versão anterior da guarda não tinha e que só existem porque
agora há dois alvos:

- **`pin de sonarqube-scanner NAO vale como pin de sonar-scanner`** (e o inverso). São
  pacotes npm diferentes; sem o nome do pacote no padrão, o pin de um passaria pelo outro.
- **chave EFETIVA** (a CLI vence o `.properties`, como no Sonar). É a mesma regra para os
  dois alvos, apesar de um manter a chave na CLI e o outro no arquivo — e é ela que pega
  tanto "tiraram o `-D` do squad" (análise iria para o projeto local) quanto "puseram um
  `-D` errado no web".

### V3 — A cobertura é gerada pelo comando exato do buildspec

`pnpm --filter web run test:coverage`, com `apps/web/coverage/lcov.info` apagado antes:

```
 Test Files  1 failed | 179 passed (180)
      Tests  1 failed | 1430 passed (1431)
   Duration  145.57s

Statements   : 56.23% ( 7849/13958 )
Lines        : 58.16% ( 7020/12069 )
```

`lcov.info` gerado: **517 KB, 457 arquivos**. Exit code 1 (por causa do teste vermelho).

**Isto prova as duas metades de R3.3 de uma vez:** a suíte falhou E a cobertura saiu
(`reportOnFailure: true` no `vitest.config.ts`). Com o passo bloqueante, este build teria
parado o deploy do front hoje; sem bloqueio, ele publica 58% de cobertura e segue.

### V4 — 🎯 O teste que falhou é flaky, e a prova é direta

`src/features/aira-squad/CanvasView.test.tsx` falhou na suíte completa
(`waitFor` estourando após `fireEvent.click(screen.getByTestId("tab-deliverable"))`) e
**passa isolado: 25/25 em 5,59 s**.

É a mesma classe já registrada para `LibraryView.test.tsx`: timeout de teste sob carga da
suíte inteira, não regressão. O `--testTimeout=30000` do `test:coverage` não bastou para
este caso — o que reforça, e não enfraquece, a decisão de o passo ser não bloqueante.

### V5 — ✅ O `WARN: Could not resolve 66 file paths` está explicado

Era U3 da spec, declarado como incógnita. Medido no lcov gerado:

```
 391 src/...
  66 packages/...      ← @aira/ui, workspace irmão
```

**66 = 66.** Os caminhos não resolvidos são exatamente os arquivos de
`packages/aira-ui/src/**`, que o v8 instrumenta porque os testes os importam, mas que o
scanner não encontra: ele roda com base dir `apps/web` e `sonar.sources=src`.

**Não é defeito e não afeta a cobertura publicada de `src/`** — são 66 arquivos de outro
pacote que simplesmente não fazem parte deste projeto Sonar. O aviso continuará
aparecendo no log; agora com causa conhecida, em vez de "incógnita a investigar se A7 vier
baixo".

---

## Critérios de aceite do CI — pendentes

Só verificáveis no primeiro build depois do merge em **`homolog`**:

- [ ] **A1** `DOWNLOAD_SOURCE` = `SUCCEEDED`, log com `Phases found in YAML: 4`
- [ ] **A2** log mostra a suíte rodando e `coverage/lcov.info` gerado
- [ ] **A3** log com `INFO: Analysing [.../apps/web/coverage/lcov.info]` e **sem**
      `QUALITY GATE STATUS: FAILED`
- [ ] **A4** `BUILD` = `SUCCEEDED`, `dist/` gerado
- [ ] **A5** `POST_BUILD` = `SUCCEEDED`: `cp -a dist`, `docker build`, `docker push`
- [ ] **A6** `buildStatus` = `SUCCEEDED` e a fase `deploy` (ECS `AIRA-FRONT-SERVICE`) conclui
- [ ] **A7** painel `Aira-Platform-Dev-Frontend` com cobertura > 0% (esperado ~58%)
- [ ] **A8** guarda verde no log da fase `install`

Comandos para conferir, depois do merge:

```bash
AWS_PROFILE=aws_aira_plataform aws codebuild list-builds-for-project \
  --project-name FRONTEND --region us-east-1 --query 'ids[0]' --output text

AWS_PROFILE=aws_aira_plataform aws codebuild batch-get-builds --ids <id> --region us-east-1 \
  --query 'builds[0].{st:buildStatus,fases:phases[].{p:phaseType,s:phaseStatus}}'

AWS_PROFILE=aws_aira_plataform aws logs get-log-events \
  --log-group-name /aws/codebuild/FRONTEND --log-stream-name <id-sem-prefixo> \
  --region us-east-1 --start-from-head --limit 10000 \
  | grep -E "Phases found|Analysing|QUALITY GATE|Running command"
```

---

## Riscos que sobrevivem à verificação local

**U1 continua de pé, e é o único risco real.** Tudo que vem depois do `sonar-scanner` no
buildspec — `pnpm run build` e o miolo do `post_build` — é transcrição de 29/07, não
linha de log. A fase `BUILD` de 30/07 morreu no scanner e essas linhas nunca apareceram
como `Running command`. **Modo de falha:** o build passa das fases novas e morre numa
etapa antiga que eu reproduzi errado. A1–A3 passariam e A4/A5 pegariam.
**Rollback:** reverter o commit não resolve (o ponteiro do CodeBuild já aponta para o
arquivo, e sem ele volta o `YAML_FILE_ERROR`); o conserto é corrigir o arquivo e commitar
de novo, com o log do build novo como fonte.

**U2 (duração):** 145 s de suíte local. `BUILD_GENERAL1_MEDIUM` com timeout de 60 min —
folga larga, mas é a primeira execução deste comando no container.

**U4 (`yum update -y`) e U5 (scan local sobrescreve o painel):** inalterados, fora do
escopo desta onda.
