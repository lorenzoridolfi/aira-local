# api-ai-squad-v4 — audiência do squad (N:N squad ↔ cliente)

Escopo: **Large** (DDL no `ai_crew` + migração de dados + novas rotas + filtro em catálogo,
triagem e execução + front). Substitui a regra "associado = `squad.tenant_id`" do
`api-ai-squad-v4-triage-suggest-tenant` (TST-01).

## Contexto

No Estúdio (`/canvas/studio/squads/{slug}`), associar um cliente ao squad dá
`PUT /squad/catalog/squads/{slug}/audience` → **404**. A rota não existe na v4, e também não
existem `PUT …/personalizar` e `GET /squad/catalog/audience` (o front deixou de ler o mapa em
06/10 por isso).

O problema é de modelo, não só de rota. O front trata a audiência como
`{tenantIds[], allClients, personalizar?}`, com três estados: **Interno** (só a MJV), **Geral**
(todos os clientes) e **N clientes**. A v4 tinha `ai_crew.squad.tenant_id`: o squad *pertence* a
uma biblioteca (NULL = compartilhada), e não dá para associar um squad a vários clientes.

Dados locais em 15/10/2026: 20 squads compartilhados (3 publicados) e 2 no tenant `…0001`
(nenhum publicado). Dois slugs colidem entre o compartilhado e o tenant: `squad-novo` e
`decision-council`.

## Decisões (do usuário, 15/10/2026)

- **D-1**: remover `tenant_id` de `ai_crew.squad`. Criar a tabela N:N `ai_crew.squad_tenant`
  (um squad tem muitos clientes; um cliente tem muitos squads). Só para squads:
  expert/method/dossier mantêm `tenant_id`.
- **D-2**: backfill dos squads compartilhados = **sem associação = Interno**. Nenhum cliente
  vê nem executa um squad até o mjv-admin associar.
- **D-3**: nos squads do tenant cujo slug colide com o compartilhado, a cópia do cliente é
  **renomeada** para `<slug>-<8 primeiros chars do tenant>` e fica associada só a esse tenant.
  O compartilhado mantém o slug. Os squads do tenant sem colisão mantêm o slug e ganham a linha
  de associação do seu tenant.
- **D-4**: a migração fica no **Alembic da v4** (`v4_0004`). A tabela nova entra em
  `OWN_TABLES`, e o drop de coluna e índices é escrito à mão. É preciso regenerar
  `tests/fixtures/ai_crew_schema.sql`.
- **D-5**: o escopo inclui `PUT /audience`, `GET` do mapa, o filtro no catálogo, na triagem e no
  início do run, e `PUT /personalizar`.

## Decisões técnicas (do agente; revisar)

- **D-6 "Geral"**: `allClients` vira a coluna `squad.all_clients boolean NOT NULL DEFAULT false`.
  A N:N guarda só a lista. Com `all_clients = true`, a lista é mantida, mas não é consultada.
- **D-7 "personalizar"**: coluna `squad.personalizar boolean NOT NULL DEFAULT false`.
- **D-8 slug global**: o slug do squad passa a ser único entre todos os squads
  (`uq_squad_slug`). Os índices parciais `uq_squad_slug_compartilhado`/`_do_tenant` e
  `ix_ai_crew_squad_tenant_id` são removidos.
- **D-9 referências**: o squad sem dono resolve experts, métodos e dossiês no **acervo
  compartilhado** (`LibraryScope.shared()`). O `x-customer-id` deixa de mudar a biblioteca do
  squad no admin e no Estúdio. Ao criar com `x-customer-id`, o squad nasce associado a esse
  cliente. Localmente, nenhum squad referencia expert de tenant.
- **D-10 quem vê**: "MJV sem cliente" (papel cross-tenant, `mjv-admin`, sem `x-customer-id`) vê
  e executa tudo, inclusive os Internos. Qualquer outro chamador (cliente, ou mjv-admin com
  `x-customer-id`) só vê os squads com `all_clients` ou com uma linha em `squad_tenant` para o
  tenant efetivo.

## Requisitos

