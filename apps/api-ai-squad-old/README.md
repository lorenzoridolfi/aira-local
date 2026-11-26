# Crew Engine (protótipo)

Motor local que roda uma **sessão de crew** do crew_v1 como serviço: recebe um
desafio + um time, executa as **fases** da receita (`ideation-workshop`) e devolve
**1 artefato por fase + o readout final**. LLM real via **Ollama** (local, grátis).

> Integrado ao monorepo: participa do workspace pnpm/turbo (mesmos scripts que
> o `api-personas-sinteticas-quali` — `setup`/`dev`/`build`/`start`/`test`) e sobe
> em container via `Dockerfile`. **Portas:** dev local em **5803**, container em
> **5802** — 5802 é o `containerPort` da task definition do ECS e a porta do target
> group do ALB (regra `/squad`, `/squad/*`); a 5802 local já é do `api-personas`.

## Como funciona

O motor lê o próprio markdown do crew_v1 como **dado**:

- **receita** (`{CREW_SKILL_DIR}/engine/session-recipes/{slug}.md`) → fases + papéis
- **agentes** (`{CREW_SKILL_DIR}/library/agents/{slug}.md`) → as lentes (viram o system prompt)
- **manifesto** (`crew_data/squads/{slug}.yaml`) → liga papel → agente

> **Nesta entrega isolada**, o `CREW_SKILL_DIR` default é a cópia vendorizada
> `crew_data/` (engine + library completas neste repo) — nada a configurar.

Fluxo por fase: spawna os agentes participantes (em paralelo, cada um pela sua
lente) → o orquestrador consolida **1 artefato** → a próxima fase lê esse texto.
No fim, a fase de síntese gera o **readout**. É o modelo por-fase: o output é da
fase, não do expert.

## Rodar (local, via pnpm)

Pré-requisitos: Python 3.13 (o `scripts/venv-utils.mjs` cria o `.venv`) e, para LLM
real, Ollama no ar (`ollama serve`) com um modelo (ex.: `ollama pull qwen3:8b`).

```bash
pnpm --filter api-ai-squad setup   # cria .venv e instala requirements.txt
pnpm --filter api-ai-squad dev      # uvicorn main:app --reload na porta 5803
# start (sem reload): pnpm --filter api-ai-squad start
# testes (offline, provider stub): pnpm --filter api-ai-squad test
```

`.env.example` já tem defaults que funcionam; copie para `.env` se quiser ajustar.

### Docker (deploy)

```bash
docker build -t api-ai-squad apps/api-ai-squad
# o container escuta 5802; -p 5803:5802 mantém a URL local de sempre
docker run -p 5803:5802 --env-file apps/api-ai-squad/.env api-ai-squad
```

O `entrypoint.sh` sobe `uvicorn main:app` em `${CREW_API_PORT}` com `--proxy-headers`.
⚠️ **Não há default:** a task definition do ECS **precisa** definir `CREW_API_PORT=5802`
(o `containerPort` e a porta do health check do ALB). Sem ela o container aborta no
`set -eu` com "parameter not set" — falha imediata e nomeada, em vez do deploy preso em
`IN_PROGRESS` até o ECS matar a task, que era o sintoma quando o default divergia.
O schema do banco **não** é criado no boot: aplique as migrations Alembic
(`alembic upgrade head`) FORA do boot do ASGI — ver **Banco (Postgres/RDS)** abaixo.

## Usar

Abra **http://localhost:5803** no navegador: digite um desafio e veja as fases
aparecerem ao vivo (streaming SSE), terminando no readout.

Ou via API (a sessão é assíncrona):

```bash
# inicia uma sessão — devolve { session_id }
curl -X POST http://localhost:5803/squad/sessions -H "Content-Type: application/json" -d "{\"challenge\": \"Reduzir perdas na ultima milha\"}"

# acompanha ao vivo (SSE: um evento por fase + 'ended')
curl -N http://localhost:5803/squad/sessions/<id>/stream

# estado consolidado (persistido em Postgres/RDS, schema ai_squad)
curl http://localhost:5803/squad/sessions/<id>
```

`GET /squad/health` mostra provider/modelo ativos. As sessões persistem em
**PostgreSQL/RDS** (schema `ai_squad`).

