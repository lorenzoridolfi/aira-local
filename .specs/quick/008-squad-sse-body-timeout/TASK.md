# Quick Task 008: SSE do squad sem deadline de corpo no gateway

**Date:** 2026-07-28
**Status:** Done (endurecimento) — NÃO é a causa-raiz confirmada do chamado

## Description

O proxy `/squad` do gateway (`app.ts:217-226`) servia o SSE de sessão
(`/squad/sessions/{id}/stream`) com `bodyTimeout: 120_000`. O api-app já tinha
resolvido o mesmo problema para o seu SSE com um registro dedicado em
`bodyTimeout: 0` (commit `2d041d9a`, constante `APP_SSE`); o `/squad` nunca
recebeu o tratamento.

**O que foi medido, e não suposto:** o `bodyTimeout` do undici é INATIVIDADE
entre chunks, não duração total. Probe com undici 8.5.0 — servidor emitindo
keepalive a cada 500ms contra um `bodyTimeout` de 3s — completou os 8s sem
erro. Logo, com o `": keepalive"` de 1s que o motor emite
(`routes/sessions.py:536`), os 120s **não cortam** o stream em operação normal.

O risco que fecha é o outro: esse keepalive atravessa um `db_call` por volta (o
watchdog do stream relê o status no banco, `routes/sessions.py:519`). Pool
saturado ou failover do RDS pausam o keepalive; passando de 2min, o undici
derruba a conexão. O front trata isso no `onerror` como "Perdi a conexão com o
motor" (`squad-engine.ts:760`, `CanvasView.tsx:555`) — sem entregável, com a
sessão concluindo no servidor mesmo assim.

**Limite explícito:** o chamado que originou esta task (sessão `34c938f90953`,
"Perdi a conexão" após ~2min) NÃO foi diagnosticado — as credenciais da conta
AIRA-DEV estavam expiradas e os logs não foram lidos. Este é um endurecimento
defensável por si só, não um fechamento do chamado.

## Files Changed

- `apps/api-gateway/src/config/constants.ts` — adiciona `SQUAD_STREAM: 0` com a
  justificativa (por que 0 mesmo com o timeout sendo por inatividade, e por que
  o `headersTimeout` NÃO acompanha).
- `apps/api-gateway/src/app.ts` — o proxy `/squad` passa a usar
  `bodyTimeout: TIMEOUTS.SQUAD_STREAM`; `headersTimeout` segue em
  `TIMEOUTS.SQUAD`.
- `apps/api-gateway/src/__tests__/squad-sse-stream.spec.ts` — novo.

## Decisões

- **`headersTimeout` não zera** (diverge do precedente `APP_SSE`, que zerou os
  dois). Ele guarda o time-to-first-byte; o uvicorn só descarrega os headers
  junto do 1º chunk, que sai em <=1s (catch-up ou primeiro keepalive). Zerar
  deixaria um upstream morto pendurar o gateway para sempre.
- **Aplicado ao proxy `/squad` inteiro**, não a um registro dedicado como o do
  api-app: lá o path era estático (`/app/documents/events`), aqui o id é um
  segmento dinâmico no meio (`/squad/sessions/{id}/stream`), que não se expressa
  como `prefix` do `@fastify/http-proxy`. Custo aceito: uma resposta REST do
  `/squad` que trave no meio do corpo pendura a requisição — os corpos são JSON
  pequeno e o `headersTimeout` segue guardando o caso do upstream morto.

## Verification

- [x] `tsc --noEmit` limpo.
- [x] Suíte do gateway: 13 arquivos / 127 testes passando (3 novos).
- [x] Probe empírico da semântica do `bodyTimeout` do undici (inatividade).
- [ ] UAT: rodar uma sessão longa em dev e confirmar que conclui sem "Perdi a
      conexão" — **pendente de redeploy do gateway**.

## Commit

Pendente.
