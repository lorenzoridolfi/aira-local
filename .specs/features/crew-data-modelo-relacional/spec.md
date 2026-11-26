# Modelo relacional do corpus `crew_data` — Specification

> **Fonte única desta spec:** os arquivos de `apps/api-ai-squad/crew_data/`, lidos
> diretamente em 2026-08-31. Nenhuma spec anterior, tabela `crew_*` existente ou
> documento de design foi usado como referência — por instrução explícita.
> Onde o modelo aqui diverge do que o disco mostra, a divergência é **decisão do
> usuário registrada em "Decisões que moldam o modelo"**, não um erro de leitura.

## Problem Statement

O corpus conceitual do motor vive hoje como markdown e yaml, e os relacionamentos
entre as entidades estão **espalhados por três mecanismos diferentes**: campo de
frontmatter (`visual-artifact:`), tabela em seção de markdown (`## Seus
instrumentos`, `## Seus dossiês`) e lista de yaml (`members:`). Não há nenhuma
representação relacional: não dá para perguntar "quais experts usam
`swot-analysis`" sem varrer 23 arquivos, e o único índice invertido que existe
(`library/knowledge/SKILLS-MAP.md`) é gerado por um script que não vive neste
repositório (`kit/lint_library.py`).

Esta spec define o modelo relacional-alvo do corpus: quais entidades existem,
como se relacionam e quais números de carga provam que a ingestão foi fiel.

## Goals

- [ ] Definir 6 entidades e 7 associações, todas as associações **N×N**
- [ ] Versionar **todas** as 6 entidades, com `status` `draft` | `published` e uma única publicada corrente por identidade
- [ ] Absorver a receita (`engine/session-recipes/`) dentro de `squad` — sem entidade própria
- [ ] Alojar tudo no schema **`ai_crew`**, que não colide com nenhum schema já existente no `airadb`
- [ ] Especificar **PK e FK reais** de todas as 21 tabelas, com a regra de `ON DELETE` de cada aresta
- [ ] Cravar os **números de carga esperados** por tabela, medidos no disco, como critério de aceite
- [ ] Registrar as invariantes que o schema N×N deixa de garantir e que passam a ser da aplicação

## Out of Scope

| Item | Motivo |
| --- | --- |
| Escolha de tecnologia (Postgres/SQLAlchemy/Alembic) | É decisão de `design.md`, não de requisito |
| Snapshot de execução (congelar as duas pontas de cada aresta) | O modelo é do corpus, não da sessão — ver o custo declarado em D5 |
| UI de edição/publicação, autoria e permissão de quem publica | O modelo define o estado; o fluxo de quem mexe nele é feature separada |
| Sessões, execuções, entregáveis e logs | `logs/` é saída, não corpus; o modelo aqui é só do dado de entrada |
| `engine/design-system/`, `engine/protocols/`, `engine/templates/` | Não participam de nenhum dos relacionamentos pedidos |
| Sincronização com o skill vivo (`sync_crew_data.py`) | O modelo descreve o estado, não o pipeline de espelho |
| Reconciliação com as tabelas `crew_*` já existentes no banco | Instrução explícita: analisar **somente** `crew_data/` |
| Corrigir o corpus (órfãos, agentes sem método) | O modelo **representa** o corpus como ele é; correção é feature separada |

---

## Decisões que moldam o modelo

Cinco decisões do usuário moldam o modelo — três delas o afastam do que os
dados mostram. Ficam registradas com a consequência medida, para que ninguém as
releia como defeito de ingestão.

### D1 — Todas as associações são N×N

Pedido: *"os relacionados devem ser n x n"*.

O disco mostra cardinalidades mais estreitas em dois pares:

| Par | No disco | No modelo |
| --- | --- | --- |
| `method` × `visual_artifact` | **1 : 0..1** — `visual-artifact:` é campo escalar; o nome do arquivo bate com o nome do método; `visual-artifacts/INDEX.md` diz *"dono é o método"* | N×N |
| `expert` × `dossier` (grupo) | **N : 1** — só existe um grupo (`setor-financeiro`) | N×N |

Consequência: o schema aceita estados que o corpus nunca produz (um método com
dois visuais, um visual com dois donos). Isso vira **INV-01/INV-02/INV-03** —
regra de aplicação e de validador, não de banco.

### D2 — `squad` absorve `recipe`

Pedido: *"squad absorve recipe"*. Não existe entidade `recipe`; `backbone`,
`roles[]`, `phases[]` e `readout-template` viram atributos de `squad`.

Duas consequências medidas, ambas endereçadas por requisito:

- **Duplicação.** `crisis-committee` é usada por **4 dos 7** manifestos
  (`simulacao-de-impactos` + os 3 `comite-de-crise-*`). Absorver copia o mesmo
  `phases[]` em 4 linhas. → **CDR-11** (campo de rastreio `recipe_origin` +
  validador de divergência).
- **Órfãos.** **5 das 9 receitas não têm squad nenhum** (`decision-council`,
  `ideation-workshop`, `ideation-workshop-v2`, `structured-debate`,
  `synthetic-focus-group`). Sem entidade própria, elas não têm onde morar. →
  **CDR-12** (viram squads com `status = template`). ⚠️ **Premissa a confirmar:**
  a alternativa é descartá-las.

Um ganho da absorção: `readout-ideation-workshop.html` é readout de **3**
receitas (`ideation-workshop`, `-v2`, `-v3`). Depois de absorvidas, o par
`squad` × `visual_artifact` é N×N com dado real, não só por decisão.

### D3 — A entidade se chama `expert`, mas o corpus a chama `agent`

Em `crew_data`, o arquivo é `library/agents/<slug>.md` e `expert` é **um dos 5
arquétipos** (`expert`, `thinking-lens`, `stakeholder`, `evaluator`,
`synthesizer`) — só **9 dos 23** agentes o são. O modelo adota o nome `expert`
para a entidade (vocabulário do usuário) e guarda o arquétipo em
`expert.archetype`. Ler `expert` como "agente de biblioteca", nunca como
"archetype = expert": o `opportunity-committee` tem 6 membros dos quais **3 não
são do arquétipo `expert`**.

### D4 — Schema de destino: `ai_crew`

Pedido: schema com nome **diferente dos que já existem** no banco da AWS.

Inspeção direta do RDS de dev (`aira-postgres-dev…us-east-1.rds.amazonaws.com`,
database `airadb`, 2026-08-31, via VPN — credencial de `dev/aira/app`):

| Schema existente | Tabelas | Ocupado por |
| --- | --- | --- |
| `ai_squad` | 10 | motor LangGraph legado (checkpoints, catálogo, sessões) |
| `crew` | 25 | motor flat atual — inclui `crew_agents`, `crew_methods`, `crew_dossiers`, `crew_dossier_slices`, `crew_visual_artifacts`, `crew_recipes`, `crew_squad_manifests` |
| `personas` | 11 | api-personas |
| `public` | 18 | api-app / auth |

**Schema-alvo: `ai_crew`** (nome definido pelo usuário). Não colide com nenhum dos quatro.

