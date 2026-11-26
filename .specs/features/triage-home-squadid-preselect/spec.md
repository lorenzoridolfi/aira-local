# Spec — Triagem real a partir da home: ligar a flag + preservar o time escolhido (`squadId`)

**Escopo:** Medium (1 componente + 1 mapa novo + config; design inline, sem tasks.md)
**Status:** Draft — aguardando aprovação para execução
**Data:** 2026-07-18
**Fonte da verdade:** leitura direta do código (`apps/web`, `apps/api-gateway`, `apps/api-ai-squad`).
**Predecessora:** `.specs/features/analyze-triage-frontend-integration/` (AISQ-01..13) — esta spec fecha a
UAT pendente daquela e corrige uma perda de dado descoberta agora.

---

## Contexto (fatos do código)

O pedido original era "a `/canvas/triage` deveria enviar o desafio para o backend via
`/squad/sessions/analyze` pela api-gateway". **Esse caminho já está inteiramente implementado
e cabeado corretamente** — a investigação não encontrou código faltando no fluxo principal:

| Elo | Arquivo | Estado |
|---|---|---|
| Home escreve o desafio no route state | `features/home/HomeView.tsx:309` — `navigate("/canvas/triage", { state: { prompt, attachments, squadId } })` | ✅ |
| Rota | `App.tsx:105` — `<Route path="canvas/triage" element={<TriageView />} />` | ✅ |
| Dispatcher mock vs real | `features/aira-squad/TriageView.tsx:62-64` — `AI_SQUAD_ENABLED ? <AiSquadTriageView/> : <MockTriageView/>` | ✅ |
| View real lê o prompt e dispara | `AiSquadTriageView.tsx:55-58, 129-133` — `runAnalyze(initialPrompt)` | ✅ |
| Cliente POST-SSE | `lib/ai-squad-engine.ts:231` `analyzeSquad` → `drive("/squad/sessions/analyze")`, `API_BASE` + `Bearer` | ✅ |
| Proxy | `api-gateway/src/app.ts:217-219` — `prefix:'/squad'`, `rewritePrefix:'/squad'` (preserva o prefixo) | ✅ |
| Catálogo de times no backend | `api-ai-squad/src/content/teams/` (7 times) via `CREW_CONTENT=src/content` | ✅ presente |

**A causa do sintoma:** `apps/web/.env` não define `VITE_AI_SQUAD`, e `.env.local` não existia.
Como `lib/env.ts:39` faz `AI_SQUAD_ENABLED = IS_DEV && VITE_AI_SQUAD === '1'`, a flag era `false` e o
dispatcher caía **sempre** no `MockTriageView`. As "mensagens" observadas eram etapas hardcoded de
`src/mocks/aira-squad-mock-data.ts` avançadas por `setTimeout(900ms)` (`use-triage-agent.ts:20`), com o
time saindo de ranking local (`lib/select-squad.ts`). **Zero rede.**

**Perda de dado descoberta na investigação:** a home deixa o usuário escolher um time pelo menu `/`
da PromptBar (`HomeView.tsx:43`, `SLASH_SQUADS` ← `MOCK_SQUADS`) e envia `squadId` no route state.
O `AiSquadTriageView` **nem declara o campo** no tipo do `routeState` (`AiSquadTriageView.tsx:55-57`) —
a escolha é descartada em silêncio no caminho real. O `MockTriageView` a respeita
(`TriageView.tsx:86-88`).

**Sobre `CREW_CONTENT`** (pergunta do usuário): é a raiz do content package, de onde sai o *catálogo
de times*. `application/dispatch.py:48` faz `load_team_catalog(root)` e `:49-51` monta
`build_triage_prompt(intake, catalog)` → `llm.invoke_triage(...)` → `resolve_choice(matches, catalog)`.
Sem catálogo a triagem não tem universo de escolha: o `selected`/`options` renderizado no front sai
literalmente dos diretórios de `teams/`.

