# tasks — api-ai-squad sem defaults

Escopo: `apps/api-ai-squad` exclusivamente. `[P]` = paralelizável com as irmãs do mesmo bloco.
Ver [`spec.md`](./spec.md) para requisitos e riscos.

## Status — 2026-07-25

| Task | Estado |
|---|---|
| T1a secret AWS `dev/aira/app` | ✅ **APLICADO** — 26 chaves `CREW_*` adicionadas (102 → 128), 0 alteradas; versão `44c523b7` |
| T1b bootstrap local (`provision-aws.mjs`) | ✅ código — ⚠️ **não executado** (LocalStack fora) |
| T1c task definition ECS | ⛔ **NÃO FEITA** — precisa de `CREW_API_PORT=5802` **e** `AWS_REGION`; bloqueia T14 |
| T15 rename para prefixo `CREW_` | ✅ `DB_SCHEMA`+5 genéricas → `CREW_*` |
| T2 helpers + erro agregado | ✅ |
| T3 envs sempre obrigatórias | ✅ |
| T4 bloco condicional por provider | ✅ |
| T5 injeção do secret fail-loud | ✅ |
| T6 cadeias para Ollama (+R9) | ✅ — eram **6** sites, não 5 |
| T7 remoção do `FallbackProvider` | ✅ |
| T8 resolução única da síntese | ✅ — `azure` **não era suportado** ali |
| T9 contrato do POST | ✅ |
| T10 validar `models` na admissão | ✅ |
| T11 `models_effective` + migration | ⚠️ código ✅ · migration **não aplicada** (sem Postgres local) |
| T12 fixture de env da suíte | ✅ |
| T13 entrypoint + README + .env.example | ✅ |
| T14 UAT no dev | ⛔ **NÃO FEITA** — depende de T1 e de deploy |

**Suíte:** 193 passam, 46 skipped, **22 falham — exatamente a baseline** medida antes de
qualquer alteração (`git stash` + diff de nomes). Zero regressões introduzidas. As 22 são
pré-existentes, em `test_opportunity_committee`, `test_crisis_committee` e
`test_concept_ideation_sprint`, e não têm relação com esta spec.

**Novos testes:** 33 — `test_config_required.py`, `test_no_default_provider.py`,
`test_create_contract.py` e `test_provision_parity.py` (este último trava o drift entre
`config.py` e `scripts/dev/provision-aws.mjs`, que vivem em diretórios diferentes e nada
mais liga).

### Envs renomeadas (T15)

O secret da plataforma é compartilhado: chave sem prefixo é injetada no ambiente de todos
os apps. Além do `DB_SCHEMA` pedido, o mesmo critério alcançou 5 genéricas que iriam para
o secret pela primeira vez nesta entrega — `API_PORT=5803` lá dentro chegaria ao api-app e
ao gateway.

| Antes | Depois |
|---|---|
| `DB_SCHEMA` | `CREW_DB_SCHEMA` |
| `API_HOST` · `API_PORT` | `CREW_API_HOST` · `CREW_API_PORT` |
| `POOL_SIZE` · `MAX_OVERFLOW` · `POOL_RECYCLE` · `ECHO_SQL` | `CREW_DB_POOL_SIZE` · `CREW_DB_MAX_OVERFLOW` · `CREW_DB_POOL_RECYCLE` · `CREW_DB_ECHO_SQL` |

`db_schema` também entrou no `ExcludeFieldsSource`: o campo pydantic casava por NOME com
uma env `DB_SCHEMA`, então uma chave de outro serviço venceria o `CREW_DB_SCHEMA` em
silêncio e o ORM criaria tabelas no schema errado.

