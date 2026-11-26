# Tasks — suggest-experts no v4

- [x] T1 shared: `UpstreamError` (code `bad_gateway`) → 502 em `problems.py`. Teste unit.
- [x] T2 domain `admin/domain/cast.py`: porta do studio_compose (SSE-05..07). Testes unit.
- [x] T3 orchestration: `LlmCallRole.AUTHORING`; Azure resolve → deployment/effort do
      orquestrador; fake determinístico. Testes unit.
- [x] T4 application: porta `CastAdvisor`, `LibraryReader.cast_candidates`, caso de uso
      `SuggestCastUseCase` (SSE-02..04, 08). Fake da biblioteca + fake advisor. Testes unit.
- [x] T5 infra: `cast_candidates` em SQL. Teste de integração.
- [x] T6 bootstrap: `CastAdvisorBridge` + fiação no container. 
- [x] T7 interface: rota + schemas (SSE-01, 09). Testes unit de rota e e2e (LLM fake).
- [x] T8 docs: AD-22 em `docs/decisions.md`; gate completo (ruff, mypy, lint-imports, pytest).

## Status
✅ 07/10/2026 — unit 924, integração+e2e 314, mypy strict, lint-imports 9/9. Verificado no servidor local (squad-novo-4, LLM fake).
