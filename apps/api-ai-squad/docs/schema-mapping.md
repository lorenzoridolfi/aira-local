# Mapeamento do schema `ai_crew`

Fonte da verdade: `tests/fixtures/ai_crew_schema.sql`, gerado por `scripts/dump_ai_crew_schema.sh` (`pg_dump --schema-only --schema=ai_crew`) sobre a réplica local do RDS de dev (PostgreSQL 18.6). Decisões de base: `.specs/features/api-ai-squad-v4/context.md` (D-1..D-4, C-1..C-6) e `design.md`.

> Todas as colunas de `ai_crew` citadas aqui foram conferidas por `grep` contra o dump. As tabelas `orch_*` são lacunas criadas por este projeto (seção 4).

## 1. O que existe no `ai_crew` (dump de 05/10/2026)

- **21 tabelas, 6 triggers, 66 índices, 1 função** (`ai_crew.recusa_alterar_publicada`), **0 views**.
- **Não há `alembic_version` em `ai_crew`.** O app atual (`apps/api-ai-squad`) registra as migrações do `ai_crew` em `crew.alembic_version` (head na réplica: `e2b7d4c1a9f3`). O Alembic deste projeto usa `ai_crew.alembic_version_v4`, sem colisão.
- **A réplica está duas migrações atrás do repositório do app atual.** `e3c6d9a15b28` (arquivamento de `dossier_slice`) e `b4d7f2e6c318` (`expert_version.avatar_url`, `group_label`, `traits`) existem em `apps/api-ai-squad/alembic/versions/` mas não foram aplicadas. Portanto **este projeto não lê nem escreve** `dossier_slice.archived_at/archived_by` nem `expert_version.avatar_url/group_label/traits`. Inserções em `expert_version` não citam essas colunas, e funcionam com ou sem elas.

Grupos de tabelas:

| Grupo | Tabelas | Uso aqui |
| --- | --- | --- |
| Identidades | `squad`, `expert`, `method`, `dossier`, `dossier_slice`, `visual_artifact` | lidas (catálogo/dossiê); escritas pelo módulo `admin` (`SaveEntity`, versões de workflow) |
| Versões | `squad_version`, `expert_version`, `method_version`, `dossier_version`, `dossier_slice_version`, `visual_artifact_version` | idem |
| Composição do squad | `squad_role`, `squad_phase`, `squad_expert`, `squad_method`, `squad_visual_artifact` | `squad_role`, `squad_phase`, `squad_expert` lidas/escritas; as demais ignoradas |
| Arestas de expert | `expert_method`, `expert_dossier`, `expert_dossier_slice`, `method_visual_artifact` | `expert_method` lida/escrita; demais ignoradas |

## 2. Invariantes do `ai_crew` que a escrita precisa respeitar

| ID | Onde | Regra | Consequência para a escrita do admin |
| --- | --- | --- | --- |
| Identidade + versão | `<ent>` e `<ent>_version` | Conteúdo mora na versão; a identidade só tem `slug`, posse e ponteiro | Criar "nova versão" = `INSERT` em `<ent>_version` com `version = max+1` (`uq_<ent>_version_seq`) |
| Status | `ck_<ent>_version_status`, `ck_<ent>_version_published_at` | `status ∈ {draft, published}`; `published_at` preenchido ⇔ `published` | Publicar = `UPDATE … SET status='published', published_at=now()` sobre um **rascunho** |
| INV-08 | `uq_<ent>_version_um_rascunho` (índice único parcial `WHERE status='draft'`) | No máximo um rascunho por identidade | Se já existe rascunho, ele é **reescrito**; nunca um segundo |
| INV-09 | `fk_<ent>_published_version` (FK composta `(published_version_id, id)` → `<ent>_version(id, <ent>_id)`) | O ponteiro só aponta para versão da própria identidade | Ativar = `UPDATE <ent> SET published_version_id = :v` com versão `published` (a FK não vê o status; quem garante é o código) |
| INV-10 | trigger `trg_<ent>_version_imutavel` → `recusa_alterar_publicada()` (`BEFORE UPDATE OR DELETE`) | Se `OLD.status='published'`, levanta `integrity_constraint_violation` | Versão publicada nunca é alterada nem apagada; o adaptador traduz esse erro para `InvalidTransitionError` (409). Exceção desde `v4_0008_purge_archived`: o `DELETE` da publicada de um squad/agente ARQUIVADO passa (exclusão de vez, PFS-04), e no `DELETE` a função devolve `OLD` |
| Slug por dono | `uq_<ent>_slug_compartilhado` (`WHERE tenant_id IS NULL`), `uq_<ent>_slug_do_tenant` (`(tenant_id, slug) WHERE tenant_id IS NOT NULL`) | Slug único dentro do dono; tenant pode repetir slug da MJV | Base da regra "tenant vence" (D-4) |
| Arquivamento | `archived_at`, `archived_by` em `squad`, `expert`, `method`, `dossier` | Arquivado sai das listas; slug continua reservado | Toda leitura filtra `archived_at IS NULL`, menos a lista dos arquivados (`GET …/archived`); a exclusão de vez (`DELETE …/{slug}/purge`, squad e agente) libera o slug |
| Arestas por identidade | `expert_method.method_id → method(id)`, `squad_expert.expert_id → expert(id)` | A aresta aponta a **identidade**, não a versão | O conteúdo lido é sempre o da **publicada corrente** (`<ent>.published_version_id`) |
| Papel | `fk_squad_expert_papel` (`(squad_version_id, role_id)` → `squad_role`) | Todo `squad_expert.role_id` existe em `squad_role` | O writer do admin grava `squad_role` antes de `squad_expert` |
| Um expert por versão de squad | `squad_expert_pkey (squad_version_id, expert_id)` | Um expert ocupa no máximo um papel por versão | `POST/PUT /admin/squads` com o mesmo agente em dois papéis → 422 (agente repetido no elenco) |

