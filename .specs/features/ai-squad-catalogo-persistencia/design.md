# Design — Catálogo de times e experts em Postgres

**Spec:** `spec.md` (SQCP-01..22) · **Data:** 2026-07-19 · **Branch:** `feat/api-ai-squad`
**Status:** 📝 escrito, aguarda aprovação. Tasks **não** criadas.

---

## Achado que reabre um requisito da spec

`domain/content/bindings.py:16-31` (`validate_bindings`, chamada por `build_registry`,
`application/registry.py:21`):

```python
recipe = recipes.get(team.recipe)
if recipe is None: raise BindingError(...)
role_ids = {role.id for role in recipe.roles}
for member in team.members:
    if member.role not in role_ids: raise BindingError(...)
```

Duas consequências que o design precisa absorver:

**A1 — `role` não é texto livre.** O conjunto válido de papéis é dado pela **receita** do time. Logo
a receita não pode ser um default invisível: escolher a receita é o que habilita escolher os papéis.
**Isto emenda SQCP-11 e SQCP-12** — `recipe` sobe para a tela; os demais campos de infraestrutura
(`engine`, `library`, `language`, `visual_artifacts`, `project`) seguem com default no servidor.

**A2 — fail-fast vira risco de indisponibilidade.** `BindingError` aborta a montagem do `Registry`
**inteiro**. Isso é correto para um corpus curado por MR (erro de curadoria trava o deploy, como
deve). Com escrita de usuário, uma linha ruim no banco derruba o catálogo **de todos** — e o serviço
não sobe. É a diferença entre validar dado de engenharia e validar dado de produto.

**Decisão DD-3** resolve os dois: valida no **write** (rejeita), tolera no **build** (isola).

---

## Decisões de design

### DD-1 — Um `ContentSource` composto, e `build_registry` fica intacto

O port `ContentSource` (`ports/content_source.py:84-99`) já é a costura: `build_registry` recebe o
port e não sabe de onde vem o dado. O adapter novo não substitui o de disco — **compõe** com ele:

```
CompositeContentSource(db_source, filesystem_source)
  load_components(root) → RegistryComponents(
      teams     = ← Postgres  (catalog_teams)
      agents    = ← Postgres  (catalog_experts)
      recipes   = ← filesystem  (engine-content/recipes)   DR-2: read-only
      primitives= ← filesystem  (engine-content/primitives) DR-2
      knowledge = ← filesystem  (library/knowledge)         DR-2
  )
  load_team_catalog(root) → do banco (o `mission` migra de teams/INDEX.md p/ coluna)
  load_lint_inputs(root)  → delega inteiro ao filesystem (lint é ferramenta de corpus)
```

Nada em `application/`, `domain/` ou `projection.py` muda. `RegistryComponents` (`:29-38`) é o
contrato que ambos os lados já falam.

**Por que compor e não migrar tudo:** receitas e primitivas definem o **grafo executado**. Trazê-las
para o banco é DR-2 (fora de escopo) e teria risco desproporcional.

### DD-2 — Frescor por token de versão, não por leitura por request

SQCP-07 exige que a escrita seja visível em **outra task**. Ler tudo por request (DB + disco +
`validate_bindings`) desmonta o ganho que `teams.py:3-5` defende. O meio-termo:

- Uma linha `catalog_version` (contador) é incrementada **em toda escrita**, na mesma transação.
- Cada request que precisa do `Registry` faz **um `SELECT` de um inteiro**. Igual ao cache → usa o
  `Registry` em memória. Diferente → rebuilda e troca a referência.
- O `AppState` segue `frozen`; o que muda é o **holder** do registry (uma célula mutável com o par
  `(version, Registry)`), não o `AppState`.

Custo por request: uma query trivial. Convergência entre tasks: imediata na request seguinte.
Rebuild concorrente na mesma task é serializado por lock; o pior caso é rebuildar duas vezes, o que
é idempotente.

### DD-3 — Validar no write, tolerar no build

| Momento | Comportamento |
|---|---|
| `POST/PUT` de time | Roda `validate_bindings` **só para o time em questão**, contra as receitas do corpus. Falha → **422** com a mensagem do `BindingError` (que já nomeia os papéis válidos, `bindings.py:27-30`). Nada é gravado. |
| Montagem do `Registry` | Time inválido é **isolado**: fica fora do registry, com `logger.warning`, e os demais sobem. Espelha o que `projection.py:106-113` já faz com membro cujo agente sumiu. |

A tolerância no build cobre o dado que ficou inválido **depois** de gravado (a receita do corpus
mudou num deploy). Sem ela, um `git pull` no corpus derruba o serviço.

Nota: a validação no write usa a função pura do domínio — **não** se duplica a regra.

### DD-4 — Seed no boot, idempotente, com advisory lock

Alembic foi descartado para o seed: a migration roda com psycopg2 síncrono
(`alembic/env.py:34`) e teria de ler o corpus do disco, acoplando a migration à presença de
`CREW_CONTENT` — que é volume externo. O seed vive no lifespan, onde o `FilesystemContentSource` já
está montado:

