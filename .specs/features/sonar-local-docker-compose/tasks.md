# SonarQube local no docker-compose — Tasks

**Spec:** [`spec.md`](spec.md) · **Contexto/decisões:** [`context.md`](context.md)
**Status:** ✅ **Done — 12 de 12 concluídas** (2026-07-29)

| Tarefa | Status | Commit |
| --- | --- | --- |
| T1 `sonar-db` | ✅ | `9a18752a` |
| T2 `sonar-sysctl` | ✅ | `763595f5` |
| T3 `sonarqube` 26.2 | ✅ | `324de427` |
| T4 `sonar-scanner` | ✅ `EXECUTION SUCCESS`, análise publicada | `89aac7b8` |
| T5 `.gitignore` | ✅ (executada **antes** da T4: sem ela o arquivo de token nasceria rastreável) | `ec2dd9fb` |
| T6 `up` | ✅ 4 caminhos provados | `2b513fb0` + `c80f62a1` |
| T7 token | ✅ geração automática **e** caminho de falha provados. **Desvio de spec:** não troca a senha do admin | `994e820f` |
| T8 `scan` | ✅ guardas + análise real | `63ee7b48` + `f37032db` |
| T9 `reset` | ✅ cancelamento **e** destruição provados | `f54447ad` |
| T10 `package.json` | ✅ | `a173a1dd` |
| T11 README | ✅ | `9c12ff8f` |
| T12 UAT | ✅ toda diferença local × remoto explicada (ver `spec.md`) | — |

## Achados da execução que mudaram o código ou a spec

**1. `docker compose up`/`down` sem nome de serviço opera no PROJETO inteiro** (`c80f62a1`).
`--profile sonar` não restringe: `sonar:up` subia a stack da aplicação e `sonar:down` a derrubava.
Contrariava o "zero impacto" da spec. Só apareceu porque a T10 testou o encanamento do `pnpm` em
vez de confiar no YAML.

**2. Falha da suíte abortava a análise** (`f37032db`). A suíte do `apps/web` é **intermitente** —
uma execução deu 4 falhas / 784 passando, a seguinte deu zero. Como o v8 grava o relatório mesmo
com teste falhando, abortar tornava a ferramenta inutilizável no repositório. Agora avisa e segue,
**mas só com `lcov.info` novo** (comparação de `mtime`): analisar com lcov velho publicaria um
número que descreve outro código.

**3. A suposição da T7 sobre a senha do admin era falsa — a favor do desvio.** A spec previa que o
script trocasse `admin/admin` para poder gerar o token. Verificado em instância virgem: o
SonarQube 26.2 **gera token normalmente com a senha default**. A troca era desnecessária, e o
desvio (não mexer na senha do usuário) ficou justificado por dois motivos em vez de um.

**4. O critério de aceite de cobertura estava errado — corrigido em `spec.md`.** O campo `coverage`
do Sonar não é cobertura de linha: é `(linhas+condições cobertas)/(linhas+condições)`, provado pela
API (37,3%). Comparar com o `Lines` do vitest (41,03%) levaria à conclusão falsa de que o `lcov`
não chegou. O comparável é `line_coverage` = 40,6%.

**5. O `.scannerwork` NÃO é criado por este setup.** A premissa da T5 estava errada: a imagem
`sonar-scanner-cli:12.1` não escreve `.scannerwork` em `/usr/src` (conferido dentro do container).
A entrada no `.gitignore` **fica** como guarda — quem rodar o `sonar-scanner` nativo no host, como
faz o buildspec do CI, cria o diretório —, mas não é ela que mantém a árvore limpa aqui.

**Correção de gate:** o gate `format` como especificado era inalcançável.
`docker-compose.yml` e `README.md` **já falhavam** `prettier --check` na baseline (provado
com `git stash`). Critério real aplicado: minhas linhas seguem o estilo do arquivo e não
introduzem classe nova de divergência — conferido linha a linha. Arquivos novos
(`sonar-local.mjs`) e `package.json` passam limpos.

**Bug encontrado na verificação e corrigido** (`c80f62a1`): `docker compose up`/`down` sem
nome de serviço operam no **projeto inteiro** — `sonar:up` subia a stack da aplicação e
`sonar:down` a derrubava. Contrariava o "zero impacto" da spec. Só apareceu porque a T10
verificou o encanamento de verdade em vez de confiar no YAML.

