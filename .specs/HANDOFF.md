# Handoff

**Date:** 2026-06-10
**Feature:** Análise comparativa `db.py` — `api-personas-sinteticas-quali` vs `api-personas-tmp`
**Task:** Análise read-only (sem alteração de código) — **Concluída**

> **Escopo do resultado:** diferenças **puramente decorrentes da migração sqlite cru → SQLAlchemy ORM
> foram desconsideradas** (a pedido). Foca-se apenas em diferenças **funcionais** de métodos.

## Completed ✓

- Comparação dos dois `db.py`:
  - `apps/api-personas-sinteticas-quali/db.py` — 809 linhas, 48 funções
  - `apps/api-personas-tmp/db.py` — 622 linhas, 41 funções
- **Resultado filtrado:** após excluir os artefatos da migração ORM, **`tmp` não tem nenhum método
  exclusivo** — toda a diferença real é **adição feita no `quali`**.
- **Métodos exclusivos do `quali` (9 — funcionalidade nova, não relacionada à migração):**
  - **Auth/usuários (5):** `_user_to_dict` (l.735), `upsert_user` (l.743), `get_user_by_email` (l.769), `upsert_credentials_user` (l.777), `get_user_by_sub` (l.804)
  - **Status por persona na entrevista (4):** `incrementar_processadas_entrevista` (l.364), `criar_status_persona_entrevista` (l.373), `atualizar_status_persona_entrevista` (l.385), `get_status_personas_entrevista` (l.404)
- **Desconsiderado (artefato sqlite → SQLAlchemy, NÃO conta como diferença funcional):**
  - `db()` (tmp, l.155) — conexão sqlite; substituída por `database.get_session` no `quali`
  - `_migrar_estrutura_personas(con)` (tmp, l.55) — migração ad-hoc de schema sqlite
  - `_resumo_from_dados` (tmp, l.180) ↔ `_resumo_from_row` (quali, l.86) — **mesmo helper**, só renomeado (row sqlite vs objeto ORM)
- **Conclusão:** ignorando a troca de camada de persistência, os dois arquivos têm a mesma superfície
  funcional, exceto pelos **9 métodos que o `quali` adicionou** (autenticação/usuários + rastreamento
  de status por persona na entrevista).

## Métodos do `quali` não utilizados em `api-personas-tmp`

Cruzamento de uso (call-sites em todo o app `api-personas-tmp`, fora de `venv/__pycache__`):
- Das **48 funções** de `quali/db.py`: **38 são chamadas** no tmp, **10 não**.
- **10 não utilizadas no tmp:**
  - Auth/usuários (5): `upsert_user`, `get_user_by_email`, `upsert_credentials_user`, `get_user_by_sub`, `_user_to_dict`
  - Status por persona na entrevista (4): `criar_status_persona_entrevista`, `atualizar_status_persona_entrevista`, `get_status_personas_entrevista`, `incrementar_processadas_entrevista`
  - Helper (1): `_resumo_from_row` — ⚠️ artefato de renomeação (tmp usa `_resumo_from_dados`); fora do filtro sqlite→ORM
- **Resultado efetivo (aplicando o filtro sqlite → SQLAlchemy): 9 métodos** = funcionalidade nova do `quali` (auth/usuários + status por persona) ausente no `tmp`.

## In Progress

- Nenhuma. Análise finalizada.

## Pending

- (Opcional) Diff de assinatura função a função (impacto do `user_id`)
- (Opcional) Comparar implementação interna de uma função comum (ex.: `criar_persona` ORM vs sqlite cru)
- (Opcional) Confirmar se `api-personas-tmp` é legado/descartável ou ainda em uso

## Blockers

- Nenhum.

## Context

- Branch: `homolog`
- Uncommitted: nenhum (tarefa foi read-only; nada alterado no código)
- Relatório completo também em: `~/.claude/plans/a-api-personas-sinteticas-quali-e-api-pe-wild-chipmunk.md`
- Evidência: `grep -nE '^\s*(async\s+)?def\s+|^\s*class\s+'` nos dois arquivos + leitura de imports (linhas 1-17 `quali` / 1-9 `tmp`)

## Comparativo de `services/` — quali x tmp

Levantamento read-only de `apps/*/services/*.py` (símbolos via `grep` de `def`/`class`).

### Arquivos de service

| Arquivo | quali | tmp | Observação |
|---|---|---|---|
| `__init__.py` | ✅ | ✅ | vazio |
| `auth.py` | ✅ (144 l) | ❌ | **exclusivo do quali** — autenticação |
| `camada_helper.py` | ✅ | ✅ | assinatura difere (provider) |
| `entrevista.py` | ✅ (449 l) | ✅ (424 l) | |
| `persona.py` | ✅ (602 l) | ✅ (631 l) | |
| `processar.py` | ✅ | ✅ | |
| `settings.py` | ✅ | ✅ | assinatura difere |