```
pg_advisory_xact_lock(<chave fixa>)      -- serializa tasks subindo juntas
SELECT count(*) FROM catalog_teams
  > 0  → não faz nada (idempotente, SQCP-04)
  = 0  → lê o corpus
         sem nenhum time → ERRO explícito, aborta o boot   (R5: não gravar vazio)
         com times       → INSERT teams + experts + versão inicial
```

O lock é `xact` — solto no commit, sem risco de vazar em crash.

### DD-5 — Exclusão lógica com slug preservado

`deleted_at timestamptz NULL`. Índice único parcial em `slug WHERE deleted_at IS NULL` — o slug
volta a ficar livre após a exclusão, mas a linha antiga permanece resolvível para sessões históricas
(SQCP-16/17). Toda leitura de catálogo filtra `deleted_at IS NULL`; a resolução por sessão, não.

### DD-6 — O `mission` sai do `INDEX.md` e vira coluna

Hoje `mission` só existe em `teams/INDEX.md`, uma tabela markdown parseada por
`domain/content/team_catalog.py:28-43`. Um time criado pela tela não teria como ter missão — e o
formulário já a coleta (`SquadFormDialog.tsx:23`). O seed lê o `INDEX.md` uma vez e grava a coluna;
depois disso o arquivo não é mais lido para times.

---

## Modelo de dados (schema `ai_squad`)

Migration nova, `down_revision = "b7e2c41f8a30"`.

> **Correção aplicada em T01 — a PK não pode ser o `slug`.** A primeira versão desta seção
> listava `slug` como chave primária nas duas tabelas. Isso **contradiz DD-5**: com `slug` PK, a
> linha excluída logicamente ocuparia o slug para sempre, e o `POST` seguinte com o mesmo nome
> falharia por violação de PK — exatamente o oposto do "o slug volta a ficar livre" que DD-5 exige.
> As duas tabelas passam a ter uma **PK substituta** `id BigInteger` (autoincrement), e a unicidade
> do slug fica a cargo do **índice único parcial** `WHERE deleted_at IS NULL`, que expressa a regra
> certa: um único slug **vivo** por vez, N excluídos. Nenhum outro campo muda.
> Consequência para as tasks seguintes: `lead_expert_slug` e `members[].agent` referenciam o expert
> **por slug** (texto), não por `id` — não há FK, pela mesma razão de o slug não ser único na tabela
> inteira. A integridade dessas referências é validada no write (DD-3) e tolerada no build.

### `catalog_experts`

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | BigInteger PK | PK substituta — ver a correção acima |
| `slug` | Text NOT NULL | `name` do frontmatter (SQCP-02); único entre os vivos (DD-5) |
| `title` | Text NULL | rótulo de exibição; o corpus não tem (`projection.py:37`) |
| `archetype` | Text NOT NULL | enum `Archetype` |
| `description` | Text NOT NULL | |
| `persona_md` | Text NOT NULL | **o corpo markdown = prompt** (F2/SQCP-10) |
| `datasets` | Boolean NOT NULL | |
| `methods` | JSONB NOT NULL | `[{slug, note}]` → vira `skills` na projeção |
| `dossiers` | JSONB NOT NULL | `[{dossier, files, note}]` |
| `tensions` | JSONB NOT NULL | → `traits` na projeção (`projection.py:43`) |
| `model` | Text NULL | |
| `deleted_at` | timestamptz NULL | DD-5 |
| auditoria | `created_at`, `updated_at`, `created_by_sub`, `updated_by_sub` | |

### `catalog_teams`

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | BigInteger PK | PK substituta — ver a correção acima |
| `slug` | Text NOT NULL | diretório do time no corpus; único entre os vivos (DD-5) |
| `title` | Text NULL | `TeamManifest.title` |
| `mission` | Text NULL | DD-6 |
| `recipe` | Text NOT NULL | define os papéis válidos (A1) |
| `engine`, `library`, `language`, `visual_artifacts`, `project` | Text NOT NULL | default do servidor (SQCP-12) |
| `quality_gate` | JSONB NOT NULL | `{enabled, rubric}` |
| `orchestrator` | JSONB NOT NULL | `{title, persona}` |
| `lead_expert_slug` | Text NULL | **SQCP-14** — encerra o `leadId: null` fixo |
| `members` | JSONB NOT NULL | `[{agent, role}]` — `role` ∈ roles da receita |
| `deliverables` | JSONB NOT NULL | `{readout, transcript, dual_track}` |
| `posture` | JSONB NOT NULL | `{clarifying_questions, extra}` |
| `overrides` | JSONB NOT NULL | `[{phase, note}]` |
| `deleted_at`, auditoria | | |

### `catalog_version` (DD-2)

| Coluna | Tipo | Nota |
|---|---|---|
| `id` | Integer PK, `CHECK (id = 1)` | a tabela é de **uma linha só** |
| `version` | BigInteger NOT NULL default 0 | incrementado em toda escrita, na mesma transação |
| `updated_at` | timestamptz NOT NULL | |