- Como `ai_crew` é namespace próprio, **as tabelas não levam prefixo**:
  `ai_crew.expert`, não `ai_crew.crew_agents`.
- ⚠️ **Legibilidade:** `ai_crew` fica visualmente entre os dois schemas do motor —
  `ai_squad` e `crew`. São namespaces distintos e o Postgres não os confunde, mas
  a leitura humana de log e de erro de FK exige atenção. Consequência prática:
  **sempre qualificar o schema no SQL**, nunca depender do `search_path`.

> ⚠️ **O schema `crew` já contém um modelo quase idêntico** (14 tabelas `crew_*`, com
> entidade `crew_recipes` separada). Esta spec **não** o reconcilia nem o substitui —
> por instrução, o modelo foi derivado só dos arquivos. `ai_crew` nasce ao lado dele,
> e a convivência dos dois é decisão de rollout, não desta spec.

> **Limite da verificação:** só o `airadb` de **dev** foi inspecionado. Homolog e produção
> não foram checados; se tiverem schema adicional, `ai_crew` precisa ser reconferido lá
> antes do deploy.

### D5 — Toda entidade é versionada, com status `draft` | `published`

Pedido: *"qualquer entidade relacionado aqui deve ser versionado e deve ter
status de rascunho ou publicado"*.

**Padrão: identidade + versão.** Cada uma das 6 entidades vira duas tabelas. A
identidade (`ai_crew.expert`) guarda só o que nunca muda — `id`, o slug e o
ponteiro `published_version_id`. A versão (`ai_crew.expert_version`) guarda o
conteúdo, mais `version`, `status`, `content_hash` e os timestamps.

**Os dois status, e onde foi parar a "corrente".** `status` tem exatamente os dois
valores pedidos. `draft` é mutável e há **no máximo um por identidade**;
`published` é **imutável**, e o histórico é a pilha de publicadas. A publicada
*corrente* **não é um terceiro status** — é a apontada por
`identidade.published_version_id`. Publicar é a única transição: `draft` →
`published` + repontar a identidade. Rascunho pode ser descartado; publicada, nunca.

**A regra que decide o FK de toda aresta:** o lado que **declara** a aresta
pendura na **versão**; o lado **referenciado** aponta a **identidade**.

Isso funciona porque em `crew_data` toda aresta tem um declarante único e óbvio:
o card do agente declara seus métodos e dossiês, o card do método declara seu
visual, o manifesto declara membros, rubrica e readout. Logo
`expert_method (expert_version_id, method_id)`, e não o contrário.

| | Se a aresta apontasse a versão dos DOIS lados | Como ficou |
| --- | --- | --- |
| Publicar `swot-analysis` v2 | obriga a criar versão nova dos **6** experts que a declaram | os 6 seguem apontando a identidade; nada a repontar |
| Ler o expert v1 | reproduz o método exatamente como era | reproduz **quais** métodos ele declarava; o conteúdo de cada um resolve pela publicada corrente |

**Custo declarado:** uma versão antiga de expert é fiel na *lista* de arestas, não
no *conteúdo* do alvo. Reprodução literal de uma sessão exigiria congelar as duas
pontas (snapshot de execução), e isso está **fora de escopo** — o modelo aqui é
do corpus, não da execução.

**Conflito resolvido:** o `status` de squad que era `live | inprogress | template`
**não** era status de publicação — era procedência. Virou a coluna `origin`, e o
mapeamento na ingestão fica:

| Origem no disco | `origin` | `status` da v1 |
| --- | --- | --- |
| `squads/*.yaml` (2) | `squads` | `published` |
| `squads-inprogress/*.yaml` (5) | `squads-inprogress` | `draft` |
| receita órfã (5, CDR-12) | `recipe-template` | `draft` |
| expert, method, dossier, dossier_slice, visual_artifact | — | `published` |

**Publish gate:** publicar uma versão exige que **toda identidade referenciada
por suas arestas já tenha `published_version_id` não nulo** (INV-11). Sem isso um
squad publicado poderia apontar um expert que só existe como rascunho. A carga
inicial passa: os 2 squads publicados referenciam só entidades publicadas.

**Idempotência:** `content_hash` por versão. Reingerir conteúdo idêntico **não**
cria versão nova (INV-12) — sem isso, rodar o ingestor duas vezes inflaria o
histórico com 144 versões repetidas.

---

## Inventário medido (2026-08-31)

Todos os números abaixo são contagem no disco, e são a base dos critérios de aceite.

| Identidade | Origem | Qtd | `status` da v1 |
| --- | --- | --- | --- |
| `squad` | `squads/*.yaml` (2) + `squads-inprogress/*.yaml` (5) + 5 templates (D2/CDR-12) | **12** | 2 `published`, 10 `draft` |
| `expert` | `library/agents/*.md` (menos `INDEX.md`) | **23** | 23 `published` |
| `method` | `library/knowledge/methods/*.md` (menos `INDEX.md`) | **43** (41 `technique`, 2 `rubric`, 0 `framework`) | 43 `published` |
| `dossier` | `library/knowledge/dossiers/*/` | **1** | 1 `published` |
| `dossier_slice` | `library/knowledge/dossiers/*/*.md` (menos `INDEX.md`) | **26** | 26 `published` |
| `visual_artifact` | `library/visual-artifacts/` | **40** (31 `method`, 7 `readout`, 2 `partial`) | 40 `published` |
| **total** | | **145** | **135 `published` / 10 `draft`** |

Na carga inicial toda identidade tem **exatamente uma** versão (`version = 1`),
logo **144 linhas de versão** e 134 ponteiros `published_version_id` preenchidos
(os 10 squads em rascunho ficam com o ponteiro nulo).

| Filha de `squad_version` | Origem | Qtd |
| --- | --- | --- |
| `squad_role` | `roles[]` da receita absorvida, por versão de squad | **38** |
| `squad_phase` | `phases[]` da receita absorvida, por versão de squad | **62** |

| Associação | Arestas |
| --- | --- |
| `squad_expert` | **31** |
| `expert_method` | **105** |
| `expert_dossier_slice` | **53** |
| `expert_dossier` | **9** |
| `method_visual_artifact` | **31** |
| `squad_method` (rubrica do gate) | **6** |
| `squad_visual_artifact` (readout) | **12** |

---

## Modelo-alvo

Cada entidade vira **duas** tabelas: a **identidade** (estável, endereçável por
slug, nunca reescrita) e a **versão** (o conteúdo, com `version`, `status` e
`content_hash`). As arestas penduram na **versão de quem as declara** e apontam a
**identidade** do alvo — ver D5.

