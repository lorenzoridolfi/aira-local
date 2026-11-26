# SonarQube local no docker-compose — Especificação

**Feature:** `sonar-local-docker-compose`
**Data:** 2026-07-29
**Decisões de contexto:** [`context.md`](context.md) (D1–D4)
**Tamanho:** Medium-Large — 1 arquivo de infra + 1 script + `package.json` + `README`.
Sem `design.md` próprio: a topologia é a do exemplo **oficial** do SonarSource (citado em
`context.md`), não há decisão arquitetural a tomar. O YAML concreto vive nas tarefas.

---

## Problem Statement

A única análise Sonar do projeto roda dentro do buildspec **inline** do CodeBuild `FRONTEND`,
contra `https://sonarlab.mjv.com.br` (SonarQube 26.2) — um caminho que exige VPN e que está
**bloqueado por permissão IAM** (`B-SONAR-01`): o patch que faria o CI publicar cobertura não
pode ser aplicado por quem o escreveu. Resultado medido: o painel publica **0,0%** de cobertura
enquanto a real é **41,2%**, e a onda 2 do quality gate (458 issues, 41% → 80%) teria de validar
**cada** correção por "commit → MR → pedir a alguém com acesso".

Falta um lugar onde medir o efeito de uma correção **antes** de abrir MR.

---

## Goals

- [ ] `docker compose --profile sonar up -d` sobe SonarQube **26.2 Community** em
      `http://localhost:9000` — sem VPN, sem token do servidor da MJV, banco próprio
- [ ] Analisar `apps/web` com **um comando**, sem `sonar-scanner` instalado no host
- [ ] **Zero impacto** no que existe: `pnpm infra:up` continua subindo os mesmos 4 serviços, e o
      volume `postgres-data` não é tocado
- [ ] Paridade de versão com o remoto (26.2), para que as métricas locais sejam comparáveis às do
      `sonarlab`
- [ ] Reaproveitar o `apps/web/sonar-project.properties` já versionado **sem editá-lo** — nenhuma
      configuração do CI muda

---

## Out of Scope

| Item | Razão |
| --- | --- |
| Quality gate `Sonar way (legacy)` (16 condições) espelhado no local | D1. Exigiria provisionar via API de administração e criaria um segundo lugar onde a definição do gate vive, com risco de divergir do remoto em silêncio. O veredito ✅/❌ continua sendo do `sonarlab`. |
| Projetos Sonar para as 5 APIs Python | D4. Retrato novo, sem linha de base, sem gate e sem dono. |
| Alterar o buildspec do CodeBuild `FRONTEND` | `B-SONAR-01` — bloqueio de permissão, patch pronto em outra spec. |
| Publicar análise local no `sonarlab.mjv.com.br` | O local é banco de provas; publicar dali confundiria a série histórica do painel oficial. |
| `sonar.qualitygate.wait` local como git hook / portão de commit | D3 da spec anterior removeu o portão até o fim da onda 2. Reintroduzi-lo por baixo, no local, contradiria a decisão. |
| Subir o Sonar no `pnpm infra:up` | D3 — 4 GB exigidos contra 8,32 GB disponíveis no Docker. |
| Deploy de SonarQube em qualquer ambiente AWS | O remoto já existe e é gerido pela MJV. |

---

## User Stories

### P1-A: Servidor local sob demanda ⭐ MVP

**User Story:** Como dev do monorepo, quero subir um SonarQube na minha máquina com um comando,
para analisar código sem VPN e sem depender do CodeBuild.

**Why P1:** sem servidor não há nada. E é o item que remove a dependência de `B-SONAR-01`.

**Acceptance Criteria:**

1. WHEN eu rodo `docker compose --profile sonar up -d` THEN o sistema SHALL subir `sonar-db` e
   `sonarqube`, e `GET http://localhost:9000/api/system/status` SHALL responder
   `{"status":"UP"}` em até 5 min no primeiro boot
2. WHEN eu rodo `docker compose up -d` (sem profile) THEN o sistema SHALL subir **exatamente**
   `postgres`, `ministack`, `redis`, `mailhog` — e nenhum serviço de Sonar
3. WHEN o SonarQube sobe THEN ele SHALL usar o banco do container `sonar-db`, e o banco
   `aira` / volume `postgres-data` SHALL permanecer intocado
4. WHEN a VM do Docker está com `vm.max_map_count` abaixo de 524288 (**é o caso medido nesta
   máquina: 262144**) THEN o `up` SHALL elevar o valor automaticamente antes de o SonarQube
   iniciar, sem intervenção manual
5. WHEN eu rodo `docker compose --profile sonar down` e subo de novo THEN os projetos e as
   análises anteriores SHALL continuar lá (volumes nomeados)
6. WHEN a porta 9000 já está ocupada THEN a falha SHALL ser explícita na saída do compose (erro
   de bind), não um container em loop silencioso

**Independent Test:** `curl -s localhost:9000/api/system/status` retorna `UP`, e
`docker compose ps --services` sem profile lista 4 nomes.

---

### P1-B: Análise do `apps/web` por um comando ⭐ MVP