→ **quali tem 7 services; tmp tem 6.** Único arquivo exclusivo: **`auth.py`** (no quali).

### Funções exclusivas do quali

- **`auth.py` (inteiro, 6 funções):** `verificar_google_token`, `_gerar_jwt`, `autenticar_google`,
  `_autenticar_google`, `autenticar_credentials`, `_autenticar_credentials` — login Google + por
  credenciais + emissão de JWT. (Casa com as funções `*_user*` do `db.py`.)
- **`entrevista.py`:** `_max_workers`, `_processar_uma_persona` (paralelização por persona),
  `sintetizar_entrevista_stream` (síntese via SSE streaming).
- **`persona.py`:** `_worker_persona` (worker de geração paralela de personas).

### Funções exclusivas do tmp

- **`entrevista.py`:** `_is_reasoning_model`, `sintetizar_entrevista` (síntese **não-streaming** —
  equivalente funcional ao `sintetizar_entrevista_stream` do quali, sem SSE).

### Diferenças de assinatura (mesma função, contrato diferente)

- **`user_id` (multiusuário):** todas as services de dados do quali propagam `user_id`; no tmp não existe.
- **`provider: LLMProvider` (abstração multi-LLM):** quali injeta provider em
  `camada_helper.make_camada`, `entrevista.*`, `persona.*`, `processar.processar_respostas`; tmp não.
- **`settings.save_settings`:** quali `(provider, model, temperature, max_tokens, top_p)`
  vs tmp `(api_key, model)`.

### Leitura arquitetural

Além da migração de persistência (sqlite→ORM, já documentada), o quali evoluiu as services com:
(1) **autenticação dedicada** (`auth.py`), (2) **paralelização** (`_max_workers`, `_worker_persona`,
`_processar_uma_persona`), (3) **síntese por streaming SSE** (`sintetizar_entrevista_stream`),
(4) **abstração de provider LLM** (`LLMProvider`) e (5) **multiusuário** (`user_id`).

## Deep-dive: `entrevista.py` — quali (449 l) × tmp (424 l)

Mesma espinha dorsal (extrai roteiro → processa personas em thread → sintetiza), com 5 divergências estruturais.

1. **Resolução do cliente LLM**
   - quali: `provider: LLMProvider` injetado (`provider.client`/`.model`); `is_reasoning_model` de `infra.llm_client`.
   - tmp: lê `db.get_setting("openai_api_key"/"openai_model")` e instancia `OpenAI(...)` hardcoded; `_is_reasoning_model` local (prefixos `o1/o3/o4`).
2. **Processamento das personas (maior diferença)**
   - quali: **paralelo** — `ThreadPoolExecutor(max_workers=_max_workers())` + `_processar_uma_persona` por persona, coletado com `as_completed`. `_max_workers()` lê `config.INTERVIEW_MAX_WORKERS` (default 10).
   - tmp: **sequencial** — `for row in rows:` inline.
3. **Status por persona**
   - quali: `criar/atualizar_status_persona_entrevista` (`concluido`/`erro`+msg) + `incrementar_processadas_entrevista`. Final grava `processadas=ok_count` (só sucessos).
   - tmp: sem status por persona; `processadas += 1` **mesmo em erro** (conta falha como processada).
4. **Síntese**
   - quali: `sintetizar_entrevista_stream` — generator **SSE** (`progress`/`done`/`error`), pré-varre `total_steps` e emite `pct`.
   - tmp: `sintetizar_entrevista` — síncrono, retorna dict no final, sem progresso.
5. **Recuperação de `prompt_simulacao` (⚠️ possível regressão)**
   - tmp (mais rico): `gerar_prompt_simulacao(perfil_basico, calibracao, identidade=identity_core, resumo_persona=resumo_persona)`.
   - quali (mais enxuto): `gerar_prompt_simulacao(perfil_basico, calibracao)` — **não** passa `identidade`/`resumo_persona`.
   - **Ação pendente:** confirmar se é mudança intencional na assinatura do `camada` ou perda de contexto na migração.

**Diferenças menores:**
- Sanitização de filename: quali usa `re.sub(r"[^a-zA-Z0-9._-]", "_", os.path.basename(filename))` (anti path-traversal); tmp usa `filename` cru.
- `camada_cache`: quali cria instância única antes do executor (compartilhada read-only); tmp cria lazy.
- `make_camada`: quali recebe `provider`; tmp não. `user_id`: presente só no quali.

**Funções exclusivas:** quali → `_max_workers`, `_processar_uma_persona`, `sintetizar_entrevista_stream`; tmp → `_is_reasoning_model`, `sintetizar_entrevista`.

