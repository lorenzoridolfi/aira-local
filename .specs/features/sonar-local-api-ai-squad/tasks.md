# Sonar local para o `api-ai-squad` — Tarefas

**Spec:** [`spec.md`](spec.md) · **Decisões:** [`context.md`](context.md) (D1–D4)
**Design:** sem `design.md`. Nenhuma decisão arquitetural aberta — a topologia é a que já está no
ar e as 4 áreas cinzentas foram fechadas no `context.md`. O YAML, o `properties` e a forma do
registro de alvos estão **inline** nas tarefas abaixo.
**Status:** ✅ **Done** — 15 tarefas executadas em 2026-07-30, 17 de 17 requisitos Verified.

| Tarefa | Commit | Resultado |
| --- | --- | --- |
| T0 baseline das 22 falhas | — | 22 exatas (676 passando, 190 skipped) |
| T1 `pytest-cov` | `5bf26875` | 1 linha |
| T2 `ensureVenv` | `1252e57c` | `pytest-cov 7.1.0` chegou a esta máquina sem recriar o venv |
| T3 `.coveragerc` | `f58d5194` | ⚠️ critério corrigido — ver "desvios" abaixo |
| T4 `test-coverage.mjs` | `1391daa5` | TOTAL 85%, 42 arquivos no XML, zero caminho do host |
| T5 `test:coverage` | `e0efa299` | ⚠️ exigiu correção extra (`0683d51e`) — ver "desvios" |
| T6 `.gitignore` | `ceefee7b` | `coverage.xml` **e** `.coverage` |
| T7 `properties` | `174e8fbd` | + correção `sonar.test.exclusions` em `20fb75e6` |
| T8 serviço no compose | `15c1c074` | `config -q` OK, 4 serviços sem profile |
| T9 registro de alvos | `68be6e6c` | dica do `web` byte a byte igual à original |
| T10 `gate`/`status` | `34e5e067` | `gate --check` do front segue verde |
| T11 `down`/`reset` | `012e1cc4` | app intacta, zero órfão |
| T12 1ª análise + baseline | `c1e22831` | `line_coverage` **85,3%** |
| T13 README | `4621277f` | |
| T14 `STATE.md` | `39def699` | `D-SONARSQD-01` + `L-SONARSQD` |

### Desvios do planejado (3)

1. **T3 — critério inalcançável, corrigido.** Exigia `filename="src/…"` no XML. **Não existe**
   configuração do coverage.py que produza isso: o escritor de XML sempre fatora a raiz comum dos
   arquivos medidos para `<sources>` (testei `source = .` + `include = src/*`: resultado byte a byte
   igual). Critério real aplicado: `<source>` **relativo** (não absoluto do host), e a prova de que
   a cobertura chegou é `line_coverage` ≠ 0 na T12 — que deu 85,3%.
2. **T5 — correção não prevista, commit próprio `0683d51e`.** O gate de venv limpo revelou que
   `python3` desta máquina é 3.14.3 e o serviço não instala nele. Sem `.python-version` + validação
   de versão, o objetivo "executável em máquina limpa" (explícito na spec) era inalcançável.
3. **T7 — correção pós-medição, commit `20fb75e6`.** `sonar.exclusions` não alcança arquivo de
   teste; faltava `sonar.test.exclusions`. 185 → 113 arquivos indexados, métricas idênticas.

### Notas de verificação

- **T8:** o critério literal "`docker compose ps --services` → 4 nomes" saiu **6** porque o profile
  `sonar` já estava no ar de sessões anteriores. Provado pela intenção: `up -d` sem profile
  reiniciou só os 4 da aplicação (Up 16 s) e não tocou `sonarqube`/`sonar-db` (Up 10 h).
- **Regressão do `web`:** verificada nos **dois** ramos — sem `--coverage` as 5 métricas ficaram
  idênticas; com `--coverage` o `line_coverage` foi de 56,3 → 56,2 porque o `lcov` foi **regenerado**
  da árvore de trabalho (que tem arquivos de teste não commitados), não por regressão.
- **`sonar.python.version=3.13`:** o analisador é **silencioso** no sucesso, então o log não servia
  de prova. Experimento controlado: com `-Dsonar.python.version=99.9` ele emite
  `No explicit support for version 99.9. Python version has been set to 3.14` — logo a propriedade
  é lida, e o silêncio com 3.13 é aceitação. A análise do experimento foi desfeita com um novo scan.

---

## Nota sobre testes e gates

A **Test Coverage Matrix** de `.specs/codebase/TESTING.md` cobre camadas de `src/` do
`api-ai-squad` (`src/corpus/*`, `src/models.py`, rotas, migrações). **Esta feature não toca em
nenhuma delas**: os arquivos alterados são `requirements-dev.txt`, `scripts/*.mjs`,
`package.json`, `.coveragerc`, `sonar-project.properties`, `docker-compose.yml`,
`scripts/dev/sonar-local.mjs`, `.gitignore` e `README.md` — tooling e infra local, sem linha na
matriz. Portanto `Tests: none` aqui é **o que a matriz diz**, não adiamento de teste.

Em troca, **toda** tarefa tem verificação empírica obrigatória: comando executado + saída
esperada. Nenhuma tarefa fecha por leitura de YAML.

### Gates

| Nível | Comando | Quando |
| --- | --- | --- |
| `compose` | `docker compose config -q` | T8 |
| `format` | `npx prettier --check <arquivos tocados>` | toda tarefa que toca `.mjs`, `.json`, `.yml`, `.md` |
| `venv-limpo` | `rm -rf apps/api-ai-squad/.venv && pnpm --filter api-ai-squad run test:coverage` | T5 |
| `mesmas-22` | diff dos IDs de `FAILED` contra a baseline (ritual do TESTING.md) | T4, T5 |
| `regressão-web` | `pnpm sonar:scan --coverage` (sem `--target`) publica a análise do front igual | T9, T10, T11 |
| `regressão-infra` | `docker compose up -d && docker compose ps --services` → **4 nomes** | T8 |

