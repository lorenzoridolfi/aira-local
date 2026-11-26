# Context — decisões do usuário (gray areas)

Feature: `web-squad-slug-alignment`. Registra as decisões que resolvem as gray areas da `spec.md`/`tasks.md`.

## DR-1 — Fluxo "abrir entrega" da biblioteca → **DR-1a** (2026-07-21)
A aba Entregáveis passa a listar dados **reais do backend** (`listSquadSessions`) e abre por `squadSessionId` (reuso do fluxo real), aposentando `MOCK_DELIVERIES` e o path `initialDelivery`.

### T0.1 (investigação executada 2026-07-21) — achado + R-A materializado
- `LibrarySessions.tsx:63-73` já faz o switch: `AI_SQUAD_ENABLED → <AiSquadSessions/>` (REAL, api-ai-squad `listSquadSessions`); `CREW_ENGINE_ENABLED → <SquadSessionsActivity/>` (cliente legado); senão `<MockDeliveriesGallery/>` (MOCK). O **mock é o fallback com as flags off**.
- **R-A confirmado:** `AiSquadSessions.tsx:75` diz *"Sem onClick: reabrir a sessão no canvas ainda não existe no modo [AI_SQUAD]"*. A superfície real **lista mas NÃO reabre**. A reidratação `initialSquadSessionId` (`CanvasView:830`) é **só `CREW_ENGINE_ENABLED`** (via `getSquadSession`). O api-ai-squad tem `getSquadDeliverable(sessionId)` mas o reabrir no canvas **não está ligado**.
- **Consequência:** DR-1a "completo" (listar real + reabrir) exige **construir o reabrir no modo real** — feature nova, não só remoção. → precisa de decisão do usuário (fork abaixo).

### Fork DR-1 → **DR-1b escolhido** (2026-07-21)
Remoção honesta: `LibrarySessions` sempre renderiza `<AiSquadSessions/>` (lista real do backend); sem reabrir-no-canvas até o backend/UX suportar. Remover `MockDeliveriesGallery`+`MOCK_DELIVERIES`+`HubDelivery`+path `initialDelivery`.

**Cascata apurada:**
- `SquadSessionsActivity` (crew-engine) só é consumido por `LibrarySessions` → fica **órfão** → **deletado**. Isso **absorve a T3.1** (`rerun` some com o componente) e remove ali os usos de `DEFAULT_ENGINE_SQUAD`/`displaySquadName`.
- Sobra o subsistema de **execução crew** no CanvasView (`CREW_ENGINE_ENABLED` em :544/:553/:688) — legado, separado do mock. Tratado na Fase 3.

### Consequência forçada em T3.3 (a decidir na Fase 3)
Deletar `engine-squads.ts` (mandado pelo usuário) exige remover `DEFAULT_ENGINE_SQUAD`. Seu último consumidor de execução é o **start direto do crew-engine** (`startSquadSession` default, `handleSend` idle CREW :544), que **não tem slug de analyze**. Como DEFAULT é proibido, o start direto tem de ser **desligado** → isso aposenta o subsistema de execução crew (streaming legado). É uma remoção grande de código dev-lab legado; **confirmar antes de executar a Fase 3**.

## DR-2 — crew-engine vs api-ai-squad → **SÃO O MESMO MOTOR** (2026-07-21)
Decisão do usuário: **crew-engine e api-ai-squad são a mesma coisa.** O `squad-engine.ts` (cliente `:5810`, gate `CREW_ENGINE_ENABLED`) é o **cliente legado do protótipo** do MESMO motor que hoje é servido pelo api-ai-squad em `/squad/*` (via gateway). O cabeçalho do próprio arquivo confirma: *"Cliente do motor de squad (protótipo em prototypes/crew-engine)"*.

Consequências:
- **Não há dois backends** para conciliar. O **risco R-B** (incompatibilidade de slug crew-engine ↔ analyze) **é eliminado** — o slug real do motor é `innovation-crew` (de `analysis.selected.team`).
- **`DEFAULT_ENGINE_SQUAD = "innovation-crew-v3"`** é apenas um **default mock errado** do cliente legado → **eliminado incondicionalmente** (nenhum path pode usá-lo).
- **T0.2 resolvida** (sem investigação de compatibilidade).
- Os call sites que hoje passam pelo cliente legado com default mock (`rerun`, `handleSend` idle CREW, param default de `startSquadSession`) devem obter o slug do fluxo real (analyze) ou ser desligados — **nunca** um default.

## Restrições explícitas do usuário sobre T3.2 / T3.3 (2026-07-21)
- **T3.2 e T3.3 NÃO podem usar `DEFAULT_ENGINE_SQUAD`.** Eliminação incondicional.
- **T3.3 usa o NAME retornado pelo backend** — remove o rewrite hardcoded `displaySquadName`.

## T0.3 — Fonte do NAME de exibição → catálogo real do api-ai-squad
Sendo um motor só (DR-2), o `name` de exibição do squad vem do backend real:
- `analysis.selected.name` (triagem) e `TeamSummary.name` / `SquadPayload.squad.name` (catálogo `GET /squad/teams`).
- Onde a superfície hoje só tem o **slug** (ex.: `SquadSessionSummary.squad`, `meta.squad` dos readouts): resolver o `name` pelo catálogo real por slug; se indisponível, exibir o slug cru (fallback honesto) — **nunca** o rewrite hardcoded.