Ids: `bigint GENERATED ALWAYS AS IDENTITY` nas 12 tabelas de identidade e versão (C-1). Inserções **nunca** enviam `id`.

## 3. Conceito → `ai_crew`

### 3.1 Workflow (C-2, D-2)

| Atributo do domínio | Origem | Tratamento |
| --- | --- | --- |
| `id: int` | `squad_version.id` | Id da **versão**; o run grava também `squad_id` |
| `key: str` | `squad.slug` | — |
| `version: int` | `squad_version.version` | — |
| `name` | `squad_version.name` | — |
| `description` | `squad_version.description` | contexto do orquestrador |
| `is_active` | `squad.published_version_id = squad_version.id` | Não há coluna por versão; "ativa" = apontada pelo ponteiro |
| contexto extra | `squad_version.objective_goal`, `objective_decision`, `context`, `context_strategic` | entram no prompt do orquestrador quando presentes |
| `steps` | `squad_phase` da versão, `ORDER BY ordinal` | ver 3.2 |
| posse | `squad.tenant_id`, `squad.archived_at` | escopo D-4 |

Resolução de `workflow_key` (D-4): `SELECT … FROM squad WHERE slug = :key AND archived_at IS NULL AND (tenant_id = :tenant OR tenant_id IS NULL) ORDER BY tenant_id NULLS LAST LIMIT 1`. Assim o do tenant vence. Sem `published_version_id`, o squad não pode ser executado (422).

Dado real na réplica: 14 versões de squad, das quais **só 2 publicadas** (`opportunity-committee`, `simulacao-de-impactos`). As demais são rascunhos e não rodam.

### 3.2 WorkflowStep (C-5)

| Atributo | Origem | Tratamento |
| --- | --- | --- |
| `ordinal` | `squad_phase.ordinal` | ordem das etapas; `current_step_index` indexa a lista ordenada |
| `key` | `squad_phase.phase_id` (text) | — |
| `goal` | `squad_phase.task`, senão `squad_phase.name`, senão `phase_id` | Na réplica, `task` está preenchido em só 3 de 71 fases |
| orientações por papel | `squad_phase.tasks` (jsonb `{role_id: texto}`; chave especial `orchestrator`) | Entram no contexto do orquestrador como "orientação da etapa por papel". O texto do papel delegado é anexado às instruções do participante |
| `completion_criteria` | `orch_phase_settings.completion_criteria`, senão `squad_phase.gate` | `gate` é um rótulo curto (ex.: `framing`, `winner`), preenchido em 21 de 71 fases |
| `max_delegations` | `orch_phase_settings.max_delegations`, senão `squad_phase.budget`, senão `DEFAULT_MAX_DELEGATIONS_PER_STEP` | `budget` está preenchido em 3 de 71 |
| `allowed_methods` | cadeia D-2 (abaixo) | — |
| pausa humana | `squad_phase.hitl ∈ {nunca, manual, sempre}` | Vai ao contexto do orquestrador como sinal; não força `REQUEST_HUMAN` (a FONTE deixa a decisão ao orquestrador) |
| ignorados | `primitive`, `rounds`, `slots`, `artifact`, `variant`, `consolidate`, `writer` | Semântica do motor antigo, sem uso aqui |