⚠️ **Correção de gate herdada, já provada:** `docker-compose.yml` e `README.md` **já falham**
`prettier --check` na baseline deste repositório (provado com `git stash` na spec
`sonar-local-docker-compose`). Para esses dois arquivos o critério real é: as minhas linhas seguem
o estilo do arquivo e **não introduzem classe nova** de divergência. Arquivos novos e
`package.json` têm de passar limpos.

⚠️ **Baseline das 22 falhas ANTES de qualquer mudança** (senão não há com o que comparar). Rodar
uma única vez, na T0 abaixo:

```bash
SCRATCH=/Users/user/.cache/claude-tmp/claude-502/-Users-user-Projetos-Aira-Plataform/bc1c56ca-b41a-4969-9174-2e423338349d/scratchpad
cd apps/api-ai-squad && .venv/bin/pytest -q 2>&1 | grep '^FAILED' | sed 's/ - .*//' | sort > "$SCRATCH/baseline-squad.txt"
wc -l < "$SCRATCH/baseline-squad.txt"    # esperado: 22
```

### Sem tarefas `[P]` — e a razão é técnica, não preferência

1. **O SonarQube local é estado mutável compartilhado.** Só existe uma instância na 9000; duas
   análises publicando ao mesmo tempo disputam o mesmo projeto e a mesma fila de processamento.
   Toda tarefa de verificação real precisa da instância inteira para si.
2. **4 tarefas editam o mesmo `sonar-local.mjs`** (T9–T11) e 2 o mesmo `package.json` da raiz.
3. Vale a lição de [[feedback_parallel_agents_git_stash]]: sub-agentes paralelos neste formato de
   arquivo já produziram sobrescrita neste repositório.

Execução sequencial, um sub-agente por vez.

### Tools

MCP `NONE` e Skill `NONE` em todas as tarefas. Nenhum MCP da sessão cobre Docker/compose (o
`cdk-mcp` é CloudFormation/CDK) e as skills de código instaladas não se aplicam a tooling de venv
nem a infra local. **Se você quiser outra atribuição, é o momento de dizer.**

---

## Execution Plan

### Fase 1 — Cobertura Python (sequencial, tudo em `apps/api-ai-squad`)

```
T0 → T1 → T2 → T3 → T4 → T5 → T6
```

### Fase 2 — Análise (sequencial; T9–T11 no mesmo arquivo)

```
T6 → T7 → T8 → T9 → T10 → T11 → T12
```

### Fase 3 — Documentação (sequencial)

```
T12 → T13 → T14
```

Cadeia real de dependência (o motivo de ser tudo sequencial):

```
coverage.xml existe e é consumível  (T1–T6)
        ↓
properties aponta para ele          (T7)
        ↓
scanner monta a pasta               (T8)
        ↓
comando resolve o alvo              (T9–T11)
        ↓
linha de base medida                (T12)
        ↓
documentação descreve o medido      (T13–T14)
```

---

## Task Breakdown

### T0: Capturar a baseline das 22 falhas

**What:** gravar os IDs das falhas ambientais atuais da suíte, para que o gate `mesmas-22` das
tarefas seguintes tenha referência.
**Where:** nada versionado — arquivo no scratchpad
**Depends on:** None
**Reuses:** ritual de `.specs/codebase/TESTING.md` ("api-ai-squad — como ler o gate")
**Requirement:** — (pré-requisito de verificação de T4/T5)

**Done when:**

- [ ] `baseline-squad.txt` existe no scratchpad com os IDs ordenados
- [ ] a contagem é **22** — se não for, **PARAR** e reportar: a baseline do TESTING.md mudou e o
      gate das tarefas seguintes precisa ser renegociado antes de qualquer edição

**Tests:** none · **Gate:** —

**Verify:** o bloco de comandos da seção "Baseline das 22 falhas" acima.

**Commit:** nenhum (não versionado).

---

### T1: `pytest-cov` em `requirements-dev.txt`

**What:** declarar a dependência que gera o relatório de cobertura.
**Where:** `apps/api-ai-squad/requirements-dev.txt`
**Depends on:** T0
**Reuses:** formato do arquivo (`-r requirements.txt` + pins com `>=`)
**Requirement:** SONARSQD-01

**Done when:**

- [ ] linha `pytest-cov>=6.0` acrescentada (mesmo estilo `>=` das outras duas linhas)
- [ ] `requirements.txt` **não** é tocado — `pytest-cov` é dependência de desenvolvimento e não
      pode entrar na imagem de produção
- [ ] `git diff --stat` mostra **1 arquivo, 1 inserção**

**Tests:** none · **Gate:** —

**Verify:**

```bash
git diff --stat apps/api-ai-squad/requirements-dev.txt   # 1 insertion
git diff --exit-code apps/api-ai-squad/requirements.txt   # sem mudança
```

**Commit:** `chore(api-ai-squad): declara pytest-cov em requirements-dev`

---

### T2: `ensureVenv()` instala as deps de dev e reinstala quando os requisitos mudam

**What:** corrigir as duas falhas medidas do bootstrap de venv — ele nunca lê
`requirements-dev.txt` e nunca reinstala num venv existente.
**Where:** `apps/api-ai-squad/scripts/venv-utils.mjs` (modificar `ensureVenv`)
**Depends on:** T1
**Reuses:** `execSync` + `pip` já presentes no arquivo
**Requirement:** SONARSQD-02, SONARSQD-03

