# Sonar local para o `api-ai-squad` — Decisões de contexto

**Data:** 2026-07-30
**Pedido do usuário:** "crie uma spec para executar o sonar local para a api-ai-squad."
**Base:** [`sonar-local-docker-compose`](../sonar-local-docker-compose/) (stack local) e
[`sonar-local-quality-gate`](../sonar-local-quality-gate/) (gate espelhado).

---

## Ponto de partida — o que já existe

A stack local de SonarQube 26.2 existe e funciona (`pnpm sonar:up | scan | gate | status |
reset`), mas está **amarrada ao `apps/web` em três lugares**, todos medidos nesta sessão:

| Onde | O que está fixo |
| --- | --- |
| `docker-compose.yml:186` | o serviço `sonar-scanner` monta `./apps/web:/usr/src` |
| `scripts/dev/sonar-local.mjs:280,283` | `PROJECT_KEY = 'Aira-Platform-Dev-Frontend'` e `LCOV_FILE` |
| `scripts/dev/sonar-local.mjs:291` | a cobertura vem de `pnpm --filter web run test:coverage` |

E o `api-ai-squad` **não tem nada de Sonar**: `find . -name sonar-project.properties` devolve
apenas `apps/web/sonar-project.properties`.

Esta spec **reverte deliberadamente o D4** de `sonar-local-docker-compose`, que colocou "projetos
Sonar para as 5 APIs Python" fora de escopo. O argumento do D4 ("retrato novo, sem linha de base,
sem gate e sem dono") continua válido para as outras 4 APIs — e é por isso que o D1 abaixo recusa
o gate espelhado. O que muda é só o **escopo de medição**, a pedido do usuário.

---

## D1 — Quality gate: nenhum gate espelhado; o projeto Python só **mede**

**Área cinzenta:** o `pnpm sonar:gate` já espelha 16 condições no local. Atribuí-las também ao
projeto do `api-ai-squad`?

**Decisão do usuário:** **não**. O projeto fica no gate default do servidor e a entrega é o
retrato (issues, hotspots, cobertura, duplicação).

**Por quê não a outra:** as 16 condições do `Sonar way (legacy)` foram medidas no projeto
**FRONTEND** do `sonarlab` (`.specs/features/sonar-quality-gate-conditions/context.md`). Não há
evidência de que o remoto cobra esse gate das APIs Python — e nesta sessão não é possível
conferir: exige VPN e o secret `sonar/auth` é **negado** ao papel SSO (`D-SONARGATE-01` no
STATE.md). Aplicar o gate do front ao Python produziria um ❌ **inventado por nós**, que não
reprova deploy nenhum e envelheceria sem ninguém notar.

**Consequência intencional:** `pnpm sonar:gate` continua operando **só** sobre
`Aira-Platform-Dev-Frontend`. O comando não passa a ser multi-alvo.

---

## D2 — Cobertura entra no MVP, com `pytest-cov`

**Área cinzenta:** o `api-ai-squad` não tem `pytest-cov`. Medir cobertura já no MVP ou deixar
para P2?

**Decisão do usuário:** **entra no MVP.**

**Por quê:** sem `coverage.xml` o Sonar publica **0,0% em silêncio** — o mesmo falso negativo que
engana no painel remoto do front (0,0% publicado contra 41,2% real) e que a spec anterior tratou
como **requisito, não conforto** (P1-B/AC4 de `sonar-local-docker-compose`). Um retrato novo que
nasce mentindo sobre cobertura é pior que nenhum retrato.

**Achado que muda a forma da entrega** (medido nesta sessão, não suposto):

```
$ grep -rn "requirements-dev" --include=*.mjs --include=*.json --include=Dockerfile \
      --include=*.yml --include=*.sh .        →  ZERO ocorrências
```

`requirements-dev.txt` (que declara `pytest` e `pytest-asyncio`) **não é lido por nada**. E
`scripts/venv-utils.mjs:30-38` faz duas coisas que se somam:

1. `ensureVenv()` faz `if (existsSync(python)) return;` — **early-return**: um `.venv` que já
   existe nunca recebe dependência nova;
2. quando cria o venv, instala **apenas `requirements.txt`** — que **não contém `pytest`**.

Consequências reais, não hipotéticas:

- em máquina limpa, `pnpm --filter api-ai-squad test` cria um venv **sem pytest** e a suíte não
  roda. Esta máquina só funciona porque o pytest foi instalado à mão em algum momento
  (`pip list`: `pytest 9.1.1`, `pytest-asyncio 1.4.0`, **sem `pytest-cov`**);