**Cadeia D-2 de `allowed_methods`:**

```
squad_phase.participants (text[] de role_id)
  → squad_expert (squad_version_id = :v AND role_id = ANY(participants))
  → expert (id = squad_expert.expert_id, archived_at IS NULL, published_version_id NOT NULL)
  → expert_method (expert_version_id = expert.published_version_id)
  → method (id = expert_method.method_id, archived_at IS NULL, published_version_id NOT NULL)
⇒ MethodRef(participant_key = expert.slug, method_key = method.slug)
```

- `role_id` sem `squad_expert` → papel ignorado com warning (edge case da spec).
- **Fase com `participants = '{}'` é normal no dado real** (ex.: fases `0` e `6` de `opportunity-committee`): `allowed_methods` vazio. Nessa etapa só `ADVANCE_STEP`, `REQUEST_HUMAN` e `FINISH` são válidas. **Corrige o edge case da spec**, que previa 422 no `StartRun` para etapa sem pares. O 422 fica só para workflow em que **nenhuma** etapa tem par algum.

### 3.3 Participant (C-3)

| Atributo | Origem | Tratamento |
| --- | --- | --- |
| `id: int` | `expert_version.id` | Id da **versão** publicada corrente (a identidade é `expert.id`, resolvida por `key`). Corrigido na T18 |
| `key` | `expert.slug` | — |
| `version` | `expert_version.version` da publicada corrente | gravado em `orch_run_step.participant_version` |
| `name`, `description` | `expert_version.name`, `description` | — |
| `system_prompt` | `orch_expert_settings.system_prompt`, senão `expert_version.persona` | `persona` preenchida em 23 de 23 versões na réplica |
| `model_id` | — (não projetado) | `expert_version.model` não é lido: o agente roda em `AZURE_OPENAI_PARTICIPANT_DEPLOYMENT`. Ver decisão MAP-3 |
| `max_tool_calls` | `orch_expert_settings.max_tool_calls`, senão `DEFAULT_MAX_TOOL_CALLS` | — |
| `uses_dossier` | `expert_version.uses_dossiers` | C-4: o banco guarda no participante; vale para todos os métodos dele |
| `methods` | cadeia `expert_method` → `method` (publicada) | `expert_method.purpose` vai junto da descrição do método no catálogo da etapa |
| arquétipo | `expert_version.archetype` | só informativo no catálogo do orquestrador |

### 3.4 Method (C-4)

| Atributo | Origem | Tratamento |
| --- | --- | --- |
| `id: int` | `method_version.id` | Id da **versão** publicada corrente (a identidade é `method.id`). Corrigido na T18 |
| `key` | `method.slug` | — |
| `description` | `method_version.description` (+ `expert_method.purpose`) | — |
| `instructions` | `orch_method_settings.instructions`, senão `method_version.body` | — |
| `output_schema` | `orch_method_settings.output_schema`, senão o schema genérico default | Default: `DEFAULT_OUTPUT_SCHEMA` do domínio, `{"type":"object","properties":{"text":{"type":"string"}},"required":["text"],"additionalProperties":false}` (corrigido na T18; antes este documento dizia `content`) |
| `uses_dossier` | do participante (3.3) | — |
| ignorados | `kind`, `sources`, `modes`, `source_path` | — |

### 3.5 Dossiê (C-6)

| Atributo | Origem | Tratamento |
| --- | --- | --- |
| `id: int` | `dossier.id` | `orch_run.dossier_ids` é `bigint[]` |
| `key` | `dossier.slug` | gerado do nome no `POST /dossiers` (slugify; conflito → sufixo numérico) |
| `name`, `description` | `dossier_version.name`, `description` (publicada corrente) | — |
| posse | `dossier.tenant_id`, `dossier.archived_at` | escopo D-4 |
| `ingestion_status` | `orch_dossier_ingestion.status` | sem linha = `READY` sem documentos |
| fatias existentes | `dossier_slice` + `dossier_slice_version.body` (publicada) | ingeridas como `orch_document` por `scripts/ingest_ai_crew_dossiers.py`; `dossier_slice` **sem** `archived_at` na réplica |

