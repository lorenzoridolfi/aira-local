# Sonar local para o `api-ai-squad` — Especificação

**Feature:** `sonar-local-api-ai-squad`
**Data:** 2026-07-30
**Decisões de contexto:** [`context.md`](context.md) (D1–D4, todas respondidas pelo usuário)
**Tamanho:** Large — 8 arquivos em 4 camadas (properties novo, compose, `sonar-local.mjs`,
tooling de venv/cobertura do app, `package.json` × 2, `.gitignore`, README).
**Sem `design.md`:** não há decisão arquitetural aberta. A topologia é a que já está no ar
(`sonar-local-docker-compose`) e as 4 decisões que restavam foram fechadas no `context.md`.
**Com `tasks.md`:** o levantamento inline passa de 5 passos e tem dependências reais
(cobertura → properties → scanner → script), então a fase Tasks **não** pode ser pulada.

---

## Problem Statement

O SonarQube local já mede o `apps/web`, mas o `api-ai-squad` — **13.432 linhas de Python em
`src/`**, o motor que executa os times de agentes — nunca passou por análise estática **em lugar
nenhum**: não há `sonar-project.properties` para ele, o buildspec que roda o scanner é o do
CodeBuild `FRONTEND`, e a stack local está amarrada a `apps/web` em três pontos do código.

É o serviço com o histórico mais acidentado do monorepo (rewrite completo do motor, migração
SQLite→RDS, corpus movido para o banco, ~28 envs `fail-loud`, 22 falhas ambientais na suíte) e é
justamente onde ninguém tem um número: nem cobertura, nem hotspot, nem duplicação, nem
complexidade. Toda decisão de qualidade nele hoje é feita por leitura.

---

## Goals

- [ ] Analisar o `api-ai-squad` no SonarQube local **com um comando**, sem VPN, sem scanner
      instalado no host e sem tocar na análise do `apps/web`
- [ ] A cobertura Python **chegar ao painel** — `line_coverage` diferente de 0,0% e coerente com o
      `pytest-cov` do terminal (o valor em si é o retrato; o requisito é que não seja falso)
- [ ] Acrescentar um 3º alvo depois custar **~5 linhas**, não um redesenho
- [ ] `pnpm sonar:scan`, `pnpm sonar:gate` e `pnpm sonar:status` continuarem se comportando
      **exatamente** como hoje quando invocados sem argumento
- [ ] Deixar `pnpm --filter api-ai-squad test` **executável em máquina limpa** — hoje não é
      (D2 do `context.md`)

---

## Out of Scope

| Item | Razão |
| --- | --- |
| Quality gate espelhado para o projeto Python | **D1.** As 16 condições foram medidas no projeto FRONTEND do `sonarlab`; não há evidência de que o remoto as cobra das APIs Python, e não é conferível nesta sessão (VPN + secret `sonar/auth` negado). Um ❌ inventado por nós não reprova nada. |
| As outras 4 APIs Python (`api-app`, `api-auth`, `api-gateway`, `api-personas-*`) | **D3.** Vale o argumento original do D4 de `sonar-local-docker-compose`: retrato novo sem dono. O registro de alvos deixa cada uma barata quando alguém pedir. |
| **Corrigir** qualquer issue que a análise revelar | Esta spec entrega o instrumento e a **linha de base**. Corrigir é a onda seguinte, priorizada pelo que o retrato mostrar. |
| Publicar a análise no `sonarlab.mjv.com.br` / criar projeto remoto | Mesma razão da spec anterior: o local é banco de provas, e publicar dali confundiria a série do painel oficial. Além disso o acesso é bloqueado. |
| Fazer a suíte do `api-ai-squad` passar (22 falhas ambientais) | Falhas de ambiente (corpus do skill ausente), documentadas em `project_api_ai_squad_suite_22_falhas_ambientais`. O Sonar mede cobertura, não o resultado da suíte. |
| Linter/formatter Python versionado (`ruff.toml`, `pyproject.toml`) | O app não tem nenhum hoje. Introduzir ferramenta de estilo é outro assunto, com outro efeito no diff. |
| `alembic/`, `scripts/*.py` e `crew_data/` como `sonar.sources` | Paridade de convenção com o front (`sonar.sources=src`). Migrações são código de uma passada; entrariam como ruído numa linha de base que ainda não existe. Registrado como ideia diferida. |
| `sonar.qualitygate.wait` / git hook local | Contradiria o D3 da spec `sonar-quality-gate-conditions`, que removeu o portão até o fim da onda 2. |