**User Story:** Como dev, quero rodar a análise do front contra o Sonar local com um comando,
sem instalar scanner na máquina, para ver issues, cobertura e duplicação antes de abrir MR.

**Why P1:** o servidor sozinho é um painel vazio. Esta é a história que entrega o feedback curto.

**Acceptance Criteria:**

1. WHEN eu rodo o comando de análise THEN o sistema SHALL executar o
   `sonarsource/sonar-scanner-cli` em container, com `apps/web` montado, e SHALL concluir com
   `EXECUTION SUCCESS`
2. WHEN a análise conclui THEN o projeto `Aira-Platform-Dev-Frontend` SHALL existir no Sonar
   local com `ncloc`, `coverage` e `duplicated_lines_density` preenchidos
3. WHEN a análise roda THEN ela SHALL usar o `apps/web/sonar-project.properties` versionado
   **sem modificá-lo** — as mesmas exclusões de CPD/cobertura do CI valem no local
4. WHEN não existe `apps/web/coverage/lcov.info` THEN o sistema SHALL **avisar antes de analisar**
   que a cobertura sairá como 0,0% e como gerá-la — em vez de publicar 0% em silêncio
5. WHEN é a primeira execução THEN o token de análise SHALL ser obtido automaticamente (o dev não
   precisa abrir a UI para criar token), e SHALL ser gravado fora do controle de versão
6. WHEN o scanner roda THEN os artefatos que ele escreve na árvore (`.scannerwork/`) SHALL estar
   ignorados pelo git
7. WHEN o SonarQube ainda não está `UP` THEN o comando de análise SHALL falhar com mensagem
   dizendo para subir o profile — não com timeout de rede cru

**Independent Test:**
`curl -s -u <token>: 'localhost:9000/api/measures/component?component=Aira-Platform-Dev-Frontend&metricKeys=ncloc,coverage,duplicated_lines_density'`
devolve os três valores, e `coverage` bate com os ~41,2% do `vitest run --coverage`.

---

### P2: Ergonomia e diagnóstico

**User Story:** Como dev que não montou isso, quero comandos nomeados e um parágrafo no README,
para usar o Sonar local sem ler o compose.

**Why P2:** o P1 já é utilizável por quem escreveu; esta história é o que faz o resto do time usar.

**Acceptance Criteria:**

1. WHEN eu rodo `pnpm sonar:up` / `pnpm sonar:scan` / `pnpm sonar:down` THEN cada um SHALL fazer
   o óbvio pelo nome, seguindo o padrão dos `infra:*` já existentes
2. WHEN eu passo `pnpm sonar:scan --coverage` THEN o sistema SHALL gerar a cobertura do `apps/web`
   antes de analisar
3. WHEN eu leio o README THEN a tabela **Portas locais** SHALL listar `sonarqube 9000`, e SHALL
   haver um bloco em **Solução de problemas** cobrindo porta 9000 ocupada, `vm.max_map_count` e
   RAM insuficiente
4. WHEN eu leio o README THEN SHALL estar dito, explicitamente, que **o veredito do quality gate
   é o do `sonarlab` remoto** — o local mede as métricas, não decide o gate

**Independent Test:** um dev que nunca viu a feature sobe e analisa lendo só o README.

---

### P3: Descarte limpo

**User Story:** Como dev, quero apagar todo o estado do Sonar local sem tocar em dado da
aplicação, para recomeçar quando o banco do Sonar se corromper ou a versão mudar.

**Acceptance Criteria:**

1. WHEN eu rodo `pnpm sonar:reset` THEN o sistema SHALL remover os volumes do Sonar
   (`sonarqube-*`, `sonar-db-data`) e **nenhum** outro, e SHALL pedir confirmação antes

---

## Edge Cases

- WHEN `vm.max_map_count` = 262144 (estado real desta máquina) THEN o SonarQube 26.x falha o
  bootstrap check do Elasticsearch embutido → o `up` eleva para 524288 via container privilegiado
  (**provado nesta sessão**: o valor persiste para os containers seguintes)
- WHEN a VM do Docker é reiniciada THEN o `vm.max_map_count` volta a 262144 → o serviço de sysctl
  roda em **todo** `up` do profile, não uma vez só
- WHEN o Docker tem menos de ~4 GB livres THEN o SonarQube morre por OOM durante a indexação →
  README diz o número e como conferir (`docker info`)
- WHEN o dev já trocou a senha do admin manualmente THEN o bootstrap de token recebe 401 → SHALL
  dizer "senha do admin não é a inicial; gere o token pela UI e exporte `SONAR_TOKEN`", em vez de
  estourar stack trace
- WHEN a análise roda sem `coverage/lcov.info` THEN o painel mostra 0,0% — **exatamente o falso
  negativo que hoje engana no remoto**; por isso o aviso do P1-B/AC4 é requisito, não conforto
- WHEN o scanner (uid 1000) escreve em `apps/web` montado do macOS THEN pode haver erro de
  permissão → cache do scanner vai para volume nomeado; se `.scannerwork` falhar, apontar
  `sonar.working.directory` para dentro do volume