**Contexto medido (não suposto):**

- `venv-utils.mjs:31` → `if (existsSync(python)) return;` — early-return: venv existente nunca
  recebe pacote novo;
- `venv-utils.mjs:37` → instala **só** `requirements.txt`, que **não contém `pytest`**;
- `grep -rn "requirements-dev"` sobre todo `.mjs`/`Dockerfile`/`.yml`/`.sh` = **zero** ocorrências.

Sem esta tarefa, o `pytest-cov` da T1 é instalado em **zero** máquinas — inclusive nesta — e o
sintoma é `pytest: error: unrecognized arguments: --cov`, que não aponta para a causa.

**Forma pedida:**

- instalar `requirements-dev.txt` quando o arquivo existir (ele já faz `-r requirements.txt`, então
  **um** `pip install` cobre os dois; quando não existir, cair para `requirements.txt`);
- gravar um selo dentro do venv (ex.: `.venv/.requirements.sha256`) com o hash do conteúdo dos
  arquivos de requisitos usados, e **reinstalar** quando o hash do disco divergir do selo;
- manter o caminho rápido: hash igual → nenhum `pip install`, nenhuma saída ruidosa;
- `runInVenv` e as demais exportações **não** mudam de assinatura.

**Done when:**

- [ ] venv **inexistente** → cria, instala dev deps e grava o selo
- [ ] venv existente + requisitos **iguais** → nenhum `pip install` (comprovado pelo tempo/saída)
- [ ] venv existente + requisitos **alterados** → reinstala e regrava o selo
- [ ] `pytest-cov` presente em `pip list` **nesta** máquina, cujo `.venv` já existia — é a prova
      de que o early-return foi resolvido
- [ ] `pnpm --filter api-ai-squad test` continua se comportando como antes
- [ ] `npx prettier --check apps/api-ai-squad/scripts/venv-utils.mjs` passa

**Tests:** none · **Gate:** format

**Verify:**

```bash
pnpm --filter api-ai-squad run setup           # 1ª vez: instala; 2ª: silencioso
apps/api-ai-squad/.venv/bin/python -m pip list | grep -i pytest-cov   # tem de aparecer
```

**Commit:** `fix(api-ai-squad): ensureVenv instala requirements-dev e reinstala em mudança`

---

### T3: `.coveragerc` com `relative_files` — o que torna o XML consumível pelo Sonar

**What:** configurar o coverage.py para emitir caminhos **relativos** no relatório.
**Where:** `apps/api-ai-squad/.coveragerc` (novo)
**Depends on:** T2
**Reuses:** nada — o app não tem `pyproject.toml`, `setup.cfg`, `tox.ini` nem `.coveragerc`
(conferido)
**Requirement:** SONARSQD-04

**Por que é tarefa própria — é o ponto de falha silenciosa da feature.** O scanner roda dentro do
container com a raiz do projeto em `/usr/src`. Se o `coverage.xml` trouxer caminhos **absolutos do
host** (o comportamento default do coverage.py, via `<sources><source>`), o sensor Python não
resolve os arquivos e a cobertura é publicada como **0,0% com o relatório presente** — exatamente
o falso negativo que esta feature existe para não repetir. `relative_files` é o knob documentado
do coverage.py para isso, e não tem equivalente em flag de linha de comando: precisa de arquivo.

**Conteúdo pedido:**

```ini
[run]
source = src
relative_files = true
omit = */__pycache__/*
```

**Done when:**

- [ ] o arquivo existe com comentário explicando **por que** `relative_files` (o container, o
      `/usr/src`, o 0,0% silencioso) — não só o que
- [ ] após a T4, `grep -c 'filename="src/' coverage.xml` é **> 0** e
      `grep -c 'filename="/Users' coverage.xml` é **0**
- [ ] o `<source>` do XML **não** é um caminho absoluto do host

**Tests:** none · **Gate:** —

**Verify:** (executável só depois da T4 — a T4 fecha esta verificação também)

```bash
grep -o 'filename="[^"]*"' apps/api-ai-squad/coverage.xml | head -3
# esperado: filename="src/config.py" (relativo), NUNCA filename="/Users/..."
```

**Commit:** `chore(api-ai-squad): .coveragerc com relative_files para o Sonar resolver os arquivos`

---

### T4: `scripts/test-coverage.mjs` — gera o `coverage.xml`

**What:** wrapper que roda a suíte com cobertura, tolera as 22 falhas ambientais e falha quando o
relatório **não** é novo.
**Where:** `apps/api-ai-squad/scripts/test-coverage.mjs` (novo)
**Depends on:** T3
**Reuses:** `scripts/test.mjs` (forma) e `scripts/venv-utils.mjs` (`ensureVenv`, `python`)
**Requirement:** SONARSQD-04, SONARSQD-05

**Armadilha medida:** `runInVenv` **não serve aqui** — ele registra
`proc.on('exit', (code) => process.exit(code ?? 1))` (`venv-utils.mjs:42`), ou seja mata o processo
antes de qualquer inspeção. Este wrapper precisa de `spawnSync` próprio para ler o código de saída
**e** o `mtime` do relatório. Note também que `root` **não** é exportado por `venv-utils.mjs`:
calcule a raiz do app localmente (`join(import.meta.dirname, '..')`) ou exporte-a.

**Forma pedida:**

```js
ensureVenv();
// mtime ANTES, para distinguir "relatório novo" de "relatório velho no disco"
const antes = existsSync(XML) ? statSync(XML).mtimeMs : 0;
spawnSync(python, ['-m', 'pytest', 'tests', '-q',
  '--cov=src', '--cov-report=xml:coverage.xml', '--cov-report=term'],
  { cwd: root, stdio: 'inherit' });
// suíte vermelha + relatório NOVO  → avisa e conclui 0
// suíte vermelha + relatório VELHO → falha 1
```

