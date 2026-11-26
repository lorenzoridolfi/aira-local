# Tasks — Times sugeridos pela LLM na triagem do aira-squad

## Status (2026-07-25)

**T1–T10 concluídas.** T11 (UAT com serviço de pé) e T12 (fechamento/commits) pendentes.

Gates no fim da execução:
- backend `pytest`: **231 passed, 22 failed** — as 22 são pré-existentes
  (`test_crisis_committee`/`test_opportunity_committee`, corpus `CREW_CONTENT` externo ausente
  localmente); confirmado rodando as mesmas suítes com as alterações fora do caminho.
- front `pnpm -C apps/web test`: **938 passed, 12 failed** em 7 arquivos — todas pré-existentes,
  confirmado rodando os mesmos 7 arquivos num worktree do HEAD (12 failed / 45, idêntico).
  As suítes de `aira-squad` estão 208/208 verdes.
- `pnpm -C apps/web typecheck`: **0 erros**.

Desvio de escopo registrado: `features/home/challenge-suggestions.test.ts` importava
`selectSquad` para travar o roteamento por keywords. Com a função removida, a asserção de
roteamento saiu (o front não decide mais o time); os testes de coerência editorial ficaram.


`[P]` = paralelizável com as outras tasks marcadas do mesmo bloco.
⚠ Após qualquer bloco `[P]`, revisar `git diff` de **todos** os arquivos antes de commitar
(lição registrada em `feedback_parallel_agents_git_stash`).

Gates:
- backend → `cd apps/api-ai-squad && pytest` (o marker `pg` fica fora do gate default)
- front → `pnpm -C apps/web test` e `pnpm -C apps/web typecheck`

---

## Fase 1 — Backend: endpoint de sugestão

### T1 — Extrair o `_guard` de 503 para módulo compartilhado
- **O quê**: mover `_guard` de `routes/catalog.py` para `routes/_guard.py`; `catalog.py` importa.
- **Onde**: `apps/api-ai-squad/src/routes/_guard.py`, `src/routes/catalog.py`
- **Depende de**: —
- **Reusa**: a implementação atual (`OperationalError`/`InterfaceError` ⇒ 503)
- **Pronto quando**: `catalog.py` sem cópia local do guard e `tests/test_routes_catalog.py` verde
- **Testes**: os existentes de catálogo (regressão)
- **Requisitos**: TSQ-05

### T2 — Rota `POST /squad/triage/suggest` com validação anti-alucinação
- **O quê**: `routes/triage.py` com `SuggestRequest`/`SquadSuggestion`/`SuggestResponse`, seleção de
  candidatos (`list_squads("live")` + `engineSlug` não nulo), chamada
  `get_llm_provider().structured(...)`, descarte de id fora do catálogo, dedup, corte em `limit`,
  502/503/422 conforme o design. Registrar o router em `main.py`.
- **Onde**: `apps/api-ai-squad/src/routes/triage.py`, `src/main.py`
- **Depende de**: T1
- **Reusa**: `store_catalog.list_squads`, `llm/provider.get_llm_provider`, `_guard`
- **Pronto quando**: `curl -X POST /squad/triage/suggest -d '{"challenge":"…"}'` com provider `stub`
  devolve ids que existem em `GET /squad/catalog/squads?status=live`
- **Testes**: `tests/test_routes_triage.py` — os 9 casos da tabela do `design.md`
- **Gate**: `pytest`
- **Requisitos**: TSQ-02, TSQ-03, TSQ-04, TSQ-05

### T3 — Prompt da triagem (system/user) isolado e testável
- **O quê**: builders `_system_prompt()` / `_user_prompt(challenge, candidatos)` no mesmo módulo,
  serializando só `id | nome | missão | keywords`.
- **Onde**: `apps/api-ai-squad/src/routes/triage.py`
- **Depende de**: T2 (mesmo arquivo — sequencial, não `[P]`)
- **Pronto quando**: teste assegura que o prompt lista **todos** os ids candidatos e **nenhum**
  campo de membro/knowledge