**Correção de gate:** o gate `format` como especificado era inalcançável.
`docker-compose.yml` e `README.md` **já falhavam** `prettier --check` na baseline (provado
com `git stash`). Critério real aplicado: minhas linhas seguem o estilo do arquivo e não
introduzem classe nova de divergência — conferido linha a linha. Arquivos novos
(`sonar-local.mjs`) e `package.json` passam limpos.
**Design:** sem `design.md` próprio. A topologia é a do exemplo oficial do SonarSource; o YAML
concreto de cada serviço está inline nas tarefas abaixo.

---

## Nota sobre testes e gates

A **Test Coverage Matrix** de `.specs/codebase/TESTING.md` não tem camada para infraestrutura
local (`docker-compose.yml`, `scripts/dev/*.mjs`) — nenhuma linha cobre esses caminhos. Portanto
`Tests: none` aqui é o que a matriz diz, **não** adiamento de teste. Em troca, cada tarefa tem
**verificação empírica obrigatória**: comando executado + saída esperada. Nenhuma tarefa fecha por
inspeção visual do YAML.

Gates usados:

| Gate | Comando | Aplica a |
| --- | --- | --- |
| `compose` | `docker compose config -q` | toda tarefa que edita `docker-compose.yml` |
| `format` | `npx prettier --check docker-compose.yml package.json` | idem + `package.json` |
| `boot` | `docker compose --profile sonar up -d` + polling de `/api/system/status` | T3 em diante |
| `regressão` | `docker compose up -d && docker compose ps --services` → **4 nomes** | T3, T4, T12 |

**Sem tarefas `[P]`.** São 12 tarefas pequenas em 3 arquivos, sendo que 4 delas editam o **mesmo**
`docker-compose.yml` e 4 o **mesmo** `sonar-local.mjs`. Paralelizar aqui só criaria risco de
sobrescrita — a lição de [[feedback_parallel_agents_git_stash]] vale exatamente para este formato.
Execução sequencial, um sub-agente por vez.

**Tools:** MCP `NONE` e Skill `NONE` em todas as tarefas. Nenhum MCP disponível na sessão cobre
Docker/compose (o `cdk-mcp` é CloudFormation/CDK); as skills instaladas de código não se aplicam a
infra local. Se quiser outra atribuição, é o momento de dizer.

---

## Execution Plan

### Fase 1 — Compose (sequencial, mesmo arquivo)

```
T1 (sonar-db) ──┐
                ├──→ T3 (sonarqube) ──→ T4 (sonar-scanner) ──→ T5 (.gitignore)
T2 (sysctl) ────┘
```

### Fase 2 — Script (sequencial, mesmo arquivo)

```
T5 ──→ T6 (up) ──→ T7 (token) ──→ T8 (scan) ──→ T9 (reset)
```

### Fase 3 — Superfície e UAT (sequencial)

```
T9 ──→ T10 (package.json) ──→ T11 (README) ──→ T12 (UAT ponta a ponta)
```

---

## Task Breakdown

### T1: Serviço `sonar-db` no compose

**What:** Postgres dedicado ao SonarQube, sob profile, sem porta publicada.
**Where:** `docker-compose.yml` (adicionar serviço + volume `sonar-db-data`)
**Depends on:** None
**Reuses:** o healthcheck do serviço `postgres` existente (`docker-compose.yml:14-21`) — mesmo
formato `pg_isready -U … -d … -h localhost`, inclusive o `$$` de escape do compose.
**Requirement:** SONARLOC-02

**Tools:** MCP: NONE · Skill: NONE

**Alvo:**

```yaml
  sonar-db:
    image: postgres:17-alpine
    container_name: aira-sonar-db
    profiles: [sonar]
    environment:
      POSTGRES_USER: sonar
      POSTGRES_PASSWORD: sonar
      POSTGRES_DB: sonar
    # SEM ports: — o banco do Sonar só é acessado de dentro da rede aira.
    # Publicar traria conflito com o 5432 do aira-postgres sem nenhum ganho.
    volumes:
      - sonar-db-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB} -h localhost']
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 30s
    restart: unless-stopped
    networks: [aira]
```