## Times e endpoints

Os manifestos vivem em `crew_data/squads/*.yaml` — nesta demo: `innovation-crew`
(`-v2`/`-v3`), `decision-council`, `structured-debate`, `synthetic-focus-group`,
`opportunity-committee`, `squad-inteligencia-estrategica-claro`
(concept-ideation-sprint) e os 3 `comite-de-crise-*` (crisis-committee).

- `GET  /squad/squads` — catálogo de times · `/{slug}` — detalhe (fases)
- `GET  /squad/models` — modelos disponíveis (ollama instalados + cloud com key)
- `POST /squad/sessions` `{challenge, squad, models?, hitl?}` — inicia (assíncrona)
- `GET  /squad/sessions` — histórico · `/{id}` — estado consolidado · `/{id}/stream` — SSE ao vivo (`phase`/`token`/`gate`/`ended`)
- `POST /squad/sessions/{id}/approve` `{adjustment?, winner?}` — aprova um gate HITL e retoma
- `POST /squad/sessions/{id}/chat` `{question}` — pergunta sobre a sessão concluída
- `PATCH/DELETE /squad/sessions/{id}` — renomeia / exclui

### ⚠ As rotas de sessão exigem identidade e são escopadas por tenant

Desde 2026-08-17 (`.specs/features/squad-sessoes-por-tenant/`, decisão `D-SQTEN-01`), **toda**
rota de sessão resolve o tenant efetivo do chamador e só enxerga as sessões dele:

| Situação | Resposta |
|---|---|
| Sem `x-user-sub` | **401** — é o que torna inútil a entrada direta pelo ALB (que publica `/squad/*` sem passar pelo gateway) |
| `mjv-member` com `x-customer-id` a que não está atribuído | **403** |
| Sessão de **outro** tenant, em qualquer rota | **404** `"sessão não encontrada"` — nunca 403, para não permitir enumerar ids |
| `public.*` inacessível na resolução | **503**, mensagem opaca |

O tenant efetivo vem de `x-user-sub` + `x-app-roles` + `x-customer-id`, resolvidos em
`src/tenant.py` contra `public.users` / `public.mjv_customer_assignments` — **não** do
`x-tenant-id` do gateway, que ignora o customer selecionado pelo usuário MJV.

**Exceções deliberadas:** `GET /squad/sessions/{id}/stream` (v1 e v2) continua autenticada
**só por ticket** — o `EventSource` não envia header nenhum, e o ticket só é emitido por
`POST /{id}/stream/ticket`, que passa pelo gate de tenant e carrega o `sid` no claim. `/health`
e `/squad/catalog/*` seguem abertos: o catálogo é global por desenho.

⚠ Os `curl` de exemplo acima respondem **401** como estão. Para exercitar à mão, acrescente
`-H "x-user-sub: <sub>"` (e `-H "x-customer-id: <uuid>"` quando o chamador for MJV).

## O quality-gate: o que o selo quer dizer

Depois que o entregável está estruturado, um verificador de **contexto fresco** — não viu o
processo, só o entregável, como o receptor final o veria — aplica a rubrica dimensão a dimensão.
É opt-in por manifesto (`quality_gate` no YAML do time), e a rubrica de domínio **soma** dimensões
às canônicas, não as substitui.

**O veredito não é o que o LLM escreveu.** O campo livre dele vira `veredito_llm` (só
justificativa) e o veredito real é **derivado por regra** das dimensões e itens devolvidos
(`derive_verdict` + `VERDICT_RULES`, em `src/v2/engine/verification.py`). Um juiz que se contradiz
— dimensões limpas e veredito `fail`, ou o contrário — não decide nada por prosa.

**Verde significa "sem defeito grave"**, e isso tem três metades que só funcionam juntas:

- **Um item `alta` reprova sozinho**, e `alta` não é ênfase: a rubrica define por teste binário
  ("um leitor tomaria uma decisão errada por causa disso?").
- **Uma dimensão em falha só reprova se a rubrica declarar a severidade `alta`.** Nome que não casa
  com a rubrica conta como `alta` — o lado seguro do erro é reprovar.
