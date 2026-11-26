# Spec — `GET /squad/sessions/{id}` no formato `useFetch` (fim da requisição duplicada)

**Escopo:** Medium (2 arquivos de produção + 1 de teste; sem backend, sem migration, sem deploy)
**Status:** Implemented — T1–T4 executadas em 2026-07-26. **Não commitado.** UAT manual pendente.
**Data:** 2026-07-26
**Branch:** `feat/crew-corpus-runtime-db`
**Fonte da verdade:** leitura direta do código (`apps/web/src`).
**Irmã:** [`squad-catalog-usefetch`](../squad-catalog-usefetch/spec.md) — mesmo defeito, mesmo remédio, outro consumidor.

---

## Contexto (fatos do código, não suposições)

O único chamador de `GET /squad/sessions/{id}` na tela é `CanvasView.tsx:768-921` — o efeito que
reidrata uma sessão aberta pelo histórico. Ele repete o anti-padrão do catálogo:

```tsx
useEffect(() => {
  if (!CREW_ENGINE_ENABLED || !initialSquadSessionId) return;
  let cancelled = false;
  /* …5 setStates de entrada… */
  void (async () => {
    const detail = await getSquadSession(initialSquadSessionId, accessToken);  // ← o GET
    if (cancelled) return;
    /* …~110 linhas: estado, abas, gate, e o streamSquadSession (SSE)… */
  })();
  return () => { cancelled = true; /* …teardown de 9 setStates… */ };
}, [initialSquadSessionId]);
```

A flag `cancelled` descarta a **resposta**, nunca o **pedido**. Sob `React.StrictMode`
(`src/main.tsx:10`) o efeito é invocado duas vezes → **2 × `GET /squad/sessions/{id}`**. É o sintoma
relatado. (O SSE não duplica por acidente: quando a 1ª resposta chega, `cancelled` já é `true` e ela
retorna antes de abrir o stream.)

Diferença importante em relação ao catálogo: **este efeito não é um fetch, é uma orquestração.** Além
de buscar, ele monta ~10 pedaços de estado, decide a aba, reapresenta o gate pausado e abre o SSE — e
o cleanup desmonta tudo isso. Um `useFetch` sozinho não expressa isso.

O `getSquadSession` (`squad-engine.ts:832-843`) já é, na prática, uma `mapperFn`: pega o payload e
aplica `cleanPhase` nos artefatos e `cleanText` no readout markdown. Encaixa direto no formato.

### Decisões tomadas com o usuário (2026-07-26)

- **D1 — `useFetch` + efeito de orquestração.** O `useFetch` vira dono da requisição (a URL é a chave
  de dedupe) e o pós-processamento do `getSquadSession` vira a `mapperFn`. Um segundo efeito reage ao
  `detail` e faz estado/SSE/gate. Descartada a alternativa de só compartilhar a promise em voo:
  resolveria a contagem, mas deixaria o padrão irreconhecível para quem ler depois.
- **D2 — Cobrir o caminho de reidratação.** Hoje ele **não tem teste nenhum**: os 311 linhas de
  `CanvasView.test.tsx` cobrem criação/triagem, gates e troca de modo, todos pelo `router state` com
  `prompt`/`triage` — nunca com `squadSessionId`. O refactor entra às cegas sem isso.

---

## A armadilha que define este trabalho

**Uma guarda ingênua quebra a tela.** O reflexo natural — copiar o `if (fetchedKeyRef.current === key)
return;` do `useFetch` para o topo deste efeito — produz isto sob StrictMode:

```
invoke 1: seta estado de entrada, dispara o GET
cleanup 1: cancelled = true, setItems([]), setStage("idle"), setSessionName("Nova sessão"), …
invoke 2: guarda bate na chave → return  ← estado NUNCA é remontado
resposta 1 chega: cancelled === true → return  ← detail NUNCA é aplicado
resultado: canvas em branco
```

Por isso a separação de D1 não é estética: o `useFetch` pode pular a **requisição** repetida porque
ela é idempotente e o resultado fica no state dele; o **efeito de entrada** precisa continuar rodando
nos dois invokes, porque o cleanup do primeiro desfaz o que ele fez. São ciclos de vida diferentes e
têm de morar em lugares diferentes.

---

## Requisitos