- acrescentar `pytest-cov` ao `requirements-dev.txt` **e mais nada** o instalaria em **zero**
  máquinas — inclusive nesta. O sintoma seria `pytest: error: unrecognized arguments: --cov`,
  que não aponta para a causa.

**Portanto o `ensureVenv` faz parte do escopo**: precisa instalar `requirements-dev.txt` quando
ele existe e reinstalar quando os arquivos de requisitos mudarem desde a criação do venv. Sem
isso a história de cobertura não é executável por ninguém.

**Gate do comando de cobertura:** "o `coverage.xml` foi gerado e é novo", **não** "a suíte passou".
A suíte tem **22 falhas ambientais pré-existentes** (corpus do skill ausente nesta máquina —
[[project_api_ai_squad_suite_22_falhas_ambientais]]), e o `pytest-cov` grava o relatório mesmo com
teste vermelho. É a mesma escolha, com a mesma justificativa, do `scan --coverage` do front
(`sonar-local.mjs:300-305`).

---

## D3 — Registro de alvos, 2 alvos ligados

**Área cinzenta:** generalizar o mecanismo de scan ou duplicar o caminho do `apps/web`?

**Decisão do usuário:** **registro de alvos** no `sonar-local.mjs` (`web` + `api-ai-squad`), com
um serviço de scanner por alvo no compose. Ligar as outras 4 APIs Python fica fora.

**Por quê:** o compose não permite mount parametrizado por invocação sem variável de ambiente na
definição do volume, e um `SONAR_SCAN_DIR` com default silencioso é exatamente o tipo de default
de laboratório que já quebrou este serviço em produção
([[project_api_ai_squad_defaults_lab_em_producao]]). Dois serviços explícitos são legíveis no
`docker compose config`; o registro no script evita que o 3º alvo seja copiar-colar.

**Por quê não as 5 APIs:** vale o argumento original do D4 — 4 retratos que ninguém pediu, sem
dono. O registro torna cada uma ~5 linhas quando alguém pedir.

---

## D4 — `projectKey` = `Aira-Platform-Dev-Api-Ai-Squad`

**Área cinzenta:** chave curta (`api-ai-squad`) ou na convenção do remoto?

**Decisão do usuário:** `Aira-Platform-Dev-Api-Ai-Squad`.

**Por quê:** o único projeto real conhecido é `Aira-Platform-Dev-Frontend`. Se um projeto remoto
for criado depois, a chave provavelmente já casa e o histórico não precisa ser migrado.
**Não conferido no `sonarlab`** — VPN + secret negado (ver D1). A spec registra isso como
suposição, não como fato.

---

## Fatos medidos nesta sessão

| Fato | Como foi verificado |
| --- | --- |
| `api-ai-squad` é src layout: código em `src/`, testes em `tests/` | `pytest.ini` (`testpaths = tests`, `pythonpath = src`) |
| 42 arquivos `.py` / **13.432 linhas** em `src/`; 66 arquivos `test_*.py` | `find`+`wc -l` |
| Python **3.13** (venv 3.13.12; imagem `python:3.13-alpine`) | `.venv/bin/python --version`, `Dockerfile:1` |
| Nenhuma config de ferramenta Python versionada (sem `pyproject.toml`, `setup.cfg`, `ruff.toml`) | `ls -a` no app |
| `pytest-cov` **não** instalado | `pip list` no `.venv` |
| `requirements-dev.txt` não é referenciado por nada | `grep -rn` (ver D2) |
| `.scannerwork/` e `.sonar-local/` já ignorados **em qualquer nível** (padrão sem `/`) | `.gitignore:27-28` |
| `coverage.xml` **não** está ignorado (`coverage/` ignora a pasta, não o arquivo) | `.gitignore:10` |
| Token de análise é por **instância**, não por projeto — o de `.sonar-local/token` serve | `sonar-local.mjs:143-174` |
| O gate remoto não é conferível nesta sessão | `D-SONARGATE-01` no STATE.md |

---

## Suposições declaradas (não verificadas)

1. **Não existe projeto Sonar remoto para o `api-ai-squad`.** Evidência indireta: o buildspec que
   roda o scanner é o do CodeBuild `FRONTEND` e só existe `properties` em `apps/web`. Não foi
   possível listar os projetos do `sonarlab`.
2. **O analisador Python do SonarQube 26.2 aceita `sonar.python.version=3.13`.** A propriedade e o
   formato Cobertura de `sonar.python.coverage.reportPaths` são da documentação do SonarSource; a
   aceitação da versão 3.13 por **esta build** só se prova rodando — é o AC de verificação do P1-B.
