# Context — Decisões do usuário (2026-07-29)

Quatro áreas cinzentas decididas **depois** de o levantamento abaixo estar na mesa.
Nenhuma é palpite: cada número tem origem declarada na última seção.

---

## O que motivou o pedido

O pedido foi "configure no docker-compose do projeto o sonarcube". O levantamento mostrou que
isso não é conveniência de ambiente — é o **desbloqueio de uma medição que hoje não existe**:

- A única análise Sonar do projeto roda dentro do **buildspec inline do CodeBuild `FRONTEND`**,
  contra `https://sonarlab.mjv.com.br` (**SonarQube 26.2**).
- Esse caminho está **bloqueado por permissão IAM** (`B-SONAR-01` em `STATE.md`): o papel SSO de
  desenvolvimento não tem `codebuild:UpdateProject`, então o patch que faz o CI publicar
  cobertura **não pode ser aplicado por quem escreveu o patch**.
- Consequência medida: a cobertura publicada no painel segue **0,0%** enquanto a real é
  **41,2%**, e a onda 2 do quality gate (458 issues, 41% → 80% de cobertura) precisaria de um
  ciclo "commit → MR → pedir para alguém com acesso" para ver o efeito de **cada** correção.

Um Sonar local não substitui o remoto — ele devolve o ciclo de feedback curto que a onda 2 exige.

---

## D1 — Entrega: server **e** scanner containerizado

**Área cinzenta:** "configurar no docker-compose" pode ser só o servidor (e cada dev instala o
scanner) ou servidor + scanner, fechando o ciclo dentro do compose.

**Decisão:** os dois. O compose sobe o SonarQube e traz um serviço `sonar-scanner`
(`sonarsource/sonar-scanner-cli`) que roda a análise de `apps/web` sem nada instalado no host.

**Por quê não a outra:** "só o server" transferiria para cada dev a instalação do
`sonar-scanner`. Nesta máquina especificamente isso é um custo real — o **Homebrew está
quebrado** ([[project_homebrew_broken]]), e a via alternativa (`npm install -g sonar-scanner`,
como faz o buildspec) instala um wrapper global fora do controle do monorepo. O container é
pinado, descartável e idêntico entre máquinas.

**Fora desta entrega, por decisão:** replicar no Sonar local o quality gate
`Sonar way (legacy)` com as 16 condições do remoto. Exigiria um provisionador contra a API de
administração e um segundo lugar onde a definição do gate passa a viver — com risco de divergir
do remoto em silêncio, que é pior do que não tê-lo. O local usa o gate default. **Trade-off
declarado:** o placar local mede as mesmas métricas, mas o veredito ✅/❌ do gate continua
sendo o do `sonarlab`.

---

## D2 — Banco: container dedicado `sonar-db`

**Área cinzenta:** reaproveitar o `aira-postgres` (que já cria 3 bancos por script de init) ou
subir um Postgres só para o Sonar.

**Decisão:** container dedicado, com volume próprio.

**Fato que decide** (`docker/postgres/init/01-create-databases.sh`): o script de criação de
bancos roda **apenas na inicialização de um volume novo** (`/docker-entrypoint-initdb.d`).
Todo dev que já tem o volume `postgres-data` — ou seja, todos — **não** receberia o banco
`sonar` ao dar `git pull`. O caminho seria criar o banco à mão em cada máquina ou destruir o
volume e perder o estado local do Postgres da aplicação. Um banco novo para um serviço opcional
não justifica esse tipo de instrução.

**Ganhos colaterais:** o schema do Sonar (dezenas de tabelas) não se mistura ao banco da
aplicação; e `docker volume rm` do Sonar não toca em dado de app.

**Custo aceito:** um container e um volume a mais, ativos só sob o profile.

---

## D3 — Ativação: atrás do profile `sonar`

**Área cinzenta:** entrar como serviço normal (sobe em todo `pnpm infra:up`) ou sob profile.

**Decisão:** `profiles: [sonar]`. `docker compose up -d` continua subindo **exatamente os 4
serviços de hoje**.

**Fatos que decidem, medidos nesta máquina:**
- O Docker tem **8,32 GB** de RAM no total (`docker info`).
- A documentação oficial pede **4 GB de RAM** para o menor porte de SonarQube.

Metade da RAM do Docker reservada por padrão para um serviço que só é usado quando alguém vai
analisar código é imposto cobrado de toda sessão de desenvolvimento. O profile torna o custo
opt-in sem tirar nada de quem quer usar.

---

## D4 — Escopo de análise: só `apps/web`

**Área cinzenta:** incluir as 5 APIs Python (`sonar-python`), que hoje não estão no Sonar.

**Decisão:** só `apps/web`, reaproveitando o `apps/web/sonar-project.properties` **já
versionado** — sem editar esse arquivo. Nada muda para o CI.

**Por quê não a outra:** criar projetos Python geraria um retrato novo, sem linha de base, sem
gate definido e sem ninguém responsável por ele — número que aparece vermelho e não muda o
comportamento de nenhuma entrega. O valor imediato está em espelhar o que o gate **já cobra**.

**Consequência intencional:** o `projectKey` local é o mesmo do remoto
(`Aira-Platform-Dev-Frontend`, lido do properties versionado). Servidores diferentes, sem risco
de colisão — e as métricas ficam diretamente comparáveis. Em troca, os dois painéis têm o mesmo
nome: ⚠️ ao ler um número, saber de qual host ele veio.

---

## Nota de método — medido nesta sessão, não inferido

| Afirmação | Como foi obtida |
| --- | --- |
| Remoto é SonarQube **26.2** em `sonarlab.mjv.com.br` | `.specs/features/sonar-web-hotspots-e-bugs/spec.md:6` |
| Existe imagem de paridade `sonarqube:26.2.0.119303-community` | API de tags do Docker Hub (`library/sonarqube`) |
| Scanner pinável em `sonarsource/sonar-scanner-cli:12.1.0.3233_8.0.1` | API de tags do Docker Hub |
| Topologia oficial (env, volumes, `tmpfs`, `read_only`, `postgres:17`) | `SonarSource/docker-sonarqube`, `example-compose-files/sq-with-postgres/docker-compose.yml` (master) |
| **`vm.max_map_count` da VM do Docker = 262144** | `docker run --rm --privileged busybox sysctl vm.max_map_count` |
| **Um container privilegiado eleva o valor para 524288 e ele persiste** para containers seguintes | executado nesta sessão; conferido em segundo container **sem** privilégio |
| Docker: 8,32 GB de RAM, 16 vCPU, server 29.4.1 | `docker info` |
| SonarQube pede 4 GB (porte pequeno) | `docs.sonarsource.com/.../server-host-requirements` |
| Init de bancos só roda em volume novo | `docker/postgres/init/01-create-databases.sh` + semântica do `docker-entrypoint-initdb.d` |
| `.gitignore` ignora `coverage/` e `.env`, **não** `.scannerwork` | `.gitignore:10,25` |
| Existe `.env` na raiz (3 832 bytes) — o compose o lê automaticamente | `ls -la .env` |
| Análise do CI cobre só `apps/web` | `sonar-project.properties` existe apenas em `apps/web`; buildspec roda o scanner com wd em `apps/web` |

⚠️ **O que NÃO foi verificado ainda** (está como tarefa, não como afirmação):
o `sonarqube:26.2…-community` traz `curl` ou `wget` para o healthcheck. A imagem não foi baixada
nesta sessão. O mesmo tipo de armadilha já mordeu neste compose — o comentário do serviço
`ministack` registra "a imagem é Python e NÃO traz curl/wget". A tarefa T3 mede antes de decidir.