`POST /dossiers` cria `dossier` (`tenant_id`, `created_by`) e `dossier_version` v1 já `published` (`content_hash` = sha256 de `name\ndescription`), depois aponta `published_version_id`. Tudo numa transação.

### 3.6 Execução: só lacunas

Run, passo, artefato e pendência humana não têm correspondência no `ai_crew` e viram as tabelas `orch_run`, `orch_run_step`, `orch_artifact` e `orch_human_request`. O motor `graph` (AD-24/AD-25) acrescenta `orch_run.engine` (`loop`/`graph`), os kinds `LENS`, `PHASE`, `TURN` e `DELIVERABLE` em `orch_run_step` (migrations `v4_0002`/`v4_0003`, que ampliam o CHECK abaixo) e a tabela `orch_chat(run_id, ordinal, role, text)` do chat da sessão. Documentos e chunks viram `orch_document` e `orch_chunk`. Configurações de catálogo sem coluna viram `orch_expert_settings`, `orch_method_settings` e `orch_phase_settings`. Status de ingestão vira `orch_dossier_ingestion`.

| Conceito da FONTE | Diferença | Mapper |
| --- | --- | --- |
| `Run.workflow_id` (uuid) | vira `squad_id bigint` + `squad_version_id bigint` + cópias `workflow_key`/`workflow_version` | `Run.workflow_id = squad_version_id` |
| `Run.dossier_ids uuid[]` | `bigint[]` | `tuple[int, ...]` |
| `Run.created_by` | `text` (o `sub` do token = `public.users.id`) | — |
| `tenant_id` (não existe na FONTE) | `text`, igual a `ai_crew.<ent>.tenant_id` (D-4) | obrigatório no run |
| `RunStep.prompt_version` (não existe na FONTE §8) | `text` | ENG-10 |

## 4. DDL das lacunas

Criadas pela migração baseline, todas em `ai_crew` e com prefixo `orch_`. A lista de nomes fica num lugar só: `app/modules/orchestration/infrastructure/persistence/own_tables.py`. `N` = `EMBEDDING_DIMENSIONS`, lido na geração da migração e escrito literal nela; o valor de referência é 1024 (`.env.example`).

