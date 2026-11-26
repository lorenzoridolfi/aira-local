# Orquestração de personas na ministack — Tasks

**Spec**: `.specs/features/personas-orquestracao-ministack/spec.md`
**Status**: T1–T6 concluídas. Cadeia verificada rodando de verdade na ministack, **incluindo o
callback HTTP → Postgres** (T6, 27/08).

## Relatório de execução (T4 — verificação REAL)

Publicando **na fila** (não invocando a lambda na mão), com `--mock-llm` via
`scripts/dev/mock-llm-server.py`:

```
publicado na FILA: job=04effee5-… quantidade=5
t= 1.0s planejado  pend= 2 | 0:conc/promp 1:conc/promp 2:conc/promp 3:em_a/voz 4:pend/-
t= 2.0s concluido  pend= 0 | 0:conc/promp 1:conc/promp 2:conc/promp 3:conc/promp 4:conc/promp
=== fim em 2.0s ===  personas concluidas: 5/5   grupo derivado: 'Publico jovem urbano interessado'
```

**Evidência independente do número de invocações** (contagem no log do mock LLM):
26 chamadas = **1** de lote (`quantidade_pedida=5`) + **25** de etapa = 5 personas × 5 etapas com
LLM. Bate exatamente com 5 invocações da `aira-persona-generate-local`.

**Paralelismo**: em t=1,0 s quatro personas já haviam saído de `pendente` — o fan-out roda
concorrente de verdade, o que o simulador em processo único não consegue mostrar.

Também confirmados de ponta a ponta, em execução real (não em teste unitário):
- `grupo` derivado das instruções com o payload mandando `grupo: None` (T12/ROLL-14);
- `sub_etapa` gravada no Redis a cada etapa (T10/ROLL-16);
- `dados_completos` de ~13 KB por persona.

**Não exercitado NESTA rodada**: o callback HTTP → Postgres, porque a api-personas não foi
subida (o handler loga a falha e segue, igual em produção). A cadeia até o Redis está provada.
▶ Fechado em **T6** (27/08), abaixo — e foi lá que apareceu o defeito do `grupo_id=''`.

### Percalços que viraram conhecimento

1. **musl, não glibc.** Primeira tentativa usou `manylinux2014_x86_64` (o palpite óbvio, já que a
   AWS é Amazon Linux). O runtime é **Alpine**: o `.so` do `pydantic_core` não carregava, e a
   mensagem — `No module named 'pydantic_core._pydantic_core'` — não menciona libc. Só o
   `ctypes.CDLL` do `.so` dentro da lambda revelou:
   `Error loading shared library ld-linux-x86-64.so.2`.
2. **Duas tags musllinux.** `pydantic-core` publica `musllinux_1_2`, `jiter` (dep do openai) só
   publica `musllinux_1_1`. Com uma tag só, o pip aborta.
3. **O pip do `python3` desta máquina é 21.1.1 (Python 3.8)** e não conhece `musllinux_1_2` — o
   script passou a escolher o primeiro Python ≥ 3.11 do PATH.
4. **O mock de LLM precisou obedecer ao prompt.** Devolvendo 1 perfil por chamada, o
   `gerar_perfis_basicos` falhava com `PersonaCountError: obtidas 4 de 5 após 3 tentativas` — que
   é o comportamento CORRETO do sistema. O mock passou a ler
   `**QUANTIDADE DE PERSONAS A GERAR:** N` do prompt.
5. **`provision-aws.mjs` apagaria as chaves novas**: ele reescreve `local/aira/app` inteiro com
   `UpdateSecret`. As duas chaves foram adicionadas lá também, senão rodar os dois scripts em
   ordem inversa deixaria a api-personas em 503 sem pista.

## Medições que sustentam o plano (feitas antes de escrever qualquer código)

ministack `3.0.0.dev`, edition `light`, em `localhost:4566`:

| Sonda | Resultado |
| --- | --- |
| runtime declarado `python3.13` | roda **Python 3.12.13**, `Linux-6.12.76-linuxkit-**x86_64**` |
| `boto3` no runtime | **AUSENTE** — `Runtime.HandlerError: No module named 'boto3'` |
| layer publicado + anexado | módulo do layer importado dentro do handler |
| `Invoke` sync / `InvocationType=Event` | 200 com payload / 202 |
| event source mapping SQS→Lambda | `Enabled`; fila drenou em ~2 s |
| rede de dentro da lambda | `host.docker.internal:6379` OK · `redis:6379` OK · `localhost:6379` recusado |

As duas últimas linhas decidem `REDIS_HOST`; a segunda decide o conteúdo do layer de deps.

---

### T1: Empacotar os dois layers

**Requisitos**: ORQL-01, ORQL-03
**Where**: `scripts/dev/provision-orchestration-local.mjs` (novo)
**Done when**:
- [ ] `aira-deps-local`: `pip install --platform manylinux2014_x86_64 --python-version 3.12
      --only-binary=:all: --target` de `boto3`, `openai`, `pydantic`, `redis` — plataforma do
      RUNTIME, não da máquina (o `pydantic-core` é binário: wheel de macOS não carrega no container).
