# Design — modelo de dados do acervo conforme o vault

Spec: `spec.md` · decisões: `context.md` (D-1..D-9 e os fatos medidos).

## Estratégia: três ondas

O que muda toca 15+ arquivos do `admin`, o `session_catalog`/`session_plan` do motor, o
compat v3 e 24 arquivos do Studio. Por isso a mudança anda em **três ondas, cada uma
deployável sozinha**, na régua do repo: migration no RDS **antes** do serviço, serviço
antes do front.

| Onda | O quê | Quebra contrato? | Migration |
|---|---|---|---|
| **A · aditiva** | tabelas e colunas novas ao lado das velhas, backfill, o **motor passa a ler o novo**; o writer grava **os dois** | não | `v4_0012_acervo_aditivo` |
| **B · contrato** | API admin e compat v3 falam assento/linha/fonte; Studio troca papel por assento | sim (front junto) | — (ou `v4_0013` se surgir coluna) |
| **C · limpeza** | o writer para de gravar o velho; drop de `squad_role`, `role_id`, colunas legadas | não (já ninguém lê) | `v4_0014_acervo_limpeza` |

Base: depois da `v4_0011_expert_dossier_ordinal` (branch `feat/api-ai-squad-v4-agente-dossie-ordem`, ainda não commitada). Se a 0011 não entrar antes, a 0012 assume a coluna `ordinal` como sua.

---

## Onda A — DDL

> Schema `ai_crew`. Nomes físicos `expert*` mantidos (D-3).

### A1 · Fonte estruturada (MD-01)

```sql
ALTER TABLE ai_crew.dossier_version       ADD COLUMN sources_v2 jsonb NOT NULL DEFAULT '[]';
ALTER TABLE ai_crew.dossier_slice_version ADD COLUMN sources_v2 jsonb NOT NULL DEFAULT '[]';
ALTER TABLE ai_crew.method_version        ADD COLUMN sources_v2 jsonb NOT NULL DEFAULT '[]';
-- backfill: cada string vira {"ref": s}
UPDATE ai_crew.dossier_version SET sources_v2 =
  COALESCE((SELECT jsonb_agg(jsonb_build_object('ref', s)) FROM unnest(sources) s), '[]');
-- (idem nas outras duas)
ALTER TABLE ... ADD CONSTRAINT ck_sources_v2_array CHECK (jsonb_typeof(sources_v2) = 'array');
```
A forma de cada item (`ref` obrigatório; `tipo` no vocabulário) é conferida no domínio (`Fonte`), não em CHECK — jsonb aninhado em CHECK é ilegível. Na Onda C, `sources` cai e `sources_v2` é renomeada.

### A2 · Método (MD-03)

```sql
ALTER TABLE ai_crew.method_version
  ADD COLUMN gera text[] NOT NULL DEFAULT '{}',
  ADD COLUMN human_validation jsonb NULL,          -- {"grau": "sugerida"|"obrigatoria", "motivo": "..."}
  ADD CONSTRAINT ck_method_kind  CHECK (kind IN ('technique','framework','rubric')),
  ADD CONSTRAINT ck_method_modes CHECK (modes <@ ARRAY['opening','inquiry','divergence','convergence',
                                                        'critique','synthesis','sequence','verification']::text[]),
  ADD CONSTRAINT ck_method_hv    CHECK (human_validation IS NULL
                                        OR human_validation->>'grau' IN ('sugerida','obrigatoria'));
```
Antes de criar os CHECKs, a migration **conta** violações e falha com a lista (nunca corrige dado em silêncio).

### A3 · Agente: tensão e linha de dossiê (MD-06, MD-07, D-7)

