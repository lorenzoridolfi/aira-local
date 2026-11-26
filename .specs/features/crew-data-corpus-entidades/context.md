# Contexto — decisões do usuário (2026-07-26)

Zonas cinzentas levantadas antes da spec e as escolhas feitas.

## D1 — Papel do banco: **espelho consultável**

As tabelas guardam o corpus, mas o **motor continua lendo do filesystem**
(`engine/loader.py`, `engine/deliverable.py`, `runner._rubric`). Nenhuma linha do caminho
crítico de execução de sessão muda nesta entrega.

**Por quê:** entrega entidades + tabelas + ingestão + leitura sem risco de regressão no
runtime. O cutover do motor para o banco (e a edição do corpus sem redeploy) vira feature
seguinte, com o espelho já provado.

**Consequência aceita:** por ora existem duas cópias do corpus (filesystem = verdade,
banco = espelho). O drift entre elas é risco real e vira requisito de teste (CORPUS-14).

## D2 — Escopo do corpus: **todas as 4 famílias**

1. Agentes + receitas (`library/agents/`, `engine/session-recipes/`)
2. Métodos + dossiês (`library/knowledge/methods/`, `library/knowledge/dossiers/`)
3. Artefatos visuais (`library/visual-artifacts/` — HTML + `.context.json`)
4. Manifestos de squad (`data/squads/*.yaml` — fora do `crew_data`, mas sem eles o grafo
   papel→agente não fecha)

## D3 — Convivência com o catálogo do front: **tabelas novas e separadas**

Prefixo `crew_*` (`crew_agents`, `crew_recipes`, `crew_methods`…). As tabelas
`experts`/`expert_skills`/`squads`/`squad_members` — semeadas do mock TS do front pela
migration `b2c3d4e5f6a7` — ficam **intactas**, e o `apps/web` não é tocado.

**Por quê:** zero risco para o front. A ponte entre os dois mundos já existe
(`squads.engine_slug` → slug do manifesto) e não precisa de tabela de mapeamento nova.

**Consequência aceita:** duplicação consciente entre `experts` (48, do mock) e
`crew_agents` (22, do corpus). Documentada, não reconciliada nesta onda.

## D4 — Ingestão: **script idempotente**

`scripts/ingest_crew_data.py` lê o filesystem, valida com Pydantic e faz upsert. A migration
cria apenas as tabelas **vazias**.

**Por quê (D4):** evita repetir o padrão do `src/catalog_seed.py` (3.904 linhas de snapshot
congelado). O corpus muda com frequência; cada mudança exigiria uma migration nova.
Ingestão no boot foi descartada — já foi rejeitada no legacy (o seed de lifespan virou
migration) e atrasa/arrisca o start no Fargate.

## D5 — Integridade no banco: **PK e FK reais entre as tabelas novas** (2026-07-26)

As 14 tabelas têm chave primária (natural ou composta) e **chaves estrangeiras de verdade**
entre si, com `ON DELETE` explícito.

**Por quê:** o corpus é um grafo (agente→método, agente→dossiê, agente↔agente, receita→papel,
manifesto→papel→agente) e hoje nada impede uma referência quebrada até a sessão explodir em
runtime. Com FK, o banco recusa.

**Rompe convenção do serviço, conscientemente:** as 10 tabelas existentes têm **zero** FK —
`expert_id`, `squad_id`, `lead_id` são "FK lógico" em comentário. As novas não seguem esse
padrão.

**Consequências aceitas:**

- `tensions` (39 arestas) deixa de ser lista JSON e vira `crew_agent_tensions`, tabela de
  junção auto-referencial → **13 tabelas viram 14**.
- `visual-artifact: none` (11 métodos) passa a gravar `NULL`; a string literal violaria a FK.
- A ingestão fica presa a uma ordem topológica de inserção/remoção, e o `downgrade` da
  migration a uma ordem inversa de `DROP`.
- A FK composta membro→papel-da-receita exige `UNIQUE(slug, recipe_slug)` no manifesto. Se o
  `design.md` julgar o custo alto demais, a alternativa é manter essa checagem só na
  validação Pydantic — está registrada na spec.

**Verificado antes de propor:** nenhuma FK reprova o corpus atual (0 órfãos em 10 relações,
incluindo 100 arestas agente→método e 24 membros).
