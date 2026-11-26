# Tasks — Geração Paralela de Personas (`/gerar-direto`)

> Ordem por dependência. `[P]` = paralelizável. Cada task tem critério de verificação.

---

## T1 — Config: `PERSONAS_CONCURRENCY` (PAR-03)

- **What**: Adicionar a env var de grau de concorrência com default 3 e sanitização.
- **Where**: `apps/api-personas-sinteticas-quali/config.py` (junto a `INTERVIEW_MAX_WORKERS`, ~linha 28).
- **Depends on**: —
- **Reuses**: padrão `int(os.getenv("INTERVIEW_MAX_WORKERS", "10"))`.
- **Done when**: `config.PERSONAS_CONCURRENCY` existe, é `int >= 1` (ex.: `max(1, int(os.getenv("PERSONAS_CONCURRENCY", "3")))`), tolera valor ausente/inválido.
- **Tests**: unit — `PERSONAS_CONCURRENCY` não setado → 3; `="1"` → 1; `="0"`/inválido → 1 (não quebra import).
- **Gate**: `python -c "import config"` sem erro.

---

## T2 — Orquestrador paralelo em `gerar_direto_sse` (PAR-01, PAR-02, PAR-05, PAR-06)

- **What**: Trocar o loop sequencial (start→drena→join por persona) por um `ThreadPoolExecutor(max_workers=config.PERSONAS_CONCURRENCY)` que submete todos os `_worker_persona` numa **fila compartilhada**; drenar até `len(perfis)` sentinelas `None`.
- **Where**: `apps/api-personas-sinteticas-quali/services/persona.py:435-454` (`gerar_direto_sse`, ETAPA B).
- **Depends on**: T1.
- **Reuses**: `_worker_persona` (inalterado), `queue.Queue`, `evento_concluido`, sentinela `None` já emitido em `finally` (`persona.py:352`).
- **Done when**:
  - Todos os perfis são submetidos ao executor; no máx. `PERSONAS_CONCURRENCY` ativos.
  - Orquestrador conta sentinelas `None`; encerra quando `nsentinelas == len(perfis)`.
  - `personas_salvas` acumula de `_interno`/`resultado`; `concluido` emitido ao final com a lista completa.
  - Falha de um worker não interrompe os demais (cada um emite seu `None`).
- **Tests**: unit com `_worker_persona` mockado (fake que enfileira K eventos + resultado + `None`) — 6 perfis, concurrency 3 → 6 resultados coletados, 6 sentinelas consumidas, 1 `concluido`.
- **Gate**: `pytest tests/ -k gerar_direto` (ou suite equivalente) verde.

---

## T3 — Progresso agregado monotônico (PAR-04)

- **What**: No orquestrador (único consumidor da fila), manter `etapas_concluidas` e sobrescrever `progresso_percentual` de cada evento de progresso drenado antes do `yield`, usando `etapas_concluidas / total_etapas`.
- **Where**: mesmo bloco de drenagem de T2 em `services/persona.py`.
- **Depends on**: T2.
- **Reuses**: `total_etapas = quantidade * len(ETAPAS_PADRAO)` (já calculado em `gerar_direto_sse`).
- **Done when**:
  - Cada evento de progresso (não-`_interno`, não-sentinela) incrementa o contador e recebe `progresso_percentual = round(min(etapas_concluidas/total_etapas*100, 99.9), 1)`.
  - Série emitida é não-decrescente; `concluido` fecha em 100.
  - `persona_nome`/`sub_etapa_label` preservados para o rótulo.
- **Tests**: unit — capturar `progresso_percentual` de todos os eventos yieldados numa geração simulada (quantidade=4, concurrency 3) e assertar série monotônica não-decrescente terminando em 100.
- **Gate**: teste de monotonicidade verde.

---

## T4 — [P] Guard de regressão sequencial (PAR-01)

- **What**: Teste garantindo que `PERSONAS_CONCURRENCY=1` produz o mesmo conjunto de personas persistidas/resultados que o caminho atual (equivalência funcional).
- **Where**: `apps/api-personas-sinteticas-quali/tests/` (novo teste; runner conforme `TESTING.md` do app).
- **Depends on**: T2, T3.
- **Reuses**: fixtures/mocks de `_worker_persona`/`_gerar_perfis_basicos`.
- **Done when**: com concurrency=1, N personas geram N resultados na ordem esperada e `concluido` lista N.
- **Tests**: o próprio teste.
- **Gate**: suite verde.

---

## T5 — Frontend: rótulo de progresso agregado (PAR-07)

- **What**: Ajustar a leitura do progresso para refletir agregação, sem quebrar o parsing atual (já usa `progresso_percentual`). Preferir `sub_etapa_label` (+ contexto agregado) a “Persona i/N”.
- **Where**: `apps/web/src/features/review/ReviewAttributesView.tsx:285-299` (e, se necessário, o componente que renderiza `updateProcessing`).
- **Depends on**: T3 (contrato de progresso agregado).
- **Reuses**: `updateProcessing`, campos já lidos (`progresso_percentual`, `sub_etapa_label`, `total_etapas`, `etapa_global_atual`).
- **Done when**: barra sobe suave até 100%; rótulo não sugere geração “uma a uma”; sem erro de tipo/parse.
- **Tests**: build/typecheck do front (`pnpm --filter web typecheck` ou equivalente); verificação visual manual (UAT leve).
- **Gate**: `pnpm --filter web build`/typecheck sem erro.

---

## T6 — Validação end-to-end (todos os IDs)

- **What**: Rodar `/gerar-direto` real (ou harness local) com `quantidade=6`, `PERSONAS_CONCURRENCY=3`; confirmar paralelismo (timestamps/logs), progresso monotônico, 6 personas persistidas, `concluido` correto.
- **Where**: ambiente local do app (requer VPN p/ RDS dev — ver memória de infra).
- **Depends on**: T2–T5.
- **Done when**: critérios de Success Criteria da spec satisfeitos; sem persona perdida/duplicada.
- **Gate**: checklist de aceite da spec ✅.

---

## Ordem sugerida

`T1 → T2 → T3 → (T4 [P]) → T5 → T6`

## Cobertura de requisitos

| ID | Task |
| --- | --- |
| PAR-01 | T2, T4 |
| PAR-02 | T2 |
| PAR-03 | T1 |
| PAR-04 | T3 |
| PAR-05 | T2 |
| PAR-06 | T2 |
| PAR-07 | T5 |