---

## User Stories

### P1-A: Cobertura Python gerável e instalável ⭐ MVP

**User Story:** Como dev do `api-ai-squad`, quero um comando que gere o relatório de cobertura da
suíte, para que exista o insumo que o Sonar consome — e para que ele funcione em máquina limpa,
não só na minha.

**Why P1:** é a **dependência de tudo**. Sem `coverage.xml` a análise publica 0,0% em silêncio
(D2), e sem consertar o `ensureVenv` o `pytest-cov` não se instala em **nenhuma** máquina — nem
nesta (medido: `requirements-dev.txt` não é lido por nada e o `ensureVenv` faz early-return).

**Acceptance Criteria:**

1. WHEN eu rodo `pnpm --filter api-ai-squad run test:coverage` THEN o sistema SHALL executar a
   suíte pelo Python do `.venv` e SHALL gravar `apps/api-ai-squad/coverage.xml` no formato
   Cobertura, medindo `src/`
2. WHEN o `.venv` já existe mas os arquivos de requisitos mudaram desde a sua criação THEN o
   `ensureVenv()` SHALL reinstalar as dependências — hoje ele faz `return` e o venv nunca recebe
   pacote novo (`venv-utils.mjs:31`)
3. WHEN o `ensureVenv()` cria ou atualiza o venv THEN ele SHALL instalar `requirements-dev.txt`
   quando o arquivo existir — hoje instala **só** `requirements.txt`, que **não contém `pytest`**,
   e por isso a suíte não roda em máquina limpa
4. WHEN a suíte falha (as 22 falhas ambientais conhecidas) mas o `coverage.xml` é gravado e é
   **novo** THEN o comando SHALL avisar e concluir com sucesso — o Sonar mede cobertura, não o
   resultado da suíte
5. WHEN a suíte falha **e** nenhum `coverage.xml` novo é gerado THEN o comando SHALL falhar com
   mensagem dizendo isso
6. WHEN o `coverage.xml` é gerado THEN ele SHALL estar ignorado pelo git — `.gitignore:10` ignora
   a pasta `coverage/`, **não** o arquivo
7. WHEN eu rodo `pnpm --filter api-ai-squad test` (comando existente) THEN o comportamento SHALL
   permanecer o mesmo de hoje, exceto pelo venv agora completo

**Independent Test:** `rm -rf apps/api-ai-squad/.venv && pnpm --filter api-ai-squad run
test:coverage` termina com `coverage.xml` no disco e um total de cobertura no terminal, numa
máquina onde `pytest` nunca foi instalado à mão.

---

### P1-B: Análise do `api-ai-squad` por um comando ⭐ MVP

**User Story:** Como dev, quero rodar `pnpm sonar:scan --target=api-ai-squad --coverage` e ver o
projeto Python no painel local, para ter o primeiro número de qualidade deste serviço.

**Why P1:** é a entrega. Sem isto o P1-A é só um relatório de cobertura sem leitor.

**Acceptance Criteria:**

1. WHEN eu rodo o comando de análise do alvo `api-ai-squad` THEN o sistema SHALL executar o
   `sonarsource/sonar-scanner-cli` **pinado na mesma tag** já usada, com
   `apps/api-ai-squad` montado, e SHALL concluir com `EXECUTION SUCCESS`
2. WHEN a análise conclui THEN o projeto `Aira-Platform-Dev-Api-Ai-Squad` SHALL existir no Sonar
   local com `ncloc`, `line_coverage`, `duplicated_lines_density` e `software_quality_high_issues`
   preenchidos
