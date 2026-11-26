# Feature: aira-squad-catalog-backend

Persistir no backend (`api-ai-squad`, "Crew Engine") os **catálogos hoje mockados no
front** da feature `aira-squad`, com entidades + repositórios + endpoints de **leitura**,
para que o `apps/web` consuma dados reais e os mocks fiquem **inutilizados (não apagados)**.

## Contexto

- Backend alvo: `apps/api-ai-squad` (FastAPI + SQLAlchemy 2.0 async/asyncpg + Alembic),
  schema `crew`, prefixo de rotas `/squad`, porta 5803. Branch `feat/api-ai-squad`.
- Hoje o backend só persiste **sessões/artefatos/chat** (`src/models.py`). O catálogo de
  squads vem de **arquivos YAML** (`data/squads/*.yaml` + `CREW_SKILL_DIR`), exposto por
  `GET /squad/squads` com shape pobre (`name`, `recipe`, `phases`) — usado pela lab UI/motor.
- O front (`apps/web/src/features/aira-squad`) monta o catálogo **rico** (experts com skills,
  avatar, demografia; squads com mission, category, status, leadId, members, keywords) a
  partir de mocks e mapeia o id do squad → slug do motor manualmente (`lib/engine-squads.ts`).

### Decisões do usuário (2026-07-24)

1. **Escopo amplo (opção 3):** além do catálogo (Experts + Squads), incluir triagem/sugestão
   e permissão de editar squad no lado servidor — porém **como dados de leitura** (ver R-Escopo
   abaixo para a reconciliação com "só leitura").
2. **NÃO apagar nenhum mock do front.** Os arquivos de mock permanecem no repositório; os
   **consumidores** deixam de referenciá-los. Os mocks ficam órfãos/inutilizados, prontos para
   rollback.
3. **Fonte de verdade:** tabelas novas no Postgres (schema `crew`, SQLAlchemy+Alembic),
   **semeadas por migration** a partir do mock rico atual do front.
4. **Endpoints somente leitura (GET).** Sem CRUD de escrita nesta entrega.

## Fonte dos mocks (front) → o que persistir

| Mock (`apps/web/src/mocks/aira-squad-mock-data.ts`, salvo nota) | Vira |
|---|---|
| `MOCK_EXPERTS_ALL` / `MOCK_EXPERTS` (roster; tipo `Expert` + `ExpertSkill`) | Tabelas `experts` + `expert_skills` |
| `MOCK_SQUADS` (tipo `ExpertSquad`) + `MOCK_PREVIEW_SQUADS` (vitrine `status:"preview"`) | Tabelas `squads` + `squad_members` |
| `ENGINE_SQUAD_BY_HUB` (`lib/engine-squads.ts`) | Coluna `squads.engine_slug` |
| `MOCK_SUGGESTION` (tipo `HubSuggestion`) | Tabela `squad_suggestions` |
| `MOCK_TRIAGE_ANALYSIS_STEPS` / `_MATCH_STEPS` / `_FINALIZE_STEPS` / `MOCK_TRIAGE_CHECKPOINT` | Tabela `triage_script_lines` |
| `squad-capability-mock.ts` (`isSquadEditingGranted`) | Tabela `squad_edit_grants` |
| `knowledge-mock-data.ts` (ids referenciados por `knowledgeIds`) | **Fora de escopo** nesta onda (só guardamos os ids como array opaco) |

## Requisitos

### Backend — entidades e persistência
- **R1** — Novas tabelas no schema `crew`, seguindo o padrão de `src/models.py` (flags
  booleanas como `Integer` 0/1; JSON como `Text` com `json.dumps/loads` no store):
  `experts`, `expert_skills`, `squads`, `squad_members`, `squad_suggestions`,
  `triage_script_lines`, `squad_edit_grants`. Ver `design.md` para colunas.
- **R2** — Uma migration Alembic encadeada em `down_revision="a1b2c3d4e5f6"` cria as tabelas
  (com `schema=crew`, índices `ix_{schema}_{tabela}_{coluna}`) e **semeia** os dados a partir
  de um módulo de seed (`src/catalog_seed.py`) traduzido fiel do mock TS. Guard idempotente
  (não duplica em re-run).
- **R3** — Camada de persistência funcional em `src/store_catalog.py` (padrão closure `_op(s)`
  + `await db.read(_op)`), **sem** classe Repository (o projeto usa módulo funcional).

### Backend — endpoints (somente GET, sob `/squad`)
- **R4** — `GET /squad/catalog/experts` → `Expert[]` (rico, com `skills`), camelCase idêntico
  ao tipo do front. `GET /squad/catalog/experts/{id}` → `Expert` (404 se ausente).
