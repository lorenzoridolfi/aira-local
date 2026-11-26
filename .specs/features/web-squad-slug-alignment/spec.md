# Spec — Front usa SOMENTE o team id do `/sessions/analyze` (zero mock)

**Feature:** `web-squad-slug-alignment` (team id do front vem só do analyze)
**Data:** 2026-07-21
**Branch:** `feat/api-ai-squad`
**Escopo (auto-sizing):** Medium → Large (depende do fork da §4). Requer decisão de gray area antes de executar.

> Esta spec **substitui** a versão anterior ("Alinhamento de slug"), cuja premissa estava incorreta: o bridge `engineSquadFor`/`DEFAULT_ENGINE_SQUAD` alimenta o **crew-engine** (protótipo), não o api-ai-squad do `/sessions/analyze`.

---

## 1. Princípio (requisito do usuário)

> O frontend **NÃO deve usar mock** e deve usar **SOMENTE o id do team que a requisição `POST /squad/sessions/analyze` retornar** (`analysis.selected.team`, ou a opção escolhida no caso ambíguo) — ou um slug **persistido que originou de um analyze**.

---

## 2. Contexto crítico: DOIS backends distintos

O termo "slug de squad" flui para dois destinos diferentes; confundi-los leva a corrigir o lugar errado.

| Backend | Endpoints | Módulo | Flag | Slug real | Campo |
|---|---|---|---|---|---|
| **api-ai-squad** (alvo do `/sessions/analyze`) | `/squad/*` via gateway | `lib/ai-squad-engine.ts` | `AI_SQUAD_ENABLED` | `innovation-crew` | `team` |
| **crew-engine** (protótipo) | `:5810/api/sessions` | `lib/squad-engine.ts` | `CREW_ENGINE_ENABLED` | (catálogo próprio) | `squad` |

`innovation-crew-v3` (o `DEFAULT_ENGINE_SQUAD`) só existe/faz sentido no **crew-engine**. O `/sessions/analyze` é do **api-ai-squad**.

---

## 3. Mapa das fontes de team id (apurado)

### 3.1 api-ai-squad (o backend do requisito)
| Call site | Origem do team | Classe |
|---|---|---|
| `planSquad` (`CanvasView.tsx:617`) execução | `handoff.team` ← `analysis.selected.team` (`AiSquadTriageView:204`) | ✅ REAL-analyze |
| `fetchTeam`→`getSquadTeam` (`AiSquadTriageView:181`) | `decidedTeam` (analyze) | ✅ REAL-analyze |
| `fetchTeam`→`getSquadTeam` (`use-squad-catalog:116`) | `listSquadTeams` (catálogo real) | ✅ REAL-catálogo |
| `fetchTeam`→`getSquadTeam` (`CanvasView:348`, `startSquad`) | `initialTriage.squadId` (mock) | ⚰️ CÓDIGO MORTO |
| `fetchTeam`→`getSquadTeam` (`CanvasView:778`, abrir entrega) | `MOCK_DELIVERIES[].squadId = "squad-innovation-v3"` | ❌ **MOCK VIVO → 404** |
| `selectSquad` (`ai-squad-engine:400`) | — | ⚰️ MORTO (sem caller) |

→ **A única violação viva contra o api-ai-squad é o fluxo "abrir entrega" da biblioteca** (MOCK_DELIVERIES). Todo o resto já é analyze/catálogo real ou morto.

### 3.2 crew-engine (protótipo, backend separado)
| Call site | Origem do team | Classe |
|---|---|---|
| `startSquadSession` default (`CanvasView:435`) + `handleSend:677` | `DEFAULT_ENGINE_SQUAD` | MOCK/default (vivo sob `CREW_ENGINE_ENABLED`) |
| `startSquadSession` (`CanvasView:738`) | `engineSquadFor(initialTriage.squadId)` | ⚰️ MORTO |
| `SquadSessionsActivity.rerun:332` | `DEFAULT_ENGINE_SQUAD` (ignora `s.squad` persistido) | MOCK/default (vivo sob `CREW_ENGINE_ENABLED`) |

### 3.3 Código morto que carrega o mock (removível)
- Branch `if (initialTriage)` (`CanvasView:736-742`) — **ninguém** navega com `state.triage`.
- `startSquad` (`CanvasView:343`) — único caller é o branch morto. Arrasta `MOCK_SESSION_NAMES` (`CanvasView:130`).
- `engineSquadFor` + `ENGINE_SQUAD_BY_HUB` (`engine-squads.ts`) — único uso runtime é o `:738` morto.
- `selectSquad` (`ai-squad-engine:400`).
- `MOCK_SQUADS` (`mocks:192`) — só comentário histórico + reexport.

### 3.4 Mock puramente visual (NÃO vai ao backend — permanece)
- `MOCK_EXPERTS` — paleta de avatar/tom (SQTR-08/19), injetada na projeção do catálogo real.
- `displaySquadName` (`engine-squads.ts`) — rename cosmético "Innovation squad"→"Inovação".

---

## 4. Decisões de design — GRAY AREAS (precisam do seu OK)

### DR-1 — Fluxo "abrir entrega" da biblioteca (MOCK_DELIVERIES) — a violação viva
Duas formas de eliminar o slug mock:
- **DR-1a (dados reais):** a aba Entregáveis lista as sessões/entregas **do backend** (`listSquadSessions` já existe) e usa o `team`/slug real de cada uma. Fim do `MOCK_DELIVERIES`. Maior (toca `LibrarySessions.tsx`).
- **DR-1b (mínimo):** manter a lista mock só como catálogo visual, mas ao abrir a entrega **não** chamar `getSquadTeam` com slug mock — repontar os `squadId` de `MOCK_DELIVERIES` para o slug real `innovation-crew`. Pequeno, mas ainda é dado semi-mock.