3. WHEN a análise roda THEN ela SHALL usar um `apps/api-ai-squad/sonar-project.properties`
   **versionado** com `sonar.sources=src`, `sonar.tests=tests`, `sonar.python.version=3.13` e
   `sonar.python.coverage.reportPaths=coverage.xml`
4. WHEN os 66 arquivos `test_*.py` são analisados THEN eles SHALL ser classificados como **teste**
   (via `sonar.tests`), não como código de produção — no front, arquivos de teste contados como
   produção respondiam por 8 dos 28 hotspots
5. WHEN `apps/api-ai-squad/coverage.xml` não existe THEN o comando SHALL **falhar antes de
   analisar**, dizendo como gerá-lo — em vez de publicar 0,0% em silêncio
6. WHEN a análise publica THEN `line_coverage` SHALL ser **diferente de 0,0%** e SHALL estar a
   ≤ 2 pp do total de linhas reportado pelo `pytest-cov` no terminal
   ⚠️ O critério é `line_coverage`, **não** `coverage`: o campo `coverage` do Sonar mistura linhas
   e condições e por isso **nunca** bate com o total do relatório de cobertura — lição corrigida à
   mão na spec anterior (`sonar-local-docker-compose/spec.md:202-209`). Comparar o errado levaria à
   conclusão falsa de que o `coverage.xml` não chegou.
7. WHEN o SonarQube local não está `UP` THEN o comando SHALL falhar dizendo para rodar
   `pnpm sonar:up` — não com timeout de rede cru
8. WHEN o scanner roda THEN ele SHALL reusar o token de `.sonar-local/token` (token é por
   instância, não por projeto) e SHALL receber `-Dsonar.scm.disabled=true`, como o alvo `web`

**Independent Test:**
`curl -s -u <token>: 'localhost:9000/api/measures/component?component=Aira-Platform-Dev-Api-Ai-Squad&metricKeys=ncloc,line_coverage,duplicated_lines_density'`
devolve os três valores, com `ncloc` na ordem das 13.432 linhas de `src/` e `line_coverage` ≠ 0.

---

### P1-C: Registro de alvos sem regressão no `apps/web` ⭐ MVP

**User Story:** Como mantenedor do `sonar-local.mjs`, quero que os alvos sejam uma tabela de dados
e não código duplicado, para que o 3º alvo custe 5 linhas e para que o `apps/web` não quebre.

**Why P1:** o `sonar-local.mjs` é o único caminho de análise do repositório. Uma regressão nele
apaga a capacidade que a spec anterior entregou.

**Acceptance Criteria:**

1. WHEN eu rodo `pnpm sonar:scan` **sem argumento** THEN o alvo SHALL ser `web` e o comportamento
   SHALL ser byte a byte o de hoje (mesmo serviço, mesmo `properties`, mesma checagem de `lcov`)
2. WHEN eu passo `--target=api-ai-squad` THEN o script SHALL usar o serviço de scanner, o arquivo
   de cobertura e o comando de cobertura **daquele** alvo, lidos de um registro único
3. WHEN eu passo um alvo inexistente THEN o script SHALL falhar listando os alvos válidos
4. WHEN eu rodo `pnpm sonar:up` THEN ele SHALL continuar espelhando o gate **apenas** para
   `Aira-Platform-Dev-Frontend` (D1) — nenhum gate é atribuído ao projeto Python
5. WHEN eu rodo `pnpm sonar:status` sem argumento THEN o placar SHALL ser o do front, como hoje;
   WHEN eu passo `--target=api-ai-squad` THEN o comando SHALL informar que o alvo **não tem gate
   espelhado** (D1) e mostrar as métricas do projeto, em vez de imprimir 16 condições vazias
6. WHEN eu rodo `pnpm sonar:down` ou `pnpm sonar:reset` THEN os serviços e volumes tocados SHALL
   continuar **nomeados um a um** — incluindo o novo serviço de scanner. `docker compose down` sem
   nomes opera no **projeto inteiro** e levaria postgres, redis, ministack e mailhog