```sql
CREATE EXTENSION IF NOT EXISTS vector;

-- ── Execução ─────────────────────────────────────────────────────────────
CREATE TABLE ai_crew.orch_run (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    squad_id           bigint NOT NULL REFERENCES ai_crew.squad(id) ON DELETE RESTRICT,
    squad_version_id   bigint NOT NULL REFERENCES ai_crew.squad_version(id) ON DELETE RESTRICT,
    workflow_key       text NOT NULL,
    workflow_version   integer NOT NULL,
    tenant_id          text NOT NULL,
    status             text NOT NULL,
    current_step_index integer NOT NULL DEFAULT 0,
    dossier_ids        bigint[] NOT NULL DEFAULT '{}',
    input              jsonb NOT NULL DEFAULT '{}'::jsonb,
    limits             jsonb NOT NULL,
    usage              jsonb NOT NULL DEFAULT '{}'::jsonb,
    version            integer NOT NULL DEFAULT 1,
    lease_owner        text,
    lease_expires_at   timestamptz,
    error              jsonb,
    created_by         text NOT NULL,
    client_request_id  text,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    finished_at        timestamptz,
    CONSTRAINT ck_orch_run_status CHECK (status IN ('QUEUED','RUNNING','WAITING_HUMAN','COMPLETED','FAILED','CANCELLED')),
    CONSTRAINT ck_orch_run_current_step_index CHECK (current_step_index >= 0),
    CONSTRAINT uq_orch_run_client_request_id UNIQUE (client_request_id)
);
CREATE INDEX ix_orch_run_status_lease_expires_at ON ai_crew.orch_run (status, lease_expires_at);
CREATE INDEX ix_orch_run_tenant_id_created_at ON ai_crew.orch_run (tenant_id, created_at);
CREATE INDEX ix_orch_run_queued_created_at ON ai_crew.orch_run (created_at) WHERE status = 'QUEUED';

CREATE TABLE ai_crew.orch_run_step (
    id                  uuid PRIMARY KEY DEFAULT uuidv7(),
    run_id              uuid NOT NULL REFERENCES ai_crew.orch_run(id) ON DELETE CASCADE,
    sequence            integer NOT NULL,
    kind                text NOT NULL,
    workflow_step_key   text NOT NULL,
    status              text NOT NULL,
    idempotency_key     text NOT NULL,
    decision            jsonb,
    participant_key     text,
    participant_version integer,
    method_key          text,
    result_summary      text,
    citations           jsonb NOT NULL DEFAULT '[]'::jsonb,
    artifact_id         uuid,
    usage               jsonb NOT NULL DEFAULT '{}'::jsonb,
    attempts            integer NOT NULL DEFAULT 1,
    error               jsonb,
    prompt_version      text,
    started_at          timestamptz NOT NULL DEFAULT now(),
    finished_at         timestamptz,
    CONSTRAINT ck_orch_run_step_kind CHECK (kind IN ('ORCHESTRATION','TASK')),
    CONSTRAINT ck_orch_run_step_status CHECK (status IN ('RUNNING','SUCCEEDED','FAILED')),
    CONSTRAINT uq_orch_run_step_run_id_sequence UNIQUE (run_id, sequence),
    CONSTRAINT uq_orch_run_step_idempotency_key UNIQUE (idempotency_key)
);

CREATE TABLE ai_crew.orch_artifact (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    run_id       uuid NOT NULL REFERENCES ai_crew.orch_run(id) ON DELETE CASCADE,
    step_id      uuid NOT NULL REFERENCES ai_crew.orch_run_step(id) ON DELETE CASCADE,
    content_type text NOT NULL,
    content      jsonb NOT NULL,
    size_bytes   integer NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_orch_artifact_run_id ON ai_crew.orch_artifact (run_id);
ALTER TABLE ai_crew.orch_run_step
    ADD CONSTRAINT fk_orch_run_step_artifact_id_orch_artifact
    FOREIGN KEY (artifact_id) REFERENCES ai_crew.orch_artifact(id) ON DELETE SET NULL;

CREATE TABLE ai_crew.orch_human_request (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    run_id      uuid NOT NULL REFERENCES ai_crew.orch_run(id) ON DELETE CASCADE,
    step_id     uuid NOT NULL REFERENCES ai_crew.orch_run_step(id) ON DELETE CASCADE,
    question    text NOT NULL,
    answer      text,
    status      text NOT NULL,
    answered_by text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    answered_at timestamptz,
    CONSTRAINT ck_orch_human_request_status CHECK (status IN ('OPEN','ANSWERED','CANCELLED'))
);
CREATE INDEX ix_orch_human_request_run_id_status ON ai_crew.orch_human_request (run_id, status);

-- ── Extensões do catálogo (por VERSÃO, C-3..C-5) ─────────────────────────
CREATE TABLE ai_crew.orch_expert_settings (
    expert_version_id bigint PRIMARY KEY REFERENCES ai_crew.expert_version(id) ON DELETE RESTRICT,
    system_prompt     text,
    max_tool_calls    integer CHECK (max_tool_calls IS NULL OR max_tool_calls >= 0)
);

CREATE TABLE ai_crew.orch_method_settings (
    method_version_id bigint PRIMARY KEY REFERENCES ai_crew.method_version(id) ON DELETE RESTRICT,
    output_schema     jsonb,
    instructions      text
);

CREATE TABLE ai_crew.orch_phase_settings (
    squad_version_id    bigint NOT NULL,
    phase_id            text NOT NULL,
    completion_criteria text,
    max_delegations     integer CHECK (max_delegations IS NULL OR max_delegations >= 0),
    PRIMARY KEY (squad_version_id, phase_id),
    CONSTRAINT fk_orch_phase_settings_squad_phase
        FOREIGN KEY (squad_version_id, phase_id)
        REFERENCES ai_crew.squad_phase(squad_version_id, phase_id) ON DELETE RESTRICT
);

-- ── Dossiês: ingestão, documentos e chunks (C-6) ─────────────────────────
CREATE TABLE ai_crew.orch_dossier_ingestion (
    dossier_id  bigint PRIMARY KEY REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT,
    status      text NOT NULL,
    total_bytes bigint NOT NULL DEFAULT 0,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_orch_dossier_ingestion_status CHECK (status IN ('INGESTING','READY','FAILED')),
    CONSTRAINT ck_orch_dossier_ingestion_total_bytes CHECK (total_bytes >= 0)
);

CREATE TABLE ai_crew.orch_document (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    dossier_id   bigint NOT NULL REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT,
    title        text NOT NULL,
    content_type text NOT NULL,
    checksum     text NOT NULL,
    size_bytes   bigint NOT NULL,
    content      text NOT NULL,
    status       text NOT NULL,
    error        text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_orch_document_content_type CHECK (content_type IN ('text/plain','text/markdown')),
    CONSTRAINT ck_orch_document_status CHECK (status IN ('PENDING','READY','FAILED')),
    CONSTRAINT uq_orch_document_dossier_id_checksum UNIQUE (dossier_id, checksum)
);

CREATE TABLE ai_crew.orch_chunk (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    dossier_id      bigint NOT NULL REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT,
    document_id     uuid NOT NULL REFERENCES ai_crew.orch_document(id) ON DELETE CASCADE,
    ordinal         integer NOT NULL,
    section_path    text[] NOT NULL DEFAULT '{}',
    content         text NOT NULL,
    token_count     integer NOT NULL,
    tsv             tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', content)) STORED,
    embedding       vector(N) NOT NULL,
    embedding_model text NOT NULL,
    metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
    CONSTRAINT uq_orch_chunk_document_id_ordinal UNIQUE (document_id, ordinal)
);
CREATE INDEX ix_orch_chunk_dossier_id ON ai_crew.orch_chunk (dossier_id);
CREATE INDEX ix_orch_chunk_tsv ON ai_crew.orch_chunk USING gin (tsv);
CREATE INDEX ix_orch_chunk_embedding ON ai_crew.orch_chunk USING hnsw (embedding vector_cosine_ops);
```