> `postgres:17` é a versão usada pelo exemplo oficial do SonarSource para a Community Build atual
> — por isso 17, e não o `pg16` do `aira-postgres`. O caminho do volume é
> `/var/lib/postgresql/data` (e não `/var/lib/postgresql`, como no exemplo oficial) para casar com
> a convenção do serviço `postgres` deste repositório.

**Done when:**

- [ ] Serviço e volume declarados, com o comentário explicando a ausência de `ports`
- [ ] `docker compose config -q` sem erro
- [ ] `docker compose --profile sonar up -d sonar-db` deixa o container `(healthy)`
- [ ] `docker compose ps --services` **sem** profile continua listando 4 nomes

**Tests:** none (sem camada na matriz) · **Gate:** compose + format

**Verify:**

```bash
docker compose --profile sonar up -d sonar-db
docker compose ps sonar-db          # espera: (healthy)
docker compose exec sonar-db psql -U sonar -d sonar -c 'select 1'   # espera: 1 linha
```

**Commit:** `chore(sonar): banco dedicado sonar-db no compose sob profile`

---

### T2: Serviço `sonar-sysctl` (eleva `vm.max_map_count`)

**What:** container efêmero e privilegiado que sobe `vm.max_map_count` para 524288 na VM do
Docker antes de o SonarQube iniciar.
**Where:** `docker-compose.yml`
**Depends on:** None
**Reuses:** nada — padrão novo no repositório.
**Requirement:** SONARLOC-03

**Tools:** MCP: NONE · Skill: NONE

**Por que existe (medido, não suposto):** a VM do Docker desta máquina está em
`vm.max_map_count = 262144`; o Elasticsearch embutido no SonarQube 26.x exige **524288**. Um
`docker run --rm --privileged busybox sysctl -w …` foi executado nesta sessão e o valor **persistiu
para um container seguinte sem privilégio** — a VM é compartilhada. Como o valor volta ao default
quando a VM reinicia, o serviço roda em **todo** `up` do profile.

**Alvo:**

```yaml
  sonar-sysctl:
    image: busybox:1.37
    container_name: aira-sonar-sysctl
    profiles: [sonar]
    # vm.max_map_count NÃO é namespaced por container: não dá para setá-lo via `sysctls:`
    # no serviço do SonarQube. Este container escreve no kernel da VM compartilhada do
    # Docker e sai. É o ÚNICO lugar com privileged nesta stack.
    privileged: true
    command: ['sh', '-c', 'sysctl -w vm.max_map_count=524288']
    restart: 'no'
    network_mode: none
```

**Done when:**

- [ ] Serviço declarado com o comentário justificando `privileged`
- [ ] `docker compose --profile sonar run --rm sonar-sysctl` sai com código 0
- [ ] Depois de rodar, um container **sem** privilégio lê 524288
- [ ] `docker compose config -q` sem erro

**Tests:** none · **Gate:** compose + format

**Verify:**

```bash
docker compose --profile sonar up sonar-sysctl
docker run --rm busybox sysctl vm.max_map_count   # espera: vm.max_map_count = 524288
```

**Commit:** `chore(sonar): eleva vm.max_map_count antes do boot do SonarQube`

---

### T3: Serviço `sonarqube` (26.2 Community)

**What:** o servidor, em paridade de versão com o `sonarlab` remoto, com healthcheck real.
**Where:** `docker-compose.yml` (+ volumes `sonarqube-data|extensions|logs|temp`)
**Depends on:** T1, T2
**Reuses:** topologia do exemplo oficial `SonarSource/docker-sonarqube`
(`example-compose-files/sq-with-postgres`); estilo de healthcheck comentado do serviço `ministack`.
**Requirement:** SONARLOC-01, SONARLOC-04

**Tools:** MCP: NONE · Skill: NONE

**Alvo:**

