# Tarefas — buildspec versionado do api-personas-sinteticas-quali

**Spec:** [`spec.md`](./spec.md)
**Branch:** `fix/buildspec-versionado-api-personas` (worktree `.claude/worktrees/buildspec-personas`)

> ⚠️ **A working tree principal está em uso por outra sessão**, tocando justamente
> `apps/api-personas-sinteticas-quali` (há `.env.bak.20260803-134029` criado hoje lá). Todo
> o trabalho acontece **dentro da worktree**. Nada de `git stash`, nada de `checkout` na
> árvore principal — lição registrada em `feedback_working_tree_contestada_sessao_concorrente`
> e `feedback_git_stash_sessao_concorrente`.
>
> ⚠️ **Não commitar `.env*`.** O serviço tem 6 arquivos `.env.bak.*` não rastreados; confirmar
> que continuam fora do índice antes de cada commit.

| ID  | O quê                                                                       | Depende de | Estado |
| --- | --------------------------------------------------------------------------- | ---------- | ------ |
| T1  | Recuperar o inline do registro do build e salvar como `buildspec.inline-recuperado.yml` | — | ✅ feito |
| T2  | Instrumentação de cobertura: `pyproject.toml` + `scripts/test-coverage.mjs` + `.gitignore` | T1 | ✅ feito — L1/L2 verde, 55% baseline |
| T3  | Criar `apps/api-personas-sinteticas-quali/buildspec.yml`                    | T1         | ✅ feito — L3 verde |
| T4  | Criar `apps/api-personas-sinteticas-quali/sonar-project.properties`         | —          | ✅ feito |
| T5  | Estender `scripts/dev/sonar-buildspec-check.mjs` para o alvo `api-personas` | T3, T4     | ✅ feito — 33/33 nos 3 alvos, self-test 18/18 |
| T6  | Validar localmente (L1–L4) e registrar em `verificacao.md`                  | T2–T5      | ✅ feito — 6 mutações testadas, ver `verificacao.md` |
| T7  | Commit, MR para `develop`, e acompanhar o primeiro build (A1–A10)           | T6         | ✅ feito — MRs !278 e !279 mergeadas; build `886ad6a4` SUCCEEDED, deploy 14:57; **A1–A10 todos verdes** |

**Paralelismo:** T2, T3 e T4 são independentes entre si (arquivos distintos) e podem sair
juntas. T5 depende de T3 e T4 existirem para poder validá-los.

---

## T2 — Instrumentação de cobertura

**Requisitos:** R3.1, R3.2, R3.3, R3.4, R3.7
**Onde:** `apps/api-personas-sinteticas-quali/{pyproject.toml, scripts/test-coverage.mjs, .gitignore}`
**Reusa:** `apps/api-ai-squad/scripts/test-coverage.mjs` e `apps/api-ai-squad/.coveragerc`
(adaptar, não copiar cegamente — ver a diferença abaixo)

**Feito quando:**

1. `pyproject.toml` tem `pytest-cov>=6.0` em `[project.optional-dependencies] dev`.
2. `pyproject.toml` tem a seção `[tool.coverage.run]` com `source = ["src"]`,
   `relative_files = true` e omissão de `__pycache__`.
   ⚠️ **Aqui, e não num `.coveragerc`** — este serviço tem `pyproject.toml`, o api-ai-squad
   não tinha (é a razão declarada no comentário do `.coveragerc` de lá). O comentário desta
   seção precisa registrar POR QUE `relative_files` existe: sem ele o XML sai com caminhos
   absolutos, o scanner não casa arquivo nenhum e o Sonar publica **0,0% com o relatório
   presente**.
3. `scripts/test-coverage.mjs` existe, com:
   - `ensureVenv()` antes de tudo;
   - **mtime capturado ANTES** da execução, e o relatório só aceito se foi regravado;
   - `pytest -m "not pg" --cov=src --cov-report=xml:coverage.xml --cov-report=term`;
   - saída **0** quando a suíte falha **mas** o XML é novo (com aviso explícito no log);
   - saída **1** quando a suíte falha **e** o XML não é novo (falha de coleta);
   - comentário registrando que o `-m "not pg"` é a **segunda** camada de segurança: o
     `conftest.py` de integração já recusa RDS e pula sem `PERSONAS_QUALI_TEST_DB`, e os 78
     testes `pg` rodam `DROP SCHEMA personas CASCADE`.