**Done when:**

- [ ] `apps/api-ai-squad/coverage.xml` é gravado, no formato Cobertura, medindo `src/`
- [ ] a suíte roda **sem** `-m pg` — ⚠️ acrescentar `-m pg` faria o fixture `prepared_db` dar
      `DROP SCHEMA crew CASCADE`, e o secret vence a `AI_SQUAD_TEST_DB` na resolução da URL
      (pode apontar para o **RDS de dev**). Nunca no caminho de cobertura
- [ ] suíte vermelha + `coverage.xml` novo → **exit 0** com aviso explícito de que o Sonar mede
      cobertura, não o resultado da suíte
- [ ] suíte vermelha + nenhum `coverage.xml` novo → **exit 1** com a razão
- [ ] o total de cobertura aparece no terminal (`--cov-report=term`) — é o número que a T12
      compara com o `line_coverage` do painel
- [ ] gate `mesmas-22`: os IDs de `FAILED` são **idênticos** ao `baseline-squad.txt` da T0
- [ ] a verificação da T3 (caminhos relativos no XML) passa
- [ ] `npx prettier --check apps/api-ai-squad/scripts/test-coverage.mjs` passa

**Tests:** none · **Gate:** format + mesmas-22

**Verify:**

```bash
cd apps/api-ai-squad && node scripts/test-coverage.mjs; echo "exit=$?"
ls -l coverage.xml
grep -o 'filename="[^"]*"' coverage.xml | head -3
```

**Commit:** `feat(api-ai-squad): script de cobertura gerando coverage.xml`

---

### T5: script `test:coverage` no `package.json` do app

**What:** expor o wrapper como comando do workspace e **provar em venv limpo**.
**Where:** `apps/api-ai-squad/package.json` (modificar)
**Depends on:** T4
**Reuses:** convenção `"test": "node scripts/test.mjs"` já presente
**Requirement:** SONARSQD-04

**Done when:**

- [ ] `"test:coverage": "node scripts/test-coverage.mjs"` acrescentado
- [ ] nenhum script existente alterado (`git diff` mostra **só adição**)
- [ ] gate `venv-limpo`: `rm -rf apps/api-ai-squad/.venv && pnpm --filter api-ai-squad run
      test:coverage` funciona **do zero** — é a prova conjunta de T1+T2+T4 e do critério
      "executável em máquina limpa" (o `.venv` atual é descartável: `ensureVenv` o reconstrói)
- [ ] gate `mesmas-22` no venv reconstruído
- [ ] `npx prettier --check apps/api-ai-squad/package.json` passa

**Tests:** none · **Gate:** format + venv-limpo + mesmas-22

**Verify:**

```bash
rm -rf apps/api-ai-squad/.venv
pnpm --filter api-ai-squad run test:coverage; echo "exit=$?"
ls -l apps/api-ai-squad/coverage.xml
```

**Commit:** `chore(api-ai-squad): script test:coverage`

---

### T6: `coverage.xml` fora do git

**What:** ignorar o relatório gerado.
**Where:** `.gitignore` da raiz (ou `apps/api-ai-squad/.gitignore` — escolher **um** e dizer qual)
**Depends on:** T5
**Reuses:** `.gitignore:10` (`coverage/`) e o bloco de Sonar em `.gitignore:24-28`
**Requirement:** SONARSQD-06

**Contexto medido:** `coverage/` ignora a **pasta**, não o arquivo `coverage.xml`;
`.scannerwork/` e `.sonar-local/` já estão ignorados **em qualquer nível** (padrão sem `/`), então
o `.scannerwork/` que o scanner vai escrever em `apps/api-ai-squad` **já está coberto** — não
acrescentar de novo.

**Done when:**

- [ ] `git check-ignore -v apps/api-ai-squad/coverage.xml` responde com a regra
- [ ] `git status --porcelain apps/api-ai-squad` não lista `coverage.xml` nem `.scannerwork/`
- [ ] o padrão escolhido **não** ignora nada além do pretendido (conferir com
      `git check-ignore -v` em pelo menos um arquivo versionado vizinho)

**Tests:** none · **Gate:** —

**Verify:**

```bash
git check-ignore -v apps/api-ai-squad/coverage.xml
git status --porcelain apps/api-ai-squad
```

**Commit:** `chore(sonar): ignora coverage.xml do api-ai-squad`

---

### T7: `apps/api-ai-squad/sonar-project.properties`

**What:** a configuração de análise do serviço, versionada.
**Where:** `apps/api-ai-squad/sonar-project.properties` (novo)
**Depends on:** T6
**Reuses:** `apps/web/sonar-project.properties` (estilo, densidade de comentário e a prática de
explicar **por que** cada exclusão existe)
**Requirement:** SONARSQD-07

**Conteúdo pedido:**

```properties
sonar.projectKey=Aira-Platform-Dev-Api-Ai-Squad
sonar.projectName=Aira-Platform-Dev-Api-Ai-Squad
sonar.sources=src
sonar.tests=tests
sonar.python.version=3.13
sonar.python.coverage.reportPaths=coverage.xml
sonar.sourceEncoding=UTF-8
sonar.exclusions=**/__pycache__/**
```

**Justificativas que o arquivo tem de registrar:**

- `projectKey` na convenção do `Aira-Platform-Dev-Frontend` — **D4**; e que **não** foi possível
  conferir se existe projeto remoto (VPN + secret `sonar/auth` negado)
- `sonar.tests=tests` — os 66 `test_*.py` como **teste**, não produção. No front, arquivos de
  teste contados como produção respondiam por 8 dos 28 hotspots