```yaml
  sonarqube:
    # Paridade EXATA com o sonarlab.mjv.com.br (SonarQube 26.2): mesma versão = mesmo
    # conjunto de regras, então o placar local é comparável ao do painel oficial.
    image: sonarqube:26.2.0.119303-community
    container_name: aira-sonarqube
    profiles: [sonar]
    depends_on:
      sonar-db:
        condition: service_healthy
      sonar-sysctl:
        condition: service_completed_successfully
    environment:
      SONAR_JDBC_URL: jdbc:postgresql://sonar-db:5432/sonar
      SONAR_JDBC_USERNAME: sonar
      SONAR_JDBC_PASSWORD: sonar
    ports:
      - '9000:9000'
    volumes:
      - sonarqube-data:/opt/sonarqube/data
      - sonarqube-extensions:/opt/sonarqube/extensions
      - sonarqube-logs:/opt/sonarqube/logs
      - sonarqube-temp:/opt/sonarqube/temp
    tmpfs:
      - /tmp:size=256M,mode=1777
    ulimits:
      nofile:
        soft: 131072
        hard: 131072
    healthcheck:
      # ⚠️ decidir com base em MEDIÇÃO, não em suposição — ver Done when.
      test: ['CMD-SHELL', '<curl|wget|outro> http://localhost:9000/api/system/status | grep -q ''"status":"UP"''']
      interval: 15s
      timeout: 10s
      retries: 20
      start_period: 120s
    restart: unless-stopped
    networks: [aira]
```

**Armadilha a medir antes de fechar a tarefa:** a imagem pode não trazer `curl` **nem** `wget` — é
exatamente o que já aconteceu com o `ministack` neste mesmo arquivo (o comentário em
`docker-compose.yml:31-33` registra o falso `unhealthy`). Rodar
`docker run --rm --entrypoint sh sonarqube:26.2.0.119303-community -c 'command -v curl wget'` e
escolher o binário que existe; se nenhum existir, usar o fallback do bash
(`exec 3<>/dev/tcp/localhost/9000`) ou o `sonar-scanner` como prova externa — e **comentar a
escolha**, como manda o padrão do arquivo.

**Fallback declarado:** o exemplo oficial usa `read_only: true`. Não entra nesta tarefa para não
somar duas variáveis novas no mesmo boot; se depois quisermos endurecer, é mudança de uma linha.

**Done when:**

- [ ] Serviço + 4 volumes declarados
- [ ] O binário do healthcheck foi **verificado dentro da imagem** e a escolha está comentada
- [ ] `docker compose --profile sonar up -d` deixa `aira-sonarqube` `(healthy)` em ≤ 5 min
- [ ] `curl -s localhost:9000/api/system/status` → `{"id":…,"version":"26.2…","status":"UP"}`
- [ ] **Não-regressão:** `docker compose up -d` (sem profile) → `docker compose ps --services`
      lista exatamente `postgres`, `ministack`, `redis`, `mailhog`
- [ ] `docker volume ls | grep postgres-data` continua existindo, com o `aira_app` intacto
- [ ] `docker compose config -q` sem erro

**Tests:** none · **Gate:** compose + format + boot + regressão

**Verify:**

```bash
docker compose --profile sonar up -d
until curl -sf localhost:9000/api/system/status | grep -q '"status":"UP"'; do sleep 5; done
curl -s localhost:9000/api/system/status
docker compose exec postgres psql -U aira -d aira_app -c '\dt' | head -3   # app intacta
```

**Commit:** `feat(sonar): SonarQube 26.2 Community local sob profile no compose`

---

### T4: Serviço `sonar-scanner` containerizado

**What:** serviço one-shot que roda o `sonar-scanner-cli` sobre `apps/web`.
**Where:** `docker-compose.yml` (+ volume `sonar-scanner-cache`)
**Depends on:** T3
**Reuses:** `apps/web/sonar-project.properties` (**não editar**) e as mesmas flags de CLI do
buildspec (`-Dsonar.scm.disabled=true`).
**Requirement:** SONARLOC-05

**Tools:** MCP: NONE · Skill: NONE

**Alvo:**