**Recomendo DR-1a** (fiel a "não usar mock"), aceitando que é a parte maior.

### DR-2 — crew-engine (protótipo) está no escopo?
O `/sessions/analyze` é do api-ai-squad; o crew-engine é outro backend. Mesmo assim ele injeta `innovation-crew-v3` sem passar por analyze.
- **DR-2a (incluir):** aposentar as injeções de default do crew-engine — `rerun` passa a usar `s.squad` (slug persistido); `handleSend`/`startSquadSession` recebem o slug decidido na triagem, ou o path crew-engine é desligado. 
- **DR-2b (fora de escopo):** tratar o crew-engine como protótipo separado; esta feature cobre só o api-ai-squad. Corrigir só o `rerun` (usar `s.squad`) como bônus barato, deixar o resto.

**Recomendo DR-2b + o fix barato do `rerun`** — o requisito é sobre `/sessions/analyze` (api-ai-squad).

---

## 5. Requisitos rastreáveis

- **FR-1** — Nenhuma chamada ao **api-ai-squad** pode enviar/consultar um slug de team originado de mock. Todo team id ao api-ai-squad vem de `analysis.selected.team`, da opção escolhida no analyze, ou do catálogo real (`listSquadTeams`).
- **FR-2** — Remover todo o **código morto** que carrega slug mock (§3.3): branch `initialTriage`, `startSquad`, `MOCK_SESSION_NAMES`, `engineSquadFor`/`ENGINE_SQUAD_BY_HUB`, `selectSquad`, `MOCK_SQUADS`.
- **FR-3** (DR-1) — O fluxo "abrir entrega" não usa mais `squad-innovation-v3`; usa dado real do backend (DR-1a) ou slug real (DR-1b).
- **FR-4** (DR-2a) — crew-engine ajustado: `rerun` usa `s.squad`; start direto do crew-engine desligado (rota vai à triagem real). **`DEFAULT_ENGINE_SQUAD` é eliminado por completo** (decisão do usuário 2026-07-21) — proibido em qualquer path.
- **FR-5** (decisão do usuário 2026-07-21) — O nome de exibição do squad vem do **NAME retornado pelo backend**, não do rewrite hardcoded `displaySquadName` (que é removido). Fonte do name definida em T0.3.
- **NFR-1** — `MOCK_EXPERTS` (paleta visual) permanece. `displaySquadName` NÃO permanece (ver FR-5).
- **NFR-2** — Sem regressão: suíte `aira-squad` 100% verde; `tsc` sem erro novo.

---

## 6. Critérios de aceite

- **AC-1** (FR-1/FR-3) — `grep` de runtime: nenhum `getSquadTeam`/`planSquad`/`fetchTeam` recebe `squad-innovation-v3` nem constante mock; abrir uma entrega não dispara 404 por slug mock.
- **AC-2** (FR-2) — `engineSquadFor`, `ENGINE_SQUAD_BY_HUB`, `startSquad`, `MOCK_SESSION_NAMES`, `selectSquad`, `MOCK_SQUADS` não existem mais em runtime (ou o arquivo `engine-squads.ts` some, se `DEFAULT_ENGINE_SQUAD`/`displaySquadName` migrarem/forem resolvidos conforme DR-2).
- **AC-3** (NFR-2) — 234+ testes `aira-squad` verdes; `tsc --noEmit` sem erro novo (único pré-existente: `AiSquadRunCanvas.test.tsx`).
- **AC-4** — Testes atualizados: `engine-squads.test.ts` removido/reescrito conforme a decisão; testes do fluxo de entrega cobrindo o dado real.

---

## 7. Tarefas (preliminares — dependem do fork da §4)

- **T1** — Remover código morto do mock (FR-2): branch `initialTriage` + `startSquad` + `MOCK_SESSION_NAMES` em `CanvasView.tsx`; `selectSquad` em `ai-squad-engine.ts`; `MOCK_SQUADS`. [P] em arquivos distintos.
- **T2** — Resolver `engine-squads.ts`: remover `engineSquadFor`/`ENGINE_SQUAD_BY_HUB`; destino de `DEFAULT_ENGINE_SQUAD`/`displaySquadName` conforme DR-2.
- **T3** (DR-1) — Fluxo "abrir entrega" sem slug mock (DR-1a: backend real / DR-1b: repontar).
- **T4** (DR-2) — crew-engine conforme decisão (mínimo: `rerun` usa `s.squad`).
- **T5** — Atualizar testes + gate (`vitest src/features/aira-squad` + `tsc`).

---

## 8. Riscos

- **R1** — DR-1a pode exigir um endpoint de entregáveis por sessão que talvez não exista pronto; confirmar antes (senão cai em DR-1b).
- **R2** — Remover `engine-squads.ts` inteiro quebra os consumidores crew-engine de `DEFAULT_ENGINE_SQUAD`/`displaySquadName`; se DR-2b, o arquivo permanece (só perde `engineSquadFor`/map).
- **R3** — Confirmado que `initialTriage`/`startSquad` são código morto (sub-agente varreu `apps/web/src`); ainda assim rodar a suíte completa como rede de segurança.
