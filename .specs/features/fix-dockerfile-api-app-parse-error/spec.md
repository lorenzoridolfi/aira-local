# Correção do CodeBuild API-APP — parse error do Dockerfile

**Status:** implementado e validado localmente · aguardando MR para `homolog` e `develop`
**Branch:** `fix/dockerfile-api-app-parse-error`
**Commit:** `2d2907cf`
**Data:** 2026-08-15

---

## 1. Levantamento

Pipeline: `API-APP` (projeto CodeBuild homônimo, conta AIRA-DEV `546494700342`, `us-east-1`).
Imagem do projeto: `aws/codebuild/amazonlinux-x86_64-standard:6.0`, privileged, `BUILD_GENERAL1_MEDIUM`.

### Histórico das execuções

| Início (BRT) | Commit | Status | Fase que falhou |
|---|---|---|---|
| 14/08 17:46 | `bab2d0f4` | FAILED | BUILD |
| 14/08 17:51 | `bab2d0f4` | FAILED | BUILD |
| 15/08 11:41 | `0c3d0f6e` | **SUCCEEDED** | — |
| 15/08 12:14 | `28a6aff4` | **SUCCEEDED** | — |
| 15/08 13:01 | `693d39cc` | FAILED | BUILD |
| 15/08 13:07 | `693d39cc` | FAILED | BUILD |
| 15/08 14:28 | `6d11a8d0` | FAILED | BUILD |
| 15/08 14:32 | `6d11a8d0` | FAILED | BUILD |
| 15/08 14:48 | `4b2eaa8b` | FAILED | BUILD |
| 15/08 14:53 | `4b2eaa8b` | FAILED | BUILD |
| 15/08 15:02 | `9e947616` | FAILED | BUILD |
| 15/08 15:05 | `9e947616` | FAILED | BUILD |

Último build verde: **15/08 12:14**, commit `28a6aff4`.

### Causa raiz A — ativa (a que este documento corrige)

`apps/api-app/Dockerfile`, linha 54, perdeu o `\` de continuação. A linha seguinte passou a
ser lida como instrução:

```
ERROR: failed to build: failed to solve: dockerfile parse error on line 55:
       unknown instruction: /usr/local/include/node
```

Introduzida por `693d39cc` ("chore(apps): remove node local", 15/08 16:01 UTC). O `git show -w`
confirma que a **única** alteração semântica do commit foi acrescentar a linha
`/usr/local/include/node` ao `rm -rf` — sem acrescentar o `\` na linha anterior. Todo o resto do
diff (119 linhas) é reindentação em 4 espaços.

Cascata: a `POST_BUILD` falha em seguida no `docker push`, com
`An image does not exist locally with the tag: .../repo` — consequência, não defeito separado.

Presente em `origin/develop`, `origin/homolog` e nos branches derivados.

### Causa raiz B — anterior, já corrigida

Nos builds de 14/08 (`bab2d0f4`):

```
ERROR: failed to build: failed to solve: circular dependency detected on stage: builder
```

O segundo estágio também se chamava `AS builder` (linhas 2 e 26). Corrigido por `0c3d0f6e`,
que o renomeou para `AS runner`. Nenhuma ação pendente — registrado aqui porque estabelece o
padrão que justifica a guarda preventiva.

### O que NÃO estava quebrado

Verificado no log do build das 15:05 (1109 eventos):

- `sonar-buildspec-check.mjs --target=api-app` → **11/11 OK**;
- `prisma generate` → Prisma Client v7.8.0 gerado, guarda de usabilidade passa;
- suíte unitária → **129 arquivos de teste passam**;
- `lcov-floor-check` → **76,6%** (3020/3941 unidades), acima do piso de 75;
- `sonar-scanner` → **`INFO: EXECUTION SUCCESS`**;
- login no ECR → `Login Succeeded`.

O único ponto vermelho era o `docker build`. **A reprovação do quality gate por cobertura
(78,04% × condição de 80%) é consequência aceita e documentada** da remoção das suítes
`integration`/`e2e` do agregado — ver `project_api_app_e2e_fora_da_cobertura_ci`. Não é
regressão e não faz parte deste escopo.

### Observação de diagnóstico

No build das 15:05, a mensagem real de erro sai na **linha 1073 de um log de 1109** — atrás de
todo o output da suíte e do Sonar. Nas duas quebras (14 e 15/08) o pipeline só acusou na fase
BUILD, depois de instalar o workspace, gerar o Prisma Client, rodar 964 testes e publicar a
análise. Nada validava o Dockerfile antes disso.

---

## 2. Requisitos

| ID | Requisito |
|---|---|
| **R1** | O `docker build -f apps/api-app/Dockerfile .` deve concluir com exit 0. |
| **R2** | A intenção de `693d39cc` deve ser preservada: `/usr/local/include/node` removido da imagem final. |
| **R3** | A imagem resultante deve continuar funcional — `node dist/main.js` carrega a aplicação. |
| **R4** | Um Dockerfile inválido deve ser detectado **antes** da suíte e do Sonar, com mensagem que aponte a causa. |
| **R5** | A correção deve alcançar `homolog` (branch que o pipeline constrói) **e** `develop`, para não retornar no próximo merge. |

---

## 3. Correções aplicadas

### C1 — `apps/api-app/Dockerfile` (R1, R2)

```diff
-        /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg
+        /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
         /usr/local/include/node