- **R5** — `GET /squad/catalog/squads?status=live|preview|all` (default `live`) → `ExpertSquad[]`
  com `members` e `engineSlug`. `GET /squad/catalog/squads/{id}` → `ExpertSquad` (404).
- **R6** — `GET /squad/catalog/suggestion` → `HubSuggestion` da sugestão ativa (ou `204`/`null`).
- **R7** — `GET /squad/catalog/triage-script` → `{analysis:string[], match:string[],
  finalize:string[], checkpoint:string}` (templates com placeholders `{prompt}`/`{squad}`).
- **R8** — `GET /squad/capabilities/squad-editing` → `{granted:boolean}` para o dono
  autenticado (`x-user-sub`). Leitura apenas; concessão/gestão fica para depois.
- **R9** — Novas rotas montadas em `src/main.py` com `prefix=API_PREFIX`. As rotas YAML
  existentes (`GET /squad/squads`, `/squad/squads/{slug}`, `/squad/models`) **ficam intactas**
  (lab UI/motor). O catálogo rico vive sob `/squad/catalog/*` para não colidir.
- **R10** — Sem persistência/boot parcial → **503** (nunca degradar em silêncio), coerente com
  o resto do serviço. Catálogo de leitura pública não exige identidade; a capability exige.

### Frontend — rewire (mocks ficam inutilizados)
- **R11** — Cliente de catálogo no front (funções em `lib/squad-engine.ts` ou novo
  `lib/squad-catalog.ts`): `listExperts`, `getExpert`, `listSquads`, `getSquad`,
  `getSuggestion`, `getTriageScript`, `getSquadEditCapability` — todas via `CREW_ENGINE_URL`
  (gateway, Bearer), respeitando os `TIMEOUTS.SQUAD`.
- **R12** — Um provider/hook de catálogo (`use-squad-catalog`) carrega experts/squads uma vez e
  expõe aos consumidores. Consumidores atuais (`CanvasView`, `TriageView`, `LibraryView`,
  `home/HomeView`, `creation/SquadCreationChat`, `lib/triage-agent`, `lib/select-squad`,
  `workspaces/.../picker-model`, `providers/app-role`) passam a ler do provider/cliente **em vez
  de importar os `MOCK_*`**.
- **R13** — `lib/engine-squads.ts` (`engineSquadFor`) deixa de ser a fonte do mapeamento —
  o `engineSlug` vem do backend. O arquivo permanece (inutilizado), como os mocks.
- **R14** — Nenhum arquivo de mock é apagado. Após o rewire, os símbolos `MOCK_*` e o
  `squad-capability-mock.ts` ficam **sem referências de consumidor** (órfãos), mas presentes.

### Verificação
- **R15** — Testes do backend (pytest, suíte `-m pg` contra Postgres) cobrindo store + rotas de
  catálogo (shape camelCase, 404, filtro por status, 503 sem banco).
- **R16** — Front: `tsc --noEmit` limpo; testes (vitest) do `aira-squad` passam; o provider de
  catálogo é testado com fetch mockado; nenhum teste existente regride.
- **R17** — Paridade de dados: os endpoints devolvem **os mesmos experts/squads** que os mocks
  (mesma contagem e ids), provado por um teste de paridade (seed ↔ mock).

## R-Escopo — reconciliação "opção 3" × "só leitura"

A opção 3 pede triagem/sugestão/permissão no servidor; a resposta de endpoints pede **só
leitura**. Reconciliação adotada: **tudo entra como dado servido por GET** —
- Triagem/sugestão: os **templates de narração** e a **sugestão proativa** passam a ser servidos
  pelo backend (R6, R7); a *execução* da triagem continua client-side (máquina de estados em
  `use-triage-agent`) — mover a orquestração de triagem para o servidor é **fora de escopo**.
- Permissão: exposta como **capability de leitura** (R8); a *concessão* (escrita/admin) fica
  fora de escopo.

Se o usuário quiser triagem server-side de fato (POST que roda a análise) ou CRUD/gestão de
permissão, é uma onda seguinte.

## Fora de escopo

- CRUD de escrita de experts/squads (POST/PUT/DELETE) — próxima onda.
- Orquestração de triagem no servidor (a análise segue client-side).
- Concessão/gestão da permissão de editar squad (só leitura da capability agora).
- Catálogo de conhecimento (`knowledge-mock-data.ts`) — `knowledgeIds` guardados como array opaco.
- Wiring do picker de anexos a entregáveis reais por workspace (`MOCK_SQUAD_DELIVERABLES`) —
  avaliar após o catálogo; o motor já expõe `deliverable` por sessão via `GET /sessions/{id}`.
- Apagar mocks ou o `aira-squad-legacy`.
- Deploy/redeploy do serviço (a imagem de dev pode estar atrasada — ver memória).