## Deep-dive: `persona.py` — quali (602 l) × tmp (631 l)

> **Base da comparação:** versão **commitada (HEAD)** do quali, que é **paralela**. O working tree
> tem um rollback para sequencial ainda **não commitado**.

Insight central: **evolução divergente** — o quali avançou em **infraestrutura**, o tmp avançou em **metodologia de geração de personas**.

### A) Onde o quali está à frente (infra)
- **Multiusuário:** todas as funções recebem/propagam `user_id`; tmp não.
- **Abstração de provider:** `make_camada(provider: LLMProvider)`; tmp usa `make_camada()` hardcoded.
- **Paralelismo:** os 3 geradores SSE (`gerar_personas_sse`, `gerar_direto_sse`, `confirmar_preview_sse`) usam `_worker_persona` + `ThreadPoolExecutor(MAX_WORKERS=5)` + `queue.Queue`; tmp é sequencial inline. *(⚠️ rollback sequencial pendente no working tree.)*

### B) Onde o tmp está à frente (metodologia) — ⚠️ possível perda na migração
- **`_construir_dados_persona`:**
  - tmp: usa `camada.construir_identidade_completa(perfil)` (**pipeline v3 / "metodologia 19/05/2026"**, Etapa 3 de demografia eliminada) e devolve campos de **briefing** (`nome_grupo`, `resumo_grupo`, `contexto_produto_servico`, `ganhos`, `dores`, `necessidades`, `tipo_publico`, `atributos_comportamentais`/`atributos_definidos`).
  - quali: montagem **manual** de `questionario` + extração camada-a-camada (`extrair_demografia`/`criar_narrativa`/`extrair_personalidade`/`extrair_axiomas`/`extrair_conhecimento`); **sem** os campos de briefing.
- **`_aplicar_calibracao`:**
  - tmp: gera **Etapa 11 (`gerar_resumo_persona`)** e chama `gerar_prompt_simulacao(perfil, enriquecimento, tema, identidade=identity_core, resumo_persona=resumo_persona)`.
  - quali: `gerar_prompt_simulacao(perfil, enriquecimento, tema)` — **sem** `resumo_persona`/`identidade`. (Mesma divergência do `entrevista.py`, item 5.)

### C) Assinaturas de geração (tmp tem mais parâmetros de briefing)
- `gerar_direto_sse`: tmp tem `contexto_produto`/`tipo_publico` + inferência `_inferir_tipo_publico` + `resumo_grupo`/`nome_grupo`; quali tem `user_id`/`provider`, sem briefing.
- `gerar_atributos`: tmp tem `nome_grupo`/`perfil_personas`/`contexto_produto`; quali só `tipo_publico` (+`provider`).
- `gerar_preview`: tmp passa `contexto_produto`/`resumo_grupo`; quali `user_id`/`provider`.

### D) Iguais / equivalentes
- Idênticas: `_sse`, `_gerar_nome_grupo`, `_extrair_conteudo_arquivo`, `_extrair_docx`, `_extrair_perfil_do_texto`.
- Equivalentes: `gerar_de_arquivo_sse`, `interpretar_pesquisa_demografica` (quali só acrescenta `provider`/`user_id`).
- CRUD: `listar/obter/salvar/deletar_persona`, `listar/atualizar/deletar/limpar_preview` — mesma lógica, quali com `user_id`.

### Funções exclusivas
- quali → `_worker_persona` (worker do paralelismo).
- tmp → nenhuma exclusiva, mas várias funções carregam **lógica de briefing (Etapas 1–2 + B2B/B2C)** ausente no quali.

### Ação recomendada
Numa consolidação, o quali deveria **reincorporar do tmp**: (1) `construir_identidade_completa` (pipeline v3) + campos de briefing, e (2) a **Etapa 11 (`resumo_persona`)** com o `prompt_simulacao` enriquecido — preservando a infra do quali (multiusuário, provider, paralelismo).

---

# Análise: o processo de entrevista via endpoints × o script `generate_interview_responses_v2.py`

**Date:** 2026-06-10
**Task:** Mapear como o fluxo de entrevista qualitativa acontece pelos **endpoints** da
`api-personas-sinteticas-quali` e mostrar que o script standalone
`metodologia_testes/generate_interview_responses_v2.py` foi montado **a partir dos métodos que já
existem nesses endpoints** — **Concluída** (read-only).

> **Base:** spec do script em `.specs/features/interview-responses-v2-flow/spec.md`.
> **Fonte de verdade:** código lido (rotas/serviços/llm_client/config), `arquivo:linha` confirmados.

## TL;DR