```sql
CREATE TABLE ai_crew.expert_tension (
  expert_version_id bigint NOT NULL REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE,
  other_expert_id   bigint NOT NULL REFERENCES ai_crew.expert(id)         ON DELETE RESTRICT,
  PRIMARY KEY (expert_version_id, other_expert_id)
);
-- auto-tensão: CHECK não alcança expert_version.expert_id → validação no domínio (rules.py)

CREATE TABLE ai_crew.expert_dossier_line (
  expert_version_id bigint NOT NULL REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE,
  ordinal           int    NOT NULL,
  dossier_id        bigint NOT NULL REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT,
  purpose           text   NOT NULL DEFAULT '',
  PRIMARY KEY (expert_version_id, ordinal)
);
CREATE TABLE ai_crew.expert_dossier_line_slice (
  expert_version_id bigint NOT NULL,
  line_ordinal      int    NOT NULL,
  dossier_slice_id  bigint NOT NULL REFERENCES ai_crew.dossier_slice(id) ON DELETE RESTRICT,
  ordinal           int    NOT NULL,                       -- ordem dos arquivos dentro da linha
  PRIMARY KEY (expert_version_id, line_ordinal, dossier_slice_id),
  FOREIGN KEY (expert_version_id, line_ordinal)
    REFERENCES ai_crew.expert_dossier_line(expert_version_id, ordinal) ON DELETE CASCADE
);
```
"Recorte ∈ dossiê da linha" vai por trigger leve **ou** validação no writer — escolha na task A3 (preferência: validação no writer + teste; trigger só se o compat v3 puder gravar por fora).

**Backfill (D-7, sem perda):** agrupar `expert_dossier_slice` por `(expert_version_id, dossier_id, purpose)`; cada grupo vira uma linha, `ordinal` por `min(expert_dossier.ordinal, menor ordinal do arquivo)`; dossiê declarado em `expert_dossier` sem nenhum arquivo vira linha com zero arquivos (= dossiê inteiro). Conferência na migration: Σ arquivos novos = 53.

`expert_method` já é a linha de método; ganha só `PRIMARY KEY (expert_version_id, ordinal)` na Onda C (hoje a PK é pelo método).

### A4 · Assento absorve o papel (MD-11..13, D-2, D-9)

```sql
CREATE TABLE ai_crew.squad_seat (
  squad_version_id bigint NOT NULL REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE,
  ordinal          int    NOT NULL,
  expert_id        bigint NULL     REFERENCES ai_crew.expert(id)  ON DELETE RESTRICT,  -- NULL só em rascunho
  archetype        text   NULL,    -- o que o assento procura (era squad_role.archetype)
  focus            text   NULL,    -- foco do assento (era squad_role.hint)
  dossier_id       bigint NULL     REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT,
  sustain          text   NULL     CHECK (sustain IN ('low','medium','high')),          -- 💤
  legacy_role_id   text   NULL,    -- ponte da Onda A/B; cai na Onda C
  PRIMARY KEY (squad_version_id, ordinal),
  CHECK (archetype IS NULL OR archetype IN ('expert','thinking-lens','stakeholder','evaluator','synthesizer'))
);

CREATE TABLE ai_crew.squad_phase_seat (
  squad_version_id bigint NOT NULL,
  phase_id         text   NOT NULL,
  seat_ordinal     int    NOT NULL,
  PRIMARY KEY (squad_version_id, phase_id, seat_ordinal),
  FOREIGN KEY (squad_version_id, phase_id)     REFERENCES ai_crew.squad_phase(squad_version_id, phase_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_version_id, seat_ordinal) REFERENCES ai_crew.squad_seat(squad_version_id, ordinal)    ON DELETE CASCADE
);

ALTER TABLE ai_crew.squad_phase
  ADD COLUMN participants_all     boolean NOT NULL DEFAULT false,   -- `todos`
  ADD COLUMN includes_synthesizer boolean NOT NULL DEFAULT false;   -- `sintetizador`
-- nenhum assento + nenhum dos dois = fase do orquestrador
```
A regra **"publicado ⇒ todo assento tem `expert_id`"** fica no use case de publicação (o rascunho pode ter vaga), com teste.

**Backfill:**
1. cada `squad_expert` → um assento; `ordinal` = ordem `(role.ordinal, expert.ordinal)`; `archetype`/`focus`/`legacy_role_id` do papel.
2. cada papel sem membro → um assento com `expert_id` NULL.
3. para cada fase, cada item de `participants`: `all` → `participants_all`; `synthesizer` → `includes_synthesizer`; `role_id` → todos os assentos com aquele `legacy_role_id`; slug de agente → todos os assentos daquele agente.
4. conferência: nenhum item de `participants` sem destino (falha listando os órfãos).
5. `tasks` com chave `role_id` → reescrita para o slug de cada agente sentado naquele papel (chaves `orchestrator`/`orchestrator_auto` intocadas); papel vazio: a tarefa fica guardada sob `legacy_role_id` até a Onda B decidir.

### A5 · Fase: leitura, contrato, participação, saída (MD-16..18)