```
   ai_crew.squad ──1..N──► ai_crew.squad_version ──1..N──► squad_role
   (identidade)            (absorve recipe — D2)  ──1..N──► squad_phase
   slug, published_        version, status,
   version_id              origin, backbone,
                           quality_gate{}, …
                             │        │       │
              squad_expert   │        │       │  squad_visual_artifact
              (role_id,      │  squad_method  │  (readout)
               dossier_id)   │  (rubric)      │
                             ▼        ▼       ▼
   ai_crew.expert ◄───────────┘   ai_crew.method   ai_crew.visual_artifact
   (identidade)                  (identidade)    (identidade)
        │ 1..N                        │ 1..N            ▲
        ▼                             ▼                 │
   expert_version ──expert_method──►  │           method_visual_artifact
        │         ──expert_dossier──────────┐           │
        │         ──expert_dossier_slice──┐ │    method_version ──┘
        │                                 │ │
                                          │ ▼
                          dossier_slice ◄─┘ ai_crew.dossier
                          (identidade)      (identidade)
                               ▲ 1..N            │ 1..N
                               └────composição───┘
```

*(cada identidade tem sua tabela `_version`; o diagrama só desenha as de `squad`,
`expert` e `method` para não virar ruído — `dossier`, `dossier_slice` e
`visual_artifact` seguem o mesmo par.)*

**As únicas relações não-N×N são as de composição** — `dossier →
dossier_slice`, `identidade → versão`, `squad_version → squad_role` e
`squad_version → squad_phase`: contenção (o filho não existe sem o pai), não
associação. **Todas as 7 associações são N×N.**

`squad_expert` é entidade associativa com atributos próprios (`role_id`,
`dossier_id`), não junção pura — **o mesmo `role_id` se repete dentro do squad**:
a receita `crisis-committee` declara **1** role (`panelist`) e os 4 squads que a
usam bindam de 3 a 6 membros nele. A chave é `(squad_version, expert)`, nunca
`(squad_version, role)`.

---

## DDL — chaves primárias e estrangeiras

Convenções:

- PK substituta `id BIGINT GENERATED ALWAYS AS IDENTITY` em identidades e versões.
- **Slug é chave natural da identidade**, em `UNIQUE` — o corpus é endereçado por
  slug (`agent: especialista-de-setor-financeiro`), mas slug renomeia e FK não
  deve seguir renomeação.
- Nas 7 associações a PK é a **composta das duas FKs**, o que já impede aresta
  duplicada sem índice extra.
- Todas as FKs são reais (o schema `crew` já rompeu a convenção de FK lógico do
  resto da plataforma; `ai_crew` segue por ali).
- **21 tabelas**: 6 identidades + 6 versões + 2 filhas de `squad_version` + 7 associações.

