# api-ai-squad-v4-admin — Tasks

**Design**: [`design.md`](design.md) · **Spec**: [`spec.md`](spec.md)
**Status**: Done (2026-10-05) — A1–A14 commitadas em `feat/api-ai-squad-v4`; gate: 771 unit + 256 integration/e2e; cobertura admin domain+application 99,7%
**Raiz**: `apps/api-ai-squad-v4/` · **Gates**: os do v4 (quick = ruff + mypy strict + import-linter + unit; full = + integration + e2e)

## Execution Plan

```
A1 → A2 ─┬→ A3 ──────────────┐
         ├→ A4 ──────────────┤
         ├→ A5 → A6 → A7 ────┼→ A10 ─┐
         ├→ A8 ──────────────┼→ A11 ─┼→ A12 → A13 → A14
         └→ A9 ──────────────┘       │
```

Paralelo após A2: {A3, A4}, {A5→A6→A7}, {A8}, {A9}.

| Task | O quê | Onde | Depende | Requisitos | Tests · Gate |
| --- | --- | --- | --- | --- | --- |
| A1 | Domínio do admin: escopo, corpos, regras, canônico + hash, resultados, erros | `admin/domain/**` | — | CRUD-04, CRUD-08, EXEC-01..04 | unit · quick |
| A2 | Portas do admin + `InMemoryLibrary` fake com a semântica da v3 + contratos do import-linter do módulo | `admin/application/ports/**`, `tests/fakes/admin_*.py`, `pyproject.toml` | A1 | ADM-03 | unit · quick |
| A3 | Casos de uso do CRUD: list, get, save, archive, restore | `admin/application/use_cases/**` | A2 | CRUD-01..07, CRUD-09, EXEC-04, WF-03, DOS-A-01 | unit · quick |
| A4 | Casos de uso de workflows: get, get version, publish (INV-11), activate | `admin/application/use_cases/workflows.py` | A2 | WF-01..04 | unit · quick |
| A5 | Tabelas Core do `ai_crew` + reader (lista paginada, ficha, versão vigente, escopo) | `admin/infrastructure/persistence/{tables,reader}.py` | A2 | CRUD-01, CRUD-02, ADM-02 | integration · full |
| A6 | Writer: identidade, rascunho × vN+1, herdados, arestas, fatias, settings, corridas → 409; resolução de referências | `.../{writer,references,unit_of_work}.py` | A5 | CRUD-03..05, CRUD-09, EXEC-01..04 | integration · full |
| A7 | Uso ("em uso" de qualquer dono), arquivar, restaurar | `.../usage.py` (+ writer) | A6 | CRUD-06, CRUD-07 | integration · full |
| A8 | Versões do workflow: listar, publicar (portão INV-11), ativar | `.../workflow_versions.py` | A2 (+ tables de A5) | WF-01, WF-02 | integration · full |
| A9 | `require_mjv_admin` + `LibraryScope` do `x-customer-id` | `admin/interfaces/http/dependencies.py` | A2 | ADM-01, ADM-02 | unit · quick |
| A10 | Rotas e schemas das 4 entidades (exemplos OpenAPI, RFC 9457, `referenced_by`) | `admin/interfaces/http/{schemas,entity_router,*_router}.py` | A3, A6, A7, A9 | CRUD-01..09 | e2e · full |
| A11 | Rotas de workflows | `admin/interfaces/http/workflows_router.py` | A4, A8, A9 | WF-01..04 | e2e · full |
| A12 | Bootstrap: compor o admin; pontes `ExecutableWorkflowView`, `CatalogChangeListener` (`RedisCatalogCache`) e `DossierSliceSync` (AddDocument); registrar routers | `app/bootstrap/**`, `app/main.py` | A10, A11 | WF-03, WF-04, DOS-A-01, DOS-A-03 | unit + e2e · full |
| A13 | Remoções: `/catalog/*`, `ManageCatalog`, `CatalogWriter` e fake; `POST /api/v1/dossiers`; migrar `seed_catalog.py` e os testes e2e/integration que os usavam | orchestration, dossiers, `scripts/`, `tests/` | A12 | ADM-04, DOS-A-02 | full |
| A14 | Suíte e2e de paridade com a v3 + fluxo até `COMPLETED`; README, `docs/decisions.md` (A-1..6, AD-1..7), cobertura ≥ 85% no admin | `tests/e2e/admin/**`, docs | A13 | Success Criteria | e2e · full + coverage |

## Validação

- **Granularidade:** A3 junta 5 casos de uso que compartilham o mesmo fluxo de UoW. A10 usa um montador comum para as 4 entidades, como no design, para não divergir. Aceitável.
- **Diagrama × dependências:** batem com a tabela. A8 usa as `tables` de A5; se rodar em paralelo, cria só as tabelas de versão de squad que precisa e o A5 consolida.
- **Co-localização de testes:** domínio e aplicação têm unit; persistência tem integration; rotas têm e2e; remoções passam pelo full.