- WHEN o dev confunde os painéis (mesmo `projectKey` em dois hosts) THEN o README SHALL marcar a
  diferença; nenhum número de local entra em documento sem dizer o host
- WHEN o serviço de sysctl exige `privileged: true` THEN isso vale **apenas para um container
  busybox efêmero que roda um `sysctl -w` e sai** — nunca para o SonarQube nem para o banco

---

## Requirement Traceability

| ID | História | Fase | Status |
| --- | --- | --- | --- |
| SONARLOC-01 | P1-A: serviço `sonarqube` 26.2 no compose, sob profile | Tasks | Pending |
| SONARLOC-02 | P1-A: `sonar-db` dedicado + volume próprio | Tasks | Pending |
| SONARLOC-03 | P1-A: elevação automática de `vm.max_map_count` | Tasks | Pending |
| SONARLOC-04 | P1-A: `up` sem profile inalterado (4 serviços) | Tasks | Pending |
| SONARLOC-05 | P1-B: serviço `sonar-scanner` containerizado | Tasks | Pending |
| SONARLOC-06 | P1-B: bootstrap automático do token | Tasks | Pending |
| SONARLOC-07 | P1-B: aviso de `lcov.info` ausente | Tasks | Pending |
| SONARLOC-08 | P1-B: `.scannerwork/` no `.gitignore` | Tasks | Pending |
| SONARLOC-09 | P2: scripts `sonar:up` / `sonar:scan` / `sonar:down` | Tasks | Pending |
| SONARLOC-10 | P2: `--coverage` no `sonar:scan` | Tasks | Pending |
| SONARLOC-11 | P2: README (portas, troubleshooting, aviso do gate) | Tasks | Pending |
| SONARLOC-12 | P3: `sonar:reset` com confirmação | Tasks | Pending |

**Coverage:** 12 requisitos — mapeamento para tarefas em [`tasks.md`](tasks.md).

---

## Success Criteria

- [x] Em máquina limpa: `pnpm sonar:up && pnpm sonar:scan --coverage` termina com
      `EXECUTION SUCCESS` e análise publicada ✅ (2026-07-29)
- [x] **A cobertura chegou ao Sonar** — `line_coverage` = **40,6%** contra 41,03% do
      `vitest run --coverage` (0,4pp de diferença, explicada pelas `coverage.exclusions`) ✅

      ⚠️ **CRITÉRIO CORRIGIDO.** A versão original exigia "cobertura ≈ 41,2%" e estava errada:
      o campo `coverage` do Sonar **não** é a cobertura de linha. Ele é
      `(linhas cobertas + condições cobertas) / (linhas a cobrir + condições a cobrir)` —
      verificado pela API: `(13304−7903)+(10209−6829)` / `(13304+10209)` = **37,3%**, exatamente
      o valor publicado. Por isso 37,3% fica **entre** as linhas (40,6%) e os ramos (33,1%).
      Comparar o `coverage` do Sonar com o `Lines` do vitest é comparar métricas diferentes e
      levaria à conclusão falsa de que o `lcov` não chegou.
      **O que prova que chegou:** `line_coverage` ≈ vitest, e `coverage` ≠ 0,0.
- [x] `pnpm infra:up` sobe 4 serviços, como antes; `postgres-data` e `redis-data` intactos —
      inclusive depois de um `pnpm sonar:reset` destrutivo ✅
- [x] Nenhum arquivo de configuração do CI alterado — `apps/web/sonar-project.properties`
      byte a byte igual (`git diff --exit-code`) ✅
- [x] `docker compose config -q` passa ✅ · `prettier` conferido por classe de divergência
      (ver nota de gate em `tasks.md`: a baseline do compose e do README já era vermelha)
- [x] Nenhum segredo novo versionado: token em `.sonar-local/token` (0600, gitignored) ✅

### Comparação local × remoto — toda diferença explicada

| Métrica | Local (29/07) | Remoto | Por quê |
| --- | ---: | ---: | --- |
| `ncloc` | 67.332 | 93.321 | a onda 1 removeu `aira-squad-legacy` (13.817) e `home-legacy` — **conferido: as pastas não existem mais** — e os 136 arquivos de teste passaram a contar como teste via `sonar.test.inclusions` |
| `coverage` | 37,3% | 0,0% publicado | **é o ponto da feature**: o `lcov` chega no local e não chega no CI |
| duplicação | 1,5% (1.179 linhas) | 20,0% (22.099) | `cpd.exclusions=src/mocks` (8.378) + fork removido (5.944) + o par espelhado deixou de existir (6.215) ≈ 20.537 das 22.099 |
| `bugs` | 4 | 4 | idêntico — 3 são falsos positivos do parser CSS com Tailwind v4 |
| hotspots | 20 | 28 | **exatamente 8 menos**, e o `sonar-project.properties` previa isso: 3 dos `S2068` e 4 dos `S5852` vinham de arquivos de teste |

A convergência dos hotspots (28 → 20) e da duplicação (20,0% → 1,5%) é a evidência mais forte
desta entrega: são precisamente os ganhos que a onda 1 do quality gate produziu e que **ninguém
conseguia observar** porque a publicação no CI está bloqueada por IAM.