```sql
CREATE SCHEMA ai_crew;

-- ═══════════ IDENTIDADES ═══════════
-- Estáveis. Guardam a chave natural e o ponteiro para a versão publicada
-- corrente (NULL enquanto a entidade só tem rascunho).

CREATE TABLE ai_crew.expert (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,
  published_version_id BIGINT,                 -- FK adicionada após a tabela de versão
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_crew.method (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,
  published_version_id BIGINT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_crew.dossier (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,   -- 'setor-financeiro'
  published_version_id BIGINT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_crew.dossier_slice (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dossier_id           BIGINT NOT NULL
                       REFERENCES ai_crew.dossier(id) ON DELETE CASCADE,  -- composição
  filename             TEXT NOT NULL,          -- 'estrutura-e-regulacao.md'
  published_version_id BIGINT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (dossier_id, filename)
);

CREATE TABLE ai_crew.visual_artifact (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  filename             TEXT NOT NULL UNIQUE,   -- 'swot-analysis.html'
  published_version_id BIGINT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_crew.squad (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,
  published_version_id BIGINT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ═══════════ VERSÕES ═══════════
-- Mesmo cabeçalho em todas: version, status, content_hash, timestamps.
-- `status` tem EXATAMENTE dois valores (D5). A publicada corrente não é um
-- terceiro status: é a apontada por <identidade>.published_version_id.

CREATE TABLE ai_crew.expert_version (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  expert_id    BIGINT NOT NULL REFERENCES ai_crew.expert(id) ON DELETE CASCADE,
  version      INT    NOT NULL CHECK (version >= 1),
  status       TEXT   NOT NULL CHECK (status IN ('draft','published')),
  content_hash TEXT   NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  -- payload
  display_name TEXT NOT NULL,
  archetype    TEXT NOT NULL
               CHECK (archetype IN ('expert','thinking-lens','stakeholder','evaluator','synthesizer')),
  description  TEXT,
  model        TEXT,                             -- NULL em 8 dos 23 cards
  tensions     TEXT[] NOT NULL DEFAULT '{}',
  UNIQUE (expert_id, version),
  UNIQUE (id, expert_id),                        -- alvo da FK composta da identidade
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);

CREATE TABLE ai_crew.method_version (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  method_id    BIGINT NOT NULL REFERENCES ai_crew.method(id) ON DELETE CASCADE,
  version      INT    NOT NULL CHECK (version >= 1),
  status       TEXT   NOT NULL CHECK (status IN ('draft','published')),
  content_hash TEXT   NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  kind         TEXT NOT NULL CHECK (kind IN ('technique','rubric','framework')),
  description  TEXT,
  sources      TEXT[] NOT NULL DEFAULT '{}',
  modes        TEXT[] NOT NULL DEFAULT '{}',
  UNIQUE (method_id, version),
  UNIQUE (id, method_id),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);

CREATE TABLE ai_crew.dossier_version (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dossier_id   BIGINT NOT NULL REFERENCES ai_crew.dossier(id) ON DELETE CASCADE,
  version      INT    NOT NULL CHECK (version >= 1),
  status       TEXT   NOT NULL CHECK (status IN ('draft','published')),
  content_hash TEXT   NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  description  TEXT,
  sources      TEXT[] NOT NULL DEFAULT '{}',
  UNIQUE (dossier_id, version),
  UNIQUE (id, dossier_id),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);

CREATE TABLE ai_crew.dossier_slice_version (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dossier_slice_id BIGINT NOT NULL REFERENCES ai_crew.dossier_slice(id) ON DELETE CASCADE,
  version          INT    NOT NULL CHECK (version >= 1),
  status           TEXT   NOT NULL CHECK (status IN ('draft','published')),
  content_hash     TEXT   NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at     TIMESTAMPTZ,
  summary          TEXT,
  UNIQUE (dossier_slice_id, version),
  UNIQUE (id, dossier_slice_id),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);

CREATE TABLE ai_crew.visual_artifact_version (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  visual_artifact_id BIGINT NOT NULL REFERENCES ai_crew.visual_artifact(id) ON DELETE CASCADE,
  version            INT    NOT NULL CHECK (version >= 1),
  status             TEXT   NOT NULL CHECK (status IN ('draft','published')),
  content_hash       TEXT   NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at       TIMESTAMPTZ,
  kind               TEXT NOT NULL
                     CHECK (kind IN ('method_visual','recipe_readout','base')),
  components         TEXT[] NOT NULL DEFAULT '{}',
  UNIQUE (visual_artifact_id, version),
  UNIQUE (id, visual_artifact_id),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);

CREATE TABLE ai_crew.squad_version (              -- absorve recipe (D2)
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  squad_id                 BIGINT NOT NULL REFERENCES ai_crew.squad(id) ON DELETE CASCADE,
  version                  INT    NOT NULL CHECK (version >= 1),
  status                   TEXT   NOT NULL CHECK (status IN ('draft','published')),
  content_hash             TEXT   NOT NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at             TIMESTAMPTZ,
  -- payload
  name                     TEXT NOT NULL,
  description              TEXT,
  language                 TEXT NOT NULL DEFAULT 'pt-BR',
  origin                   TEXT NOT NULL        -- procedência, NÃO é status (D5)
                           CHECK (origin IN ('squads','squads-inprogress','recipe-template')),
  orchestrator_title       TEXT,
  context                  TEXT,
  posture                  TEXT[] NOT NULL DEFAULT '{}',
  backbone                 TEXT,                -- da receita absorvida
  recipe_origin            TEXT,                -- rastreio; NÃO é FK: recipe não existe (D2/CDR-11)
  quality_gate_enabled     BOOLEAN NOT NULL DEFAULT FALSE,
  quality_gate_judge_model TEXT,
  synthesizer_fallback_expert_id BIGINT
                           REFERENCES ai_crew.expert(id) ON DELETE RESTRICT,
  UNIQUE (squad_id, version),
  UNIQUE (id, squad_id),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);

-- No máximo UM rascunho por identidade (INV-08) — índice parcial, não validador.
CREATE UNIQUE INDEX expert_one_draft         ON ai_crew.expert_version         (expert_id)          WHERE status = 'draft';
CREATE UNIQUE INDEX method_one_draft         ON ai_crew.method_version         (method_id)          WHERE status = 'draft';
CREATE UNIQUE INDEX dossier_one_draft        ON ai_crew.dossier_version        (dossier_id)         WHERE status = 'draft';
CREATE UNIQUE INDEX dossier_slice_one_draft  ON ai_crew.dossier_slice_version  (dossier_slice_id)   WHERE status = 'draft';
CREATE UNIQUE INDEX visual_artifact_one_draft ON ai_crew.visual_artifact_version (visual_artifact_id) WHERE status = 'draft';
CREATE UNIQUE INDEX squad_one_draft          ON ai_crew.squad_version          (squad_id)           WHERE status = 'draft';

-- Ponteiro da publicada corrente. A FK é COMPOSTA de propósito: garante que a
-- versão apontada é da PRÓPRIA identidade. Que ela esteja 'published' é INV-09.
ALTER TABLE ai_crew.expert          ADD FOREIGN KEY (published_version_id, id)
  REFERENCES ai_crew.expert_version          (id, expert_id)           ON DELETE RESTRICT;
ALTER TABLE ai_crew.method          ADD FOREIGN KEY (published_version_id, id)
  REFERENCES ai_crew.method_version          (id, method_id)           ON DELETE RESTRICT;
ALTER TABLE ai_crew.dossier         ADD FOREIGN KEY (published_version_id, id)
  REFERENCES ai_crew.dossier_version         (id, dossier_id)          ON DELETE RESTRICT;
ALTER TABLE ai_crew.dossier_slice   ADD FOREIGN KEY (published_version_id, id)
  REFERENCES ai_crew.dossier_slice_version   (id, dossier_slice_id)    ON DELETE RESTRICT;
ALTER TABLE ai_crew.visual_artifact ADD FOREIGN KEY (published_version_id, id)
  REFERENCES ai_crew.visual_artifact_version (id, visual_artifact_id)  ON DELETE RESTRICT;
ALTER TABLE ai_crew.squad           ADD FOREIGN KEY (published_version_id, id)
  REFERENCES ai_crew.squad_version           (id, squad_id)            ON DELETE RESTRICT;

-- ═══════════ FILHAS DE squad_version ═══════════

CREATE TABLE ai_crew.squad_role (                 -- roles[] da receita absorvida
  squad_version_id BIGINT NOT NULL REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE,
  role_id          TEXT   NOT NULL,              -- 'panelist', 'sector-specialist'
  archetype        TEXT   CHECK (archetype IN ('expert','thinking-lens','stakeholder','evaluator','synthesizer')),
  hint             TEXT,
  -- Cardinalidade declarada por 3 dos 34 papéis ('panelist ×3-4'). NULL ≠ 0.
  min_count        INT,
  max_count        INT,
  ordinal          INT    NOT NULL,              -- ordem no documento
  PRIMARY KEY (squad_version_id, role_id)
);

CREATE TABLE ai_crew.squad_phase (                -- phases[] da receita absorvida
  squad_version_id BIGINT NOT NULL REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE,
  -- TEXT, não INT: `engine/loader.py` estringifica (`str(p["id"])`) e
  -- `RecipePhaseDoc.phase_id` já é `str`. Ver DESVIO-01.
  phase_id         TEXT   NOT NULL,
  name             TEXT   NOT NULL,
  primitive        TEXT   NOT NULL,              -- vocabulário PRÓPRIO, não é FK para method
  participants     TEXT[] NOT NULL DEFAULT '{}',
  tasks            JSONB  NOT NULL DEFAULT '{}', -- prompt por papel
  rounds           TEXT[] NOT NULL DEFAULT '{}',
  slots            JSONB  NOT NULL DEFAULT '{}', -- 1 fase do corpus usa; o motor descarta
  artifact         TEXT,
  variant          TEXT,
  gate             TEXT,
  hitl             BOOLEAN NOT NULL DEFAULT FALSE,
  ordinal          INT    NOT NULL,
  PRIMARY KEY (squad_version_id, phase_id)
);

-- ═══════════ ASSOCIAÇÕES (7, todas N×N) ═══════════
-- Regra de D5: FK do lado DECLARANTE aponta a VERSÃO; FK do lado referenciado
-- aponta a IDENTIDADE.

CREATE TABLE ai_crew.squad_expert (
  squad_version_id BIGINT NOT NULL REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE,
  expert_id        BIGINT NOT NULL REFERENCES ai_crew.expert(id)        ON DELETE RESTRICT,
  role_id          TEXT   NOT NULL,
  dossier_id       BIGINT REFERENCES ai_crew.dossier(id) ON DELETE RESTRICT, -- NULL em 29 de 31
  PRIMARY KEY (squad_version_id, expert_id),
  -- INV-05 é constraint: o papel do membro existe no elenco daquela versão
  FOREIGN KEY (squad_version_id, role_id)
    REFERENCES ai_crew.squad_role(squad_version_id, role_id) ON DELETE RESTRICT
);

CREATE TABLE ai_crew.expert_method (
  expert_version_id BIGINT NOT NULL REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE,
  method_id         BIGINT NOT NULL REFERENCES ai_crew.method(id)         ON DELETE RESTRICT,
  purpose           TEXT,                        -- coluna "Para que serve" do card
  modes             TEXT[] NOT NULL DEFAULT '{}',-- coluna "Modos" (pode divergir de method.modes)
  PRIMARY KEY (expert_version_id, method_id)
);

CREATE TABLE ai_crew.expert_dossier (
  expert_version_id BIGINT NOT NULL REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE,
  dossier_id        BIGINT NOT NULL REFERENCES ai_crew.dossier(id)        ON DELETE RESTRICT,
  PRIMARY KEY (expert_version_id, dossier_id)
);

CREATE TABLE ai_crew.expert_dossier_slice (
  expert_version_id BIGINT NOT NULL REFERENCES ai_crew.expert_version(id) ON DELETE CASCADE,
  dossier_slice_id  BIGINT NOT NULL REFERENCES ai_crew.dossier_slice(id)  ON DELETE RESTRICT,
  purpose           TEXT,                        -- coluna "Para que serve" do card
  PRIMARY KEY (expert_version_id, dossier_slice_id)
);

CREATE TABLE ai_crew.method_visual_artifact (     -- N×N por decisão (D1); 1:0..1 no corpus
  method_version_id  BIGINT NOT NULL REFERENCES ai_crew.method_version(id)  ON DELETE CASCADE,
  visual_artifact_id BIGINT NOT NULL REFERENCES ai_crew.visual_artifact(id) ON DELETE RESTRICT,
  PRIMARY KEY (method_version_id, visual_artifact_id)
);

CREATE TABLE ai_crew.squad_method (               -- rubrica do quality_gate
  squad_version_id BIGINT NOT NULL REFERENCES ai_crew.squad_version(id) ON DELETE CASCADE,
  method_id        BIGINT NOT NULL REFERENCES ai_crew.method(id)        ON DELETE RESTRICT,
  link_kind        TEXT   NOT NULL DEFAULT 'quality_gate_rubric'
                   CHECK (link_kind IN ('quality_gate_rubric')),
  PRIMARY KEY (squad_version_id, method_id)
);

CREATE TABLE ai_crew.squad_visual_artifact (      -- readout-template da receita absorvida
  squad_version_id   BIGINT NOT NULL REFERENCES ai_crew.squad_version(id)   ON DELETE CASCADE,
  visual_artifact_id BIGINT NOT NULL REFERENCES ai_crew.visual_artifact(id) ON DELETE RESTRICT,
  link_kind          TEXT   NOT NULL DEFAULT 'readout_template'
                     CHECK (link_kind IN ('readout_template')),
  PRIMARY KEY (squad_version_id, visual_artifact_id)
);
```