```sql
ALTER TABLE ai_crew.squad_phase
  ADD COLUMN inject_dossier  int    NULL,  ADD COLUMN inject_record int NULL,
  ADD COLUMN inject_direct   int    NULL,  ADD COLUMN inject_prior  text[] NULL,
  ADD COLUMN inject_lens     jsonb  NULL,  -- true | ["slug", ...]
  ADD COLUMN units           jsonb  NULL,  ADD COLUMN unit_label jsonb NULL,
  ADD COLUMN units_from      text   NULL CHECK (units_from IN ('prior')),
  ADD COLUMN budget_words    int    NULL,  -- substitui `budget` na Onda C (backfill: budget_words = budget)
  ADD COLUMN per_unit        jsonb  NULL,  ADD COLUMN phase_level text[] NOT NULL DEFAULT '{}',
  ADD COLUMN field_notes     jsonb  NOT NULL DEFAULT '{}', ADD COLUMN example jsonb NULL,
  ADD COLUMN participation   text   NULL CHECK (participation IN ('none','observe','gate','contribute','collaborate')),
  ADD COLUMN checkpoint      text   NULL,  -- backfill: = gate
  ADD COLUMN gate_required   boolean NOT NULL DEFAULT false,
  ADD COLUMN deliverable_blocks jsonb NULL,
  ADD COLUMN rationale       jsonb  NOT NULL DEFAULT '{}',
  ADD COLUMN copied_from     text   NULL,
  ADD CONSTRAINT ck_inject_nonneg CHECK (coalesce(inject_dossier,0) >= 0 AND coalesce(inject_record,0) >= 0
                                         AND coalesce(inject_direct,0) >= 0),
  ADD CONSTRAINT ck_consolidate CHECK (consolidate IS NULL OR consolidate IN ('synthesize','record','transpose','none'));
```
`inject_methods` já existe (v4_0009). **Tri-estado:** NULL é "ausente" com o sentido do vault (dossiê/métodos = tudo; registro = só cabeçalho; direto = 1; anterior = todas; lente = ninguém) — documentado no `COMMENT ON COLUMN` de cada uma. `hitl` (`HumanReview`) → `participation`/`gate_required` no backfill: `NEVER`→`none`, `MANUAL`→`gate`, `ALWAYS`→`gate`+`gate_required`. `completion_criteria` e `writer` são do v3/v4 e ficam (fora do vault, não contradizem). `slots` cai na Onda C.

`inject_prior` aponta só para fases de `ordinal` menor: validação no writer (array de slug não aceita FK).

### A6 · Squad: entregável, verificação, linhagem (MD-19, MD-20)

```sql
ALTER TABLE ai_crew.squad_version
  ADD COLUMN deliverable_modules text[] NOT NULL DEFAULT '{}',
  ADD COLUMN deliverable_format  text   NOT NULL DEFAULT 'tela'
      CHECK (deliverable_format IN ('tela','documento','impressao','markdown')),
  ADD COLUMN quality_gate        jsonb  NULL,   -- NULL = sem gate; {"ativa","rubrica","amostras","ancoragem","juiz"}
  ADD COLUMN copied_from         text   NULL;
```
**Backfill de `quality_gate`:** `quality_gate_enabled = false` e sem juiz e sem rubrica → NULL; senão `{"ativa": enabled, "rubrica": <slug do squad_method quality_gate_rubric>, "amostras": 1, "ancoragem": true, "juiz": quality_gate_judge_model}`. Rubrica `kind = rubric` é validada no writer.

Fica fora por D-5: `orchestrator_model` e motor do assento. `synthesizer_fallback_expert_id` mantém o nome físico (D-3).

### A7 · Pin de versões no run (MD-33, D-1)

```sql
CREATE TABLE ai_crew.orch_run_pin (
  run_id      uuid   NOT NULL REFERENCES ai_crew.orch_run(id) ON DELETE CASCADE,
  kind        text   NOT NULL CHECK (kind IN ('expert','method','dossier','dossier_slice')),
  version_id  bigint NOT NULL,      -- id na *_version do kind
  PRIMARY KEY (run_id, kind, version_id)
);
```
Gravada no START, a partir do que o `session_catalog` resolveu. Sem FK polimórfica: o `kind` diz a tabela. Retomada e rerun leem as versões daqui em vez da `published_version_id` corrente.

Tipos conferidos no banco local (22/10): `orch_run.id` é `uuid`; `expert*`, `dossier*`, `method_version`, `squad_version` são `bigint`.