4. `package.json` do serviço ganha o script `test:coverage` apontando para ele.
5. `.gitignore` do serviço cobre `coverage.xml`, `.coverage` e `.pytest_cache`.

**Testes:** nenhum teste novo — este é código de ferramenta. A verificação é L1/L2 em T6.

**Gate:** `pip install -e ".[dev]"` no venv do serviço e `node scripts/test-coverage.mjs`
gera `coverage.xml` **sem** caminho absoluto dentro.
⚠️ Ver U2: `ensureVenv()` sai cedo se `.venv` existir e **não** reinstala — o `pip install`
explícito é obrigatório para validar localmente. Sintoma se esquecer:
`unrecognized arguments: --cov`.

---

## T3 — `apps/api-personas-sinteticas-quali/buildspec.yml`

**Requisitos:** R1.1–R1.5, R2.1, R2.2, R2.4–R2.7, R3.5, R3.6, R4.1–R4.3, R6.1, R6.2
**Reusa:** `apps/api-ai-squad/buildspec.yml` (estrutura, política de não-bloqueio) e
`apps/web/buildspec.yml` (pacote npm `sonar-scanner@3.1.0`, imagem AL2023)
**Fonte da verdade do que já funcionava:** `./buildspec.inline-recuperado.yml`

**Feito quando:**

1. `version: '0.2'` entre aspas; `env.secrets-manager` com `SONAR_TOKEN`/`SONAR_URL` de
   `sonar/auth` (R1.4 — **sem isso o scanner recebe string vazia**).
2. `install`: `runtime-versions` com `python: '3.13'` **e** `nodejs: '24'`, **ambos entre
   aspas**; `npm install -g sonar-scanner@3.1.0`; `yum update -y && yum install -y jq`
   (mantido por fidelidade, R4.3); guarda `sonar-buildspec-check.mjs --target=api-personas`
   não bloqueante.
3. `pre_build`: `cd apps/api-personas-sinteticas-quali` → `rm -f coverage.xml` →
   `node scripts/test-coverage.mjs || echo AVISO` → `command -v sonar-scanner || echo AVISO`
   → `sonar-scanner` → `cd ../../` → login no ECR.
4. A linha do scanner tem `-Dsonar.projectKey=Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali`
   (grafia `Plataform` preservada — R2.4), `-Dsonar.sources=src`, `-Dsonar.host.url`,
   `-Dsonar.token`, `-Dsonar.scm.disabled=true`. **Sem** `qualitygate.wait`. **Sem**
   `javascript.lcov.reportPaths`.
5. `build` e `post_build` equivalentes ao inline: `printenv`, `docker build` de dentro do
   serviço, `docker push`, `cd ../../`, `imagedefinitions.json` na raiz.
6. `artifacts` com `discard-paths: 'no'` entre aspas e `exclude-paths` para
   `**/.venv/**/*` e `**/__pycache__/**/*`.
7. Todo comando cujo texto contenha `: ` (dois-pontos + espaço) está **entre aspas
   simples** — sem isso o YAML transforma o comando num mapa e o CodeBuild não o executa.
8. O cabeçalho do arquivo explica: por que ele existe, que os caminhos são relativos à raiz
   do source (e por isso o `cd` permanece), qual pacote npm é este e por que **não** é o do
   api-ai-squad, e o ⛔ contra reintroduzir `qualitygate.wait`.

**Gate:** o YAML parseia e declara 4 fases (L3).

---

## T4 — `apps/api-personas-sinteticas-quali/sonar-project.properties`

**Requisitos:** R2.3
**Reusa:** `apps/api-ai-squad/sonar-project.properties`

**Feito quando:** o arquivo existe com `sonar.sources=src`, `sonar.tests=tests`,
`sonar.python.version=3.13`, `sonar.python.coverage.reportPaths=coverage.xml`,
`sonar.sourceEncoding=UTF-8`, `sonar.exclusions=**/__pycache__/**` **e**
`sonar.test.exclusions=**/__pycache__/**`.

