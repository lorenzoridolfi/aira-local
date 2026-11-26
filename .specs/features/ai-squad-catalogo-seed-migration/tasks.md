# Tasks — Catálogo semeado por migration

> **STATUS: ✅ EXECUTADA (T1–T6), 2026-07-20, branch `feat/api-ai-squad` — NÃO commitada.**
> Gates: `pnpm test` **280 passed** / `pnpm test:pg` **86 passed** (era 93; −10 seed +3 novos) /
> `alembic check` limpo. **UAT (T6):** boot completo do `aira_app` via `alembic upgrade head`
> semeou 7/20/version=27; `/health/ready` **200**; log `[Boot] motor pronto (teams=7, catálogo=7,
> versão=27)` com **zero** `[Seed]`.
> **Desvio consciente:** `agent_personas.py`/`load_agent_personas` **mantidos** (não removidos como
> a DD-3 abria margem) — o gerador `gen_catalog_snapshot.py` os reusa para regenerar o snapshot;
> não são mais runtime, mas não são órfãos.
> **Efeito colateral corrigido:** `test_pg_catalog_migration.py` foi fixado na revisão
> `c4a91d7b2e58` (antes usava `head`) porque a nova revisão de seed bumpa `catalog_version` e
> quebrava a asserção `version == 0`.



Gate global: `cd apps/api-ai-squad`; `pnpm test` (unit+integração sem banco) e `pnpm test:pg`
(exige `AI_SQUAD_TEST_DB` + Docker) verdes; `alembic check` limpo.

---

### T1 — Gerador offline + snapshot JSON  (CSM-01, CSM-04)
- **O quê:** `scripts/gen_catalog_snapshot.py` que lê o corpus (`FilesystemContentSource`,
  `load_agent_personas`, missões de `teams/INDEX.md`), monta `ExpertRecord`/`TeamRecord`, chama
  `expert_record_to_columns`/`team_record_to_columns` e grava
  `alembic/versions/data/<rev>__catalog_seed.json`.
- **Reusa:** `catalog_mapping.py` (puro), `seed_catalog.py` como referência do fluxo (agentes→personas,
  missões de INDEX), `composite`/`filesystem` content source.
- **Done when:** snapshot tem **20 experts + 7 teams**; cada dict bate com o round-trip
  `columns→record→columns`; JSONB são objetos JSON válidos.
- **Tests:** um teste unit que carrega o snapshot e valida contagem + round-trip de fidelidade.
- **Gate:** `pnpm test` verde.

### T2 — Migration Alembic  (CSM-01, CSM-02, CSM-03, CSM-07)  — depende de T1
- **O quê:** nova revisão `down_revision="c4a91d7b2e58"`. `upgrade`: guard por count (no-op se
  `catalog_teams` não-vazia) → carrega snapshot → `bulk_insert` experts, depois teams → bump
  `catalog_version`. `downgrade`: deleta só slugs do seed com `created_by_sub IS NULL`.
- **Reusa:** `models.py` (nomes de coluna/schema), `data/<rev>__catalog_seed.json`.
- **Done when:** `alembic upgrade head` e `alembic downgrade -1` rodam limpos; `alembic check` limpo.
- **Tests:** coberto pela T5 (integração pg).
- **Gate:** `alembic check`; `alembic history` consistente (head único).

### T3 — Remover wiring do seed no boot  (CSM-05)  — depende de T2
- **O quê:** remover a chamada `await dependencies.seed_catalog_on_boot(content_dir)` (`main.py:101`)
  e o comentário do bloco; remover `seed_catalog_on_boot` (`dependencies.py:432-447`). **Manter**
  `content_dir` (usado em `main.py:109`).
- **Done when:** boot não referencia mais o seed; `grep -n seed_catalog_on_boot src` vazio.
- **Gate:** `pnpm test` verde (o lifespan não tem teste — verificar por leitura + boot manual na T6).

### T4 — Remover órfãos  (CSM-06)  — depende de T3
- **O quê:** `grep -rn "seed_catalog\|catalog_seed_guard\|CatalogSeedError\|SeedOutcome\|load_agent_personas" src tests`.
  Remover `application/seed_catalog.py`, `adapters/persistence/catalog_seed_guard.py`,
  `tests/integration/test_pg_seed_catalog.py`. Decidir `agent_personas.py`: se o único uso restante
  for o gerador (T1, não-runtime), movê-lo para junto do gerador ou mantê-lo isolado — **não**
  deixar import quebrado no `src`.
- **Done when:** nenhum import pendente; `python -c "import ..."` do app OK.
- **Gate:** `pnpm test` verde; sem `ImportError`.

### T5 — Teste de integração pg da migration  (CSM-01, CSM-02, CSM-03)  — depende de T2
- **O quê:** `tests/integration/test_pg_catalog_seed_migration.py`: (a) banco vazio → upgrade →
  7 teams/20 experts + `version>0` + amostra de fidelidade (ex.: `persona_md` não-vazio,
  `members`/`quality_gate` JSONB corretos); (b) banco já com 1 time inserido → upgrade → no-op
  (continua 1, sem duplicata); (c) downgrade preserva um time `created_by_sub='u'`.
- **Reusa:** fixtures pg existentes (`test_pg_seed_catalog.py`/`test_pg_catalog_migration.py` como
  molde de setup).
- **Gate:** `pnpm test:pg` verde.

### T6 — UAT boot completo  (CSM-05, critério 3)
- **O quê:** `entrypoint.sh` (ou `alembic upgrade head` + `pnpm dev`) num ambiente com o secret
  ativo; confirmar log de boot com catálogo do banco e **ausência** de `[Seed]`. Confirmar
  `/health/ready` 200.
- **Nota:** exige banco (LocalStack/RDS) e `CREW_CONTENT` para as receitas (CSM-07). LLM não é
  exercido no boot. Registrar evidência no STATE.md.