7. WHEN o novo serviço entra no compose THEN ele SHALL estar no profile `sonar-scan`, e
   `docker compose up -d` sem profile SHALL continuar subindo **exatamente** 4 serviços

**Independent Test:** `git stash` do novo `properties` + `pnpm sonar:scan --coverage` reproduz a
análise do front inalterada; `docker compose config -q` passa; `docker compose ps --services` sem
profile lista 4 nomes.

---

### P2: Ergonomia e documentação

**User Story:** Como dev que não montou isso, quero descobrir pelo README que existe análise do
`api-ai-squad` e o que os números **não** significam.

**Why P2:** o P1 já é usável por quem escreveu. Isto é o que evita o número ser citado errado —
risco concreto: dois projetos, dois hosts e um gate que vale só para um deles.

**Acceptance Criteria:**

1. WHEN eu leio o README THEN SHALL estar documentado o comando de análise do `api-ai-squad` e o
   `projectKey` local
2. WHEN eu leio o README THEN SHALL estar dito explicitamente que o projeto Python **não tem
   quality gate espelhado** (D1) e que nenhum veredito ✅/❌ vale para ele
3. WHEN eu leio o README THEN SHALL haver um bloco dizendo que a suíte tem **22 falhas
   ambientais pré-existentes** e que a análise segue mesmo assim, com o porquê
4. WHEN a primeira análise conclui THEN a linha de base (`ncloc`, `line_coverage`, high/medium
   issues, hotspots, duplicação) SHALL ser registrada nesta spec, com data e host

**Independent Test:** um dev que nunca viu a feature analisa o `api-ai-squad` lendo só o README.

---

### P3: Ideias diferidas registradas

**Acceptance Criteria:**

1. WHEN a entrega fecha THEN SHALL haver em `STATE.md` (Deferred) o registro de: (a) incluir
   `alembic/` e `scripts/*.py` em `sonar.sources`; (b) ligar as outras 4 APIs Python ao registro
   de alvos; (c) conferir no `sonarlab` se existe projeto remoto para o `api-ai-squad` quando
   houver VPN e token de usuário

---

## Edge Cases

- WHEN o `.venv` do `api-ai-squad` já existe (caso desta máquina) THEN `ensureVenv()` faz
  early-return e o `pytest-cov` **nunca** é instalado → sintoma é
  `pytest: error: unrecognized arguments: --cov`, que não aponta para a causa. **É o motivo pelo
  qual o AC2 do P1-A é requisito.**
- WHEN o `coverage.xml` é gerado com caminhos **absolutos do host** (`<source>` do formato
  Cobertura) THEN o sensor Python do Sonar pode não casar os arquivos dentro do container, onde a
  raiz é `/usr/src` → cobertura publicada como 0,0% **com o arquivo presente**. Mitigação: rodar a
  cobertura com o wd na pasta do app e caminhos relativos (`src/…`); a **prova** é o AC6 do P1-B
  (`line_coverage` ≠ 0), não a existência do arquivo
- WHEN o mount `./apps/api-ai-squad` inclui `.venv/` (centenas de MB de terceiros), `crew_data/`,
  `__pycache__/` e `.pytest_cache/` THEN o custo é de I/O do bind mount no macOS, não de análise —
  `sonar.sources=src` limita a indexação. Verificação: a linha `Indexing files...` do log deve
  reportar ~108 arquivos (42 + 66), não milhares. Se reportar milhares, faltou exclusão
- WHEN `src/__pycache__/` está presente THEN `.pyc` não é analisado, mas a exclusão explícita
  evita ruído no índice
- WHEN a suíte é executada **sem** as envs do `conftest.py` THEN o serviço é `fail-loud` por
  design (~28 envs, spec "nada default") e a coleta quebra antes de qualquer teste → a cobertura
  SHALL ser gerada pelo mesmo caminho do `pnpm test` já existente, que carrega o `conftest`