- [ ] `aira-persona-domain-local`: cópia de `apps/microservices/layers/aira-persona-domain-layer/python/`,
      sem transformação.
- [ ] Zips gerados em `.lambdas-dist/` (já gitignored, mesmo destino de `package-lambdas.mjs`).
- [ ] Publicar com `PublishLayerVersion` e usar o ARN da versão nova nas funções.
**Gate**: uma função com os 2 layers importa `boto3`, `openai`, `pydantic`, `redis`,
`persona_worker` e `redis_job_store` sem erro.

### T2: Criar/atualizar as 3 funções

**Requisitos**: ORQL-01, ORQL-02, ORQL-04, ORQL-05
**Where**: mesmo script
**Done when**:
- [ ] Código = `src/handler.py` de cada lambda, **sem patch** (ORQL-02).
- [ ] `AWS_ENDPOINT_URL` + credenciais + região nas env vars, para o `boto3.client()` sem
      `endpoint_url` dos handlers cair na ministack (ORQL-04).
- [ ] `REDIS_HOST=host.docker.internal`, `API_INTERNAL_BASE_URL=http://host.docker.internal:5802`.
- [ ] `PERSONA_GENERATE_FUNCTION_NAME` e `ORCHESTRATION_CONFIG_SECRET_ARN` coerentes com os nomes
      `-local`.
- [ ] Idempotente: função existente recebe `UpdateFunctionCode` + `UpdateFunctionConfiguration`.
**Gate**: `Invoke` direto da `aira-persona-generate-local` com um payload sintético grava a persona
no Redis.

### T3: Fila, DLQ, event source mapping e secrets

**Requisitos**: ORQL-01, ORQL-06
**Where**: mesmo script
**Done when**:
- [ ] `aira-orchestration-local` + `aira-orchestration-dlq-local` com `RedrivePolicy maxReceiveCount=5`.
- [ ] ESM da fila → `aira-orchestration-local` com `FunctionResponseTypes=[ReportBatchItemFailures]`,
      criado só se ainda não existir para o par (fila, função).
- [ ] Secret `local/aira/orchestration-config` com `PERSONA_ORCHESTRATION_FUNCTION_NAME`.
- [ ] `local/aira/app` recebe `SQS_ORCHESTRATION_QUEUE_URL` e `INTERNAL_ORCHESTRATION_TOKEN`, com o
      token idêntico ao da env da `aira-persona-generate-local`.
**Gate**: `aws sqs list-queues` mostra as duas filas; `get_secret_value` mostra as três chaves.

### T4: Verificação ponta a ponta REAL

**Requisitos**: ORQL-07
**Done when**:
- [ ] Publicar 1 mensagem pedindo N personas e observar **N invocações** da
      `aira-persona-generate-local` (contadas nos logs/estado do job, não presumidas).
- [ ] Estado final do job no Redis: `meta.status` terminal e N personas em `concluido`.
- [ ] Registrar o que NÃO foi exercitado e por quê.
**Gate**: saída da execução colada no relatório desta task.

### T5: Corrigir as afirmações erradas

**Requisitos**: ORQL-08
**Where**: `scripts/dev/test-persona-orchestration-e2e.py` (docstring),
`.specs/features/personas-orquestracao-assincrona/tasks.md` (relatório T19), `docs/local-dev.md`
**Done when**:
- [ ] Cada um dos três diz o que foi medido, com a data, e aponta para o novo script.
- [ ] O simulador em processo continua documentado como alternativa (roda sem Docker).

### T6: Fechar o callback HTTP → Postgres (27/08/2026)

**Requisitos**: ORQL-07 (resto de T4)
**Where**: nenhum arquivo de produção — relatório abaixo. Único código tocado:
`scripts/dev/mock-llm-server.py` (injeção de falha, ver "Falha induzida").
**Done when**:
- [x] api-personas de pé (`uvicorn ... --port 8000`) recebendo o callback das lambdas.
- [x] `POST /personas/orquestracao` com auth de verdade devolve `job_id` + `ticket`.
- [x] Contagem independente das invocações da `aira-persona-generate-local`.
- [x] Linhas no Postgres com o `grupo` derivado, e `meta.status = persistido`.
- [x] Um job com falha na LLM termina mesmo assim e o terminal reporta a contagem.
**Gate**: números colados abaixo, com o que NÃO fecha marcado como tal.

#### Como foi rodado

A pilha de T1–T5 seguia provisionada (ministack, Redis, 3 funções, fila, ESM). Somou-se:

```bash
python3 scripts/dev/mock-llm-server.py --port 8099 &
cd apps/api-personas-sinteticas-quali && .venv/bin/python -m uvicorn \
    personas_sinteticas_quali.main:app --port 8000 --app-dir src &
```

A auth da api-personas é **gateway trust** (`adapters/http/auth.py`): sem gateway, o
`x-user-sub`/`x-tenant-id` vão no `curl` e o POST é o mesmo que o front faz.

