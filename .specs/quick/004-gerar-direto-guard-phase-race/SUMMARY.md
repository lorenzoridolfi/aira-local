# 004 — Fix: geração de 2+ personas cai em "Gere personas primeiro" (seleção vazia)

## Sintoma
Ao gerar mais de uma persona, a requisição SSE `POST /personas/gerar-direto` termina
com `data: {"tipo":"concluido", ..., "personas":[...]}` (HTTP 200, backend OK), mas o
front exibe o toast **"Gere personas primeiro para acessar a seleção."** e a tela de
seleção fica vazia. Com 1 persona funciona.

## Causa-raiz
Corrida de commit entre estado do React e navegação do react-router.

Em `apps/web/src/features/review/ReviewAttributesView.tsx` (handler `handleGenerate`),
após o `concluido`:
1. `setReview({…, phase: "personas"})` — setState (batched).
2. `navigate("/personas/selection")` — react-router usa store externo
   (`useSyncExternalStore`), que força re-render **síncrono** da subárvore de rotas.

O re-render do `navigate` acontece antes do `setReview` commitar, então o guard
`RequirePhase phase="personas"` (`ReviewGuard.tsx`, montado em `App.tsx` sobre
`/personas/selection`) lê a phase antiga `"processing"`. Como
`getReachablePhases("processing")` só retorna `{"attributes"}`, o guard bloqueia,
dispara o toast e redireciona.

O bug só aparece com 2+ personas porque a geração longa (30–60s+) faz o chunk final
`concluido` chegar numa leitura de rede separada, expondo a corrida; com 1 persona o
timing a mascara. O estado do `ReviewProvider` é só em memória, sem persistência.

## Correção
Commitar a phase antes de navegar via `flushSync`:

```tsx
import { flushSync } from "react-dom";
// …
flushSync(() => {
  setReview({ ...basePayload, groups: groupsComId, name: briefing.name, phase: "personas" });
});
navigate("/personas/selection");
```

Arquivo: `apps/web/src/features/review/ReviewAttributesView.tsx`. Sem mudança no guard
nem no backend.

## Verificação
- `tsc --noEmit` (app web) sem erros.
- Manual (pendente com backend/VPN): gerar 2+ personas → deve navegar para
  `/personas/selection` com as personas carregadas, sem o toast de erro.

## Stack
React 19.2 · react-router 7.14 (`flushSync` disponível; 1º uso no projeto).
