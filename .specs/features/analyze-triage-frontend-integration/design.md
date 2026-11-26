# Design — Integração da triagem real e execução do squad (`api-ai-squad`)

**Feature:** analyze-triage-frontend-integration · **Escopo:** Large · **Data:** 2026-07-17
Base: análise direta do código (backend `apps/api-ai-squad`, front `apps/web`).

> Diagramas inline em mermaid. (Skill `mermaid-studio` não instalada — recomendo instalá-la para
> render SVG/validação; aviso único.)

---

## 1. Visão geral

Adiciona um **segundo caminho real** ao fluxo de squad do front, atrás da flag dev `AI_SQUAD_ENABLED`,
falando direto ao `api-ai-squad` (`:5803`). Convive com — não substitui — o caminho mock e o caminho
protótipo (`CREW_ENGINE_*`, `:5810`). Reaproveita as telas existentes (`CanvasView`, `TriageView`) com
ramos condicionais pela flag, e introduz um cliente HTTP/SSE novo porque o contrato do `api-ai-squad`
difere do protótipo (POST-SSE event-typed; sem re-attach; entregável mínimo).

```mermaid
flowchart LR
  A[CanvasView idle\nbotão enviar] -->|AI_SQUAD_ENABLED\nnavigate prompt| B[TriageView\nmodo real]
  B -->|analyzeSquad| S1[[POST /squad/sessions/analyze\nSSE meta/stage/result]]
  B -->|decisão: selected/options\nusuário confirma team| C[navigate /canvas\nstate.aiSquad = sessionId,team,challenge]
  C --> D[CanvasView\nmodo real run]
  D -->|planSquad| S2[[POST /squad/sessions/{id}/plan\nSSE update* → interrupt|complete]]
  D -->|gate: resumeSquad answer| S3[[POST /squad/sessions/{id}/resume\nSSE update* → interrupt|complete]]
  D -->|complete → getSquadDeliverable| S4[[GET /squad/sessions/{id}/deliverable\nJSON lista de artefatos]]
```

**Princípio-chave (do contrato):** `plan` inicia **e** streama, é o único stream da execução e **não é
re-attachável** (não há GET stream nem detail). Logo o handoff TriageView→CanvasView ocorre **antes** do
`plan`, e o `CanvasView` é o único dono do stream de execução. O `session_id` é cunhado no `analyze` e
carregado por path; `team`+`challenge` são re-enviados no `plan`.

---

## 2. Inventário de mudanças

| # | Arquivo | Tipo | O quê |
|---|---|---|---|
| 1 | `src/lib/env.ts` | edit | `AI_SQUAD_URL`, `AI_SQUAD_ENABLED` |
| 2 | `apps/web/.env.example` | edit | documentar `VITE_AI_SQUAD`, `VITE_AI_SQUAD_URL` |
| 3 | `src/features/aira-squad/lib/ai-squad-engine.ts` | **novo** | cliente POST-SSE + tipos + parser event-aware |
| 4 | `src/features/aira-squad/lib/ai-squad-engine.test.ts` | **novo** | testes de parse SSE + decisão |
| 5 | `src/features/aira-squad/TriageView.tsx` | edit | ramo real: analyze + decisão + handoff |
| 6 | `src/features/aira-squad/components/AiSquadGateConfirm.tsx` | **novo** | card de gate `{prompt,kind,choices,allow_rework}` |
| 7 | `src/features/aira-squad/CanvasView.tsx` | edit | ramo real: idle→triage; run via plan/resume/deliverable |
| 8 | `src/features/aira-squad/types.ts` | edit | tipo do handoff `AiSquadHandoff` (router state) |

Não tocam: `squad-engine.ts`, `use-triage-agent.ts`, `triage-agent.ts`, `SquadGateConfirm.tsx`,
mocks, `:5810`. Ramos protegidos por `AI_SQUAD_ENABLED` — flag off = comportamento atual intacto.

---

## 3. Cliente `ai-squad-engine.ts`