O script v2 é uma **destilação single-process do que o endpoint faz em background**: mesma espinha
dorsal (carrega personas → monta system+user prompt da persona → 1 chamada LLM por persona → parse
de JSON → persiste), reescrita para rodar **fora da API** (sem DB, sem HTTP, sem ThreadPool),
trocando MySQL/SQLite por arquivos JSON e o `chat.completions` por **structured output + Responses
API (gpt-5+)**. O endpoint é a **referência arquitetural**; o script é a **versão de laboratório**
(metodologia/testes).

## Como o processo acontece pelos endpoints

Todos os routers sobem com prefixo `/api` (`main.py:54` → `app.include_router(entrevistas.router, prefix="/api", dependencies=_auth)`), protegidos por auth.

### Endpoints de entrevista (`routes/entrevistas.py`)

| Método | Path | Handler | Linha |
|---|---|---|---|
| POST | `/api/entrevistas/iniciar` | `iniciar_entrevista` | entrevistas.py:13 |
| GET | `/api/entrevistas/{id}/progresso` | `progresso_entrevista` | entrevistas.py:28 |
| GET | `/api/entrevistas/{id}/resultados` | `resultados_entrevista` | entrevistas.py:36 |
| GET | `/api/entrevistas/{id}/resultados-por-persona` | `resultados_por_persona` | entrevistas.py:47 |
| POST | `/api/entrevistas/{id}/sintetizar` (SSE) | `sintetizar_entrevista` | entrevistas.py:55 |
| GET | `/api/entrevistas/{id}/pdf` | `exportar_pdf` | entrevistas.py:68 |
| DELETE | `/api/entrevistas/{id}` | `excluir_entrevista` | entrevistas.py:81 |
| GET | `/api/entrevistas` | `listar_entrevistas` | entrevistas.py:89 |

### Fluxo (assíncrono, disparado pelo POST `/iniciar`)

```
POST /api/entrevistas/iniciar  (arquivo de roteiro + nome + persona_ids)
        │  services/entrevista.py:202  iniciar_entrevista()
        ├─ parse do roteiro (PDF/JSON/TXT) → utils/roteiro.parse_roteiro → [{bloco, pergunta}]
        ├─ db.criar_entrevista() → ps_entrevistas (status="pendente", roteiro JSON)
        ├─ threading.Thread(_processar_entrevista_job, daemon)   ◀── retorna JÁ ao cliente
        └─ resposta imediata: {entrevista_id, perguntas_encontradas, blocos}

_processar_entrevista_job()  services/entrevista.py:138
        ├─ db.get_personas_para_entrevista(user_id, persona_ids)
        ├─ status="processando", total_personas=N
        ├─ ThreadPoolExecutor(max_workers=_max_workers())   ◀── config.INTERVIEW_MAX_WORKERS (default 10)
        │     └─ por persona: _processar_uma_persona()  services/entrevista.py:30
        │            ├─ resolve prompt_simulacao calibrado (camada psicográfica) OU prompt genérico
        │            ├─ messages = [system, user(+regras de realismo + perguntas)]
        │            ├─ client.chat.completions.create(temperature=0.8 se não-reasoning, max=8000)
        │            ├─ regex extrai array JSON [{bloco, pergunta, resposta}]
        │            ├─ db.inserir_respostas_entrevista() → ps_respostas_entrevista
        │            └─ status por persona: ps_entrevista_persona_status (concluido/erro)
        └─ status="concluido", processadas=ok_count (só sucessos)

GET /api/entrevistas/{id}/progresso   → status, total, processadas, %, status por persona
POST /api/entrevistas/{id}/sintetizar → sintetizar_entrevista_stream() (entrevista.py:351): SSE
                                         por bloco/pergunta → ps_sinteses_entrevista / _perguntas
```

## Correspondência script v2 ↔ método do endpoint

Cada etapa do script tem **origem clara** num método do endpoint — daí a afirmação de que o script
"foi montado com base nos métodos que existem nos endpoints":

| Etapa | Script v2 (`generate_interview_responses_v2.py`) | Endpoint (origem) |
|---|---|---|
| Carregar personas | lê `--personas-file` JSON | `db.get_personas_para_entrevista` (DB) |
| Carregar perguntas | `PerguntasInput` (Pydantic) do `--perguntas-file` | `utils/roteiro.parse_roteiro` (PDF/JSON/TXT) |
| Filtrar personas | `--persona-id` / `--persona-index` / todas | `persona_ids` (CSV) no POST `/iniciar` |
| Montar prompt | `_build_prompts` (system demografia + user 7 grupos + REGRAS) | `_processar_uma_persona` (system calibrado/genérico + user com regras de realismo) |
| Roteamento por modelo | `_is_responses_api_model` (gpt-5+ → Responses API) | `infra/llm_client.is_reasoning_model` (llm_client.py:14) — só **suprime temperature**, segue em `chat.completions` |
| Chamada LLM | `_llm_call_structured` (structured output + fallback JSON) | `client.chat.completions.create` + regex/parse manual |
| 1 chamada por persona | loop sequencial (`for persona`) | `_processar_uma_persona` por persona (em ThreadPool) |
| Persistência | `respostas_{ts}_{nome}.json` em disco | `db.inserir_respostas_entrevista` → `ps_respostas_entrevista` |
| Progresso/status | logs no stderr | `ps_entrevista_persona_status` + GET `/progresso` |