---

## Onda A — código

| Camada | Arquivo | Mudança |
|---|---|---|
| tabelas | `admin/infrastructure/persistence/tables.py`, `orchestration/infrastructure/persistence/ai_crew_models.py` | declarar as tabelas e colunas novas |
| domínio | `admin/domain/entities.py` | `Fonte`; `SquadSeat` (ao lado de `SquadRole`/`SquadMember`, que ficam até a Onda C); `AgentDossierLine`; campos novos de fase/squad/método |
| regras | `admin/domain/rules.py` | binding.modes ⊆ method.modes; recorte ∈ dossiê da linha; sem auto-tensão; `inject_prior` só para trás; rubrica `kind=rubric`; **publicar ⇒ assento com agente** |
| writer | `admin/infrastructure/persistence/writer.py` | grava velho **e** novo (dual-write), derivando um do outro |
| reader | `admin/infrastructure/persistence/reader.py` | lê do novo |
| motor | `orchestration/.../session_catalog.py`, `domain/session_plan.py` | resolve participantes por `squad_phase_seat` + flags; `seat_in_phase` por ordinal; linhas de dossiê novas; grava `orch_run_pin` |
| contrato | — | **nenhuma mudança** de payload na Onda A |

## Onda B — contrato

- API admin e compat v3: `roles` + `members` → `seats[]` (`ordinal`, `agent_slug|null`, `archetype`, `focus`, `dossier_slug`); fase: `participants` → `seat_ordinals[]` + `all` + `synthesizer`; agente: `dossiers[]` vira linhas `{ordinal, dossier_slug, purpose, files[]}`; `sources[]` vira `Fonte[]` (string aceita e promovida, como no vault); método ganha `gera`, `human_validation`; squad ganha `deliverable_modules`, `deliverable_format`, `quality_gate`.
- Compat de leitura por uma versão: o payload antigo continua aceito na escrita e traduzido (`compat/translate.py`), para o front subir depois do serviço.
- `admin/domain/cast.py`: a sugestão preenche **assentos vazios** (`ordinal` no lugar de `role_id`); prompt e schema do modelo trocam "papel" por "assento". `parse_choices` aceita `role_id` por uma versão.
- Front (`apps/web/src/features/aira-squad/studio/**`, 24 arquivos): papel → assento, seguindo a skill `aira-front`. Texto de tela: "assento", nunca "papel" (glossário do vault §4).

## Onda C — limpeza

Drop de `squad_role`, `squad_expert`, `squad_phase.{participants,tasks por role,gate,hitl,budget,slots}`, `squad_version.{backbone,recipe_origin,quality_gate_enabled,quality_gate_judge_model}`, `squad_method` (se só levava rubrica), `expert_dossier`, `expert_dossier_slice`, `expert_version.tensions`, `*.sources` (renomear `sources_v2`), `squad_seat.legacy_role_id`; PK de `expert_method` → `(expert_version_id, ordinal)`. `recipe_origin` é lido por `session_summaries` — trocar a leitura antes. Só depois de a Onda B estar em homolog.

## Riscos

| Risco | Mitigação |
|---|---|
| backfill de participantes deixa órfão | a migration falha listando-os (A4 passo 4) |
| `tasks` por papel vazio sem dono | guardar sob `legacy_role_id`; decidir na Onda B |
| dual-write diverge | reader lê só o novo; teste de round-trip escreve pelo payload velho e lê pelo novo |
| `orch_phase_settings` RESTRICT sob `squad_phase` CASCADE | PK da fase não muda; nenhuma onda apaga fase com run |
| D-7 reverte decisão de 22/10 | registrado em `context.md`; reconfirmar antes da A3 se houver dúvida |
| `v4_0011` não commitada | 0012 declara `down_revision` conforme o que entrar primeiro |

## Testes (régua do repo: só os testes do alterado)

- migration: upgrade/downgrade no banco local com as contagens de `context.md` conferidas (47 membros + 2 vagas = 49 assentos; 53 arquivos de dossiê; 76 refs de participante resolvidas).
- domínio: cada guarda nova de `rules.py` com um caso que passa e um que falha.
- motor: `session_plan` com agente repetido em 2 assentos e fase que convoca só um deles.
- round-trip: tri-estado de `inject_*` (NULL ≠ 0 ≠ N) e de `quality_gate` (NULL ≠ `ativa:false`); `Fonte` só com `ref` e com os 6 campos.