- **Testes**: caso em `tests/test_routes_triage.py`
- **Requisitos**: TSQ-02

---

## Fase 2 — Front: cliente e máquina de estados

### T4 `[P]` — Cliente `lib/triage-suggest.ts`
- **O quê**: `suggestSquads(challenge, token, limit)` via `apiFetch`, tipos exportados.
- **Onde**: `apps/web/src/features/aira-squad/lib/triage-suggest.ts` (+ `.test.ts`)
- **Depende de**: T2 (contrato)
- **Reusa**: `apiFetch` (`lib/api.ts`)
- **Pronto quando**: teste cobre 200 (mapeamento), erro HTTP (propaga `ApiError`) e body vazio
- **Gate**: `pnpm -C apps/web test`
- **Requisitos**: TSQ-01

### T5 `[P]` — Reducer: sugestões, seleção e erro (sem timer)
- **O quê**: `TriageState` ganha `suggestions`/`selectedSquadId`/`errorMessage`; eventos
  `MATCH_START|MATCH_OK|MATCH_FAIL|SELECT_SUGGESTION|FINALIZE_START|FINALIZE_FAIL`;
  `CHECKPOINT_CONFIRM` sem `squadId`.
- **Onde**: `apps/web/src/features/aira-squad/lib/triage-agent.ts` (+ teste)
- **Depende de**: —
- **Pronto quando**: transições cobertas por teste, incluindo `MATCH_FAIL` → `error` e `RETRY`
  voltando à fase certa
- **Gate**: `pnpm -C apps/web test`
- **Requisitos**: TSQ-14

### T6 — Hook: chamada real, guarda de obsolescência, fim dos timers
- **O quê**: `use-triage-agent.ts` sem `selectSquad`/`mockErrorRate`/`STEP_DURATION_MS`;
  `confirmCheckpoint` dispara `suggestSquads`; `requestIdRef` descarta resposta obsoleta;
  escolha manual do menu `/` entra como `MATCH_OK` sintetizado do catálogo, sem ir ao backend;
  expõe `suggestions`, `selectedSquad`, `selectSuggestion`, `errorMessage`, `finalize`.
- **Onde**: `apps/web/src/features/aira-squad/lib/use-triage-agent.ts` (+ teste)
- **Depende de**: T4, T5
- **Pronto quando**: teste prova que (a) a fase de match só conclui na resolução da promise e
  (b) resposta de desafio anterior não seleciona time
- **Gate**: `pnpm -C apps/web test`
- **Requisitos**: TSQ-01, TSQ-14, TSQ-15

---

## Fase 3 — Front: telas

### T7 — `TriageView`: ranking na tela e Executar sem fallback
- **O quê**: card do selecionado + "Outros times sugeridos" (só com `>1`), seleção por clique;
  `startSquad()` usa o `engineSlug` do selecionado e **falha visível** sem slug; card de erro da
  sugestão com "Tentar novamente"; Executar ausente sem sugestão; remoção do `overrideSquadId`/
  `handleSwitchSquad`.
- **Onde**: `apps/web/src/features/aira-squad/TriageView.tsx`, `TriageView.test.tsx`
- **Depende de**: T6
- **Reusa**: `SquadCard`, `SquadInfoDialog`, `createSquadSession`
- **Pronto quando**: teste cobre — ranking renderizado, troca de seleção muda o payload do
  `createSquadSession`, sem slug não cria sessão, erro de sugestão não mostra time nem Executar
- **Gate**: `pnpm -C apps/web test`, `pnpm -C apps/web typecheck`
- **Requisitos**: TSQ-01, TSQ-06, TSQ-07, TSQ-12, TSQ-13
- **Copy**: aplicar a skill `aira-ux-writing` (PT-BR, sentence case)

