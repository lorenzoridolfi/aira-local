# Design — buildspec versionado do api-ai-squad

Decisões tomadas por medição. Cada uma registra o que foi verificado e o que ficou por
verificar.

---

## D1 — Buildspec como arquivo no repo, não inline

**Decisão:** criar `apps/api-ai-squad/buildspec.yml` e pedir à infra que
`source.buildspec` do projeto `API-SQUAD` aponte para esse caminho.

**Por quê:** hoje toda mudança de CI deste serviço é um pedido humano a quem tem
`codebuild:UpdateProject` — permissão que o papel SSO de desenvolvimento não tem
(`implicitDeny`, medido). Isso já custou duas ondas de espera. Com o arquivo versionado, a
infra é acionada **uma vez**; da segunda em diante, mudança de CI é commit + code review.

**Verificado:** a documentação da AWS define o valor como "the path to the alternate
buildspec file relative to the value of the built-in environment variable
`CODEBUILD_SRC_DIR`". Como os comandos também rodam a partir de `CODEBUILD_SRC_DIR`, e
`artifacts.files` é relativo à "original build location", **nada além da localização do
arquivo muda** — o `cd apps/api-ai-squad` e o `**/*` do artefato seguem válidos.

**Armadilha de ordem:** a infra só pode virar a chave depois que o arquivo estiver em
`homolog`. Invertido, todo build falha até o merge chegar. Está como passo numerado em
`solicitacao-infra.md`.

---

## D2 — `runtime-versions: python 3.13` nativo, em vez de rodar a suíte em container

**Decisão:** declarar `python: 3.13` no `runtime-versions` da fase `install`.

**Alternativa descartada:** rodar a suíte dentro de um `python:3.13-alpine` via Docker (o
projeto tem `privilegedMode: true`, então daria). Descartada por ser mais lenta e mais
complexa sem entregar nada a mais.

**O que forçou a investigação:** `scripts/venv-utils.mjs` tem `REQUIRED_MINOR = '3.13'` e
lança erro em qualquer outra versão — de propósito, porque em 3.14 o `pip install` morre
compilando `pydantic-core`. A pergunta real era se a imagem do CodeBuild oferece 3.13.

**Verificado:** a tabela de runtimes da AWS lista `python 3.13` para
`Ubuntu 22.04 standard:7.0`, que é exatamente a imagem do projeto
(`aws/codebuild/standard:7.0`, confirmado via `batch-get-projects`). Casa com o
`.python-version` (`3.13.12`) e com a base do Dockerfile (`python:3.13-alpine`).

---

## D3 — Reaproveitar `scripts/test-coverage.mjs`, não chamar o pytest direto

**Decisão:** o passo é `node scripts/test-coverage.mjs`.

**Por quê:** o script já carrega três decisões que teriam de ser reescritas — e
provavelmente pior — se o buildspec chamasse `pytest` na mão:

1. **Guarda de mtime.** Compara o mtime do `coverage.xml` antes e depois. Distingue
   "relatório novo" de "relatório velho no disco" — a diferença entre publicar a cobertura
   deste commit e a de outro.
2. **Política das falhas ambientais.** Sai 0 quando a suíte falha _mas o XML foi
   regravado_, e sai 1 quando não foi. É a regra certa: o Sonar mede cobertura, não o
   veredito da suíte.
3. **Recusa deliberada do `-m pg`.** O fixture `prepared_db` faz
   `DROP SCHEMA crew CASCADE`, e o Secret Manager **vence** a `AI_SQUAD_TEST_DB` na
   resolução da URL. Um `pytest -m pg` no CI poderia apagar o schema do RDS de dev.
   Chamar o pytest direto no buildspec reabriria esse caminho.

**Sem `pnpm`, sem `pnpm install`:** verificado que `test-coverage.mjs` e `venv-utils.mjs`
importam apenas builtins do Node (`fs`, `path`, `child_process`, `crypto`, `os`) e um ao
outro. Nenhuma dependência de `node_modules`. O piso de versão é `import.meta.dirname`
(Node ≥ 20.11).