| ID | Requisito | Como se verifica |
|---|---|---|
| **SQSD-1** | Abrir uma sessão do histórico dispara `GET /squad/sessions/{id}` **uma vez**. | Teste sob `<StrictMode>` com `apiFetch` espionado: 1 chamada ao path. Hoje são 2. |
| **SQSD-2** | O canvas **renderiza o detail** — não fica em branco depois do teardown do StrictMode. | Teste: nome da sessão, fases e aba vêm do detail; `stage` não é `idle`. Este é o critério que pega a armadilha acima. |
| **SQSD-3** | Sessão `running`/`awaiting` abre **exatamente um** stream SSE. | Teste: `streamSquadSession` chamado 1×, com `detail.session_id`. |
| **SQSD-4** | Sessão `done`/`error` **não** abre stream; `error` cai em `squadError`. | Teste: `streamSquadSession` não chamado; `stage === "delivered"`. |
| **SQSD-5** | Falha no GET mostra o erro e não trava em "working". | Teste: `apiFetch` rejeita → `squadError` preenchido, `stage === "delivered"`. |
| **SQSD-6** | `status === "awaiting"` com `paused_gate` reapresenta o card do gate na timeline. | Teste: item `kind: "gate"` presente, aba `files`. |
| **SQSD-7** | Trocar de sessão (ou desmontar) fecha o stream anterior e zera o estado — comportamento de hoje preservado. | Teste: `close()` do handle chamado no unmount. |
| **SQSD-8** | Nenhuma regressão nos caminhos já cobertos (criação/triagem, gates, troca de modo). | `CanvasView.test.tsx` verde **sem edição dos casos existentes**. |

### Fora de escopo (explícito)

- **`sessionAlive` (`squad-engine.ts:579-586`)** — bate no mesmo path, mas é do fluxo de *criação*
  (dedupe de sessão por `(squad, desafio)` no `sessionStorage`) e roda **uma vez** por criação. Não é
  a duplicação relatada. Não se mexe.
- **Os outros 7 efeitos do `CanvasView`** (1209 linhas). Só o de reidratação entra.
- **`aira-squad-legacy`** — o `CanvasView` legado nem tem esse endpoint (`CanvasView.tsx:493`:
  "Não existe `GET /squad/sessions/{id}` — a lista é a fonte disponível").

---

## Design (inline — Medium não gera `design.md`)

**Em `squad-engine.ts`:** extrair o corpo do `getSquadSession` para um mapper exportado e um builder
de path. O `getSquadSession` continua existindo, escrito em termos do mapper (é usado por
`squad-engine.test.ts:94-117` e some do `CanvasView`) — sem lógica duplicada.

```ts
export const squadSessionPath = (id: string) => `/squad/sessions/${id}`;
export function mapSquadSessionDetail(detail: SquadSessionDetail): SquadSessionDetail { /* cleanPhase/cleanText */ }
```

**Em `CanvasView.tsx`:** o efeito de 150 linhas vira três peças com ciclos de vida distintos.

```tsx
const sessionDetail = useFetch<SquadSessionDetail, SquadSessionDetail>(
  CREW_ENGINE_ENABLED && initialSquadSessionId ? squadSessionPath(initialSquadSessionId) : null,
  mapSquadSessionDetail,
);
```

| peça | deps | responsabilidade |
|---|---|---|
| **A — entrada + teardown** | `[initialSquadSessionId]` | Os 5 `setState` de entrada e o cleanup de 9 `setState` + `close()` do stream. **Continua rodando nos dois invokes do StrictMode** — é o que reverte o cleanup do primeiro. Não busca nada. |
| **B — orquestração** | `[sessionDetail.data]` | `if (!data) return`. Estado do detail, aba, gate pausado, e o `streamSquadSession` quando `running`/`awaiting`. |
| **C — falha** | `[sessionDetail.error]` | `setSquadError` + `setStage("delivered")` (o antigo `catch`). |

Dois pontos que a implementação precisa acertar:

1. **Refetch por rotação de token abre um segundo SSE.** Hoje as deps são só
   `[initialSquadSessionId]`, então um refresh do `accessToken` **não** re-busca. O `useFetch` tem o
   token na chave (`use-fetch.ts:38`) — com ele, um refresh re-busca, a peça B re-roda e abriria
   **outro stream** por cima do vivo. A peça B tem de fechar o handle anterior
   (`squadHandleRef.current?.close()`) antes de abrir. Isso é comportamento novo introduzido pela
   troca de padrão, não um bug pré-existente.
2. **A peça B não pode rodar com `data` parcial.** `useFetch` entrega o objeto inteiro de uma vez
   (uma chamada, um `setData`), então não há estado intermediário — diferente do provider do
   catálogo, que agrega 4 leituras.

---

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| R1 | **Caminho sem teste algum.** O refactor mexe em ~150 linhas nunca exercitadas por teste. | D2: SQSD-1..7 são escritos **antes** de considerar a T concluída, e SQSD-2 existe especificamente para pegar a tela em branco. |
| R2 | **`renderHook`/`render` sem `<StrictMode>` não reproduz o bug.** Medido na spec irmã: `renderHook({wrapper})` invoca o efeito 1×, `render()` 2×. O harness atual do `CanvasView.test.tsx` (`renderCanvas`, linha 121) **não** usa StrictMode — se os casos novos usarem esse harness como está, SQSD-1 passa contra o código bugado. | O harness dos casos novos monta com `render()` **dentro de `<StrictMode>`**, e a T3 exige rodar a suíte nova contra o código ANTIGO e ver SQSD-1 falhar. |
| R3 | O mock de `./lib/squad-engine` no teste atual usa `importOriginal` (linha 30-42), então `getSquadSession` é o **original** e chama `apiFetch`. Ao mover para `useFetch`, a requisição continua saindo por `apiFetch` — mas de outro módulo. | Os casos novos espionam `@/lib/api` (`apiFetch`), que é o ponto por onde as duas versões passam. Vale para o antes e o depois — pré-requisito do passo de mutação. |
| R4 | `apps/web` não tem `strictNullChecks`: `sessionDetail.data` é `T \| null` e o `tsc` **não** vai apontar uso indevido. | A peça B começa com `if (!sessionDetail.data) return;`; SQSD-2/SQSD-5 cobrem o caminho nulo. |
| R5 | A suíte de `apps/web` tem falhas **flaky por timeout sob carga** (`aira-squad-legacy/LibraryView.test.tsx`, `tenants/CreateTenantModal.test.tsx`) — provado na spec irmã: duas rodadas idênticas do mesmo código diferem nesses IDs. | O gate compara **IDs**, nunca contagem, e trata divergência nesses dois arquivos como ruído conhecido (confirmando em isolamento). |