- `sonar.python.version=3.13` — venv 3.13.12, imagem `python:3.13-alpine`
- `sonar.sourceEncoding=UTF-8` — o código tem docstring e comentário em PT-BR **acentuado**; sem
  isto o scanner usa o encoding default da plataforma e o risco é ruído de parse
- `alembic/`, `scripts/*.py` e `crew_data/` **fora** de `sonar.sources` (paridade com o front,
  que usa `sonar.sources=src`) — e que isso é ideia **diferida**, registrada na T14
- **nenhuma** `coverage.exclusions` no MVP: a linha de base ainda não existe, e excluir antes de
  medir esconde justamente o que se quer ver

**Done when:**

- [ ] arquivo criado com as 8 propriedades e os comentários acima
- [ ] `apps/web/sonar-project.properties` **byte a byte igual** (`git diff --exit-code`)
- [ ] o `coverage.xml` referenciado é relativo (a raiz do scanner é `/usr/src`)

**Tests:** none · **Gate:** —

**Verify:**

```bash
git diff --exit-code apps/web/sonar-project.properties   # zero mudanças
cat apps/api-ai-squad/sonar-project.properties
```

**Commit:** `feat(sonar): sonar-project.properties do api-ai-squad`

---

### T8: serviço `sonar-scanner-squad` no compose

**What:** um segundo scanner one-shot, com `apps/api-ai-squad` montado.
**Where:** `docker-compose.yml` (acrescentar serviço no bloco de Sonar)
**Depends on:** T7
**Reuses:** o serviço `sonar-scanner` (`docker-compose.yml:169-192`) — mesma imagem **pinada**,
mesmo profile, mesmo `depends_on`, mesmo `-Dsonar.scm.disabled=true`
**Requirement:** SONARSQD-08

**YAML pedido:**

```yaml
  sonar-scanner-squad:
    # 2º alvo de análise (api-ai-squad). Serviço PRÓPRIO em vez de mount parametrizado:
    # o compose não permite variar o volume por invocação sem uma variável de ambiente na
    # definição, e um `SONAR_SCAN_DIR` com default silencioso é o tipo de default de
    # laboratório que já quebrou este serviço em produção. Dois serviços explícitos são
    # legíveis no `docker compose config`. Ver D3 da spec.
    image: sonarsource/sonar-scanner-cli:12.1.0.3233_8.0.1
    container_name: aira-sonar-scanner-squad
    profiles: [sonar-scan]
    depends_on:
      sonarqube:
        condition: service_healthy
    environment:
      SONAR_HOST_URL: http://sonarqube:9000
      # Default vazio de propósito: quem injeta o token é o scripts/dev/sonar-local.mjs.
      SONAR_TOKEN: ${SONAR_TOKEN:-}
    volumes:
      # wd = /usr/src → o scanner acha sozinho o sonar-project.properties versionado.
      - ./apps/api-ai-squad:/usr/src
      # Cache COMPARTILHADO com o sonar-scanner do front de propósito: são os mesmos JARs de
      # plugin, chaveados por hash. Os dois scanners nunca rodam ao mesmo tempo (a instância
      # local é única e o script serializa).
      - sonar-scanner-cache:/opt/sonar-scanner/.sonar/cache
    command: ["-Dsonar.scm.disabled=true"]
    networks: [aira]
```

**Done when:**

- [ ] gate `compose`: `docker compose config -q` passa
- [ ] `docker compose --profile sonar-scan config --services` lista o novo serviço; **sem**
      profile ele não aparece
- [ ] gate `regressão-infra`: `docker compose up -d && docker compose ps --services` → **4 nomes**
- [ ] nenhum serviço existente alterado (`git diff` mostra só o bloco novo)
- [ ] `prettier` — critério de baseline vermelha do `docker-compose.yml` (ver nota de gate)

**Tests:** none · **Gate:** compose + regressão-infra

**Verify:**

```bash
docker compose config -q && echo OK
docker compose config --services | sort            # 4 + os de sonar sob profile
docker compose --profile sonar-scan config --services | grep sonar-scanner-squad
docker compose up -d && docker compose ps --services | wc -l    # 4
```

**Commit:** `feat(sonar): serviço de scanner para o api-ai-squad`

---

### T9: registro de alvos e `--target` no `sonar-local.mjs`

**What:** trocar as três amarrações a `apps/web` por uma tabela de alvos, mantendo `web` como
default.
**Where:** `scripts/dev/sonar-local.mjs` (modificar `scan` e o topo do arquivo)
**Depends on:** T8
**Reuses:** o próprio `scan()` (`:285-349`), incluindo a tolerância à suíte vermelha (`:300-305`) e
a guarda de relatório ausente (`:312-320`)
**Requirement:** SONARSQD-09, SONARSQD-11, SONARSQD-12

**As três amarrações medidas:** `PROJECT_KEY` (`:280`), `LCOV_FILE` (`:283`) e o comando de
cobertura `pnpm --filter web run test:coverage` (`:291`).

**Forma pedida:**

```js
const TARGETS = {
  web: {
    service: 'sonar-scanner',
    projectKey: 'Aira-Platform-Dev-Frontend',
    coverageFile: join(REPO_ROOT, 'apps', 'web', 'coverage', 'lcov.info'),
    coverageCmd: ['pnpm', ['--filter', 'web', 'run', 'test:coverage']],
    gate: GATE_NAME,   // espelhado (D1 da spec anterior)
  },
  'api-ai-squad': {
    service: 'sonar-scanner-squad',
    projectKey: 'Aira-Platform-Dev-Api-Ai-Squad',
    coverageFile: join(REPO_ROOT, 'apps', 'api-ai-squad', 'coverage.xml'),
    coverageCmd: ['pnpm', ['--filter', 'api-ai-squad', 'run', 'test:coverage']],
    gate: null,        // D1 desta spec — sem gate espelhado, só medição
  },
};
const DEFAULT_TARGET = 'web';
```