Notas:

- **`uuidv7()`** é nativa do PG 18 e serve só de salvaguarda. A aplicação gera os ids pela porta `IdGenerator` (TD-4).
- **FKs para o `ai_crew` são `RESTRICT`**: versões publicadas não se apagam (INV-10), e o arquivamento não apaga linhas. Um `downgrade base` remove primeiro as tabelas `orch_*`, então nenhuma FK prende objeto pré-existente.
- **Sem `ON DELETE CASCADE` de `ai_crew` para `orch_*`**, para que nada do projeto altere o comportamento de exclusão das tabelas existentes.
- **`orch_run.version`** é o controle otimista. O repositório (T21) grava com `UPDATE … WHERE id = :id AND version = :v [AND lease_owner = :me] RETURNING version` explícito, em vez do `version_id_col` do ORM. O fencing por `lease_owner` vale para toda escrita do motor.
- **`size_bytes` de `orch_document`** soma em `orch_dossier_ingestion.total_bytes`, que dá o 413 acima de `DOSSIER_MAX_BYTES`.
- **A extensão `vector` não existe** no dump do `ai_crew` (é objeto de banco, não de schema). A baseline a cria com `IF NOT EXISTS`, e o `downgrade` **não** a remove: pode ser compartilhada com outros schemas (ex.: o `vector_store` do api-app).

## 5. Decisões de mapeamento (vão para `docs/decisions.md`)

| ID | Decisão |
| --- | --- |
| MAP-1 | Etapa com `participants` vazio é etapa só do orquestrador (sem `DELEGATE`). O 422 de `StartRun` vale só para workflow sem nenhum par em nenhuma etapa. |
| MAP-2 | `goal` = `squad_phase.task` → `name` → `phase_id`; `squad_phase.tasks[role_id]` complementa as instruções do participante, e `tasks["orchestrator"]` vai ao contexto do orquestrador. |
| MAP-3 | `expert_version.model` não é lido pelo motor (a réplica guarda aliases de outro provedor, que o Azure responde com 404); todo agente usa `AZURE_OPENAI_PARTICIPANT_DEPLOYMENT`. `MODEL_ALIASES` foi removida. |
| MAP-4 | `squad_phase.hitl` é só um sinal no contexto do orquestrador; não força `REQUEST_HUMAN`. |
| MAP-5 | Colunas que existem no repositório do app atual mas não na réplica (`dossier_slice.archived_*`, `expert_version.avatar_url/group_label/traits`) não são lidas nem escritas. |
| MAP-6 | O escopo de tenant (D-4) é aplicado em SQL: `archived_at IS NULL AND (tenant_id = :t OR tenant_id IS NULL)`, `ORDER BY tenant_id NULLS LAST` para o do tenant vencer. |
| MAP-7 | `downgrade base` não remove a extensão `vector`. |