## Onde o script DIVERGE do endpoint (decisões deliberadas do laboratório)

1. **Persistência:** script grava **arquivos JSON**; endpoint grava **tabelas** (`ps_entrevistas`, `ps_respostas_entrevista`, `ps_entrevista_persona_status`).
2. **Execução:** script é **sequencial** com **interrupção graciosa** (`SIGINT`/`SIGTERM`); endpoint é **paralelo** (`ThreadPoolExecutor`, default 10) sem interrupção cooperativa.
3. **Prompt:** script **sempre** usa os **7 grupos serializados em JSON + REGRAS INQUEBRÁVEIS** (~77 linhas); endpoint usa `prompt_simulacao` **calibrado** (camada psicográfica) quando existe, com **4 regras de realismo**, caindo para genérico (`roteiro.montar_prompt_persona`) quando não há calibração.
4. **Contrato de saída:** script valida via **Pydantic** (`ListaDeBlocos` → `Bloco.itens` → `PerguntaResposta`); endpoint espera **lista plana** `[{bloco, pergunta, resposta}]` e valida por **regex + parse manual**.
5. **API LLM:** script roteia **gpt-5+ para a Responses API** (`responses.parse`, sem temperature); endpoint permanece em `chat.completions` mesmo para reasoning models (apenas omite `temperature`).
6. **Síntese:** script **não** sintetiza (só coleta respostas); endpoint tem `sintetizar_entrevista_stream` (SSE por bloco/pergunta).

## Implicação prática

O script é o lugar certo para **iterar a metodologia de prompt** (os 7 grupos + REGRAS) e validar o
**structured output / Responses API** isoladamente. Quando a abordagem estabilizar, o caminho de
"promoção" é portar para `_processar_uma_persona` (entrevista.py:30): trocar o prompt calibrado/genérico
pelos 7 grupos e adotar structured output no `client.chat.completions`/Responses API — preservando a
infra do endpoint (DB, ThreadPool, status por persona, síntese SSE).

## Referências `arquivo:linha`

- Rotas: `routes/entrevistas.py:13-93`, registro em `main.py:54`
- Serviço: `services/entrevista.py` → `iniciar_entrevista:202`, `_processar_entrevista_job:138`, `_processar_uma_persona:30`, `_max_workers:22`, `sintetizar_entrevista_stream:351`
- LLM: `infra/llm_client.py:14` (`is_reasoning_model`)
- Config: `config.py:30` (`INTERVIEW_MAX_WORKERS`)
- Parse de roteiro/prompt: `utils/roteiro.py`
- Script: `metodologia_testes/generate_interview_responses_v2.py` (spec: `.specs/features/interview-responses-v2-flow/spec.md`)

---

# Variáveis de ambiente por API

**Date:** 2026-06-10
**Task:** Levantamento read-only das variáveis de ambiente consumidas por cada API — **Concluída**

> **Fonte de verdade:** variáveis efetivamente **lidas no código** (`process.env` / `ConfigService.get`
> nos apps NestJS; `os.getenv`/`os.environ` nos apps Python; bloco `Environment` do `template.yaml` no
> SAM), cruzadas com os `.env.example`. Valores/segredos dos `.env` **não** foram copiados — só os nomes.
> Defaults listados são os que aparecem no schema/código.

## Mapa de portas (HTTP default)

| API | Porta default | Stack |
|---|---|---|
| `api-gateway` | **3000** | Node/Fastify (proxy/BFF) |
| `api-app` | **3001** | NestJS |
| `api-auth` | **3002** | NestJS |
| `api-personas-sinteticas-quali` | **5802** | Python/FastAPI |
| `rag-pipeline-aws` | — (Lambda/SAM, sem porta) | Python |

## `api-gateway` (porta 3000)

Proxy/BFF que roteia para as demais APIs e valida o token Keycloak.