- **O acusador também precisa de lastro.** Item `alta` sem citação literal verificável **do
  entregável** é rebaixado a `media`: continua visível ao operador e ao reparo, mas perde o poder
  de decidir o veredito.

**Reprovar não bloqueia.** O entregável sai marcado degradado, com motivo legível, e a sessão
segue. Entregável **não verificado** (provider caiu, JSON não parseou) também degrada — o selo diz
a ausência de julgamento em vez de fingir um passe magro.

**Falha terminal do provider** (sem crédito, chave inválida) é a exceção ao fail-soft, e a
fronteira é: **antes do entregável, morrer; depois dele, degradar.** Uma lente instável não pode
derrubar 6 fases, mas um provider que parou de responder de vez não melhora esperando — a sessão
vira `error` com motivo legível em vez de um `done` com todo campo em "não disponível". No gate é
o contrário: o entregável já existe, então ali o provider morto só marca "não verificado".

**Quantas amostras.** `CREW_GATE_SAMPLES` (default `0`, ou seja, o que o manifesto disser) sobe o
número de julgamentos por sessão sem editar o YAML versionado. É env justamente por ser efêmero:
editar o manifesto para uma feira arrisca o valor viajar para o git e todo mundo passar a pagar 3×
juiz por sessão.

> ⚠ O antigo `gate_mode` (`full` / `fast`) foi **aposentado** — o gate é um só. O campo ainda
> aparece no relatório de auditoria de sessões antigas, marcado como tal.

**O selo limpo praticamente não sai.** Na medição de origem deste motor (78 sessões com veredito
gravado, no repositório do demo, 08/2026), **zero** deram `pass` — a contagem não foi refeita aqui,
mas a regra que a produz é a mesma: `pass` exige todas as dimensões `ok` e zero itens de qualquer
severidade, vindo de um juiz instruído a tentar quebrar o entregável. Conte com
`pass-com-ressalvas` como o bom resultado — ele não degrada a entrega — e trate um `pass` como
notícia, não como a régua do dia a dia. Sem isso, a primeira reação a um selo com ressalva é achar
que algo quebrou.

Medições e avaliações externas que embasam esta seção: `docs/avaliacoes-externas/`.

## Banco (Postgres/RDS — schema `crew`)

A persistência de sessões/artefatos/chat é **PostgreSQL** (RDS), no schema dedicado
`crew` — definido por **`CREW_DB_SCHEMA`, obrigatória e sem default** —, via
**SQLAlchemy async (asyncpg)**. O schema é criado e versionado por **Alembic**, nunca no
boot. O `crew` é isolado do `ai_squad` do **api-ai-squad-legacy**, que coexiste no mesmo
`airadb`.

> **Por que `CREW_DB_SCHEMA` e não `DB_SCHEMA`.** O secret da plataforma é compartilhado
> entre os apps: uma chave sem prefixo é ambígua e, pior, casaria por nome com o campo
> `db_schema` do `Settings` — o schema de outro serviço venceria o nosso em silêncio, e o
> ORM criaria tabelas no lugar errado. Por isso `db_schema` também é filtrado das fontes
> de env (`ExcludeFieldsSource`), junto com `database_url`.

**`DATABASE_URL` vem EXCLUSIVAMENTE do AWS Secret Manager**, e é a única env de banco sem
o prefixo `CREW_` (alinha-se à chave homônima do secret e ao resto da plataforma). Um
`DATABASE_URL` exportado no shell ou
esquecido num `.env` é **ignorado** por design — aponte `AWS_SECRET_ARN` (ou
`AWS_SECRET_NAME`) para um secret que contenha a chave `DATABASE_URL`. Sem ele, o boot
falha alto (sem ecoar a credencial). LocalStack é suportado via `AWS_ENDPOINT_URL`.

Migrations (fora do boot) — é o passo que o **job de deploy / CI** (ou o operador) roda
ANTES de o serviço subir. A IMAGEM não roda alembic (o `entrypoint.sh` só sobe o
uvicorn), e `scripts/` fica fora dela (`.dockerignore`): a migração é aplicada do
checkout/CI contra o RDS.

**No dev, use o wrapper Node** — roda igual em Linux, macOS e Windows (inclusive
PowerShell/cmd) e pode ser chamado da raiz do monorepo:

```bash
pnpm --filter api-ai-squad migrate                    # upgrade head (default); idempotente
pnpm --filter api-ai-squad migrate -- current         # revisão atual
pnpm --filter api-ai-squad migrate -- downgrade base  # reverte
```

O equivalente em shell (`scripts/migrate.sh`) é o que o job de deploy/CI usa — o runner é
Linux e não tem Node garantido. Ele aceita os dois layouts de venv (`bin/alembic` e
`Scripts/alembic.exe`), então também funciona no Windows sob Git Bash/WSL:

```bash
scripts/migrate.sh                 # alembic upgrade head (default); idempotente
scripts/migrate.sh downgrade base  # reverte
scripts/migrate.sh current         # revisão atual
```

> ⚠️ O `alembic.ini` fixa `path_separator = :` (literal), NUNCA `os`. Com `os` o alembic
> dá split por `os.pathsep` — `;` no Windows —, o `prepend_sys_path = src:alembic` vira um
> caminho único inexistente e TODO comando da CLI morre com `ModuleNotFoundError: No
> module named 'config'`. Coberto por `tests/test_alembic_ini_contract.py`.

> Precedência da URL: `init > AWS Secret > AI_SQUAD_TEST_DB > env > .env`. O único
> caminho não-secret é `AI_SQUAD_TEST_DB`, e existe só para a suíte `-m pg`.

## Testar (sem rede, grátis)

```bash
pytest              # gate default: pipeline com provider stub, SEM Postgres
```

Os testes rodam o pipeline inteiro com o provider **stub** (determinístico, offline).
Os que exercitam persistência real são marcados `pg` e ficam **fora** do gate default
(pulam sem `AI_SQUAD_TEST_DB`). Para rodá-los, use um Postgres **descartável** (o
container `aira-postgres` da raiz, database `aira_ai_squad_test`) e zere o ponteiro do
secret — senão o secret vence `AI_SQUAD_TEST_DB` e o teste conectaria no RDS de dev
(o fixture faz `DROP SCHEMA ai_squad CASCADE`, e há uma guarda anti-RDS que FALHA o gate):

```bash
AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:...@localhost:5432/aira_ai_squad_test \
  pytest -m pg
```

## Observabilidade — histórico de execução

Toda execução de `_run_session` emite **uma linha JSON** no log ao final, no logger
`crew.trace`, com `"evt":"run_trace"`. É o único lugar onde se vê **tempo**: quanto durou
cada fase, cada chamada de LLM, e quanto disso foi em paralelo.

Não há tabela e não há endpoint. `/squad/*` é alcançável pelo ALB **sem auth**, e o
registro carrega provider, modelo e timings — o mesmo motivo que tirou `models_effective`
da resposta do `GET /sessions`. A leitura é por CloudWatch Insights.

**O que o registro tem** (`src/run_trace.py`):

| Bloco | Campos |
|---|---|
| envelope | `trace_id`, `session_id`, `squad`, `recipe`, `resume`, `interactive`, `outcome` (`done\|paused\|error`), `wall_ms`, `degraded`, `panel_ok/total` |
| `config` | `max_workers`, `max_concurrent_sessions`, `llm_timeout`, `llm_max_retries`, `llm_max_tokens`, caps de contexto |
| `phases[]` | por fase: `duration_ms` (parede), `n_calls`, `sum_call_ms`, **`parallel_ratio`**, `n_calls_failed`, `skipped` |
| `calls[]` | por chamada: `kind` (`spawn\|round-robin\|orchestrator\|synth-fragment\|quality-gate`), agente/papel, `provider`, `model`, `duration_ms`, `ok`, `prompt_chars`, `response_chars`, `prompt_tokens`, `completion_tokens`, `thread` |
| `totals` | somatórios da sessão + `parallel_ratio` global |

**`parallel_ratio` = `sum_call_ms ÷ duration_ms`** é a métrica central: ~1.0 quando as
chamadas da fase rodaram em fila, ~N quando N rodaram juntas. É por ela que se mede o
efeito de `CREW_MAX_WORKERS` — e não pelo tempo total, que varia com a latência do dia.

