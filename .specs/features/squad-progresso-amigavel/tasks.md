# Tasks — squad-progresso-amigavel

**Status: CONCLUÍDA (2026-07-22).** Todas as tarefas feitas e verificadas.
Gate backend: `pytest tests -m "not pg"` → 318 passed (+29 novos). Gate front: `tsc` verde + vitest 221 passed (+3 novos).
Commits: `33786c82` (T1), `9f99dc9f` (T2), `fcdab0f4` (T3), `b0de07a0` (T4), `2c7240dd` (T5+T6+T7 web), `5c271292` (fix tsc pré-existente no teste do AiSquadRunCanvas).

Ordem por dependência. `[P]` = paralelizável com irmãs do mesmo bloco.
Backend (T1–T4) e Frontend (T5–T7) são independentes entre si e podem correr em paralelo.

---

## Backend — apps/api-ai-squad

### T1 — Roteiro "resume" + emissão no handler `resume` (FR-1)
- **Onde:** `src/adapters/http/roteiro.py` (ROTEIROS) e `src/adapters/http/routes/work.py` (`resume`, linhas 166-184).
- **O quê:** adicionar `ROTEIROS["resume"]` com passos de enquadramento (ex.: `("1","Retomando o trabalho do squad")`, `("1.a","Registrando sua resposta…")`, `("1.b","Reativando os experts…")`). No `resume`, instanciar `RoteiroEmitter("resume", session_id)` e emitir `active/done` **antes** de `start_resume_session`/`sse_resume`, espelhando o `plan` (`work.py:112-121`).
- **Reusa:** `RoteiroEmitter` (`roteiro.py:41`), padrão do `plan`.
- **Done when:** o stream do `resume` traz ≥1 `event: stage` antes do 1º `update`.
- **Tests:** unit no gerador `frames()` do resume (ou teste de rota SSE) verificando presença/ordem dos `stage`.
- **Gate:** pytest do serviço verde.

### T2 — Tradução nó→rótulo PT-BR em `project_update` (FR-2) [P]
- **Onde:** `src/adapters/http/sse.py` (`project_update`, linhas 42-48) + novo helper (ex.: `node_label(node: str) -> str`).
- **O quê:** implementar o mapa por sufixo/prefixo da spec (testar `_budget_gate` antes de `_gate`). `project_update` passa a retornar `{"node": node_label(event.node)}` (manter `event.delta` como gate de ruído). Opcional: incluir `"raw": event.node` para observabilidade.
- **Reusa:** nada externo; função pura, testável isolada.
- **Done when:** todos os padrões de nó do `builder.py` mapeiam para rótulo amigável; desconhecido → fallback "Squad em ação…".
- **Tests:** unit parametrizado de `node_label` cobrindo cada regra + a precedência `_budget_gate` vs `_gate` + fallback.
- **Gate:** pytest verde.

### T3 — `friendly_error(exc)` + aplicação nos pontos de `event: error` (FR-3) [P]
- **Onde:** novo helper em `src/adapters/http/sse.py` (ou módulo irmão); aplicar em `sse.py:119`, `work.py:66`, `work.py:139`, `work.py:184`, `analyze.py:68`.
- **O quê:** `friendly_error(exc)` mapeia `ContentError`/`BindingError`/`ContentParseError`/`ConfigError` (de `domain.content.errors` / `domain.config.model`) para textos PT-BR específicos; qualquer outra exceção → fallback genérico ("O squad encontrou um problema e a sessão foi interrompida. Tente reprocessar o desafio."). Nunca inclui `str(exc)`/traceback. Trocar `{"message": str(exc)}` por `{"message": friendly_error(exc)}` nos 5 pontos.
- **Reusa:** taxonomia de `error_handlers.py` (mesmas classes de domínio).
- **Done when:** nenhum ponto SSE emite `str(exc)` cru.
- **Tests:** unit de `friendly_error` para cada classe conhecida + genérico (assert que não contém nome de classe/"Traceback").
- **Gate:** pytest verde.

### T4 — Verificação de integração do stream resume (FR-1+FR-2+FR-3)
- **Onde:** teste de rota/SSE do serviço.
- **O quê:** simular um `resume` (motor fake que emite `NodeUpdate` + erro) e assertar: ordem `meta → stage* → update(rótulo amigável) → (interrupt|complete|error amigável)`.
- **Depends on:** T1, T2, T3.
- **Done when:** contrato do resume validado ponta-a-ponta no backend.
- **Gate:** pytest verde.

---

## Frontend — apps/web

### T5 — Ligar `onStage` + dedup no `aiHandlers` (FR-4, FR-6)
- **Onde:** `src/features/aira-squad/CanvasView.tsx` (`aiHandlers`, linhas 210-237).
- **O quê:** adicionar `onStage: (stage) => pushPhase(stage.description)`; refatorar `onUpdate` e `onStage` para usar um `pushPhase(label)` que **deduplica consecutivos** (`prev[prev.length-1] === label ? prev : [...prev, label]`). Isso colapsa o par active/done de cada stage e nós repetidos.
- **Reusa:** `PlanHandlers.onStage` (já existe no tipo, `ai-squad-engine.ts:109`), `AnalyzeStage`.
- **Done when:** stages renderizam como texto e labels consecutivos iguais não duplicam.
- **Tests:** RTL do `AiSquadRunCanvas`/handlers com sequência que inclui repetidos.
- **Gate:** `tsc` do app + testes do app verdes (rodar o runner configurado).

### T6 — Mensagem de enquadramento no `resume` + erro de rede amigável (FR-5, FR-7) [P]
- **Onde:** `src/features/aira-squad/CanvasView.tsx` (`handleAiAnswer`, linhas 291-309).
- **O quê:** ao responder o gate, semear `buildMessage("assistant", "Registrei sua resposta. O squad retomou o trabalho — o progresso aparece ao lado.")`. No `.catch`, trocar `setAiError(String(e))` por mensagem amigável (espelhar o texto do `startAiSquadRun`, linhas 277-283).
- **Reusa:** `buildMessage`, padrão do `startAiSquadRun`.
- **Done when:** retomar mostra mensagem de enquadramento; falha de rede mostra texto amigável.
- **Tests:** RTL do `handleAiAnswer` (sucesso e rejeição).
- **Gate:** `tsc` + testes verdes.

### T7 — Ajuste de UX writing dos textos novos (FR-1, FR-5)
- **Onde:** strings de T1 (roteiro resume), T3 (fallbacks) e T6 (enquadramento).
- **O quê:** revisar todos os textos novos contra a skill `aira-ux-writing` (sentence case, sem CAPSLOCK, tom PT-BR do produto).
- **Depends on:** T1, T3, T6.
- **Done when:** textos aderentes ao guia de tom de voz.
- **Gate:** revisão (sem teste automatizado).

---

## Sequência sugerida

1. Paralelo A (backend): T2 [P], T3 [P] → T1 → T4.
2. Paralelo B (frontend): T5, T6 [P].
3. T7 (writing) ao final, sobre os textos de T1/T3/T6.
4. Commits atômicos por tarefa (backend e front separados).