| Variável | Categoria | Obrigatória/Default | Finalidade |
|---|---|---|---|
| NODE_ENV | Server | Default: `development` | Modo de execução (development/test/production) |
| PORT | Server | Default: `3000` | Porta HTTP da gateway |
| HOST | Server | Default: `0.0.0.0` | Binding de interface de rede |
| LOG_LEVEL | Logging | Default: `info` | Nível de log (fatal/error/warn/info/debug/trace) |
| API_AUTH_URL | Upstream | Default: `http://localhost:3002` | URL base do `api-auth` (proxy `/auth`) |
| API_APP_URL | Upstream | Default: `http://localhost:3001` | URL base do `api-app` (proxy `/app` e upload) |
| API_PERSONAS_URL | Upstream | Default: `http://localhost:8000` | URL base do `api-personas` (proxy `/personas`) |
| CORS_ORIGIN | CORS | Default: `*` | Origem(ns) permitida(s) |
| KEYCLOAK_BASE_URL | Keycloak | Default: `http://localhost:8080` | URL base do Keycloak (uso interno) |
| KEYCLOAK_PUBLIC_URL | Keycloak | Opcional (fallback p/ BASE_URL) | URL pública do Keycloak (browser) |
| KEYCLOAK_REALM | Keycloak | Default: `aira` | Realm para validação de issuer |
| KEYCLOAK_CLIENT_ID | Keycloak | Default: `nest-app` | Client ID para validação de azp/aud |
| KEYCLOAK_AZP_ALLOWLIST | Keycloak | Default: `aira-auth,nest-app` | Lista CSV de clients autorizados (azp) |
| UPLOAD_MAX_FILE_SIZE_BYTES | Upload | Default: `524288000` (500 MB) | Limite de tamanho de arquivo |
| INTERNAL_UPLOAD_TOKEN | Upload/Auth | Default: `dev-internal-token-change-me-please` (min. 16) | Token de uploads internos (api-app) |

## `api-app` (porta 3001)

Core da plataforma: documentos, embeddings, filas, e-mail, billing.

| Variável | Categoria | Obrigatória/Default | Finalidade |
|---|---|---|---|
| NODE_ENV | Server | Default: `development` | Ambiente de execução |
| PORT | Server | Default: `3001` | Porta HTTP |
| HOST | Server | Default: `0.0.0.0` | Host de binding |
| LOG_LEVEL | Server | Default: `info` | Nível de logging |
| DATABASE_URL | Database | Default: `postgresql://aira:aira@localhost:5432/aira_app` | PostgreSQL (pgvector) |
| S3_DOCUMENTS_BUCKET | Storage/S3 | Default: `aira-documents-local` | Bucket de documentos |
| CHUNK_SIZE_MB | Upload | Default: `5` | Tamanho de chunk no multipart (5–100) |
| UPLOAD_PART_CONCURRENCY | Upload | Default: `4` | Concorrência de partes (1–16) |
| UPLOAD_PART_MAX_RETRIES | Upload | Default: `3` | Retries por parte (0–10) |
| UPLOAD_MAX_FILE_SIZE_BYTES | Upload | Default: `524288000` (500 MB) | Tamanho máximo de arquivo |
| INTERNAL_UPLOAD_TOKEN | Auth/Internal | Default: `dev-internal-token-change-me-please` (min. 16) | Token de APIs internas |
| API_AUTH_URL | Auth/Internal | Default: `http://localhost:3002` | URL do serviço de auth |
| EMBEDDING_PROVIDER | Embeddings | Default: `bedrock` | Provedor (bedrock/openai/azure) |
| EMBEDDING_DIMENSIONS | Embeddings | Default: `1536` | Dimensões do vetor (256–4096) |
| BEDROCK_EMBEDDING_MODEL_ID | Embeddings/Bedrock | Default: `cohere.embed-v4:0` | Modelo de embedding Bedrock |
| BEDROCK_AWS_PROFILE | Embeddings/Bedrock | Default: `546494700342_AIRA-DEV` | AWS profile para autenticação no Bedrock |
| OPENAI_API_KEY | Embeddings/OpenAI | Obrigatória se provider=openai | Chave OpenAI |
| OPENAI_EMBEDDING_MODEL | Embeddings/OpenAI | Obrigatória se provider=openai | Modelo OpenAI |
| AZURE_OPENAI_ENDPOINT | Embeddings/Azure | Obrigatória se provider=azure | Endpoint Azure OpenAI |
| AZURE_OPENAI_API_KEY | Embeddings/Azure | Obrigatória se provider=azure | Chave Azure OpenAI |
| AZURE_OPENAI_EMBEDDING_DEPLOYMENT | Embeddings/Azure | Obrigatória se provider=azure | Deployment Azure OpenAI |
| SQS_AI_QUEUE_URL | Queue/SQS | Opcional | Fila de indexação de documentos |
| ENABLE_INDEXING_WORKER | Queue/SQS | Default: `false` | Habilita worker de indexação |
| SQS_WEBSOCKET_DISPATCH_URL | Queue/SQS | Opcional | Fila de dispatch de eventos WebSocket |
| STEP_FUNCTION_VECTORIZE_ARN | Workflow | Opcional | Step Function de vetorização |
| TEXTRACT_FALLBACK_LOCAL | Text/Extract | Default: `true` (local) | PDF.parse local em vez de Textract |
| MAX_CONCURRENT_INDEXING | RAG Pipeline | Default: `3` | Max documentos indexando simultaneamente |
| CLOUDFRONT_DOMAIN | CDN | Obrigatória se CloudFront ativo | Domínio p/ URLs assinadas |
| CLOUDFRONT_KEY_PAIR_ID | CDN | Obrigatória se CloudFront ativo | Key pair CloudFront |
| CLOUDFRONT_PRIVATE_KEY | CDN | Obrigatória se CloudFront ativo | Chave privada CloudFront |
| SIGNED_URL_EXPIRES_IN | Storage/URLs | Default: `3600` | Expiração de URL assinada (s) |
| SES_FROM_EMAIL | Email/SES | Default: `aira@mjv.com.br` | Remetente SES |
| SES_SMTP_HOST | Email/SES | Default: `email-smtp.us-east-1.amazonaws.com` | Host SMTP SES |
| SES_SMTP_PORT | Email/SES | Default: `587` | Porta SMTP SES |
| SES_SMTP_USER | Email/SES | Obrigatória p/ enviar | Usuário SMTP SES |
| SES_SMTP_PASS | Email/SES | Obrigatória p/ enviar | Senha SMTP SES |