- WHEN alguém roda a suíte com `-m pg` e `AWS_SECRET_ARN` preenchido THEN o secret **vence** o
  `AI_SQUAD_TEST_DB` e o fixture aponta para o **RDS de dev**, onde ele faz
  `DROP SCHEMA crew CASCADE` → o comando de cobertura SHALL rodar a suíte default (sem `-m pg`),
  como o `scripts/test.mjs` de hoje. **Nunca** acrescentar `-m pg` ao caminho de cobertura
- WHEN dois projetos existem no mesmo painel local THEN citar "o Sonar diz X" fica ambíguo →
  nenhum número entra em documento sem dizer **projeto e host** (P2/AC4)
- WHEN o gate default do servidor reprovar o projeto Python THEN esse ❌ **não** é o veredito da
  MJV (D1) → o README diz isso (P2/AC2)
- WHEN o `sonar.python.version=3.13` não for aceito por esta build do analisador THEN o scanner
  avisa e cai para o default → o AC3 do P1-B é verificado pelo **log**, não presumido

---

## Requirement Traceability

| ID | História | Fase | Status |
| --- | --- | --- | --- |
| SONARSQD-01 | P1-A: `pytest-cov` em `requirements-dev.txt` | Execute | **Verified** |
| SONARSQD-02 | P1-A: `ensureVenv()` instala `requirements-dev.txt` | Execute | **Verified** |
| SONARSQD-03 | P1-A: `ensureVenv()` reinstala quando os requisitos mudam | Execute | **Verified** |
| SONARSQD-04 | P1-A: script `test:coverage` gerando `coverage.xml` (Cobertura, `src/`) | Execute | **Verified** |
| SONARSQD-05 | P1-A: tolerância às 22 falhas + falha se o relatório não é novo | Execute | **Verified** |
| SONARSQD-06 | P1-A: `coverage.xml` no `.gitignore` | Execute | **Verified** |
| SONARSQD-07 | P1-B: `apps/api-ai-squad/sonar-project.properties` versionado | Execute | **Verified** |
| SONARSQD-08 | P1-B: serviço de scanner do alvo no profile `sonar-scan` | Execute | **Verified** |
| SONARSQD-09 | P1-B: guarda de `coverage.xml` ausente antes de analisar | Execute | **Verified** |
| SONARSQD-10 | P1-B: verificação de que a cobertura chegou (`line_coverage` ≠ 0) | Execute | **Verified** |
| SONARSQD-11 | P1-C: registro de alvos no `sonar-local.mjs` + `--target` | Execute | **Verified** |
| SONARSQD-12 | P1-C: `web` como default — zero regressão no caminho atual | Execute | **Verified** |
| SONARSQD-13 | P1-C: `gate` continua só no front; `status` diz "sem gate" no alvo Python | Execute | **Verified** |
| SONARSQD-14 | P1-C: `down`/`reset` nomeiam o novo serviço | Execute | **Verified** |
| SONARSQD-15 | P2: README (comando, `projectKey`, ausência de gate, 22 falhas) | Execute | **Verified** |
| SONARSQD-16 | P2: linha de base registrada nesta spec | Execute | **Verified** |
| SONARSQD-17 | P3: ideias diferidas em `STATE.md` | Execute | **Verified** |

**Coverage:** 17 de 17 requisitos **Verified** (2026-07-30). Execução, desvios e notas de
verificação em [`tasks.md`](tasks.md).

---

## Success Criteria

- [x] `pnpm sonar:up && pnpm sonar:scan --target=api-ai-squad --coverage` termina com
      `EXECUTION SUCCESS` e análise publicada ✅ (2026-07-30)
- [x] **A cobertura chegou:** `line_coverage` = **85,3%** contra **85%** do `pytest-cov`
      (0,3 pp, dentro dos 2 pp) ✅
