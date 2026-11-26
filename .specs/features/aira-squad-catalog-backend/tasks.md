# Tasks: aira-squad-catalog-backend

Legenda: `[P]` = paralelizável. Gate backend = `pytest -m pg` (com `AWS_SECRET_ARN=` vazio +
`AI_SQUAD_TEST_DB`). Gate front = `npx tsc --noEmit` + `vitest run` do `aira-squad`.
Rastreabilidade: cada task cita os requisitos (R#) que satisfaz.

## Fase 0 — Modelo de dados e seed (backend)

### T1 — ORM das novas entidades  · R1
- **What:** em `apps/api-ai-squad/src/models.py`, adicionar `ExpertORM`, `ExpertSkillORM`,
  `SquadORM`, `SquadMemberORM`, `SquadSuggestionORM`, `TriageScriptLineORM`,
  `SquadEditGrantORM` conforme `design.md` (Integer p/ flags, Text p/ JSON, `ordinal`, `deleted`).
- **Reuses:** `ORMBase`, padrão de colunas de `SessionORM`.
- **Done when:** `ORMBase.metadata` inclui as 7 tabelas; `python -c "import models"` ok.
- **Tests:** smoke de import; `metadata.tables` contém as 7 no schema `crew`.

### T2 — Módulo de seed traduzido do mock TS  · R2, R17  · Depends: (fonte T1 shape)
- **What:** criar `apps/api-ai-squad/src/catalog_seed.py` com `EXPERTS`, `SQUADS`,
  `SUGGESTIONS`, `TRIAGE_SCRIPT` (dicts/listas Python) traduzidos **fielmente** de
  `apps/web/src/mocks/aira-squad-mock-data.ts` (`MOCK_EXPERTS_ALL`, `MOCK_SQUADS`,
  `MOCK_PREVIEW_SQUADS`, `MOCK_SUGGESTION`, `MOCK_TRIAGE_*`) + `engine_slug` de
  `lib/engine-squads.ts` (`ENGINE_SQUAD_BY_HUB`). `EDIT_GRANTS = []` (**vazio** — decisão do
  usuário: capability fica `granted:false` até ligar no JWT; não semear grants).
- **Nota:** tarefa volumosa (mock ~1640 linhas) — **delegável a subagente**. Preservar ids,
  ordem e todos os campos; `status` ausente ⇒ `live`; `kind` ausente ⇒ `expert`.
- **Done when:** contagem de experts/squads no seed == contagem no mock (mesmos ids).
- **Tests:** T-paridade (T9) consome este módulo.

### T3 — Migration Alembic (create + seed)  · R2  · Depends: T1, T2
- **What:** `alembic/versions/b2c3d4e5f6a7_catalog_tables_and_seed.py`,
  `down_revision="a1b2c3d4e5f6"`. `upgrade()` cria as 7 tabelas (schema `_SCHEMA`, índices
  `ix_{_SCHEMA}_{tabela}_{coluna}`) e insere de `catalog_seed` via `op.bulk_insert` com **guard
  idempotente** (checar count antes de semear). `downgrade()` dropa as 7.
- **Reuses:** `alembic/versions/a1b2c3d4e5f6_*.py` como molde.
- **Done when:** `alembic upgrade head` aplica limpo em banco vazio; re-run não duplica seed;
  `alembic downgrade -1` reverte.
- **Gate:** validar em banco de teste (`AI_SQUAD_TEST_DB`) e, na sequência, **aplicar direto no
  RDS dev** (decisão do usuário) — conferir `ai_squad`/`crew` intactos após o upgrade.

## Fase 1 — Persistência e rotas (backend) — [P] após Fase 0

### T4 [P] — Store de catálogo  · R3  · Depends: T1
- **What:** `apps/api-ai-squad/src/store_catalog.py` com funções async no padrão closure
  `_op(s)` + `await db.read(_op)`: `list_experts`, `get_expert(id)`, `list_squads(status)`,
  `get_squad(id)`, `get_active_suggestion`, `get_triage_script`, `get_edit_grant(user_sub)`.
  Desserializar JSON (`json.loads`) e devolver **dicts camelCase** já no shape do front.
- **Reuses:** `db.read`, padrão de `store.py`.
- **Done when:** funções retornam o shape de `design.md`; `get_*` inexistente → `None`.
- **Tests:** T8.

### T5 [P] — Router de catálogo  · R4–R10  · Depends: T4
- **What:** `apps/api-ai-squad/src/routes/catalog.py` (`APIRouter`) com os 7 GET de `design.md`;
  503 se sem banco (padrão do serviço), 404 em `get` ausente, 204 em suggestion vazia,
  401 na capability sem `x-user-sub`. Montar em `main.py`:
  `app.include_router(catalog.router, prefix=API_PREFIX)`.
- **Reuses:** estilo de `routes/squads.py` (dict cru), leitura de header de identidade.
- **Done when:** rotas respondem; `main.py` monta sob `/squad`.
- **Tests:** T8.

## Fase 2 — Testes backend

### T6 — Testes de store  · R15  · Depends: T4, T3
- **What:** `tests/test_store_catalog.py` (`-m pg`): experts/squads/suggestion/triage/grant
  contra banco semeado; shape camelCase, filtro `status`, ausência → None.

### T7 — Testes de rotas  · R15  · Depends: T5, T3
- **What:** `tests/test_routes_catalog.py`: 200 + shape; 404; filtro `status`; 204 suggestion;
  401 capability sem header; 503 sem banco.

### T8 — Teste de paridade seed ↔ mock  · R17  · Depends: T2
- **What:** `tests/test_catalog_parity.py`: contagem e conjunto de ids de experts/squads do
  `catalog_seed` conferem com uma lista de referência extraída do mock (fixture com os ids
  esperados). Falha se seed divergir do mock.

## Fase 3 — Rewire do front (mocks ficam órfãos)

### T9 — Cliente de catálogo  · R11  · Depends: (contratos T5)
- **What:** funções em `apps/web/src/features/aira-squad/lib/squad-catalog.ts`: `listExperts`,
  `getExpert`, `listSquads`, `getSquad`, `getSuggestion`, `getTriageScript`,
  `getSquadEditCapability` — via `CREW_ENGINE_URL` + fetch autenticado (padrão de `squad-engine.ts`),
  `TIMEOUTS.SQUAD`. Tipos de retorno = `Expert`/`ExpertSquad`/… de `types.ts`.
- **Tests:** `squad-catalog.test.ts` com fetch mockado (shape, erro, 404).

### T10 — Provider/hook de catálogo  · R12, D3, D4  · Depends: T9
- **What:** `use-squad-catalog` (context provider no wrapper da feature) — carrega experts+squads
  no mount, expõe `experts`, `squads`, `loading`, `error`, e derivadores (`squadById`,
  `expertById`, `expertsForSquad`, `leadOf`). Sem fallback para mock (D3).
- **Tests:** render com fetch mockado; estados loading/error.

### T11 — Migrar consumidores para o provider (remover imports de MOCK_*)  · R12, R13, R14
- **What:** trocar em `CanvasView`, `TriageView`, `LibraryView`, `home/HomeView`,
  `creation/SquadCreationChat`, `lib/triage-agent`, `lib/select-squad`,
  `workspaces/.../picker-model`, `providers/app-role` o uso de `MOCK_EXPERTS`/`MOCK_SQUADS`/
  `MOCK_SUGGESTION`/`MOCK_TRIAGE_*`/`isSquadEditingGranted` pelos valores do provider/cliente.
  `select-squad`/`triage-agent` recebem `squads`/`triageScript` por parâmetro.
- **Done when:** `grep -r "MOCK_EXPERTS\|MOCK_SQUADS\|MOCK_SUGGESTION\|MOCK_TRIAGE\|isSquadEditingGranted"
  src/features/aira-squad` não retorna **imports de consumidor** (só as definições nos mocks
  seguem existindo). Nenhum arquivo de mock apagado (R14).
- **Gate:** `tsc --noEmit` limpo; `vitest run` do aira-squad verde.

### T12 — Ajuste de testes do front  · R16  · Depends: T11
- **What:** testes que dependiam de `MOCK_*` importado passam a injetar dados via provider/mock
  de fetch; garantir que nenhum teste existente regride.

## Fase 4 — Fechamento
- **What:** migration já aplicada no RDS dev (Fase 0/T3); conferir `ai_squad`/`crew` intactos;
  atualizar STATE/memória. **Sem redeploy** (fora de escopo).
- **Nota:** branch `feat/api-ai-squad` **não commitada** — decidir commit/push com o usuário.

## Ordem de execução sugerida
`T1 → T2(deleg.) → T3` · depois `T4‖T5` + `T8` · depois `T6‖T7` · depois `T9 → T10 → T11 → T12`.

## Decisões do usuário aplicadas (2026-07-24)
1. **Grants:** `EDIT_GRANTS = []`; capability devolve `granted:false` até ligar no JWT.
2. **Fallback:** D3 confirmado — consumidores lêem **só** do backend, sem fallback para mock.
3. **RDS dev:** migration aplicada **direto no RDS dev** após validar no banco de teste.