⚠️ **Nenhum conteúdo entra no registro**: nem prompt, nem resposta, nem desafio, nem
persona, nem dossiê. Só tamanhos e contagens (`tests/test_trace_no_leak.py` guarda isso
com sentinelas). Provider e modelo entram — isso é auditoria.

Duas coisas que o registro **não** diz:

- **Uma sessão com gate rende 2+ registros.** O `approve` roda `_run_session` de novo,
  numa thread nova; o segmento seguinte sai com `resume:true`. Correlacione por
  `session_id` e ordene por `started_at` — não há numeração de segmento.
- **`duration_ms` inclui retry invisível.** Com `CREW_LLM_MAX_RETRIES=6`, o cliente
  retenta 429 internamente sem expor a contagem: uma chamada de 90s pode ser uma geração
  lenta ou três 429 com backoff.

Tokens saem do `usage` do provider. No caminho streaming (todas as fases) isso exige
`stream_options.include_usage`, enviado só a `openai|azure|groq` — e a instância se
desliga sozinha se o servidor rejeitar o campo. Em `ollama` os tokens saem `null` e o
resto do histórico segue íntegro. `null` significa **não medido**, nunca "gastou zero".

```
# tempo médio e paralelismo por fase (CloudWatch Insights)
fields @timestamp, @message
| filter @message like /"evt":"run_trace"/
| parse @message '"squad":"*"' as squad
| stats avg(totals.wall_ms), avg(totals.parallel_ratio), count(*) by squad

# as sessões mais lentas, com a config que rodou
fields @timestamp, session_id, totals.wall_ms, totals.n_calls, config.max_workers
| filter @message like /"evt":"run_trace"/
| sort totals.wall_ms desc | limit 20
```

## Origem do corpus: banco ou `crew_data/`

`CREW_CORPUS_SOURCE` decide de onde o motor lê **todo** o corpus — agentes, receitas,
manifestos de time, dossiês, métodos e os templates do readout.

> ⚠️ **Uma rota está FORA da flag:** `GET /squad/catalog/library-squads` lê
> `crew_data/squads/` + `crew_data/library/agents/` em qualquer modo, e não toca o banco
> (spec `library-squads-somente-do-crew-data`). A aba Squads da biblioteca mostra a PASTA,
> que é o que se edita e se versiona — antes ela mostrava a última ingestão em homolog/prod e
> o disco em dev, e a divergência entre as duas era silenciosa. **Consequência operacional:
> re-ingerir o corpus não muda essa aba; editar os YAML muda.** O motor continua na flag.

| | `db` | `files` |
|---|---|---|
| Fonte | tabelas `crew_*` do schema do serviço | `CREW_SKILL_DIR` (`crew_data/`) + `crew_data/squads/` |
| Pré-requisito | corpus **ingerido** neste ambiente (`scripts/ingest_crew_data.py`) | as duas pastas presentes — o **boot falha** se faltarem |
| Editar o corpus | exige re-ingerir; editar o arquivo não tem efeito | vale na próxima sessão |
| Banco | usado | **não é tocado** para nada de corpus — ver abaixo |
| Uso | caminho de produção | iterar no corpus sem re-ingerir; operar com a ingestão defasada |

**`files` não consulta o banco. Nem para completar o retrato.** A rota de perfis
(`/squad/catalog/profiles`) compõe o corpus com campos de apresentação que só existem na
vitrine (`crew.experts`) — e em modo `files` esses campos simplesmente não vêm:

| Campo | Origem | Em `files` |
|---|---|---|
| `role`, `traits`, `group`, `avatarUrl` (perfil) | vitrine | `role` cai no rótulo do arquétipo; avatar no DiceBear determinístico |

Em `/squad/catalog/library-squads` isso vale em **todos** os modos, porque a rota saiu da
flag: `category`, `keywords`, `knowledgeIds` e o `avatarUrl` do orquestrador vinham da
vitrine e não existem no `crew_data/` — então o squad sai sem eles e o lead cai no DiceBear
determinístico, em dev, homolog e produção.