### 3.1 Parser SSE event-aware (necessário)
O parser de `personas-sse.ts` só lê `data:` e descarta `event:`. Aqui a semântica está **no `event:`**,
então o novo parser acumula por frame (separados por linha em branco) capturando `event` + `data`:

```ts
// async generator: yield { event: string, data: unknown } por frame SSE
async function* sseFrames(res: Response, signal?: AbortSignal): AsyncGenerator<{event: string; data: any}> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "", event = "message", data = "";
  // ... read loop: linhas "event:" setam event; "data:" acumulam data;
  // linha em branco = fim do frame → yield {event, data: JSON.parse(data)} e reseta.
}
```
Base URL: `AI_SQUAD_URL`. Sem `Authorization` (flag dev, serviço sem auth). `res.ok` falso ou body
não-legível → `throw`. Cada função abaixo faz `fetch(POST)` e itera `sseFrames`, chamando handlers.

### 3.2 API pública (assinaturas)
```ts
export interface AnalyzeSelected { team: string; name: string }
export interface AnalyzeOption { team: string; reason: string }
export type AnalyzeAnalysis =
  | { selected: AnalyzeSelected }
  | { prompt: string; options: AnalyzeOption[] };
export interface AnalyzeStage { id: string; description: string; status: "pending"|"active"|"done"|"error" }

export interface AnalyzeHandlers {
  onMeta?: (sessionId: string) => void;
  onStage?: (stage: AnalyzeStage) => void;
  onResult?: (r: { sessionId: string; steps: AnalyzeStage[]; analysis: AnalyzeAnalysis }) => void;
  onError?: (message: string) => void;
}
export function analyzeSquad(challenge: string, h: AnalyzeHandlers, signal?: AbortSignal): Promise<void>;

// execução
export interface SquadInterrupt { prompt: string; kind: "confirm"|"question"|string; choices: string[]|null; allow_rework?: boolean; reason?: string; spent?: number }
export interface SquadComplete { status: "complete"; total_cost: number|null }
export interface PlanHandlers {
  onMeta?: (sessionId: string) => void;
  onStage?: (s: AnalyzeStage) => void;
  onUpdate?: (node: string) => void;          // event: update {node}
  onInterrupt?: (gate: SquadInterrupt) => void;// terminal (pausa)
  onComplete?: (c: SquadComplete) => void;     // terminal (fim)
  onError?: (message: string) => void;
}
export function planSquad(sessionId: string, body: {team: string; challenge: string}, h: PlanHandlers, signal?: AbortSignal): Promise<void>;
export function resumeSquad(sessionId: string, answer: string, h: PlanHandlers, signal?: AbortSignal): Promise<void>;

// opcional (cosmético) — não é pré-requisito do plan
export function selectSquad(sessionId: string, team: string, h?: AnalyzeHandlers, signal?: AbortSignal): Promise<void>;

// entregável (JSON, não SSE)
export interface SquadDeliverable { session_id: string; steps: AnalyzeStage[] }
export function getSquadDeliverable(sessionId: string): Promise<SquadDeliverable>;
```
Cada `*Squad` resolve a Promise quando o stream fecha (após terminal ou erro). O `AbortController` do
chamador cancela o fetch (mesmo padrão dos serviços SSE atuais).

---

## 4. TriageView — modo real

Coexistência: o `useTriageAgent` mock continua para a flag off. Com `AI_SQUAD_ENABLED`, um **ramo real**
paralelo assume, via um hook local `useAiSquadTriage` (ou estado local no componente) que guarda:
`stages: AnalyzeStage[]`, `analysis: AnalyzeAnalysis | null`, `sessionId`, `phase: "running"|"decided"|"error"`.

- `useEffect` no `initialPrompt` (flag on): `setMessages([user])` → `analyzeSquad(prompt, handlers)`.
  - `onMeta` → guarda `sessionId`. `onStage` → atualiza a timeline "Análise do desafio" (mesma UI de passos).
  - `onResult` → guarda `analysis`, muda `phase="decided"`. `onError` → `phase="error"` (card de retry existente).