```yaml
  sonar-scanner:
    # Pinado: o wrapper `npm i -g sonar-scanner` do buildspec não é reproduzível entre
    # máquinas, e o brew desta não instala nada.
    image: sonarsource/sonar-scanner-cli:12.1.0.3233_8.0.1
    container_name: aira-sonar-scanner
    # Profile próprio: `--profile sonar up` NÃO deve disparar análise. Este serviço é
    # invocado por `docker compose run --rm sonar-scanner`.
    profiles: [sonar-scan]
    depends_on:
      sonarqube:
        condition: service_healthy
    environment:
      SONAR_HOST_URL: http://sonarqube:9000
      SONAR_TOKEN: ${SONAR_TOKEN:-}
    volumes:
      # wd = /usr/src: o scanner acha sozinho o sonar-project.properties versionado.
      - ./apps/web:/usr/src
      - sonar-scanner-cache:/opt/sonar-scanner/.sonar/cache
    command: ['-Dsonar.scm.disabled=true']
    networks: [aira]
```

> `SONAR_TOKEN` fica com default vazio de propósito: quem injeta é o script da T7, via
> `docker compose run -e`. O `.env` da raiz (que o compose lê automaticamente) **não** é tocado —
> ele é o env da aplicação, com 3,8 KB de configuração que não tem nada a ver com Sonar.

**Done when:**

- [ ] Serviço declarado no profile `sonar-scan` (separado de `sonar`)
- [ ] `docker compose --profile sonar up -d` **não** sobe o scanner
- [ ] Com token válido, `docker compose run --rm sonar-scanner` termina em `EXECUTION SUCCESS`
- [ ] `apps/web/sonar-project.properties` inalterado (`git diff --exit-code` nesse arquivo)
- [ ] Cache do scanner sobrevive entre execuções (2ª rodada mais rápida, sem re-download de
      plugin)

**Tests:** none · **Gate:** compose + format

**Verify:**

```bash
docker compose --profile sonar-scan run --rm -e SONAR_TOKEN=<token> sonar-scanner | tail -5
git diff --exit-code apps/web/sonar-project.properties && echo 'properties intacto'
```

**Commit:** `feat(sonar): serviço sonar-scanner containerizado para o apps/web`

---

### T5: `.scannerwork/` no `.gitignore`

**What:** ignorar o diretório de trabalho que o scanner escreve dentro de `apps/web`.
**Where:** `.gitignore`
**Depends on:** T4
**Reuses:** o bloco onde já vive `coverage/` (`.gitignore:10`)
**Requirement:** SONARLOC-08

**Tools:** MCP: NONE · Skill: NONE

**Fato:** hoje `.gitignore` ignora `coverage/` e `.env`, **não** `.scannerwork` — conferido. Sem
esta tarefa, a primeira análise deixa lixo rastreado na árvore.

**Done when:**

- [ ] `.scannerwork/` ignorado
- [ ] O arquivo do token local também ignorado (nome definido na T7)
- [ ] `git status --porcelain` limpo depois de uma análise completa

**Tests:** none · **Gate:** format

**Verify:**

```bash
docker compose --profile sonar-scan run --rm -e SONAR_TOKEN=<token> sonar-scanner >/dev/null
git status --porcelain    # espera: vazio
```

**Commit:** `chore(sonar): ignora .scannerwork e o token local`

---

### T6: `sonar-local.mjs` — comando `up`

**What:** função que sobe o profile e **espera** o status `UP` com timeout e mensagem clara.
**Where:** `scripts/dev/sonar-local.mjs` (novo)
**Depends on:** T5
**Reuses:** estilo e convenções de `scripts/dev/bootstrap-local.mjs` (Node puro, ESM, sem
dependência nova) e o padrão de polling de health já usado lá.
**Requirement:** SONARLOC-09

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] `node scripts/dev/sonar-local.mjs up` sobe o profile `sonar` e faz polling de
      `/api/system/status` até `UP`, com timeout explícito (padrão 300 s)
- [ ] Em timeout, imprime as últimas linhas de `docker compose logs sonarqube` — não só "falhou"
- [ ] Detecta porta 9000 ocupada e diz isso, em vez de repassar erro cru do Docker
- [ ] Sem dependência npm nova (o `package.json` da raiz não muda nesta tarefa)

**Tests:** none · **Gate:** format

**Verify:**

```bash
node scripts/dev/sonar-local.mjs up      # termina com "SonarQube UP em http://localhost:9000"
# e com o Sonar já no ar, rodar de novo: deve ser idempotente e rápido
```

**Commit:** `feat(sonar): script sonar-local com comando up`