| ID | Requisito |
|---|---|
| AUD-01 | Migração `v4_0004` cria `ai_crew.squad_tenant(squad_id BIGINT FK squad ON DELETE CASCADE, tenant_id TEXT, created_at, created_by, PK(squad_id, tenant_id))` + índice em `tenant_id` |
| AUD-02 | Migração adiciona `squad.all_clients` e `squad.personalizar` (`false`) |
| AUD-03 | Migração renomeia as colisões (D-3), associa cada squad de tenant ao seu tenant (D-3) e deixa os compartilhados sem linha (D-2) |
| AUD-04 | Migração remove `squad.tenant_id`, `ix_ai_crew_squad_tenant_id`, `uq_squad_slug_compartilhado`, `uq_squad_slug_do_tenant` e cria `uq_squad_slug UNIQUE(slug)`. O downgrade recria a coluna a partir da N:N (squad com 1 cliente e sem `all_clients` → `tenant_id` dele; os demais → NULL) |
| AUD-05 | `PUT /squad/catalog/squads/{slug}/audience` (só `mjv-admin`), corpo `{tenantIds[], allClients}`: troca a audiência inteira numa transação, não mexe em `personalizar`, responde 200 com `{tenantIds, allClients, personalizar}`. Slug inexistente ou arquivado → 404; corpo inválido → 422 |
| AUD-06 | `PUT /squad/catalog/squads/{slug}/personalizar` (só `mjv-admin`), corpo `{ligado}` → grava `personalizar`, responde 200 com a audiência inteira; 404 como no AUD-05 |
| AUD-07 | `GET /squad/catalog/audience` (só papel MJV) → `{slug: {tenantIds, allClients, personalizar}}` de todos os squads ativos (Interno = `tenantIds: []`, `allClients: false`) |
| AUD-08 | Catálogo `GET /squad/v1/catalog/squads`: "MJV sem cliente" vê todos os publicados; os demais, só os visíveis (D-10). Some o "a cópia do tenant vence pelo slug" (D-8) |
| AUD-09 | Sugestão da triagem: candidatos = squads publicados e ativos **visíveis** ao tenant efetivo (D-10; `all_clients` incluído). Vazio → 200 `[]` sem LLM (TST-02 continua valendo). Substitui o TST-01 |
| AUD-10 | Início do run/sessão com squad não visível ao tenant efetivo → **403** `squad_indisponivel_para_o_cliente`. "MJV sem cliente" executa qualquer um. Squad inexistente → 404 |
| AUD-11 | Leituras de um run já existente (detalhe, stream, entregável, fases) **não** reavaliam a audiência: um cliente que perde o squad continua lendo as sessões antigas |
| AUD-12 | Admin e Estúdio: o squad é lido e gravado sem escopo de biblioteca (D-8/D-9). Criar com `x-customer-id` insere a linha da N:N para esse cliente |
| AUD-13 | Front: `useSquadAudienceState` volta a ler o mapa (`GET /squad/catalog/audience`) só para MJV e atualiza o mapa após `PUT` bem-sucedido; o selo deixa de mostrar sempre "Interno" |

## Fora de escopo

- `tenant_id` de expert/method/dossier (continuam com biblioteca por tenant).
- O `api-ai-squad-old` (a cadeia Alembic dele não é mais executada; não será atualizada).
- Rotas legadas do catálogo sem relação com audiência (`/squad/catalog/squads/{id}` etc.).

## Rastreabilidade

| Requisito | Status |
|---|---|
| AUD-01..04 | pendente: `tests/integration/test_migrations.py` |
| AUD-05..07 | pendente: e2e `tests/e2e/admin/test_squad_audience.py` + unit do caso de uso |
| AUD-08 | pendente: `tests/integration/admin/test_catalog_reader.py` |
| AUD-09 | pendente: `tests/integration/catalog/test_triage_candidates.py` |
| AUD-10/11 | pendente: unit `test_start_run.py` + e2e `test_session_run.py` |
| AUD-12 | pendente: integração do admin (writer/reader) |
| AUD-13 | pendente: `use-squad-audience.test.ts` |