- `--target=<nome>` (ausente → `web`); alvo desconhecido → `fail` **listando** os válidos
- a guarda de relatório ausente passa a citar o arquivo e o comando **do alvo** (o texto atual
  fala de `lcov.info` e de `pnpm sonar:scan --coverage`)
- a mensagem de "suíte falhou mas o relatório é novo" cita o alvo

**Done when:**

- [ ] `pnpm sonar:scan` **sem argumento** analisa o `web` — mesmo serviço, mesmo `properties`,
      mesma checagem de `lcov.info`
- [ ] `pnpm sonar:scan --target=api-ai-squad` usa `sonar-scanner-squad` e `coverage.xml`
- [ ] `--target=inexistente` → exit 1 listando `web, api-ai-squad`
- [ ] `--target=api-ai-squad` **sem** `coverage.xml` → falha **antes** de analisar, dizendo o
      comando que o gera (nunca publicar 0,0% em silêncio)
- [ ] gate `regressão-web`: `pnpm sonar:scan --coverage` publica a análise do front com o `ncloc`
      inalterado em relação à medição anterior
- [ ] `npx prettier --check scripts/dev/sonar-local.mjs` passa

**Tests:** none · **Gate:** format + regressão-web

**Verify:**

```bash
node scripts/dev/sonar-local.mjs scan --target=nao-existe; echo "exit=$? (esperado 1)"
mv apps/api-ai-squad/coverage.xml /tmp/ && node scripts/dev/sonar-local.mjs scan --target=api-ai-squad
# esperado: falha citando coverage.xml e o comando; depois restaurar o arquivo
```

**Commit:** `feat(sonar): registro de alvos e --target no sonar-local`

---

### T10: `gate` e `status` cientes do alvo

**What:** manter o espelho do gate restrito ao front e fazer o `status` dizer a verdade no alvo
Python.
**Where:** `scripts/dev/sonar-local.mjs` (modificar `gate` e `gateStatus`)
**Depends on:** T9
**Reuses:** `GATE_CONDITIONS` (`:260-279`) e `gateStatus` (`:555-605`)
**Requirement:** SONARSQD-13

**Por quê:** hoje `gateStatus()` percorre as 16 condições **da definição** para não esconder as
que a API omite. Aplicado ao alvo Python — que por **D1** não tem gate espelhado — isso imprimiria
16 linhas "não avaliada", que se lê como "o gate existe e está incompleto". É pior que não
imprimir.

**Done when:**

- [ ] `pnpm sonar:up` continua espelhando e atribuindo o gate **apenas** a
      `Aira-Platform-Dev-Frontend` — nenhum gate é criado ou atribuído ao projeto Python
- [ ] `pnpm sonar:gate` e `pnpm sonar:gate --check` seguem operando só sobre o front (aceitar
      `--target` só se recusar explicitamente alvo sem gate)
- [ ] `pnpm sonar:status` **sem** argumento = placar do front, como hoje
- [ ] `pnpm sonar:status --target=api-ai-squad` diz que o alvo **não tem gate espelhado** (com o
      porquê, em uma linha) e mostra as métricas do projeto — sem imprimir condição vazia
- [ ] o aviso "o veredito oficial é o do `sonarlab` remoto" continua presente no caminho do front
- [ ] `prettier` passa

**Tests:** none · **Gate:** format + regressão-web

**Verify:**

```bash
node scripts/dev/sonar-local.mjs status                        # 16 condições do front
node scripts/dev/sonar-local.mjs status --target=api-ai-squad  # "sem gate espelhado" + métricas
TOKEN=$(cat .sonar-local/token)
curl -s -u "$TOKEN": "http://localhost:9000/api/qualitygates/get_by_project?project=Aira-Platform-Dev-Api-Ai-Squad"
# esperado: NÃO ser o "Sonar way (legacy)"
```

**Commit:** `feat(sonar): status ciente de alvo; gate segue exclusivo do front`

---

### T11: `down` e `reset` nomeiam o novo serviço

**What:** incluir `sonar-scanner-squad` em todos os lugares que **nomeiam** serviços.
**Where:** `scripts/dev/sonar-local.mjs` (`SONAR_SERVICES`, `:44`) e `package.json` da raiz
(`sonar:down`, `:31`)
**Depends on:** T10
**Reuses:** a lista `SONAR_SERVICES` e o script `sonar:down` existentes
**Requirement:** SONARSQD-14

**Por que os dois arquivos numa tarefa:** é **um** fato — "existe um serviço novo" — replicado em
dois lugares que já eram cópias um do outro. Separar criaria um estado intermediário em que
`sonar:down` deixa um container órfão.

⚠️ **O risco que esta tarefa protege:** `docker compose down` **sem nome de serviço** opera no
**projeto inteiro** e derrubaria postgres, redis, ministack e mailhog. Isso já foi um bug real
nesta stack (corrigido em `c80f62a1`). Toda invocação continua nomeando serviço por serviço.

**Done when:**

- [ ] `SONAR_SERVICES` inclui `sonar-scanner-squad`
- [ ] o script `sonar:down` da raiz também
- [ ] `pnpm sonar:down` **não** derruba `postgres`, `redis`, `ministack`, `mailhog` — conferido com
      `docker compose ps` antes e depois
- [ ] `pnpm sonar:reset` continua listando **só** volumes de Sonar (o novo serviço não traz volume
      novo: o cache é compartilhado)
- [ ] `npx prettier --check package.json scripts/dev/sonar-local.mjs` passa

**Tests:** none · **Gate:** format + regressão-web