O `CHECK` sobre a PK é o que torna a segunda linha impossível **no banco**; sem ele o invariante
dependeria de a aplicação lembrar de nunca inserir outra. A linha inicial nasce na própria
migration, então nenhum caminho de leitura precisa tratar o caso "sem linha".

**JSONB e não tabelas filhas:** esses campos são lidos e escritos sempre como um bloco, nunca
consultados por dentro, e mapeiam 1:1 para os dataclasses congelados do domínio. Normalizar criaria
5 tabelas sem nenhuma query que as justifique.

---

## Endpoints (SQCP-09)

Todos sob `/squad`, autenticados pelo hook global do gateway. Nenhuma mudança no `api-gateway`.

| Verbo | Rota | Corpo / Resposta |
|---|---|---|
| `POST` | `/squad/teams` | `TeamWriteRequest` → 201 `TeamDetailResponse` · 422 binding |
| `PUT` | `/squad/teams/{slug}` | idem · 404 · 422 |
| `DELETE` | `/squad/teams/{slug}` | 204 · 404 |
| `POST` | `/squad/experts` | `ExpertWriteRequest` (com `persona_md` obrigatório) → 201 |
| `PUT` | `/squad/experts/{slug}` | idem · 404 |
| `DELETE` | `/squad/experts/{slug}` | 204 · 404 · **409** se membro de time (SQCP-18) |

`GET /squad/experts` é acrescentado: o web hoje deriva a lista de experts do detalhe de cada time
(`use-squad-catalog.ts:69-77`), o que não enxerga expert sem time — e criar um expert antes de ter
time é o fluxo natural. Rotas de leitura existentes mantêm o shape (SQCP-06), com `leadId` real.

**Validação de escrita:** slug derivado do nome no servidor (não aceito do cliente), imutável no
`PUT`; `members[].agent` deve existir e não estar excluído; `lead_expert_slug` ∈ `members[].agent`.

---

## Frontend

| Arquivo | Mudança |
|---|---|
| `lib/ai-squad-engine.ts` | 7 funções novas (`create/update/delete` × 2 + `listSquadExperts`), reusando `authHeaders:301-305` |
| `lib/use-squad-catalog.ts` | expõe `refetch`; passa a usar `GET /squad/experts` |
| `LibraryView.tsx:96-105` | remove a cópia em `useState` e os 2 `useEffect` (SQCP-21) |
| `LibraryView.tsx:134,193,226,241` | 4 handlers viram async com envio/erro/refetch (SQCP-19) |
| `ExpertFormDialog.tsx` | **textarea de persona obrigatório** (SQCP-10); remove `UnsavedChangesNotice:105` |
| `SquadFormDialog.tsx` | **seletor de receita** + **papel por membro** dependente dela (A1); remove o aviso `:114` |
| `LibraryNotices.tsx` | `UnsavedChangesNotice` deixa de ser usado; `MockDataNotice` fica |

O `SquadFormDialog` é a maior mudança de UI: hoje o membro é um checkbox
(`SquadFormDialog.tsx:143-181`); passa a ser checkbox + select de papel, e o conjunto de papéis
depende da receita escolhida acima. Trocar a receita com membros já marcados invalida os papéis —
a tela precisa reconciliar (limpar os papéis e pedir de novo), não falhar no submit.

Consequência: **`GET /squad/recipes` também é necessário** (lista `{slug, roles[]}`) — sem ele a tela
não tem como oferecer receita nem papéis. É leitura do corpus, não escrita; não viola DR-2.

---

## O que fica fora e por quê

- Receitas/primitivas/knowledge seguem no corpus (DR-2). `GET /squad/recipes` é leitura, não CRUD.
- `keywords` continua `[]`: não há campo no domínio nem na tela. Fabricar seria inventar dado.
- `skillIds` do membro segue derivado dos `methods` do agente (SQCP-13) — não vira coluna.

---

## Riscos deste design

- **RD-1 (de A2)** — Se a tolerância do DD-3 for esquecida em qualquer caminho de build, um registro
  ruim tira o catálogo do ar. É o risco mais grave e o mais fácil de perder numa revisão.
- **RD-2** — O `Registry` passa a depender do banco no boot: Postgres fora = serviço sem catálogo.
  Hoje ele sobe só com disco. Amplia a superfície de indisponibilidade.
- **RD-3** — Reconciliação receita↔papéis no `SquadFormDialog` é a parte da UI onde é fácil produzir
  um estado que o backend rejeita com 422. Merece teste de componente.
- **RD-4** — O seed roda uma vez; se o primeiro boot acontecer com corpus incompleto (mas não
  vazio), grava um catálogo parcial e nunca mais corrige. Mitigação possível: comando manual de
  re-seed — **não** incluído aqui, decisão consciente para não criar caminho de sobrescrita.
- **RD-5** — `apps/web` sem `strictNullChecks`: nenhuma verificação pode se apoiar no `tsc`.