- [x] `rm -rf apps/api-ai-squad/.venv && pnpm --filter api-ai-squad run test:coverage` funciona do
      zero ✅ — **mas exigiu correção não prevista**: `python3` nesta máquina é 3.14.3 e o serviço
      não instala nele (`pydantic-core` sem wheel). Ver "Achados da execução" abaixo
- [x] **Zero regressão no `apps/web`:** as 5 métricas do front (`ncloc` 67.725, `coverage` 53,5,
      `line_coverage` 56,3, duplicação 1,2, high 0) ficaram **idênticas** depois de reanalisar pelo
      caminho refatorado; `apps/web/sonar-project.properties` byte a byte igual
      (`git diff --exit-code`) ✅
- [x] `docker compose config -q` passa; `docker compose config --services` sem profile lista
      exatamente 4 ✅
- [x] Nenhum segredo novo versionado; `coverage.xml`, `.coverage` e `.scannerwork/` fora do git ✅
- [x] Linha de base registrada abaixo ✅

### Linha de base — `Aira-Platform-Dev-Api-Ai-Squad`

Medida em **2026-07-30**, host `http://localhost:9000` (instância local), **sem gate espelhado**
(D1). Primeiro número de qualidade que este serviço já teve.

| Métrica | Valor | Observação |
| --- | ---: | --- |
| `ncloc` | **9.684** | 113 arquivos analisados (108 `.py` + 5 `.yaml`). Os 13.432 que eu previa eram linhas de arquivo, não `ncloc` — a diferença é comentário e linha em branco, e este código é denso em comentário PT-BR |
| `line_coverage` | **85,3%** | contra 85% do `pytest-cov` (3.665 statements, 537 missed) |
| `coverage` | **85,3%** | **igual** ao `line_coverage` aqui, ao contrário do front: o `pytest-cov` roda sem `--cov-branch`, então não há cobertura de condição para entrar na fórmula |
| `software_quality_high_issues` | **63** | |
| `software_quality_medium_issues` | **11** | |
| security hotspots | **1** | |
| `duplicated_lines_density` | **0,0%** | |
| complexidade cognitiva (total) | **1.027** | piores arquivos: `src/llm/provider.py` **172**, `src/engine/runner.py` 120, `src/engine/deliverable.py` 104, `src/corpus/parser.py` 85, `src/routes/sessions.py` 82 |

Comparação com o front (mesmo host, mesma build de servidor), para leitura de escala: o
`api-ai-squad` tem **1/7 do `ncloc`**, **1,5× a cobertura de linha** (85,3% × 56,3%) e **63 issues
HIGH contra 0** — o front passou por duas ondas de correção de HIGH; este serviço, por nenhuma.

---

## Achados da execução

Três coisas que a execução mediu e a spec não previa:

1. **`python3` desta máquina é 3.14.3 e o serviço não instala nele.** O gate de venv limpo (T5)
   pegou: o shim `python3.13` do pyenv sai 127 quando 3.13 não é a versão ativa, então
   `findSystemPython` caía no `python3` e o `pip install` morria compilando `pydantic-core` do
   zero — 131 linhas de erro de Rust que não apontam para a causa. Corrigido com `.python-version`
   = 3.13.12 + validação de versão que **falha alto**. Sem isso o objetivo "executável em máquina
   limpa" era inalcançável.
2. **`sonar.exclusions` não alcança arquivo de teste.** A primeira análise indexou 185 arquivos
   quando as fontes reais são 113: os 72 extras eram `.pyc` de `tests/__pycache__/`. A exclusão do
   lado de teste é a propriedade **separada** `sonar.test.exclusions`. As métricas não mudaram
   depois da correção — os `.pyc` sujavam o índice, não o número.
3. **Não existe configuração de coverage.py que gere `filename="src/config.py"`.** O escritor de
   XML sempre fatora a raiz comum dos arquivos medidos para `<sources>`; a variante
   `source = .` + `include = src/*` produz resultado byte a byte igual. O requisito verificável
   passou a ser "`<source>` é relativo" (não absoluto do host), e a prova de que a cobertura chegou
   é `line_coverage` ≠ 0.