**Índices além das PKs.** A PK composta só serve a consulta que começa pela
primeira coluna; a consulta inversa — que é o ponto da spec (*"quais experts usam
`swot-analysis`"*) — precisa do índice do outro lado:

```sql
CREATE INDEX ON ai_crew.squad_expert           (expert_id);
CREATE INDEX ON ai_crew.expert_method          (method_id);
CREATE INDEX ON ai_crew.expert_dossier         (dossier_id);
CREATE INDEX ON ai_crew.expert_dossier_slice   (dossier_slice_id);
CREATE INDEX ON ai_crew.method_visual_artifact (visual_artifact_id);
CREATE INDEX ON ai_crew.squad_method           (method_id);
CREATE INDEX ON ai_crew.squad_visual_artifact  (visual_artifact_id);
CREATE INDEX ON ai_crew.dossier_slice          (dossier_id);
CREATE INDEX ON ai_crew.squad_expert           (squad_version_id, role_id);  -- serve a FK composta
CREATE INDEX ON ai_crew.expert_version         (expert_id, status);          -- "versões desta identidade"
CREATE INDEX ON ai_crew.squad_version          (squad_id, status);
```

**Consulta canônica.** Como só a versão publicada corrente interessa à leitura
normal, cada entidade ganha uma view que esconde o join:

```sql
CREATE VIEW ai_crew.expert_published AS
SELECT e.id AS expert_id, e.slug, v.*
  FROM ai_crew.expert e
  JOIN ai_crew.expert_version v ON v.id = e.published_version_id;
-- idem para method, dossier, dossier_slice, visual_artifact, squad
```

**Regra de `ON DELETE`.** `CASCADE` só desce composição e sai do lado *dono* da
aresta (apagar a versão apaga suas arestas; apagar a identidade apaga suas
versões). `RESTRICT` protege o lado *referenciado* do catálogo: apagar um
`method` que algum expert declara, ou um `dossier` que um `squad_expert` binda, é
erro — não remoção silenciosa de aresta. Publicada nunca se apaga (INV-10).

**O que continua fora do alcance de constraint** (fica em validador, ver P4):
INV-01 a INV-04 são condições de **contagem e de tipo cruzado** entre
`method_visual_artifact` e as colunas `kind`; INV-06 compara colunas de tabelas
diferentes; INV-07 exige contar filhos; INV-09 a INV-12 dependem de `status` do
outro lado da FK, de imutabilidade e de comparação com o estado anterior.
Nenhuma cabe em `CHECK` (que só enxerga a própria linha) sem trigger ou coluna
desnormalizada — e desnormalizar `kind`/`status` para dentro da tabela de aresta
foi descartado por duplicar a verdade.

---

## User Stories

### P1: Entidades do corpus persistidas com fidelidade ⭐ MVP

**User Story**: Como mantenedor do motor, quero as 6 entidades do corpus
persistidas a partir dos arquivos de `crew_data/` — cada uma como identidade +
versão (D5) —, para consultar o corpus por query em vez de varrer markdown.

**Why P1**: sem as entidades não há o que relacionar; é a fatia vertical mínima.

**Acceptance Criteria**:

1. WHEN a ingestão roda sobre `crew_data/` THEN o sistema SHALL gravar **23** `expert` (identidade) e **23** `expert_version`, cada versão com `display_name`, `archetype` ∈ {`expert`,`thinking-lens`,`stakeholder`,`evaluator`,`synthesizer`}, `description`, `model` (nulo quando o card não declara) e `tensions[]`
2. WHEN a ingestão roda THEN o sistema SHALL gravar **43** `method` + **43** `method_version`, com `kind` ∈ {`technique`,`rubric`,`framework`}, `description`, `sources[]` e `modes[]` lidos do frontmatter do card
3. WHEN a ingestão roda THEN o sistema SHALL gravar **1** `dossier` e **26** `dossier_slice` (mais suas 27 versões), com todo slice apontando na **identidade** ao dossiê da pasta que o contém
4. WHEN a ingestão roda THEN o sistema SHALL gravar **39** `visual_artifact` + **39** `visual_artifact_version`, com `kind` derivado do nome: `recipe_readout` para `readout-*.html`, `base` para `_readout.html`, `method_visual` para o resto — resultando em 31/7/1
5. WHEN um `INDEX.md` é encontrado em qualquer pasta THEN o sistema SHALL ignorá-lo (é índice, não entidade)
6. WHEN um card declara `type:` diferente do esperado da pasta THEN o sistema SHALL falhar alto, nomeando arquivo e valor — nunca ingerir parcial em silêncio
7. WHEN a migration roda THEN o sistema SHALL criar todas as 21 tabelas no schema **`ai_crew`** — e SHALL falhar se `ai_crew` já existir com tabelas, ou se algum objeto for criado em `ai_squad`, `crew`, `personas` ou `public`
8. WHEN as tabelas são criadas THEN cada **identidade** SHALL ter PK substituta `id` e `UNIQUE` no slug, cada **versão** SHALL ter `UNIQUE (<entidade>_id, version)`, e cada associação SHALL ter PK composta das duas FKs, conforme o DDL desta spec

**Independent Test**: `SELECT count(*)` por identidade bate 23 / 43 / 1 / 26 / 39 / 12,
e o total de versões bate 144; `SELECT * FROM ai_crew.expert_published WHERE
slug='especialista-de-setor-financeiro'` devolve `archetype='stakeholder'`,
`model='haiku'`, `tensions=['pesquisador-de-design','avaliador-critico']`.

---

### P2: As 7 associações N×N carregadas e navegáveis ⭐ MVP

**User Story**: Como mantenedor, quero as associações gravadas como tabelas N×N,
para responder "quem usa o quê" nas duas direções sem índice invertido gerado à mão.

**Why P1/MVP**: é o objeto da spec. Sem isto, P1 é só um catálogo plano.

**Lado da FK (D5):** toda aresta prende na **versão de quem a declara** —
`squad_version` para as três do manifesto, `expert_version` para as três do card
de agente, `method_version` para a do card de método — e aponta a **identidade**
do alvo.

**Acceptance Criteria**:

1. WHEN a ingestão lê os 7 manifestos THEN o sistema SHALL gravar **31** `squad_expert` presos à `squad_version` correspondente, cada um com `role_id` e `dossier_id` (nulo em 29 dos 31 — só 2 membros declaram `dossier:`)
2. WHEN a ingestão lê a tabela `## Seus instrumentos` dos cards THEN o sistema SHALL gravar **105** `expert_method`, preservando por aresta as colunas "Para que serve" (`purpose`) e "Modos" (`modes`)
3. WHEN a seção `## Seus instrumentos` de um card é **prosa e não tabela** THEN o sistema SHALL gravar **zero** arestas para aquele expert, sem erro — é o caso de 5 dos 23 (`cliente-usuario`, `diretor-financeiro`, `lider-de-operacoes`, `parceiro-comercial`, `regulador-compliance`)
4. WHEN a ingestão lê `## Seus dossiês` THEN o sistema SHALL gravar **53** `expert_dossier_slice` (com `purpose` por aresta) e **9** `expert_dossier` derivadas da coluna do grupo
5. WHEN um método declara `visual-artifact:` diferente de `none` THEN o sistema SHALL gravar uma aresta `method_visual_artifact`, totalizando **31**; e `visual-artifact: none` SHALL gravar zero arestas (12 métodos)
6. WHEN o manifesto declara `quality_gate.rubric` THEN o sistema SHALL gravar uma aresta `squad_method` para o método de `kind='rubric'` de mesmo slug, totalizando **6** — `squad-inteligencia-estrategica-claro` não declara rubrica e SHALL ficar sem aresta
7. WHEN a receita absorvida declara `readout-template:` THEN o sistema SHALL gravar uma aresta `squad_visual_artifact`, totalizando **7**
8. WHEN qualquer referência aponta arquivo inexistente THEN o sistema SHALL falhar alto nomeando a origem e o alvo — não SHALL criar a entidade-alvo por inferência

**Independent Test**: as 7 contagens batem 31/105/53/9/31/6/7; e a consulta
inversa `SELECT expert_id FROM ai_crew.expert_method em JOIN ai_crew.expert_published p
ON p.published_version_id = em.expert_version_id WHERE em.method_id = <swot>` devolve
exatamente os **6** agentes que `SKILLS-MAP.md` lista, sem que o `SKILLS-MAP.md`
tenha sido lido pela ingestão.

---

### P3: Receita absorvida em `squad`, sem perder receita órfã

**User Story**: Como mantenedor, quero a receita dentro do squad, para que um
squad seja autocontido — e quero que as receitas sem squad continuem existindo.

**Why P2**: depende de P1/P2 e carrega a premissa a confirmar de D2.

**Acceptance Criteria**:

1. WHEN a ingestão lê um manifesto THEN o sistema SHALL copiar para o `squad` os campos `backbone` e `readout-template` da receita apontada por `recipe:`, e normalizar `roles[]` em `ai_crew.squad_role` e `phases[]` em `ai_crew.squad_phase`, totalizando **38** e **62** linhas nas 12 versões de squad
2. WHEN uma receita declara **um único** role e o manifesto binda vários membros nele THEN o sistema SHALL aceitar — `crisis-committee` declara 1 role (`panelist`) e seus 4 squads bindam de 3 a 6 membros; a FK composta `(squad_version_id, role_id)` é N:1 por construção
3. WHEN dois ou mais squads apontam a mesma receita THEN o sistema SHALL gravar em cada um o campo de rastreio `recipe_origin = <slug da receita>` — `recipe_origin='crisis-committee'` SHALL aparecer em **4** squads
4. WHEN uma receita não é apontada por squad nenhum THEN o sistema SHALL criar um `squad` com `origin='recipe-template'`, `status='draft'`, `slug` igual ao da receita e `squad_expert` vazio — resultando em **5** templates e **12** squads no total
5. WHEN os 7 manifestos são ingeridos THEN `origin` SHALL ser `squads` para os **2** de `squads/` (com `status='published'`) e `squads-inprogress` para os **5** de `squads-inprogress/` (com `status='draft'`)
6. WHEN o payload absorvido de dois squads com o mesmo `recipe_origin` diverge THEN o validador SHALL reportar a divergência campo a campo (a receita não é mais fonte única — a divergência é o único sinal)

**Independent Test**: `SELECT origin, status, count(*) FROM ai_crew.squad_version
GROUP BY 1,2` devolve `squads/published=2`, `squads-inprogress/draft=5`,
`recipe-template/draft=5`; e alterar `phases[]` de um dos 4 squads de
`crisis-committee` faz o validador acusar.

---

### P4: Invariantes que a constraint não alcança

**User Story**: Como mantenedor, quero as regras que nem PK, FK nem `CHECK`
conseguem impor cobertas por validador, para que a folga do modelo N×N não vire
dado ruim.

**Why P3**: são guardas; o corpus hoje já as satisfaz. Valem para o que entrar depois.

**INV-05 saiu desta lista:** virou a FK composta `squad_expert (squad_version_id,
role_id) → squad_role (squad_version_id, role_id)` no DDL. **INV-08 a INV-12**
(versionamento e publicação) vivem em **P5**. As seis restantes aqui não cabem em
`CHECK` (que só enxerga a própria linha) nem em FK: são contagem, ou comparação
entre colunas de tabelas diferentes.

**Acceptance Criteria**:

1. WHEN um `method` recebe uma segunda aresta `method_visual_artifact` THEN o validador SHALL reprovar (**INV-01**) — o corpus tem no máximo 1
2. WHEN um `visual_artifact` de `kind='method_visual'` recebe uma segunda aresta THEN o validador SHALL reprovar (**INV-02**) — `visual-artifacts/INDEX.md` crava um dono por artefato
3. WHEN um `method` de `kind` `rubric` ou `framework` recebe qualquer aresta `method_visual_artifact` THEN o validador SHALL reprovar (**INV-03**) — regra escrita em `knowledge/INDEX.md`
4. WHEN uma aresta `method_visual_artifact` aponta artefato de `kind` ≠ `method_visual`, ou `squad_visual_artifact` aponta artefato de `kind` ≠ `recipe_readout` THEN o validador SHALL reprovar (**INV-04**)
5. WHEN `squad_expert.dossier_id` não consta em `expert_dossier` daquele expert THEN o validador SHALL reprovar (**INV-06**) — a FK garante que o dossiê existe, não que seja *daquele* expert
6. WHEN uma `squad_version` de `origin` `squads` ou `squads-inprogress` tem zero `squad_expert` THEN o validador SHALL reprovar (**INV-07**) — só `recipe-template` pode ter elenco vazio
7. WHEN `squad_expert (squad_version_id, role_id)` aponta papel fora do elenco daquela versão THEN o **banco** SHALL rejeitar por FK composta (**INV-05**), sem passar pelo validador

**Independent Test**: cada invariante tem um teste que insere a linha proibida e
espera reprovação — as 6 pelo validador, INV-05 por `IntegrityError` do Postgres;
o corpus real passa nas 7 sem exceção.

---

### P5: Versionamento e publicação ⭐ MVP

**User Story**: Como mantenedor, quero cada entidade com histórico de versões e
um estado de publicação, para editar o corpus como rascunho sem afetar quem lê o
publicado.

**Why MVP**: `status` e `version` são colunas de toda tabela de versão — não dá
para adicionar depois sem reescrever as 7 associações, que passam a apontar a
versão do declarante.

**Acceptance Criteria**:

1. WHEN a ingestão roda pela primeira vez THEN o sistema SHALL criar **144** linhas de versão, todas com `version = 1`, sendo **134** `published` e **10** `draft` (os 5 squads de `squads-inprogress/` e os 5 `recipe-template`)
2. WHEN uma versão é gravada com `status='published'` THEN `published_at` SHALL ser não nulo e `identidade.published_version_id` SHALL apontar para ela; WHEN `status='draft'` THEN `published_at` SHALL ser nulo
3. WHEN uma identidade já tem uma versão `draft` e uma segunda é inserida THEN o **banco** SHALL rejeitar pelo índice único parcial (**INV-08**)
4. WHEN um `UPDATE` ou `DELETE` atinge versão de `status='published'` THEN o sistema SHALL rejeitar (**INV-10**) — publicada é imutável; editar significa criar `version + 1` como `draft`
5. WHEN um rascunho é publicado THEN o sistema SHALL, na mesma transação, marcar `status='published'`, preencher `published_at` e repontar `identidade.published_version_id` — e a versão publicada anterior SHALL permanecer na tabela, intocada
6. WHEN se tenta publicar uma versão cujas arestas referenciam identidade sem `published_version_id` THEN o sistema SHALL rejeitar nomeando a identidade pendente (**INV-11**, publish gate)
7. WHEN a ingestão roda de novo sobre conteúdo idêntico THEN o sistema SHALL comparar `content_hash` e **não** criar versão nova (**INV-12**) — a contagem de versões continua 144
8. WHEN a ingestão roda sobre um arquivo alterado THEN o sistema SHALL criar `version = max(version) + 1` com `status='draft'`, deixando a publicada corrente intacta
9. WHEN `identidade.published_version_id` é preenchido com versão de **outra** identidade THEN o **banco** SHALL rejeitar pela FK composta `(published_version_id, id) → <entidade>_version (id, <entidade>_id)`
10. WHEN `identidade.published_version_id` aponta versão de `status='draft'` THEN o validador SHALL reprovar (**INV-09**) — a FK composta garante a identidade, não o status

**Independent Test**: `SELECT status, count(*) FROM ai_crew.squad_version GROUP BY
status` devolve `published=2, draft=10`; rodar o ingestor duas vezes seguidas
mantém 144 versões; alterar um byte de um card de agente e reingerir cria uma
`version=2` em `draft` sem mexer na `version=1` publicada.

---

## Edge Cases

- WHEN um expert está em **zero** squads THEN o modelo SHALL aceitar — 18 dos 23 estão fora dos 2 squads publicados; 4 estão fora dos 7 manifestos
- WHEN um método não é usado por expert nenhum THEN o modelo SHALL aceitar — `abstraction-laddering` é declarada *"— órfã —"* pelo próprio `SKILLS-MAP.md`
- WHEN um expert tem **zero** métodos THEN o modelo SHALL aceitar — 5 dos 23; e `regulador-compliance` é membro ativo de `simulacao-de-impactos` mesmo assim
- WHEN um expert tem **zero** dossiês THEN o modelo SHALL aceitar — 14 dos 23
- WHEN o manifesto traz `synthesizer:` no topo apontando um agente **fora** de `members:` THEN o sistema SHALL gravá-lo como atributo `synthesizer_fallback` do squad, **não** como `squad_expert` — é o caso de `opportunity-committee`, onde o mesmo agente também é membro
- WHEN o mesmo `role_id` se repete dentro de um squad THEN o modelo SHALL aceitar — `panelist` ×6; a chave de `squad_expert` é `(squad_version, expert)`
- WHEN um `visual_artifact` não tem dono (`_readout.html`) THEN o modelo SHALL gravá-lo com `kind='base'` e zero arestas
- WHEN `_readout-base.css` é encontrado THEN o sistema SHALL ignorá-lo — não é `.html`, não é entidade
- WHEN uma primitiva de fase tem o mesmo slug de um método (`frame-challenge`) THEN o sistema SHALL tratá-las como vocabulários **distintos** — das 8 primitivas, só essa colide, e a colisão é de nome, não de identidade
- WHEN `crew_data/logs/` é varrido THEN o sistema SHALL ignorar a pasta inteira — é saída de sessão, não corpus
- WHEN uma identidade tem **zero** versões publicadas THEN o modelo SHALL aceitar `published_version_id` nulo — é o estado dos 10 squads em rascunho na carga inicial
- WHEN um rascunho é descartado THEN o sistema SHALL apagar a linha de versão e suas arestas por `CASCADE`, deixando a identidade e a publicada corrente intactas
- WHEN a última versão de uma identidade é a publicada e alguém tenta apagar a identidade THEN o `RESTRICT` do ponteiro SHALL impedir — identidade referenciada por aresta de outra entidade nunca some em silêncio
- WHEN um arquivo some do corpus entre duas ingestões THEN o sistema SHALL **manter** a identidade e suas versões, sem apagar — remoção de entidade é ato explícito, não efeito colateral de ingestão ⚠️ premissa
- WHEN um expert em rascunho declara método que só existe em rascunho THEN o modelo SHALL aceitar a aresta — o publish gate (INV-11) só morde na hora de publicar

---

## Requirement Traceability

| ID | História | Fase | Status |
| --- | --- | --- | --- |
| CDR-01 | P1: `expert` (23) | Design | Pending |
| CDR-02 | P1: `method` (43) | Design | Pending |
| CDR-03 | P1: `dossier` (1) + `dossier_slice` (26) | Design | Pending |
| CDR-04 | P1: `visual_artifact` (39, 3 kinds) | Design | Pending |
| CDR-05 | P2: `squad_expert` (31) com `role_id`/`dossier_id` | Design | Pending |
| CDR-06 | P2: `expert_method` (105) com `purpose`/`modes` | Design | Pending |
| CDR-07 | P2: `expert_dossier_slice` (53) + `expert_dossier` (9) | Design | Pending |
| CDR-08 | P2: `method_visual_artifact` (31) | Design | Pending |
| CDR-09 | P2: `squad_method` (6, rubrica do gate) | Design | Pending |
| CDR-10 | P2: `squad_visual_artifact` (7, readout) | Design | Pending |
| CDR-11 | P3: absorção da receita + `recipe_origin` + validador de divergência | Design | Pending |
| CDR-12 | P3: receitas órfãs viram `squad origin='recipe-template'`, `status='draft'` (5) | Design | Pending ⚠️ premissa |
| CDR-13 | P3: `origin` `squads`/`squads-inprogress`/`recipe-template` (procedência, não status) | Design | Pending |
| CDR-14 | P4: INV-01..INV-04, INV-06, INV-07 no validador | Design | Pending |
| CDR-15 | P1: falha alta em referência quebrada e em `type:` inesperado | Design | Pending |
| CDR-16 | P1: schema `ai_crew`, sem colisão com `ai_squad`/`crew`/`personas`/`public` | Design | Pending |
| CDR-17 | P1: PK substituta + `UNIQUE(slug)` nas 6 identidades; `UNIQUE(<ent>_id, version)` nas 6 versões; PK composta nas 7 associações | Design | Pending |
| CDR-18 | P1: FKs reais com `ON DELETE` por regra (CASCADE em composição, RESTRICT em catálogo) + 11 índices de consulta inversa | Design | Pending |
| CDR-19 | P3: `squad_role` (38) e `squad_phase` (62) presos a `squad_version` | Design | Pending |
| CDR-20 | P4: INV-05 como FK composta `squad_expert → squad_role` | Design | Pending |
| CDR-21 | P5: par identidade + versão nas 6 entidades (144 versões na v1) | Design | Pending |
| CDR-22 | P5: `status` `draft`\|`published` + `published_at` coerente | Design | Pending |
| CDR-23 | P5: ponteiro `published_version_id` com FK composta de identidade | Design | Pending |
| CDR-24 | P5: INV-08 (um rascunho por identidade) como índice único parcial | Design | Pending |
| CDR-25 | P5: INV-09 (ponteiro aponta versão `published`) no validador | Design | Pending |
| CDR-26 | P5: INV-10 (publicada é imutável) | Design | Pending |
| CDR-27 | P5: INV-11 (publish gate: alvo referenciado precisa estar publicado) | Design | Pending |
| CDR-28 | P5: INV-12 (`content_hash` — reingestão idêntica não versiona) | Design | Pending |
| CDR-29 | P5: transição de publicação atômica + histórico preservado | Design | Pending |
| CDR-30 | P1: as 7 associações penduram na versão do declarante e apontam a identidade do alvo | Design | Pending |

**Cobertura:** 30 requisitos, 0 mapeados a tasks, 30 não mapeados ⚠️ (Tasks ainda não gerado)

---

## Success Criteria

- [ ] As 6 contagens de identidade, as 144 versões e as 7 contagens de aresta batem exatamente os números medidos, sem ajuste manual
- [ ] `status` tem só dois valores no banco inteiro: `SELECT DISTINCT status` em cada tabela `_version` devolve subconjunto de {`draft`,`published`}
- [ ] Toda identidade tem no máximo um rascunho, e o ponteiro `published_version_id` aponta sempre versão própria e publicada
- [ ] Rodar o ingestor 2× seguidas mantém 144 versões; alterar um byte de um card cria `version=2` em `draft` sem tocar a publicada
- [ ] Todos os 21 objetos vivem em `ai_crew`; `SELECT count(*) FROM information_schema.tables WHERE table_schema IN ('ai_squad','crew','personas','public')` não muda depois da migration
- [ ] Inserir aresta duplicada em qualquer associação é rejeitado pela PK composta, sem índice extra
- [ ] Apagar um `method` referenciado por `expert_method` é rejeitado por `RESTRICT`; apagar a `expert_version` que o declara remove a aresta por `CASCADE`
- [ ] A consulta inversa `method → experts` reproduz `SKILLS-MAP.md` linha a linha **sem** a ingestão ter lido esse arquivo
- [ ] Nenhuma referência quebrada e nenhum órfão inventado: 26 de 26 slices referenciados, 31 de 31 visuais com dono, 0 alvos criados por inferência
- [ ] As 12 invariantes passam no corpus real e reprovam a linha proibida no teste
- [ ] `crisis-committee` aparece em 4 squads com payload idêntico, e o validador acusa quando um deles diverge
- [ ] Rodar a ingestão duas vezes sobre o mesmo corpus produz o mesmo estado (idempotência)

---

## Premissas a confirmar

1. **CDR-12** — receitas órfãs viram `squad` com `origin='recipe-template'` e `status='draft'`. A alternativa é descartá-las; escolhi preservar porque descartar perde 5 de 9 receitas sem que nada no corpus peça isso.
2. **`expert_dossier` materializada** — mantive a aresta de grupo além da de slice porque o manifesto liga `dossier:` no nível de **grupo** e a de slice não responde por essa ligação. Se preferir só a de slice, `squad_expert.dossier_id` perde a FK e vira texto.
3. **Escopo dos squads** — incluí os 5 de `squads-inprogress/`. Se o alvo é só o catálogo publicado, os números viram 2 squads e 12 `squad_expert`.
4. **Convivência com o schema `crew`** — `ai_crew` nasce ao lado de um modelo quase idêntico já em produção no `airadb` (14 tabelas `crew_*`). A spec não define se `ai_crew` substitui, espelha ou apenas coexiste com ele; enquanto isso não for decidido, o corpus tem duas representações relacionais no mesmo banco.
5. **Só dev foi inspecionado** — a garantia de não-colisão de `ai_crew` vale para o `airadb` de dev em 2026-08-31. Homolog e produção precisam da mesma checagem antes do deploy.
6. **Granularidade da aresta versionada (D5)** — a aresta prende na versão do *declarante* e aponta a *identidade* do alvo. Isso torna a versão antiga fiel na lista de arestas, não no conteúdo do alvo. Se reprodução literal de sessão for requisito, o modelo precisa de snapshot de execução — hoje fora de escopo.
7. **Arquivo removido do corpus** — assumi que a identidade e o histórico **permanecem** quando o arquivo some entre duas ingestões, porque `published` é imutável e apagar seria perda silenciosa. A alternativa é marcar a identidade como retirada — o que exigiria um terceiro estado, que a instrução de dois status não permite.
8. **Quem publica** — a spec define o *estado* de publicação, não o *ator*. Autoria, permissão e trilha de quem publicou ficaram fora de escopo; se forem necessárias, entram como colunas de `<entidade>_version`.