---

## D4 — O passo de cobertura NÃO derruba o build

**Decisão:** `node scripts/test-coverage.mjs || echo "<aviso explícito>"`.

**Por quê:** é a mesma política da **D3** do front, que a onda 1 aplicou aqui — o deploy
não cai por qualidade. Se a coleta do pytest quebrar por qualquer motivo, o resultado é a
análise sair sem cobertura: **exatamente o comportamento de hoje**. Nunca uma regressão,
nunca um deploy parado.

**O custo, dito com todas as letras:** uma falha do passo fica visível só no log. Não há
alarme. Os critérios **A2** e **A3** existem para que a primeira execução seja conferida
por gente, e não presumida.

**Decisão reversível:** trocar por bloqueante é remover o `|| echo`. Se a preferência for
"o build cai quando a suíte não roda", é uma linha — mas aí o deploy volta a depender da
saúde da suíte, e é uma escolha diferente da que foi acordada.

---

## D5 — `rm -f coverage.xml` antes de rodar

**Decisão:** apagar o arquivo antes da suíte.

**Por quê:** torna a invariante "nunca publicar cobertura de outro código" verdadeira por
construção, em vez de depender de comparação de timestamp.

**Medido:** hoje isso é redundante — `coverage.xml` está no `.gitignore` do serviço e
`git ls-files` confirma que **não é rastreado**, então o checkout do CI nunca o traz. A
linha existe para que continue verdade se alguém commitar o arquivo por engano. Custo
zero, e remove uma classe inteira de falso positivo silencioso.

---

## D6 — `.venv` fora do artefato S3

**Decisão:** `artifacts.exclude-paths` para `**/.venv/**/*` e `**/__pycache__/**/*`.

**Por quê:** o bloco atual é `files: ['**/*']` sem exclusão. Como a build passa a criar um
`.venv` de centenas de MB dentro de `apps/api-ai-squad`, ele iria inteiro para o bucket a
cada execução, e depois para a fase de deploy — que só precisa do `imagedefinitions.json`.

**Não afeta a imagem:** o `docker build` usa `.dockerignore`, que já exclui `.venv/`. São
dois mecanismos independentes, e os dois precisam da exclusão.

---

## D7 — A cobertura vem do `sonar-project.properties`, não da linha de comando

**Decisão:** não acrescentar `-Dsonar.python.coverage.reportPaths` ao comando.

**Por quê:** a propriedade já está no `sonar-project.properties`, versionado e presente em
`homolog` (verificado). O scanner roda com o diretório de trabalho em
`apps/api-ai-squad`, que é o base dir — então o arquivo é lido. Duplicar na linha de
comando criaria duas fontes de verdade para o mesmo valor.

**O que continua na linha de comando, e por quê:** `-Dsonar.projectKey` e
`-Dsonar.sources`. O `sonar-project.properties` declara
`sonar.projectKey=Aira-Platform-Dev-Api-Ai-Squad` — a chave do projeto **local**, que é
diferente da remota (`Aira-Platform-Dev-API-Squad`). O `-D` vence o arquivo; removê-lo
mandaria a análise do CI para o projeto errado. Unificar as duas chaves é onda posterior,
e descartaria a série de medições do Sonar local.

---

## Forma final da fase `pre_build`

```yaml
pre_build:
  commands:
    - cd apps/api-ai-squad
    - rm -f coverage.xml # D5
    - node scripts/test-coverage.mjs || echo "[buildspec] AVISO: ..." # D3, D4
    - sonar-scanner -Dsonar.projectKey=... -Dsonar.sources=src ... # D7
    - cd ../../
    - <login ECR — inalterado>
```

O resto do arquivo (`build`, `post_build`, `artifacts`) é o inline vigente, com a única
adição do `exclude-paths` da D6.