---

## Objetivo

1. Ligar o caminho real em dev para que a triagem a partir da home chame de fato
   `POST {API_BASE}/squad/sessions/analyze` via gateway.
2. Fazer o time escolhido na home (`squadId`) sobreviver ao caminho real, **pré-selecionado** na tela
   de opções — sem tirar do backend a autoridade sobre a decisão.

---

## Decisões do usuário (discuss)

- **D1 — `squadId`: "Pré-selecionar na tela de opções".** O `analyze` roda **sempre** e normalmente;
  quando o resultado é ambíguo (`options`), a opção correspondente à escolha da home já vem marcada.
  A triagem real permanece a fonte da verdade — rejeitadas as alternativas "pular a triagem" e
  "só carregar no handoff".
- **D2 — `attachments`: "Fora de escopo agora".** Registrado como débito conhecido (ver Fora de Escopo).

---

## Requisitos Funcionais

### FR-1 — Ativação do caminho real
- **THS-01** — `apps/web/.env.local` define `VITE_AI_SQUAD=1`, ligando `AI_SQUAD_ENABLED` em dev.
  Arquivo é dev-local e **não** vai para o git (confirmar cobertura no `.gitignore`).
  *(já aplicado nesta sessão, com aprovação)*

### FR-2 — Mapeamento hub → catálogo
- **THS-02** — Novo mapa puro `aiSquadTeamFor(hubSquadId?: string): string | undefined`, traduzindo o id
  do hub (`MOCK_SQUADS`, hoje só `"squad-innovation-v3"`) para o **slug do catálogo do api-ai-squad**
  (`innovation-crew`). Diferente de `engineSquadFor` (`lib/engine-squads.ts`), que mapeia para o
  protótipo `:5810` (`innovation-crew-v3`) e **não serve** aqui — os catálogos são distintos.
  Id desconhecido/ausente → `undefined` (nunca um default chutado: um palpite errado pré-marcaria o
  time errado, que é pior do que não pré-marcar nada).