**Verify:**

```bash
docker compose up -d && docker compose ps --services > /tmp/antes.txt
pnpm sonar:up && pnpm sonar:down
docker compose ps --services > /tmp/depois.txt && diff /tmp/antes.txt /tmp/depois.txt   # vazio
docker ps -a --filter name=aira-sonar-scanner-squad    # nenhum órfão
```

**Commit:** `fix(sonar): down/reset nomeiam o scanner do api-ai-squad`

---

### T12: primeira análise e linha de base registrada

**What:** rodar a análise ponta a ponta e provar que a cobertura **chegou**; registrar os números
na spec.
**Where:** `.specs/features/sonar-local-api-ai-squad/spec.md` (tabela "Linha de base")
**Depends on:** T11
**Reuses:** a lição corrigida à mão em `sonar-local-docker-compose/spec.md:202-209`
**Requirement:** SONARSQD-10, SONARSQD-16

**⚠️ O critério é `line_coverage`, não `coverage`.** O campo `coverage` do Sonar é
`(linhas cobertas + condições cobertas) / (linhas a cobrir + condições a cobrir)` — ele **nunca**
bate com o total do relatório de cobertura. Comparar o errado levaria à conclusão falsa de que o
`coverage.xml` não chegou. **O que prova que chegou:** `line_coverage` ≈ `pytest-cov` e
`coverage` ≠ 0,0.

**Done when:**

- [ ] `pnpm sonar:up && pnpm sonar:scan --target=api-ai-squad --coverage` termina com
      `EXECUTION SUCCESS`
- [ ] `line_coverage` ≠ 0,0 e a **≤ 2 pp** do total do `pytest-cov` do terminal
- [ ] o log do scanner **não** tem aviso de arquivo de cobertura não resolvido; se tiver, a T3
      falhou e esta tarefa **para** em vez de registrar um número falso
- [ ] `Indexing files` reporta ~**108** arquivos (42 de `src` + 66 de `tests`), não milhares — se
      reportar milhares, o `.venv`/`crew_data` entrou no índice e falta exclusão
- [ ] o log confirma que `sonar.python.version=3.13` foi **aceito** (não caiu para o default)
- [ ] a tabela da spec é preenchida com `ncloc`, `line_coverage`, high/medium issues, hotspots,
      duplicação e o pior arquivo por complexidade cognitiva — **com data e host**
- [ ] gate `regressão-web`: a análise do front, rodada em seguida, continua igual

**Tests:** none · **Gate:** regressão-web

**Verify:**

```bash
pnpm sonar:scan --target=api-ai-squad --coverage 2>&1 | tee /tmp/scan.log
grep -iE "indexing files|python version|coverage report|EXECUTION" /tmp/scan.log
TOKEN=$(cat .sonar-local/token)
curl -s -u "$TOKEN": 'http://localhost:9000/api/measures/component?component=Aira-Platform-Dev-Api-Ai-Squad&metricKeys=ncloc,line_coverage,coverage,duplicated_lines_density,software_quality_high_issues,software_quality_medium_issues,security_hotspots,cognitive_complexity' \
  | python3 -m json.tool
```

**Commit:** `docs(sonar): linha de base do api-ai-squad no Sonar local`

---

### T13: README

**What:** documentar o comando, o `projectKey` e — principalmente — o que os números **não**
significam.
**Where:** `README.md` da raiz (bloco de Sonar local existente)
**Depends on:** T12
**Reuses:** o bloco de Sonar local e a seção "Solução de problemas" já escritos
**Requirement:** SONARSQD-15

**Done when:**

- [ ] comando de análise do `api-ai-squad` e o `projectKey` documentados
- [ ] dito **explicitamente** que o projeto Python **não tem quality gate espelhado** (D1) e que
      nenhum veredito ✅/❌ vale para ele — nem o do gate default do servidor
- [ ] dito que a suíte tem **22 falhas ambientais pré-existentes**, que a cobertura é gerada
      mesmo assim e **por quê** (o Sonar mede cobertura, não o resultado da suíte)
- [ ] dito que `pytest-cov` chega pelo `requirements-dev.txt` e que um `.venv` antigo é atualizado
      automaticamente (T2)
- [ ] o aviso de citar **projeto e host** ao reportar qualquer número (há dois projetos no painel
      local agora)
- [ ] `prettier` — critério de baseline vermelha do `README.md` (ver nota de gate)

**Tests:** none · **Gate:** format

**Verify:** leitura ponta a ponta por quem não montou a feature: sobe, gera cobertura e analisa
usando **só** o README.

**Commit:** `docs(sonar): README cobre a análise do api-ai-squad`

---

### T14: `STATE.md` — decisão e ideias diferidas

**What:** registrar a decisão desta feature e as três ideias diferidas.
**Where:** `.specs/project/STATE.md`
**Depends on:** T13
**Reuses:** formato `D-XXX-NN` e a seção Deferred já existentes
**Requirement:** SONARSQD-17

**Done when:**

- [ ] decisão `D-SONARSQD-01` registrada: 2º alvo de análise local, **sem** gate espelhado (D1),
      `projectKey` na convenção do remoto (D4), com a data
- [ ] registrado que esta feature **reverte parcialmente o D4** de `sonar-local-docker-compose`, e
      que o argumento original segue valendo para as outras 4 APIs
- [ ] registrado o achado do `requirements-dev.txt` órfão + `ensureVenv` com early-return — é
      lição de método, não detalhe de implementação: **valia para qualquer dependência de dev
      deste serviço**, não só para o `pytest-cov`
- [ ] Deferred: (a) `alembic/` e `scripts/*.py` em `sonar.sources`; (b) as outras 4 APIs Python no
      registro de alvos; (c) conferir no `sonarlab` se existe projeto remoto do `api-ai-squad`
      quando houver VPN + token de usuário