---

### T7: `sonar-local.mjs` — bootstrap do token

**What:** trocar a senha inicial do admin e gerar um token de análise, gravando-o fora do git.
**Where:** `scripts/dev/sonar-local.mjs` (modificar)
**Depends on:** T6
**Reuses:** o cliente HTTP nativo do Node já usado nos scripts de `scripts/dev/`.
**Requirement:** SONARLOC-06

**Tools:** MCP: NONE · Skill: NONE

**Fluxo:** `POST /api/users/change_password` (basic auth `admin:admin`) →
`POST /api/user_tokens/generate` → grava em `.sonar-local/token` (ignorado pelo git, T5).
Se o token já existir e responder a `GET /api/authentication/validate`, reutiliza.

⚠️ **Verificar contra o servidor, não contra a memória:** os dois endpoints existem na Web API do
SonarQube, mas o comportamento exato do 26.2 com a senha default (se exige a troca antes de
liberar a API, e qual o código de retorno) **não foi testado nesta sessão**. A tarefa mede contra o
container da T3 e ajusta; se o fluxo por API não for possível, o fallback é instruir a criação do
token pela UI — documentado na T11 — em vez de simular sucesso.

**Done when:**

- [ ] Primeira execução em servidor virgem produz token válido, sem abrir a UI
- [ ] `GET /api/authentication/validate` com o token → `{"valid":true}`
- [ ] O token **não** aparece em nenhum arquivo rastreado (`git status` limpo) nem no stdout
      completo (mascarado no log)
- [ ] Segunda execução reutiliza o token, não gera um novo a cada `up`
- [ ] Se a senha do admin já foi trocada à mão (401), a mensagem diz o que fazer — sem stack trace
- [ ] O `.env` da raiz **não** é modificado (`git diff` vazio; e ele é gitignored, então conferir
      por `md5` antes/depois)

**Tests:** none · **Gate:** format

**Verify:**

```bash
node scripts/dev/sonar-local.mjs up
curl -s -u "$(cat .sonar-local/token):" localhost:9000/api/authentication/validate  # {"valid":true}
md5 .env    # igual ao valor de antes de rodar
```

**Commit:** `feat(sonar): bootstrap automático do token de análise local`

---

### T8: `sonar-local.mjs` — comando `scan` (com guarda de cobertura)

**What:** roda o scanner via compose, avisando **antes** se o `lcov` não existe; com flag
`--coverage` para gerá-lo.
**Where:** `scripts/dev/sonar-local.mjs` (modificar)
**Depends on:** T7
**Reuses:** o serviço `sonar-scanner` da T4; o script `test:coverage` de `apps/web`.
**Requirement:** SONARLOC-07, SONARLOC-10

**Tools:** MCP: NONE · Skill: NONE

**Por que a guarda é requisito e não conforto:** publicar análise sem `lcov.info` produz **0,0% de
cobertura** — o mesmo falso negativo que hoje engana no painel remoto e que motivou toda a onda 1.
Um Sonar local que reproduz esse engano não serve para nada.

**Done when:**

- [ ] `scan` falha (ou avisa de forma inequívoca) quando `apps/web/coverage/lcov.info` não existe,
      dizendo o comando que o gera
- [ ] `scan --coverage` roda a cobertura do `apps/web` antes de analisar
- [ ] `scan` com o Sonar fora do ar diz "suba com `pnpm sonar:up`" — sem timeout de rede cru
- [ ] Depois de `scan --coverage`, a métrica `coverage` do projeto local fica **≈ 41,2%** (não 0,0)
- [ ] O `projectKey` usado é o do properties versionado (`Aira-Platform-Dev-Frontend`) — o script
      não passa `-Dsonar.projectKey`

**Tests:** none · **Gate:** format

**Verify:**

```bash
rm -f apps/web/coverage/lcov.info
node scripts/dev/sonar-local.mjs scan            # deve AVISAR e não publicar 0% em silêncio
node scripts/dev/sonar-local.mjs scan --coverage
curl -s -u "$(cat .sonar-local/token):" \
  'localhost:9000/api/measures/component?component=Aira-Platform-Dev-Frontend&metricKeys=coverage,ncloc,duplicated_lines_density'
```