- Render da decisão (substitui o `SquadCard`/`suggestedSquad` mock no ramo real):
  - `selected`: texto "Squad sugerido: {name}" + botão **Acionar squad** → handoff.
  - `options`: `analysis.prompt` + lista de `{team, reason}` com seleção (radio/botões); habilita **Acionar** só com um escolhido. Exibição do nome do time: title-case do slug (o payload de options não traz `name`; `selected` traz). Registrado como limitação aceita (flag dev).
- Novo envio pela promptBar (`handleSend`, flag on) → re-dispara `analyzeSquad` (aborta o anterior).
- **Handoff** (acionar): `navigate("/canvas", { state: { aiSquad: { sessionId, team, challenge: prompt } }, replace: true })`.
  `challenge` = o prompt que gerou o analyze. `selectSquad` é dispensável; se quisermos a narração de
  confirmação, chamá-lo é opcional e não bloqueia o handoff.

```mermaid
sequenceDiagram
  participant U as Usuário
  participant TV as TriageView (real)
  participant API as api-ai-squad
  U->>TV: prompt (do CanvasView)
  TV->>API: POST /analyze {challenge}
  API-->>TV: meta{session_id}, stage*, result{analysis}
  alt selected
    TV-->>U: "Squad sugerido: name" + Acionar
  else options
    TV-->>U: prompt + options[] (escolher)
  end
  U->>TV: Acionar (team escolhido)
  TV->>TV: navigate /canvas state.aiSquad={sessionId,team,challenge}
```

---

## 5. CanvasView — modo real (execução)

Novo `useEffect` guardado por `AI_SQUAD_ENABLED && routerState.aiSquad` (análogo ao effect atual do
`initialSquadSessionId` do protótipo, mas chamando `plan`). Estado novo (ou reuso adaptado):
`aiPhases: string[]` (nós vindos de `update`), `aiGate: SquadInterrupt | null`, `aiDeliverable: SquadDeliverable | null`,
`aiError`, além de `stage` (`working`→`delivered`).

Fluxo:
1. `setStage("working")`, semeia chat (user challenge + msg do assistente).
2. Guard StrictMode: `startKeyRef = sessionId`; se repetido, retorna (evita 2× `plan`).
3. `planSquad(sessionId, {team, challenge}, handlers, signal)`:
   - `onStage` → passos cosméticos de "Preparação". `onUpdate(node)` → `aiPhases.push(node)` (passo visível no canvas).
   - `onInterrupt(gate)` → `setAiGate(gate)`; a Promise do plan resolve (stream fechou na pausa).
     O card `AiSquadGateConfirm` aparece; ao responder → `resumeSquad(sessionId, answer, handlers)` (mesmos handlers).
   - `onComplete` → `setAiGate(null)`, `setStage("delivered")`, `await getSquadDeliverable(sessionId)` → `setAiDeliverable`.
   - `onError` → destrava, `setAiError`, mensagem no chat (espelha `onError` atual).
4. Cleanup: `abort()` do controller ao desmontar/sair.

Render (ramo real): reusa a coluna canvas mostrando `aiPhases` (lista de nós) durante `working` e a
**lista de artefatos** do `aiDeliverable` em `delivered` (entregável mínimo — degradação explícita, sem
readout HTML). O gate aparece no chat via `gateSlot`, como o protótipo, mas com `AiSquadGateConfirm`.

### 5.1 `AiSquadGateConfirm` (novo)
Props: `gate: SquadInterrupt`, `pending: boolean`, `onAnswer: (answer: string) => void`.
- `kind === "confirm"` e sem `choices`: botões Aprovar/Ajustar (Aprovar envia `answer` padrão, ex. `"ok"`;
  se `allow_rework`, um textarea manda o ajuste como `answer`).