- [ ] a linha de base da T12 é **citada** (não copiada) a partir da spec

**Tests:** none · **Gate:** —

**Verify:** `grep -n "D-SONARSQD-01" .specs/project/STATE.md`

**Commit:** `docs(state): D-SONARSQD-01 e ideias diferidas`

---

## Task Granularity Check

| Tarefa | Escopo | Status |
| --- | --- | --- |
| T0: baseline das 22 falhas | 0 arquivo versionado, 1 comando | ✅ Granular |
| T1: `pytest-cov` | 1 linha, 1 arquivo | ✅ Granular |
| T2: `ensureVenv` | 1 função, 1 arquivo | ✅ Granular |
| T3: `.coveragerc` | 1 arquivo novo (4 linhas) | ✅ Granular |
| T4: `test-coverage.mjs` | 1 arquivo novo | ✅ Granular |
| T5: script `test:coverage` | 1 linha, 1 arquivo | ✅ Granular |
| T6: `.gitignore` | 1 linha, 1 arquivo | ✅ Granular |
| T7: `sonar-project.properties` | 1 arquivo novo | ✅ Granular |
| T8: serviço no compose | 1 serviço, 1 arquivo | ✅ Granular |
| T9: registro de alvos | 1 conceito + 1 função (`scan`), 1 arquivo | ⚠️ é a maior — coesa no mesmo arquivo, aceita |
| T10: `gate`/`status` | 2 funções, 1 arquivo | ⚠️ coeso (o mesmo conceito "alvo sem gate"), aceita |
| T11: `down`/`reset` | 1 fato em 2 arquivos | ⚠️ justificado no corpo: separar deixa container órfão |
| T12: 1ª análise + baseline | 1 execução + 1 tabela | ✅ Granular |
| T13: README | 1 arquivo | ✅ Granular |
| T14: `STATE.md` | 1 arquivo | ✅ Granular |

Nenhuma tarefa toca mais de um arquivo, **exceto a T11**, com razão dada. Nenhuma precisa ser
dividida.

---

## Diagram-Definition Cross-Check

| Tarefa | `Depends on` (corpo) | Diagrama | Status |
| --- | --- | --- | --- |
| T0 | None | raiz da Fase 1 | ✅ |
| T1 | T0 | `T0 → T1` | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 | T3 | `T3 → T4` | ✅ |
| T5 | T4 | `T4 → T5` | ✅ |
| T6 | T5 | `T5 → T6` | ✅ |
| T7 | T6 | `T6 → T7` (Fase 1 → Fase 2) | ✅ |
| T8 | T7 | `T7 → T8` | ✅ |
| T9 | T8 | `T8 → T9` | ✅ |
| T10 | T9 | `T9 → T10` | ✅ |
| T11 | T10 | `T10 → T11` | ✅ |
| T12 | T11 | `T11 → T12` | ✅ |
| T13 | T12 | `T12 → T13` (Fase 2 → Fase 3) | ✅ |
| T14 | T13 | `T13 → T14` | ✅ |

Cadeia estritamente linear, sem `[P]`: nenhuma seta do diagrama sem `Depends on` correspondente e
nenhuma dependência sem seta. ✅

---

## Test Co-location Validation

| Tarefa | Camada criada/modificada | Matriz exige | Tarefa diz | Status |
| --- | --- | --- | --- | --- |
| T0 | nenhuma (medição) | — | none | ✅ |
| T1 | `requirements-dev.txt` — não há linha na matriz | — | none | ✅ |
| T2 | `scripts/venv-utils.mjs` — tooling de venv, sem linha | — | none | ✅ |
| T3 | `.coveragerc` — config, sem linha | — | none | ✅ |
| T4 | `scripts/test-coverage.mjs` — tooling, sem linha | — | none | ✅ |
| T5 | `package.json` do app — sem linha | — | none | ✅ |
| T6 | `.gitignore` — sem linha | — | none | ✅ |
| T7 | `sonar-project.properties` — sem linha | — | none | ✅ |
| T8 | `docker-compose.yml` — infra local, sem linha | — | none | ✅ |
| T9 | `scripts/dev/sonar-local.mjs` — sem linha | — | none | ✅ |
| T10 | idem | — | none | ✅ |
| T11 | idem + `package.json` da raiz | — | none | ✅ |
| T12 | spec (documento) | — | none | ✅ |
| T13 | `README.md` | — | none | ✅ |
| T14 | `STATE.md` | — | none | ✅ |

**Nenhuma violação.** A matriz cobre camadas de `src/` do `api-ai-squad` (`src/corpus/*`,
`src/models.py`, rotas, migrações) e **nenhuma tarefa toca `src/`** — conferido tarefa por tarefa.
`Tests: none` aqui é o que a matriz diz, não adiamento. Cada tarefa compensa com verificação
empírica executada.

---

## Traceability

| Requisito | Tarefa(s) |
| --- | --- |
| SONARSQD-01 | T1 |
| SONARSQD-02, 03 | T2 |
| SONARSQD-04 | T3, T4, T5 |
| SONARSQD-05 | T4 |
| SONARSQD-06 | T6 |
| SONARSQD-07 | T7 |
| SONARSQD-08 | T8 |
| SONARSQD-09 | T9 |
| SONARSQD-10 | T12 |
| SONARSQD-11, 12 | T9 |
| SONARSQD-13 | T10 |
| SONARSQD-14 | T11 |
| SONARSQD-15 | T13 |
| SONARSQD-16 | T12 |
| SONARSQD-17 | T14 |

**Cobertura: 17 de 17 requisitos mapeados. Nenhum órfão.**