### FR-3 — Pré-seleção na triagem real
- **THS-03** — `AiSquadTriageView` passa a declarar e ler `squadId` no tipo do `routeState`.
- **THS-04** — Ao receber `result.analysis` com `options`, se `aiSquadTeamFor(squadId)` casar com algum
  `opt.team` da lista, esse time entra como `chosenTeam` inicial (cartão já marcado, botão "Acionar
  squad" já habilitado). Sem casamento, o comportamento é o atual (nenhum marcado, botão desabilitado).
- **THS-05** — Com `selected` (time único), nada muda: o backend decidiu e o `chosenTeam` já vem dele
  (`AiSquadTriageView.tsx:113`). A escolha da home **não** sobrepõe a decisão do backend.
- **THS-06** — Re-triagem pela PromptBar (`handleSend` → `runAnalyze`) mantém a pré-seleção da home
  aplicável ao novo resultado — `squadId` vem do route state, que não muda entre re-envios.

---

## Edge Cases
- `squadId` ausente (usuário não usou o menu `/`) → nenhuma pré-seleção; fluxo atual intacto.
- `squadId` presente mas o time **não** está nas `options` devolvidas → nenhuma pré-seleção
  (o backend não ofereceu esse time; não inventar a opção).
- `squadId` presente e resultado é `selected` → ignorado (THS-05).
- Flag off (`AI_SQUAD_ENABLED=false`) → `MockTriageView`, byte-a-byte como hoje.
- Sem sessão/`accessToken` → o gateway responde 401; o cliente já tenta refresh + 1 retry
  (`ai-squad-engine.ts:215-218`) e, falhando, cai no card de erro com retry.

## Fora de Escopo
- **Anexos (D2).** O backend não aceita: o body do analyze é `{ challenge: str }`
  (`api-ai-squad/src/adapters/http/schemas.py:43`) e nenhum endpoint do squad tem campo de arquivo.
  `attachments` continuará sendo descartado no caminho real. Suportar isso exige mudança de backend
  (schema + engine + provável upload/storage) — feature separada.
- Remover ou alterar o `MockTriageView` e o caminho protótipo `CREW_ENGINE_*` (`:5810`).
- Passar `squadId`/`attachments` adiante no handoff para o `CanvasView` (`AiSquadHandoff` segue
  `{ sessionId, team, challenge }`).
- Enriquecer o rótulo dos times: `teamLabel` (`AiSquadTriageView.tsx:42-48`) continua derivando o nome
  do slug; o catálogo não expõe nome amigável em `options`.

---

## Requirement Traceability

| ID | Requisito | Fase | Status |
|---|---|---|---|
| THS-01 | `.env.local` com `VITE_AI_SQUAD=1` | Execute | Implemented (UAT pendente) |
| THS-02 | mapa `aiSquadTeamFor` hub → catálogo | Execute | Verified (4 testes ✓) |
| THS-03 | `squadId` no tipo do routeState | Execute | Verified (typecheck ✓) |
| THS-04 | pré-seleção em `options` | Execute | Verified (3 testes ✓) |
| THS-05 | `selected` inalterado | Execute | Verified (1 teste ✓) |
| THS-06 | re-triagem preserva pré-seleção | Execute | Implemented (ref estável; UAT pendente) |

**Status values:** Pending → Implementing → Implemented → Verified

### Gate (2026-07-18)
- `tsc --noEmit` — **0 erros**.
- Testes novos: `ai-squad-teams.test.ts` **4/4**, `AiSquadTriageView.test.tsx` **5/5**.
- Suíte do web: **590 passed / 8 failed (106 arquivos)**. As 8 falhas são **pré-existentes e não
  relacionadas** — vivem em `admin/`, `forms/`, `quali-research/`, `research/`, `synthetic-users/`
  e `providers/`; o único arquivo de produção alterado aqui é `AiSquadTriageView.tsx`.
- **UAT (critérios 1–3) pendente:** exige o `api-ai-squad` em `:5803`, o gateway em `:3000` e login
  feito no front. Não executável por mim.

---

## Critérios de Aceite
1. Com o Vite reiniciado, enviar um desafio na home (`/`) leva à `/canvas/triage` e dispara **uma
   chamada de rede real** `POST {VITE_API_URL}/squad/sessions/analyze` com `Authorization: Bearer` —
   verificável na aba Network. As etapas exibidas vêm dos eventos `stage` do SSE, não do mock.
2. Escolhendo um time pelo menu `/` na home e caindo num resultado ambíguo (`options`), o time
   escolhido já aparece marcado e o "Acionar squad" já habilitado.
3. Sem escolha na home, ou com time fora das `options`, nada vem marcado (comportamento atual).
4. Com `VITE_AI_SQUAD` removida, a triagem volta ao mock idêntico ao de hoje.
5. `pnpm --filter web test` e o typecheck verdes; testes novos cobrindo `aiSquadTeamFor` (casamento,
   id desconhecido, ausente) e a pré-seleção em `options`.

---

## Plano de execução (inline — Medium, sem tasks.md)

1. **THS-02** — criar `lib/ai-squad-teams.ts` com `aiSquadTeamFor` + teste unitário.
2. **THS-03/04/06** — `AiSquadTriageView`: declarar `squadId`, aplicar a pré-seleção no `onResult`
   quando o payload for `options`.
3. **Testes** — unit do mapa; teste de componente/lógica da pré-seleção (casa / não casa / ausente).
4. **Gate** — `pnpm --filter web test` + typecheck.
5. **UAT (usuário)** — com `api-ai-squad` em `:5803`, gateway em `:3000` e login feito: rodar os
   critérios 1–3. Depende do ambiente do usuário; não executável por mim.