- `choices` presente: um botão por escolha (envia a escolha como `answer`).
- gate de orçamento (`reason`/`spent`, sem `prompt`): mostra `reason` + confirmar/abortar.
O contrato do `resume` é `{answer: string}` — qualquer interação vira uma string `answer`.

---

## 6. Precedência de flags (CanvasView.handleSend, idle)

Proposta (documentar no código):
```
if (stage === "idle") {
  if (AI_SQUAD_ENABLED) { navigate("/canvas/triage", { state: { prompt } }); return; }   // NOVO
  if (CREW_ENGINE_ENABLED) { void startSquadSession(prompt); return; }                     // protótipo
  navigate("/canvas/triage", { state: { prompt } }); return;                               // mock
}
```
`AI_SQUAD_ENABLED` tem precedência. Como as flags são dev-only e mutuamente exclusivas na prática
(quem liga uma não liga a outra), o risco de conflito é baixo; a precedência remove ambiguidade.

---

## 7. Mapeamento de dados / decisões de exibição

- **Slugs do catálogo** (`inovacao`/`dados`/`growth`) são do registry do `api-ai-squad` e vão **direto**
  ao `select-squad`/`plan` — sem tradução para `MOCK_SQUADS`. A UI real é dirigida pelo payload.
- **Nome amigável:** vem em `selected.name`; para `options` (só `team`+`reason`) usa title-case do slug.
- **Entregável:** `steps[]` de `deliverable` = artefatos `.md` (id=stem, status=done). Renderiza como
  lista simples ("Artefatos gerados"), sem download HTML/PDF do protótipo (fora de escopo).
- **Progresso:** `update{node}` é nível-nó (sem token). A UI mostra a sequência de nós, não streaming de texto.

---

## 8. Testes (ver TESTING.md do projeto: vitest no web)

- `ai-squad-engine.test.ts` (unit, mock de `fetch`/`Response` com `ReadableStream`):
  - parse de frames SSE multi-linha (`event:`+`data:`), incluindo frame partido entre chunks.
  - `analyzeSquad`: dispara `onMeta/onStage/onResult` na ordem; `result` com `selected` e com `options`.
  - `planSquad`: `onUpdate*` → `onInterrupt` (pausa) e caminho `onComplete`.
  - `error` frame → `onError`; `res.ok=false` → rejeita.
- TriageView/CanvasView: fumaça de render dos ramos reais se houver harness leve; senão, verificação
  manual (UAT) com o `:5803` no ar (a maior parte da lógica testável mora no cliente).
- Gate: `pnpm --filter web test` + `tsc`/`build` verdes.

---

## 9. Riscos e mitigações

| Risco | Mitigação |
|---|---|
| `plan` não re-attachável → perda ao sair da página | Dono único (CanvasView); cleanup aborta; sem promessa de retomar sessão órfã (documentado). |
| Entregável mínimo frustra expectativa de readout rico | Escopo explícito: lista de artefatos; readout rico fora de escopo. |
| StrictMode dispara `plan`/`analyze` 2× | `startKeyRef`/guard por sessionId, espelhando o padrão atual. |
| Gate de orçamento sem `prompt`/`choices` | `AiSquadGateConfirm` trata o formato `{reason,spent}`. |
| Serviço `:5803` fora do ar | Erros de rede tratados com mensagem clara em analyze e plan. |
| Divergência com o protótipo confunde manutenção | Cliente/estado separados e comentados; nada compartilhado com `squad-engine.ts`. |

---

## 10. Sequência completa (execução + gate)

```mermaid
sequenceDiagram
  participant CV as CanvasView (real)
  participant API as api-ai-squad
  CV->>API: POST /plan {team, challenge}
  API-->>CV: meta, stage*, update{node}*, interrupt{prompt,kind,choices}
  Note over CV: stream fecha na pausa → mostra AiSquadGateConfirm
  CV->>API: POST /resume {answer}
  API-->>CV: update{node}*, complete{total_cost}
  CV->>API: GET /deliverable
  API-->>CV: {steps:[artefatos]}
  Note over CV: stage=delivered → lista de artefatos
```
