# Tarefas — porte flint-squad-completo 22–26/10

Base `83f815f5`; ponta do mock `d575c7b5`. Aplicação: `git diff 83f815f5 <mock> -- <paths> | git apply -3`.

- [x] T1 `feat/api-ai-squad-port-flint-22-10` — apps/api-ai-squad (PORT-01). Conflitos: `.env.example`,
  `bootstrap/container.py`, `bootstrap/settings.py`, `docs/decisions.md`, `test_container.py`, `test_settings.py`.
  Gate: pytest dos testes alterados.
- [x] T2 `feat/api-app-port-flint-22-10` — apps/api-app (PORT-02). Gate: specs alterados.
- [x] T3 `feat/web-port-flint-22-10` — apps/web + docs (PORT-03, PORT-04), sem `@xyflow/react`.
  Conflitos: `ComposeView.test.tsx`, `CastSection.tsx`, `squad-ficha-v3.ts`, `studio-store.tsx`,
  `use-create-squad(.test).ts(x)`, `use-studio-draft.ts`. Gate: `tsc -b` + vitest dos testes alterados.
- [x] T4 MRs → develop (PORT-05): !620 api-ai-squad, !621 api-app, !622 web.

## Resultado (27/10)

- T1 `8664fdb1`: 265 testes alterados passam; 1 falha pré-existente na develop (`test_run_engine_default_is_loop_and_accepts_graph`). Lint, mypy strict, import-linter OK.
- T2 `c001f59e`: 153 testes nos 14 specs alterados passam; tsc do build OK.
- T3: `tsc -b` e eslint OK; 126 de 131 arquivos de teste passam. As 16 falhas (15–44 s cada, provável timeout por carga; causa não confirmada) estão em testes de tela do Studio (ComposeView, DeliverableView, PlanContent, ClientSquadsView, studio-provider-nesting), que o usuário pediu para não rodar.