**Commit:** `feat(sonar): comando scan com guarda de cobertura ausente`

---

### T9: `sonar-local.mjs` — comando `reset`

**What:** remove os volumes do Sonar (e só eles), com confirmação.
**Where:** `scripts/dev/sonar-local.mjs` (modificar)
**Depends on:** T8
**Reuses:** o padrão de teardown de `scripts/dev/teardown-local.mjs`.
**Requirement:** SONARLOC-12

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] `reset` lista os volumes que vai apagar e pede confirmação explícita
- [ ] Apaga apenas `sonarqube-*`, `sonar-db-data`, `sonar-scanner-cache`
- [ ] `postgres-data` e `redis-data` **continuam** existindo depois (verificado por comando)
- [ ] Recusar a confirmação não apaga nada

**Tests:** none · **Gate:** format

**Verify:**

```bash
node scripts/dev/sonar-local.mjs reset   # responder "n" → nada apagado
docker volume ls | grep -E 'postgres-data|redis-data'   # ainda lá
```

**Commit:** `feat(sonar): comando reset dos volumes do Sonar local`

---

### T10: Scripts `sonar:*` no `package.json`

**What:** expor `sonar:up`, `sonar:scan`, `sonar:down`, `sonar:reset`.
**Where:** `package.json` (raiz)
**Depends on:** T9
**Reuses:** o bloco `infra:*` existente — mesmo estilo (`node scripts/dev/…`).
**Requirement:** SONARLOC-09

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] 4 scripts adicionados, agrupados junto aos `infra:*`
- [ ] `pnpm sonar:up`, `pnpm sonar:scan`, `pnpm sonar:down`, `pnpm sonar:reset` funcionam
- [ ] Nenhum script existente alterado (`git diff` mostra apenas linhas adicionadas)
- [ ] `npx prettier --check package.json` passa

**Tests:** none · **Gate:** format

**Verify:**

```bash
pnpm sonar:down && pnpm sonar:up && pnpm sonar:scan
git diff package.json    # só adições
```

**Commit:** `chore(sonar): scripts pnpm sonar:up/scan/down/reset`

---

### T11: README — portas, uso e limites

**What:** documentar o Sonar local nas tabelas que já existem e no bloco de troubleshooting.
**Where:** `README.md`
**Depends on:** T10
**Reuses:** as seções **Portas locais (padrão)** (`README.md:335`) e **Solução de problemas**.
**Requirement:** SONARLOC-11

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] Tabela de portas ganha `sonarqube | 9000 | docker-compose (profile sonar)`
- [ ] Bloco de uso: `pnpm sonar:up` → `pnpm sonar:scan --coverage` → `localhost:9000`
- [ ] Troubleshooting cobre: **porta 9000 ocupada**, **`vm.max_map_count`**, **RAM insuficiente**
      (com os números reais: 4 GB exigidos, `docker info` mostra o disponível) e **senha do admin
      já trocada** (fallback de token pela UI)
- [ ] Diz explicitamente que **o veredito do quality gate é o do `sonarlab` remoto** — o local mede
      métricas e não replica as 16 condições (D1)
- [ ] Diz que o `projectKey` é o mesmo nos dois hosts — ao citar um número, dizer de onde veio
- [ ] `pnpm format:check` passa

**Tests:** none · **Gate:** format

**Verify:** um dev sem contexto sobe e analisa lendo só o README (leitura crítica do texto).

**Commit:** `docs(sonar): documenta o SonarQube local no README`

---

### T12: UAT ponta a ponta em estado limpo

**What:** provar os Success Criteria da spec do zero, sem reaproveitar estado das tarefas
anteriores.
**Where:** nenhum arquivo — tarefa de verificação
**Depends on:** T11
**Reuses:** os Success Criteria de [`spec.md`](spec.md)
**Requirement:** fecha SONARLOC-01…12

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] `pnpm sonar:reset` (confirmando) + `pnpm sonar:up` sobe do zero e chega a `UP`
- [ ] `pnpm sonar:scan --coverage` publica análise com **cobertura ≈ 41,2%** — o mesmo número do
      `vitest run --coverage`, provando que o `lcov` chegou (é justamente o que **não** acontece no
      CI hoje)