---

## Tarefas

| ID | O quê | Onde | Feito quando |
|---|---|---|---|
| **T1** | Extrair `squadSessionPath` + `mapSquadSessionDetail`; reescrever `getSquadSession` em termos do mapper. | `apps/web/src/features/aira-squad/lib/squad-engine.ts` | `squad-engine.test.ts` verde sem edição; `tsc` limpo. |
| **T2** | Trocar o efeito de reidratação pelas peças A/B/C com `useFetch`, incluindo o `close()` defensivo do design §1. | `apps/web/src/features/aira-squad/CanvasView.tsx` | SQSD-1..7; `tsc` limpo. |
| **T3** | Suíte do caminho de reidratação, montada sob `<StrictMode>` e espionando `@/lib/api`. | `apps/web/src/features/aira-squad/CanvasView.session.test.tsx` (novo — arquivo separado para não colidir com os mocks do harness atual) | SQSD-1..7 verdes; **SQSD-1 falha** contra o código antigo (`git stash push -- <arquivos>`). |
| **T4** | Gate: `pnpm exec vitest run` + `pnpm exec tsc --noEmit`. | `apps/web` | `tsc` 0 erros; conjunto de IDs de falha ⊆ baseline do `HEAD` (comparar por ID, R5). |

**Ordem:** T1 → T2 → T3 → T4, sequencial.

**Nota sobre o gate:** `pnpm lint` está quebrado em `apps/web` (eslint ausente) e não entra.

---

## Execução — o que aconteceu (2026-07-26)

O efeito único virou as três peças do design. O miolo (116 linhas) foi **dedentado
mecanicamente** em 4 espaços ao sair de `async () => { try { … } }` para o corpo do efeito — script
com sentinelas, não edição manual, para o diff ficar verificável com `git diff -w`.

**Passo de mutação (o que valida a suíte):** contra o código antigo, **SQSD-1, SQSD-3 e SQSD-5
falham**; contra o novo, 7/7 verdes.

- SQSD-1 e SQSD-3 falham com `expected 2 to be 1` — a duplicação do GET, e o SSE junto.
- SQSD-5 falha por outra razão, que revelou uma **melhora colateral**: o `catch` antigo fazia
  `setSquadError(String(e))` e mostrava `"Error: 500 no motor"` em tela; o `useFetch` usa
  `err.message`, então agora sai `"500 no motor"`. Mudança de texto visível ao usuário, para melhor.

**Dois erros meus que os gates pegaram** (registrados porque ambos passariam despercebidos):

1. O teste do SQSD-6 inventou um campo `title` no `paused_gate`. O `SquadGate` real
   (`squad-engine.ts:47-50`) só tem `kind` e `phase_id` — o texto do card sai do `kind`, no
   `GateChatCard`. Corrigido para asseverar `"Valide o problema e os critérios"`, o texto que a UI
   de fato renderiza.
2. `vi.hoisted(() => vi.fn(() => …))` sem assinatura faz `mock.calls[0][0]` virar tupla vazia para o
   `tsc` (`TS2493`). Só o `tsc` pegou — a suíte estava verde. Mock tipado explicitamente.

**Resultado do gate (T4):**

- Suíte nova: **7/7** verdes; **3 falham** contra o código antigo.
- `pnpm exec tsc --noEmit`: **0 erros**.
- `src/features/aira-squad/` inteiro: **223/223** verdes — `CanvasView.test.tsx` **sem edição**
  (SQSD-8) e `squad-engine.test.ts` idem (T1).
- Suíte completa (955 testes): o conjunto de IDs que falham é **idêntico** ao baseline do `HEAD` —
  nenhuma regressão, nada novo em verde. Comparação por ID (R5).

---

## Verificação manual (pendente, pós-T4)

Abrir uma sessão pelo histórico (biblioteca › Atividades) com o DevTools na aba Network filtrando
`sessions/`: hoje aparecem 2 linhas do `GET /squad/sessions/{id}`; depois, 1. Conferir que o canvas
carrega (nome da sessão, fases, readout) — o critério que a SQSD-2 protege.