### T8 — `CanvasView`: slug obrigatório e `TriagePlan.engineSlug`
- **O quê**: `startSquadSession(challenge, squadSlug: string, hitl: boolean)` sem default;
  `idle` sem time escolhido → navega para a triagem; `TriagePlan` ganha `engineSlug`;
  remover `MOCK_SESSION_NAMES` e seu uso.
- **Onde**: `apps/web/src/features/aira-squad/CanvasView.tsx`, `types.ts`, `CanvasView.test.tsx`
- **Depende de**: T7 (a triagem passa a produzir o `engineSlug` do plano)
- **Pronto quando**: teste cobre — envio em `idle` sem time vai para `/canvas/triage`; plano com
  `engineSlug` cria sessão com aquele slug
- **Gate**: `pnpm -C apps/web test`, `pnpm -C apps/web typecheck`
- **Requisitos**: TSQ-10, TSQ-11

### T9 `[P]` — Biblioteca: "Rodar de novo" com o slug persistido
- **O quê**: `rerun` usa `s.squad`; sem `s.squad`, toast e nenhuma criação. Corrigir o comentário
  factualmente errado.
- **Onde**: `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx` (+ teste)
- **Depende de**: — (independente de T7/T8; a remoção do símbolo importado acontece em T10)
- **Pronto quando**: teste prova que o `createSquadSession` recebe `s.squad`
- **Gate**: `pnpm -C apps/web test`
- **Requisitos**: TSQ-08

### T10 — Erradicar os símbolos de default
- **O quê**: apagar `lib/select-squad.ts` e `lib/select-squad.test.ts`; remover
  `DEFAULT_ENGINE_SQUAD` e `engineSquadFor` de `lib/engine-squads.ts` (preservar
  `displaySquadName`/`SQUAD_DISPLAY_NAMES`); ajustar imports órfãos.
- **Onde**: `apps/web/src/features/aira-squad/lib/`
- **Depende de**: T7, T8, T9
- **Pronto quando**:
  `grep -rn "DEFAULT_ENGINE_SQUAD\|DEFAULT_SQUAD_ID\|engineSquadFor\|MOCK_SESSION_NAMES" apps/web/src/features/aira-squad/`
  sai vazio
- **Gate**: `pnpm -C apps/web test`, `pnpm -C apps/web typecheck`
- **Requisitos**: TSQ-09, TSQ-10

---

## Fase 4 — Verificação

### T11 — UAT das duas entradas
- **O quê**: com o `api-ai-squad` de pé e o web em dev — (1) desafio A e desafio B de domínios
  distintos produzem rankings distintos; (2) Executar sobre o 2º time do ranking grava sessão com o
  `engineSlug` daquele time (conferir no `GET /squad/sessions/{id}`); (3) `curl` do endpoint **via
  gateway com Bearer e direto no ALB** (`project_squad_alb_bypassa_gateway_sem_auth` — testar
  sempre as duas); (4) derrubar a LLM/serviço e conferir erro fail-loud sem botão Executar.
- **Depende de**: T1–T10
- **Pronto quando**: os 4 cenários registrados com evidência (status, corpo, print)
- **Requisitos**: todos

### T12 — Fechamento
- **O quê**: atualizar `Requirement Traceability` do `spec.md` para `Verified`; registrar a decisão
  em `.specs/project/STATE.md`; commits atômicos por task.
- **Depende de**: T11

---

## Cobertura

15 requisitos → 12 tasks. Nenhum requisito sem task.

| Task | Requisitos |
| --- | --- |
| T1 | TSQ-05 |
| T2 | TSQ-02, TSQ-03, TSQ-04, TSQ-05 |
| T3 | TSQ-02 |
| T4 | TSQ-01 |
| T5 | TSQ-14 |
| T6 | TSQ-01, TSQ-14, TSQ-15 |
| T7 | TSQ-01, TSQ-06, TSQ-07, TSQ-12, TSQ-13 |
| T8 | TSQ-10, TSQ-11 |
| T9 | TSQ-08 |
| T10 | TSQ-09, TSQ-10 |
| T11 | todos |