- [ ] `ncloc` local e `duplicated_lines_density` local comparados aos do remoto, com a diferença
      explicada (ou "sem diferença") — não basta "tem número lá"
- [ ] `pnpm infra:up` sobe 4 serviços; `aira_app` responde
- [ ] `git status --porcelain` limpo; `git diff` não toca
      `apps/web/sonar-project.properties`
- [ ] `docker compose config -q` e `pnpm format:check` passam
- [ ] Resultado registrado em `STATE.md` (decisão + o que o local mede e o que não mede)

**Tests:** none · **Gate:** compose + format + boot + regressão

**Verify:** roteiro completo dos Success Criteria da spec, com as saídas colhidas.

**Commit:** `docs(sonar): registra UAT do Sonar local no STATE.md`

---

## Task Granularity Check

| Tarefa | Escopo | Status |
| --- | --- | --- |
| T1 | 1 serviço de compose | ✅ Granular |
| T2 | 1 serviço de compose | ✅ Granular |
| T3 | 1 serviço + seus volumes | ✅ Granular |
| T4 | 1 serviço de compose | ✅ Granular |
| T5 | 2 linhas em 1 arquivo | ✅ Granular |
| T6 | 1 comando do script | ✅ Granular |
| T7 | 1 comando do script | ✅ Granular |
| T8 | 1 comando do script | ✅ Granular |
| T9 | 1 comando do script | ✅ Granular |
| T10 | 4 linhas em 1 arquivo | ✅ Granular |
| T11 | 1 arquivo de doc | ✅ Granular |
| T12 | verificação, 0 arquivo | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Tarefa | `Depends on` no corpo | Diagrama mostra | Status |
| --- | --- | --- | --- |
| T1 | None | raiz | ✅ |
| T2 | None | raiz | ✅ |
| T3 | T1, T2 | T1→T3, T2→T3 | ✅ |
| T4 | T3 | T3→T4 | ✅ |
| T5 | T4 | T4→T5 | ✅ |
| T6 | T5 | T5→T6 | ✅ |
| T7 | T6 | T6→T7 | ✅ |
| T8 | T7 | T7→T8 | ✅ |
| T9 | T8 | T8→T9 | ✅ |
| T10 | T9 | T9→T10 | ✅ |
| T11 | T10 | T10→T11 | ✅ |
| T12 | T11 | T11→T12 | ✅ |

Nenhuma tarefa `[P]` → não há par paralelo com dependência mútua a checar.

---

## Test Co-location Validation

| Tarefa | Camada tocada | Matriz exige | Tarefa diz | Status |
| --- | --- | --- | --- | --- |
| T1–T4 | `docker-compose.yml` (infra local) | *sem linha na matriz* | none | ✅ |
| T5 | `.gitignore` | *sem linha* | none | ✅ |
| T6–T9 | `scripts/dev/*.mjs` | *sem linha* | none | ✅ |
| T10 | `package.json` (raiz) | *sem linha* | none | ✅ |
| T11 | `README.md` | *sem linha* | none | ✅ |
| T12 | — | — | none | ✅ |

`Tests: none` aqui reflete a matriz de `.specs/codebase/TESTING.md`, que **não cobre** infra local
nem scripts de `scripts/dev/` — não é adiamento de teste. Toda tarefa carrega verificação empírica
executável no lugar. ⚠️ Nenhuma tarefa toca `apps/web/src`, então a suíte do front não é afetada:
`apps/web/sonar-project.properties` fica byte a byte igual e é conferido por
`git diff --exit-code` na T4 e na T12.

---

## Traceability

| ID | Tarefa(s) |
| --- | --- |
| SONARLOC-01 | T3 |
| SONARLOC-02 | T1 |
| SONARLOC-03 | T2 |
| SONARLOC-04 | T3 (não-regressão), T12 |
| SONARLOC-05 | T4 |
| SONARLOC-06 | T7 |
| SONARLOC-07 | T8 |
| SONARLOC-08 | T5 |
| SONARLOC-09 | T6, T10 |
| SONARLOC-10 | T8 |
| SONARLOC-11 | T11 |
| SONARLOC-12 | T9 |

**Coverage:** 12 requisitos, 12 mapeados, 0 órfãos.