## `api-auth` (porta 3002)

Autenticação/SSO: ponte Keycloak ↔ Google, reset de senha, provisionamento.

| Variável | Categoria | Obrigatória/Default | Finalidade |
|---|---|---|---|
| NODE_ENV | Server | Default: `development` | Ambiente de execução |
| PORT | Server | Default: `3002` | Porta HTTP |
| HOST | Server | Default: `0.0.0.0` | Host de binding |
| LOG_LEVEL | Server | Default: `info` | Nível de logging |
| KEYCLOAK_BASE_URL | Keycloak | Default: `http://localhost:8080` | URL base do Keycloak (interno) |
| KEYCLOAK_PUBLIC_URL | Keycloak | Opcional | URL pública do Keycloak (browser) |
| KEYCLOAK_REALM | Keycloak | Default: `aira` | Realm |
| KEYCLOAK_CLIENT_ID | Keycloak | Default: `nest-app` | Client ID da aplicação |
| KEYCLOAK_CLIENT_ID | Keycloak | Default: `aira-auth` | Client ID de autenticação |
| KEYCLOAK_CLIENT_SECRET | Keycloak | Default: `change-me-in-dev` | Secret do client de auth |
| AUTH_PUBLIC_URL | URLs | Default: `http://localhost:3000` | URL pública do auth (redirects) |
| FRONTEND_URL | URLs | Default: `http://localhost:5173` | URL do frontend (redirect pós-auth) |
| API_APP_URL | URLs | Default: `http://localhost:3001` | URL do api-app (provisionamento) |
| GOOGLE_CLIENT_ID | Google OAuth | Obrigatória | Client ID do Google OAuth |
| INTERNAL_UPLOAD_TOKEN | Security | Default: `dev-internal-token-change-me-please` (min. 16) | Token interno entre serviços |
| REDIS_URL | Redis | Default: `redis://localhost:6379` | Tokens de reset de senha |
| SES_FROM_EMAIL | Email/SES | Default: `noreply@aira.com` ⚠️ | Remetente SES |
| SES_SMTP_HOST | Email/SES | Default: `email-smtp.us-east-1.amazonaws.com` | Host SMTP SES |
| SES_SMTP_PORT | Email/SES | Default: `587` | Porta SMTP SES |
| SES_SMTP_USER | Email/SES | Obrigatória | Usuário SMTP SES |
| SES_SMTP_PASS | Email/SES | Obrigatória | Senha SMTP SES |

## `api-personas-sinteticas-quali` (porta 5802)

API Python/FastAPI de geração de personas; LLM multi-provider + auth própria (JWT/Google).