O ganho é medível: `/squad/catalog/library-squads` respondia em **~110ms** em `files` contra
**~12,6s** em `db` contra o RDS remoto — a rota faz 10 leituras, e cada ida ao banco custa
~1,2s de round-trip. Fechá-la na pasta torna os ~110ms o número de todo ambiente.
`tests/test_corpus_files_sem_banco.py` prova a ausência de acesso: as rotas que ainda
despacham pela flag têm teste-controle em `db` (para que "zero acessos" não possa significar
espião mal instalado), e as que leem sempre do disco são cobradas nos dois modos.

Exceção deliberada: `triage_catalog` continua lendo `crew.squads` em qualquer modo. Ali o
banco não responde "o que é o corpus" e sim "quais times o hub publica" — informação que não
existe no `crew_data/`.

Regra que NÃO vale para `/squad/catalog/library-squads`: as três abaixo falam da flag, e a
rota não a lê. Ela responde 200 com o banco fora (não tem `_guard`) e falha alto se a pasta
sumir — `CorpusError` nomeando o caminho resolvido.

Regras que valem para as duas:

- **A flag troca a ORIGEM, não a política de erro.** Slug inexistente levanta
  `CorpusNotFound` nos dois modos; dossiê ausente também. Nada de degradar em silêncio.
- **Não há fallback automático.** O serviço nunca cai de uma origem para a outra sozinho:
  isso mascararia corpus defasado exatamente como um default de provider mascarava
  síntese quebrada. Quem escolhe é o operador, por ambiente.
- **É decisão de boot.** Não há troca em runtime. O modo ativo aparece no log de boot
  (`[Crew] corpus=…`) e em nenhuma resposta HTTP — `/squad/*` é público.
- **A env é obrigatória e sem default.** Ausente ou fora de `db|files`, o serviço não sobe.

Ordem ao implantar: a chave entra **primeiro** no secret da plataforma (e no `.env`
local), **depois** vai a imagem que a exige. Invertido, a task não sobe.

## Config (`.env`, ver `.env.example`)

> ⚠️ **Este serviço não tem defaults.** Toda env abaixo é obrigatória: ausente, o serviço
> **não sobe** — e o erro lista de uma vez tudo o que falta, citando só nomes de chave
> (parte delas é credencial).
>
> A regra não é purismo. Enquanto havia defaults, um fetch do Secret Manager que falhasse
> (task role sem `secretsmanager:GetSecretValue`) fazia o provider cair em
> `ollama@localhost`, que não existe no Fargate — e o operador só descobria 11 minutos
> depois, pelo entregável vazio, sem nada no boot indicando a causa.

### Sempre obrigatórias