- `sonar.projectKey`/`projectName`: declarar a chave remota
  `Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali`, com comentário registrando a grafia
  `Plataform` (divergente do padrão) e que o `-D` da CLI vence de qualquer forma.
- **Nada** de `sonar.qualitygate.wait` (R4.1).
- **Nada** de `sonar.coverage.exclusions`: a linha de base deste serviço ainda não existe;
  excluir antes de medir esconde exatamente o que se quer ver.
- Comentário registrando por que `alembic/` e `scripts/` ficam fora de `sources`.

**Gate:** `propriedadesAtivas()` do `sonar-buildspec-check.mjs` lê as chaves esperadas.

---

## T5 — Estender a guarda `sonar-buildspec-check.mjs`

**Requisitos:** R5.1–R5.4
**Onde:** `scripts/dev/sonar-buildspec-check.mjs` (raiz do monorepo — **fora** do serviço)
**Depende de:** T3 e T4 (a guarda precisa de arquivos reais para validar)

**Feito quando:**

1. O mapa `ALVOS` ganha a entrada `api-personas`, com: `buildspec`, `properties`,
   `chaveRemota: 'Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali'`, `chaveNaCli: true`,
   `pacote: 'sonar-scanner'`, `cd: 'cd apps/api-personas-sinteticas-quali'`,
   `coberturaMarca: 'test-coverage.mjs'`, e
   `reportPaths: ['sonar.python.coverage.reportPaths', 'coverage.xml']`.
   ⚠️ `pacote` é `sonar-scanner`, **não** `sonarqube-scanner` — o próprio arquivo já avisa
   que confundir os dois é o caminho mais curto para reintroduzir o `exit 127`.
2. `--target=api-personas` roda só este alvo; sem `--target`, roda os três.
3. O `--self-test` ganha os casos deste alvo e **reprova por mutação**: buildspec com
   `qualitygate.wait` nos comandos, sem o pin, sem o `cd`, sem o passo de cobertura, e
   `.properties` com chave divergente.

**Gate:** `node scripts/dev/sonar-buildspec-check.mjs --self-test` passa; e as 3 execuções
(`--target` de cada alvo, mais a sem alvo) passam contra os arquivos reais.

---

## T6 — Verificação local (L1–L4)

**Depende de:** T2, T3, T4, T5

**Feito quando** `verificacao.md` registra, com o comando e a saída de cada um:

- **L1** `coverage.xml` gerado pelo `test-coverage.mjs` — com o número de testes e a
  porcentagem medida (é a primeira medição de cobertura deste serviço; registrar como
  linha de base).
- **L2** `grep -c 'filename="' coverage.xml` > 0 **e** nenhum `/Users/` no XML — a prova do
  `relative_files`.
- **L3** o YAML parseia e tem 4 fases.
- **L4** a guarda passa **e reprova por mutação**, com a lista de mutações testadas e o
  resultado de cada uma.

⚠️ **L4 não é "o comando saiu 0".** Critério verde numa amostra de 1 não prova guarda —
`feedback_criterio_aceite_amostra_de_um`. Cada mutação precisa ser aplicada, reprovada, e
revertida.

---

## T7 — Entrega e acompanhamento

**Depende de:** T6

1. `git status` na worktree, conferindo **arquivo a arquivo** o que entra no commit — a
   sessão concorrente não pode contaminar este diff
   (`feedback_parallel_agents_git_stash`). Confirmar que nenhum `.env*` entrou.
2. Commit único e atômico na branch `fix/buildspec-versionado-api-personas`.
3. Push e MR mirando **`develop`** (convenção do repo).
4. **Registrar no MR que o efeito só existe quando chegar a `homolog`** — é a branch que o
   pipeline constrói. Enquanto estiver só em `develop`, o ponteiro segue sem arquivo.
5. Depois do merge em `homolog`: acompanhar o primeiro build e preencher A1–A10 em
   `verificacao.md`. **A3, A4 e A8 são os que provam a cobertura**; A7 é o que prova que o
   deploy voltou.

**Gate:** MR aberta, `verificacao.md` com L1–L4 preenchidos e A1–A10 pendentes de build.