| Variável | Categoria | Obrigatória/Default | Finalidade |
|---|---|---|---|
| API_HOST | Server | Default: `0.0.0.0` | Endereço de bind |
| API_PORT | Server | Default: `5802` | Porta HTTP |
| CORS_ORIGINS | Server | Default: `*` | Origens permitidas |
| INTERVIEW_MAX_WORKERS | Paralelismo | Default: `10` | Workers de entrevistas paralelas |
| DATABASE_URL | Database | Default: `sqlite:///./dados/settings.db` | Conexão (SQLite ou MySQL) |
| AWS_SECRET_NAME | AWS | Default: `""` | Secret no Secrets Manager (prod) |
| AWS_DEFAULT_REGION | AWS | Default: `us-east-1` | Região p/ Secrets Manager |
| LLM_PROVIDER | LLM | Default: `openai` | Provider (`openai`/`azure`) |
| LLM_MODEL | LLM | Default: `gpt-4o` | Modelo LLM |
| OPENAI_API_KEY | LLM/OpenAI | Default: `""` | Chave OpenAI |
| AZURE_OPENAI_ENDPOINT | LLM/Azure | Default: `""` | Endpoint Azure OpenAI |
| AZURE_OPENAI_API_KEY | LLM/Azure | Default: `""` | Chave Azure OpenAI |
| AZURE_OPENAI_API_VERSION | LLM/Azure | Default: `2024-10-21` | Versão da API Azure OpenAI |
| GOOGLE_CLIENT_ID | Auth/Google | Default: `""` | Client ID Google (SSO) |
| JWT_SECRET_PERSONAS | Auth/JWT | Default: `""` | Segredo de assinatura do JWT |
| JWT_EXPIRE_MINUTES | Auth/JWT | Default: `480` | Expiração do JWT (min) |
| ALLOWED_DOMAIN | Auth | Default: `mjv.com.br` | Domínio de e-mail permitido no SSO |

## `rag-pipeline-aws` (Lambda/SAM — sem porta)

Pipeline de ingestão RAG (Step Functions + Lambda); variáveis injetadas via `template.yaml`.

| Variável | Categoria | Obrigatória/Default | Finalidade |
|---|---|---|---|
| INTERMEDIATE_BUCKET | S3 | Obrigatória (sem default) | Bucket de texto extraído/chunks p/ payload > 200KB |
| AWS_DEFAULT_REGION | AWS | Default: `us-east-1` | Região p/ Bedrock e S3 |
| VECTOR_BUCKET_NAME | S3 Vectors | Default: `rag-vectors` | Bucket de vetores |
| VECTOR_INDEX_NAME | S3 Vectors | Default: `rag-documents` | Índice vetorial |
| CHUNK_SIZE | Chunking | Default: `1000` | Tamanho do chunk (chars) |
| CHUNK_OVERLAP | Chunking | Default: `200` | Sobreposição entre chunks (chars) |
| EMBEDDING_DIMENSION | Bedrock | Default: `1536` | Dimensão do embedding (Cohere Embed v4) |
| BEDROCK_MODEL_ID | Bedrock | Default: `cohere.embed-v4:0` | Modelo/perfil de embedding |
| BEDROCK_ENDPOINT_URL | Bedrock | Default: `https://bedrock-runtime.{region}.amazonaws.com` | Endpoint custom Bedrock |
| BEDROCK_AWS_ACCESS_KEY_ID | Bedrock/Cred | Opcional | Credencial AWS alternativa (dev) |
| BEDROCK_AWS_SECRET_ACCESS_KEY | Bedrock/Cred | Opcional | Secret AWS alternativo (dev) |
| PG_HOST | PostgreSQL | Default: `localhost` | Host do PostgreSQL (pgvector) |
| PG_PORT | PostgreSQL | Default: `5432` | Porta do PostgreSQL |
| PG_DATABASE | PostgreSQL | Default: `aira` | Banco |
| PG_USER | PostgreSQL | Default: `aira` | Usuário |
| PG_PASSWORD | PostgreSQL | Default: `""` | Senha |
| PG_SECRET_ARN | PostgreSQL | Opcional | Secret Manager (sobrepõe PG_*) |

## Observações de cruzamento

- **`SES_FROM_EMAIL` divergente:** `api-app` usa default `aira@mjv.com.br`, `api-auth` usa
  `noreply@aira.com`. O FROM verificado no SES é `aira@mjv.com.br` — o default do `api-auth` cairia em
  e-mail não verificado se não sobrescrito por env.
- **`INTERNAL_UPLOAD_TOKEN` compartilhado:** mesmo token (mesmo default) é validado por `api-app`,
  `api-auth` e `api-gateway` — precisa ser idêntico nos três em qualquer ambiente.
- **Keycloak alinhado:** `KEYCLOAK_REALM=aira` e `KEYCLOAK_CLIENT_ID=nest-app` repetem em gateway/auth;
  a `azp allowlist` da gateway (`aira-auth,nest-app`) precisa conter o client que o `api-auth` usa.
- **AWS no `api-gateway` é morta:** as 4 vars `AWS_*` estão no schema mas não são lidas no código.
- **Embedding unificado:** `api-app` e `rag-pipeline-aws` agora ambos usam Bedrock `cohere.embed-v4:0` (1536d).
  Ambos escrevem no mesmo pgvector store com dimensão 1536.
- **URLs upstream da gateway:** `API_PERSONAS_URL` aponta p/ `:8000`, mas o serviço de personas sobe em
  `:5802` (API_PORT) — divergência de porta a confirmar por ambiente.