| Var | O quê |
| --- | --- |
| `CREW_API_HOST` · `CREW_API_PORT` | **5802 no container** (containerPort da task definition e porta do health check do ALB); 5803 no dev local |
| `CREW_SSE_TICKET_SECRET` | HS256 do ticket de SSE. Multi-instância exige o mesmo valor em todas |
| `CREW_SSE_TICKET_TTL` | validade do ticket, em segundos |
| `REDIS_URL` (ou `CREW_REDIS_URL`) | uso único do ticket |
| `CREW_LLM_PROVIDER` | provider das fases: `ollama`\|`groq`\|`openai`\|`anthropic`\|`azure`\|`stub` |
| `CREW_LLM_TEMPERATURE` · `CREW_LLM_MAX_TOKENS` | geração das fases |
| `CREW_LLM_MAX_RETRIES` · `CREW_LLM_TIMEOUT` | resiliência por chamada (repete o MESMO modelo) |
| `CREW_MAX_WORKERS` | spawns simultâneos por fase. `1` serializa; as lentes de uma fase são independentes, então isto é teto de rate limit, não da receita |
| `CREW_MAX_CONCURRENT_SESSIONS` | teto GLOBAL de sessões simultâneas (POST devolve 429 acima dele) |
| `CREW_ORCH_SECTION_MAX_CHARS` · `CREW_ORCH_CONTEXT_MAX_CHARS` | cap do contexto das fases |
| `CREW_SYNTH_PROVIDER` · `CREW_SYNTH_MODEL` | provider/modelo da estruturação do entregável |
| `CREW_SYNTH_TEMPERATURE` | ⚠ inerte em reasoning model (`gpt-5*`/`o1`/`o3`/`o4`): esses rejeitam `temperature` e o provider não a envia |
| `CREW_SYNTH_MAX_TOKENS` · `CREW_SYNTH_TIMEOUT` | geração da síntese |
| `CREW_SYNTH_PRIOR_SECTION_MAX_CHARS` · `CREW_SYNTH_PRIOR_MAX_CHARS` | cap do prior da síntese. ⚠ 5000/24000 foram dimensionados para a janela de 8192 tokens do `qwen3:14b` local — revise ao usar provider de janela maior |
| `CREW_SKILL_DIR` | onde vive o skill crew_v1 (relativo resolve contra a raiz do app) |
| `CREW_CORPUS_SOURCE` | `db` (tabelas `crew_*`) ou `files` (`CREW_SKILL_DIR` + `crew_data/squads/`) — ver "Origem do corpus" |
| `CREW_DOSSIER_FILE_MAX_CHARS` · `CREW_DOSSIER_MAX_CHARS` | cap do dossiê injetado no spawn |
| `CREW_LLM_USAGE_ENABLED` | liga a publicação de consumo de LLM no ledger do api-app (`POST /internal/llm-usage`) |
| `CREW_LLM_USAGE_STRICT` | com `true`, chamada LLM fora de um bloco `medindo(usage_id=…)` **levanta** em vez de logar. `true` na suíte, `false` em produção; inerte com `CREW_LLM_USAGE_ENABLED=false` |
| `AWS_SECRET_ARN` (ou `AWS_SECRET_NAME`) · `AWS_REGION` | secret da plataforma; entrega `DATABASE_URL` e o restante da config |
| `CREW_DB_SCHEMA` | schema Postgres do serviço (`crew`). Sem default: o banco é compartilhado com o `ai_squad` do legado |
| `CREW_DB_POOL_SIZE` · `CREW_DB_MAX_OVERFLOW` · `CREW_DB_POOL_RECYCLE` · `CREW_DB_ECHO_SQL` | pool SQLAlchemy/asyncpg |

### Obrigatórias conforme o provider escolhido

Cobradas só para o provider de fato selecionado (a união de `CREW_LLM_PROVIDER` e
`CREW_SYNTH_PROVIDER`) — exigir a credencial da Anthropic num serviço configurado para
Azure o tornaria imbootável por falta de algo que ele não usa.

| Provider | Exige |
| --- | --- |
| `azure` | `AZURE_OPENAI_API_KEY` · `AZURE_OPENAI_ENDPOINT` · `AZURE_OPENAI_API_VERSION` · `CREW_AZURE_OPENAI_MODEL` (deployment) |
| `ollama` | `CREW_OLLAMA_BASE_URL` · `CREW_OLLAMA_MODEL` · `CREW_OLLAMA_REASONING_EFFORT` (vazio é valor válido) · `CREW_SYNTH_BASE_URL` quando for o provider da síntese |
| `groq` | `CREW_GROQ_API_KEY` · `CREW_GROQ_BASE_URL` · `CREW_GROQ_MODEL` |
| `openai` | `OPENAI_API_KEY` · `CREW_OPENAI_MODEL` |
| `anthropic` | `ANTHROPIC_API_KEY` · `CREW_ANTHROPIC_MODEL` · `ANTHROPIC_BASE_URL` (vazio = endpoint padrão) |
| `stub` | nada (usado pela suíte: offline, determinístico) |

E uma fora dos blocos de provider, pela mesma lógica condicional:

| Condição | Exige |
| --- | --- |
| `CREW_LLM_USAGE_ENABLED=true` | `CREW_API_APP_INTERNAL_URL` — URL **base** do api-app (o path `/internal/llm-usage` é acrescentado pelo sink) |

Só testes: `AI_SQUAD_TEST_DB` (banco Postgres descartável para `-m pg`).

### O que o cliente escolhe por sessão

`POST /squad/sessions` exige `squad` (sem ele não há time nem receita — a receita vem do
manifesto do time). `models` é **opcional** e, quando presente, vence a config: cada spec
é validado na admissão, e um spec inválido devolve `422` **sem** consumir vaga do teto de
concorrência. O par que de fato rodou fica gravado em `models_effective`.