**Continuam sem prefixo, de propósito** (mesma semântica entre apps, valor de fato
compartilhado): `DATABASE_URL`, `REDIS_URL`, `AWS_*`, `AZURE_OPENAI_API_KEY/ENDPOINT/
API_VERSION`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY/BASE_URL`.

---

## Bloco 0 — Pré-requisito de infra (gate de bloqueio)

### T1 · Inventário de env aplicado ao secret e à task definition
- **O quê:** produzir a lista definitiva das envs de R2.4 + R2.5 (**bloco `azure` apenas**, por D-5)
  com os valores de dev; aplicar no secret `dev/aira/app`; alterar a task definition do ECS para
  definir `API_PORT=5802`.
- **Onde:** secret `dev/aira/app` · task definition `Aira-Cluster` (fora deste repo)
- **Depende de:** —
- **Feito quando:** o secret contém todas as chaves e a task definition define `API_PORT`
- **Gate:** ⛔ **bloqueia T13/T14.** Sem isto o serviço não sobe no ECS (RK-1)
- **Decidir aqui, não herdar:** `CREW_SYNTH_PRIOR_SECTION_MAX_CHARS` e `CREW_SYNTH_PRIOR_MAX_CHARS`
  hoje valem 5000/24000 porque foram dimensionados para a janela de 8192 tokens do `qwen3:14b`.
  Com Azure (D-5) o valor certo é outro — escolher conscientemente em vez de copiar o atual
- **Não vão para o secret:** nenhuma env `CREW_OLLAMA_*`, `CREW_GROQ_*`, `OPENAI_*`, `ANTHROPIC_*`.
  Com D-5 elas deixam de ser exigidas; incluí-las recria por hábito o que a spec remove
- **Nota:** o papel SSO é read-only para várias operações — se a alteração da task definition não
  passar, isto vira solicitação para o time de infra e T9 fica parada até então

---

## Bloco 1 — Fundação de config

### T2 · Helpers de leitura obrigatória + erro agregado
- **O quê:** `_required`, `_required_int`, `_required_float`, `_required_bool` e `ConfigError`;
  coletor que acumula as faltantes e levanta uma vez com a lista completa
- **Onde:** `src/config.py`
- **Reusa:** o padrão fail-loud já existente em `require_valid_database_url` (que valida **fora**
  do envelope pydantic justamente para não ecoar credencial — manter a mesma disciplina)
- **Feito quando:** R2.1, R2.2, R2.3 satisfeitos
- **Testes:** `tests/test_config_required.py` (novo) — faltante única, múltiplas faltantes,
  mensagem não ecoa valor
- **Gate:** `pytest tests/test_config_required.py`

### T3 · Converter as envs sempre obrigatórias
- **O quê:** aplicar os helpers a todas as constantes de R2.4; remover o 2º argumento de todo
  `os.getenv` do arquivo; nova `CREW_SYNTH_TEMPERATURE`
- **Onde:** `src/config.py`
- **Depende de:** T2
- **Feito quando:** A1 (`grep` = 0)
- **Testes:** ampliar `test_config_required.py`
- **Gate:** A1 + `pytest`

### T4 · Obrigatoriedade condicional por provider
- **O quê:** resolver `CREW_LLM_PROVIDER`/`CREW_SYNTH_PROVIDER` primeiro, validar contra o conjunto
  conhecido (R2.6) e então exigir só o bloco de envs da união dos dois (R2.5); desacoplar
  `CREW_SYNTH_BASE_URL` de `CREW_OLLAMA_BASE_URL`
- **Onde:** `src/config.py`
- **Depende de:** T3
- **Feito quando:** provider desconhecido ⇒ `ConfigError`; azure selecionado não exige chave da Anthropic
- **Testes:** parametrizado sobre os 6 providers
- **Gate:** `pytest -k provider`

### T5 · Injeção do secret fail-loud
- **O quê:** `_inject_secret_env` levanta em vez de logar (R6); ARN ausente também levanta (R6.1);
  no-op sob `pytest` preservado
- **Onde:** `src/config.py:56-93`
- **Depende de:** T2
- **Feito quando:** A7
- **Testes:** estender `tests/test_config_secret_env.py` (já existe)
- **Gate:** `pytest tests/test_config_secret_env.py`

---

## Bloco 2 — Camada de LLM

### T6 · [P] Eliminar as cinco cadeias para Ollama
- **O quê:** R3 nos cinco sites — `_make_provider`, `_default_model`, `build_provider` (spec vazio
  e spec sem modelo), `active_model`
- **Onde:** `src/llm/provider.py:582-609,646-654` · `src/config.py:208-216`
- **Depende de:** T4
- **Feito quando:** A6, com **um teste por site** (não um teste representativo)
- **Testes:** `tests/test_no_default_provider.py` (novo); estender `test_openai_compat_provider.py`
- **Gate:** A2 + A6

### T7 · [P] Remover o `FallbackProvider`
- **O quê:** R5 — apagar a classe, `CREW_LLM_FALLBACK` e o embrulho em `get_llm_provider`
- **Onde:** `src/llm/provider.py:429-482` · `src/config.py:120`
- **Depende de:** T4
- **Feito quando:** nenhuma referência a `FallbackProvider` no serviço
- **Testes:** remover os que cobrem o fallback; afirmar que falha do provider vira `phase_ok=False`
- **Gate:** `pytest`

### T8 · [P] Resolução única do provider de síntese
- **O quê:** substituir os 4 ramos de `CrewRunner.__init__` por resolução explícita; mover o
  `0.2` hardcoded para `CREW_SYNTH_TEMPERATURE`
- **Onde:** `src/engine/runner.py:162-179` · `src/llm/provider.py:718-759`
- **Depende de:** T4
- **Feito quando:** um caminho só, sem herança implícita do stub
- **Testes:** estender `tests/test_runner_stub.py`
- **Gate:** `pytest tests/test_runner_stub.py tests/test_deliverable.py`

---

## Bloco 3 — Contrato e sessão

### T9 · Contrato do POST
- **O quê:** R1 — **só `squad`** vira obrigatório em `CreateSession`; mensagem nomeando o campo;
  recusa antes do semáforo (R1.1). `hitl` fica como está (D-4)
- **Onde:** `src/routes/sessions.py:55-72,176-219`
- **Depende de:** T4
- **Feito quando:** A4 — inclusive o caso positivo: POST **sem** `hitl` continua criando sessão
- **Testes:** estender `tests/test_api_flow.py`
- **Gate:** `pytest tests/test_api_flow.py`
- **Nota:** deixar o default de `hitl` com comentário apontando DV-1, para não ser lido no futuro
  como um default que escapou da varredura

### T10 · Validar `models` na admissão
- **O quê:** R4.1 — `build_provider` por spec **antes** do `try_acquire()`; `422` nomeando chave e spec
- **Onde:** `src/routes/sessions.py:176-202`
- **Depende de:** T6, T9
- **Feito quando:** A5 — inclusive a asserção de que **a vaga não foi consumida**
- **Testes:** estender `tests/test_phase_models.py`
- **Gate:** `pytest tests/test_phase_models.py`

### T11 · Fim do fail-soft de modelo + `models_effective`
- **O quê:** R4.2 (propagar em vez de "usando default") e R4.3 (gravar o par efetivo e expô-lo em
  `GET /sessions/{sid}`)
- **Onde:** `src/engine/runner.py:575-587` · `src/routes/sessions.py:100-106` · `src/store.py` ·
  `src/models.py` · nova migration Alembic
- **Depende de:** T10
- **Feito quando:** A8
- **Testes:** `tests/test_pg_store.py` (marcador `pg`)
- **Gate:** `pytest -m pg` — **nunca dois agentes com `-m pg` em paralelo** (o fixture faz
  `DROP SCHEMA crew CASCADE`)

---

## Bloco 4 — Suíte e boot

### T12 · Fixture de env da suíte
- **O quê:** R7 — `autouse` de sessão populando o conjunto obrigatório com `stub`, antes de
  qualquer import de `config`
- **Onde:** `conftest.py`
- **Depende de:** T3
- **Feito quando:** A9 — os 22 arquivos verdes
- **Gate:** `pytest` completo
- **Nota:** por ordem de import, na prática esta task **acompanha T3** em vez de segui-la

### T13 · `entrypoint.sh` e documentação de operação
- **O quê:** R8 — remover `${API_PORT:-5802}` e `${API_HOST:-0.0.0.0}`; registrar no `README.md`
  do serviço a lista completa de envs obrigatórias
- **Onde:** `entrypoint.sh` · `README.md` · `.env.example` (se existir)
- **Depende de:** T1 ⛔, T3
- **Feito quando:** container sobe com as envs do secret e falha alto sem elas
- **Gate:** build local do Dockerfile + `docker run` sem env ⇒ falha listando as faltantes

---

### T14 · UAT no ambiente dev — sessão real com Azure ponta a ponta
- **O quê:** criar uma sessão real após o deploy e provar A12: `degraded=false`,
  `panel_ok == panel_total`, nenhum slot `"não disponível"` no entregável. Confirmar RK-4
  (o quality gate veio pela Responses API ou caiu no fallback? checar o log por
  `structured: tentativa`)
- **Onde:** ambiente AIRA-DEV, via **gateway** (`/api/squad/sessions`, com Bearer)
- **Depende de:** T13, T1 ⛔
- **Feito quando:** A12 verde e o comportamento de RK-4 registrado neste arquivo
- **Custo:** ~24 chamadas ao Azure e ~11 min (ou ~7 min se `CREW_MAX_WORKERS` já tiver subido).
  É a única task que gasta cota — as demais rodam com provider `stub`
- **Testar pelas DUAS entradas:** `/api/squad/*` (gateway) **e** `/squad/*` (ALB direto). São
  caminhos distintos e o segundo não passa por auth (G4); um boot fail-loud que funcione só num
  deles não está provado

---

## Ordem de execução

```
T1 ⛔ (infra, em paralelo com o desenvolvimento; bloqueia o deploy)

T2 → T3 → T4 ┬→ T6 [P] ┐
             ├→ T7 [P] ├→ T9 → T10 → T11
             └→ T8 [P] ┘
     T3 → T12 (junto)
     T2 → T5
     T1+T3 → T13 → T14
```

**14 tasks · 4 blocos + UAT.** Único ponto de serialização forte: T2 → T3 → T4, porque todo o
resto lê config.

**R9** (catálogo não sonda Ollama, `default_*` → `configured_*`) entra em **T6**, que já mexe em
`provider.py` na mesma região — não vale uma task própria.

> ⚠️ Após qualquer bloco `[P]` executado por sub-agentes paralelos, revisar o `git diff` de
> **todos** os arquivos antes de commitar — T6/T7/T8 tocam o mesmo `provider.py`.