⚠️ O `DATABASE_URL` efetivo vem do **secret** `local/aira/app`, não do `.env` (`database_url`
não está em `_BOOTSTRAP_FIELDS`), e aponta para o **RDS dev**. Foi contra ele que se rodou.
As 23 linhas criadas foram apagadas no fim: `personas.personas` voltou de 382 para os 359 do
começo.

#### O que fechou

| Critério | Evidência |
| --- | --- |
| POST devolve ticket | `202` com `job_id` + `ticket` + `expires_in: 1800` |
| N invocações da generate | log do mock: **1** chamada de lote (`quantidade_pedida=3`) + **15** de etapa = 3 personas × 5 etapas |
| SSE chega a terminal | `{"tipo":"concluido", ..., "falhas": 0}` |
| Callback → Postgres | **1** `POST /personas/interno/.../concluido` → `204`, e 3 linhas novas |
| `grupo` derivado | `'Jovens corretores seguros Paulo'` nas 3 linhas, a partir de `grupo: None` no payload |
| `grupo_id` | `NULL` — a correção de `18b19670` de fato fecha o `ForeignKeyViolationError` |
| `meta.status` | `persistido`, `pendentes = 0` |
| Tamanho do `dados` | ~11,9 KB por persona |

O `criado_em` das 3 linhas se espalha por ~3 s (11:46:55 → 11:46:59) com **um** callback só:
é o RTT da VPN por `INSERT`, um `datetime.now()` por linha dentro do mesmo UoW.

#### Descobertas que o gate unitário não pega

**1. Existe uma janela de ~0,7 s em que o SSE responde 404** (`Job não encontrado`) depois que o
POST já devolveu 202 + ticket. Medido:

```
POST 202 em 0.037s  job=d3870d53-…
t= 0.04s  stream HTTP 404   t= 0.15s 404   t= 0.26s 404
t= 0.37s  404   t= 0.48s 404   t= 0.59s 404
t= 0.70s  stream HTTP 200  <- job visível no Redis
```

A causa é estrutural, não um bug: o POST publica na SQS e volta; a chave do job no Redis só
nasce quando a `aira-orchestration` consome a mensagem. **Na AWS essa janela é maior** — SQS +
cold start de Lambda.

O front **sobrevive** a isso por acidente feliz de desenho: `orquestracaoEventSource`
(`apps/web/src/features/synthetic-users/services/personas-orquestracao.ts`) não trata `onerror`
como fim, e o `EventSource` reconecta sozinho até `maxReconexoes = 5`. Com o backoff padrão do
browser (~3 s), isso dá ~15 s de tolerância. **É esse número que T15 tem de conferir em `dev`
com Lambda fria**: se o primeiro `planejado` demorar mais que isso, a tela desiste com
`interrompido` enquanto o job segue vivo — e `onopen` nunca chega a zerar o contador, porque um
404 não abre conexão nenhuma.

**2. Uma persona pode ser persistida DEGRADADA e reportada como sucesso.** Com o mock devolvendo
500 nas chamadas de etapa (`--falhar-a-partir-de 8`): **234 injeções de 500, 8 chamadas
atendidas — e as 4 personas concluíram**, com o SSE dizendo `"4 personas geradas com sucesso!"`
e `falhas: 0`. Só o tamanho no banco denuncia:

| Job | `dados` por persona |
| --- | --- |
| saudável | 11 867 – 11 964 B |
| com falha na LLM | 8 404 · 8 415 · 9 958 · 11 914 B |

Diferença por seção, na pior delas: `arco_na_categoria` **2 B** contra 183 B, `narrativa` 332
contra 681, `mapa_ignorancia` 83 contra 196, `prompt_simulacao` 3 120 contra 4 657.

A causa está no layer de domínio, e é deliberada:
`camada_psicografica.py:530` captura `except Exception`, imprime `⚠️ Narrativa fallback` e
devolve um bloco vazio (`"arco_na_categoria": []`). **Não é regressão desta onda** — o caminho
síncrono faz igual. O que a orquestração acrescenta é o rótulo: o contador `falhas` conta
persona que morreu inteira, não persona que perdeu etapas, então o terminal afirma sucesso.

Consequência prática: `--falhar-a-cada N` (falha transitória) **não derruba nada** — o cliente
de LLM tenta de novo e conclui. Foi preciso falha **persistente** para produzir degradação.

#### O que continua sem exercitar

- **A DLQ e o `maxReceiveCount=5`**: nenhuma mensagem foi mandada para o fundo do poço.
- **Persona que falha INTEIRA** (`status=falha` no Redis, `falhas > 0` no terminal): as duas
  formas de sabotar a LLM ou não derrubam (retry) ou degradam sem falhar. Derrubá-la exige
  atacar outro ponto — o `criar_plano`/`marcar_falha`, não a LLM.
- **Tudo que é AWS de verdade**: IAM, VPC, cold start, timeout de 15 min, CloudWatch. Continua
  sendo T15 do rollout, e continua bloqueado pelo PEDIDO-INFRA.