```

Um caractere. Efeito colateral relevante: como a linha nunca chegou a ser interpretada, os
headers **jamais foram removidos** da imagem. Com o `\` no lugar, a remoção passa a acontecer
de fato — que era o objetivo declarado do commit original.

A indentação de 4 espaços do arquivo foi **mantida** por decisão explícita, embora `api-app`
seja o único dos 7 Dockerfiles do repositório indentado (32 linhas). Fica registrado como
risco residual: a indentação é justamente o que faz um `\` faltante passar despercebido em
review.

### C2 — `apps/api-app/buildspec.yml` (R4)

`docker buildx build --check -f apps/api-app/Dockerfile .` como **primeiro passo do `pre_build`**.

- Custo: ~1s. Não executa o build — carrega só o Dockerfile (2,5 kB) e o `.dockerignore`
  (262 B), sem transferir o contexto do monorepo.
- Disponibilidade confirmada no ambiente: `DOCKER_BUILDX_VERSION=0.32.1` aparece no `printenv`
  do build (o `--check` exige >= 0.15).
- **É o único passo fail-loud do arquivo**, contra a convenção `|| echo AVISO` do resto. A troca
  se justifica: se o Dockerfile não compila, a fase BUILD derruba o build de qualquer maneira.
  Sair aqui não perde um deploy que aconteceria — perde apenas a análise do Sonar de um commit
  que já não vai subir, e isso é desejável, porque cada análise publicada move o baseline de
  *new code*.

---

## 4. Validação

Executada localmente com Docker 29.4.1 (`linux/x86_64`), no commit `2d2907cf`.

| # | Verificação | Comando | Resultado |
|---|---|---|---|
| V1 | A guarda reprova o Dockerfile quebrado | `docker buildx build --check` no arquivo de `693d39cc` | **exit 1**, mesma mensagem do CodeBuild |
| V2 | A guarda aprova o corrigido | `docker buildx build --check -f apps/api-app/Dockerfile .` | **exit 0**, "Check complete, no warnings found" |
| V3 | Build real completo (réplica da fase BUILD) | `docker build -f apps/api-app/Dockerfile -t api-app:validacao-local .` | **exit 0**, imagem `sha256:9721ec62…` exportada |
| V4 | R2 — headers removidos | `ls /usr/local/include/node` na imagem | `No such file or directory` |
| V5 | Gerenciadores removidos | `command -v npm npx yarn pnpm` | todos ausentes |
| V6 | R3 — node funciona | `node -v` | `v24.18.1` |
| V7 | R3 — aplicação carrega | `node dist/main.js` | **todos os módulos do Nest inicializam** (`PrismaModule`, `ChatModule`, `WorkspacesModule`, …) — prova que a árvore de runtime segue completa após a remoção do pnpm |
| V8 | Buildspec continua válido | parse com `js-yaml` | OK — 4 fases, 15 comandos no `pre_build` |
| V9 | Conformidade do buildspec | `node scripts/dev/sonar-buildspec-check.mjs --target=api-app` | **11/11 OK** |

**Pendente:** V10 — execução verde do pipeline `API-APP` após o merge em `homolog`. É a única
verificação que não pode ser feita localmente.

---

## 5. Entrega (R5)

Branch `fix/dockerfile-api-app-parse-error`, a partir de `chore/buildspec-sem-integration-e2e`.

Precisa de **duas** MRs:

1. → `homolog` — destrava o pipeline (é a branch que os 6 CodeBuild constroem);
2. → `develop` — sem esta, o defeito volta no próximo merge `develop` → `homolog`.

---

## 6. Risco residual

- O Dockerfile do `api-app` segue como o único indentado do repositório. Duas quebras em dois
  dias saíram de edição manual nesse arquivo. A guarda C2 passa a pegar as duas classes de erro
  (parse e estágio circular) em ~1s, mas não substitui desindentar.
- A guarda cobre **apenas** `apps/api-app/Dockerfile`. Os outros seis serviços têm buildspecs
  próprios e continuam sem validação equivalente.
