# Tasks — /squad via apiFetch

Commits atômicos por tarefa. Gate: `pnpm vitest run <arquivos tocados>` + `pnpm tsc -b` sem novos erros.

## T1 — squad-catalog.ts via apiFetch [R1, R5]
- Trocar `getJson`/`fetch(CREW_ENGINE_URL...)` por `apiFetch<T>('/squad/catalog/...', { token })`.
- Assinatura: cada função ganha `token: string | null`.
- `getSuggestion`: `apiFetch` devolve `undefined` em 204 → `?? null`.
- `getSquadEditCapability`: idem, `body?.granted ?? false`.
- **Done when**: funções chamam apiFetch com path `/squad/...` e token; sem `CREW_ENGINE_URL`.

## T2 — use-squad-catalog.tsx thread token [R3]
- `const { accessToken } = useAuth();`
- Passar `accessToken` para `listExperts/listSquads/getSuggestion/getTriageScript`.
- `useEffect` depende de `[nonce, accessToken]`; guard `if (!accessToken) return;`.

## T3 — squad-engine.ts via apiFetch [R2, R5]
- Trocar todos os `fetch(CREW_ENGINE_URL...)` não-SSE por `apiFetch(..., { token })`.
- Assinatura: cada função exportada ganha `token: string | null` (mantém params atuais).
- `sessionAlive(sid, token)`.
- `isEngineBusy`: detectar `e instanceof ApiError && e.status === 429` (fallback string).
- **NÃO tocar** `streamSquadSession` (EventSource, fora de escopo).

## T4 — Call sites de engine thread token [R4]
- `CanvasView.tsx`: `useAuth().accessToken` → passar em createSquadSession/approveSquadGate/
  patchSquadMode/askSquadSession/renameSquadSession/getSquadSession.
- `TriageView.tsx`: idem em createSquadSession.
- `SquadSessionsActivity.tsx`: idem em listSquadSessions/renameSquadSession/deleteSquadSession/createSquadSession.

## T5 — Testes [R6]
- `squad-catalog.test.ts`: ajustar stub (apiFetch usa `res.text()` no erro; stub precisa expor `.text()`);
  passar token nas chamadas; asserções de URL seguem `.toContain('/catalog/...')`.
- `squad-engine.test.ts` / `squad-engine.create.test.ts`: passar token; validar 429→isEngineBusy.
- Rodar suíte tocada + `tsc`.

## T6 — STATE.md: registrar pendência SSE
- Anotar que `streamSquadSession` segue sem auth (EventSource) como follow-up.
