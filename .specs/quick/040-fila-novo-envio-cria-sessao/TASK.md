# 040 — Novo envio pela home cria outra sessão, mesmo com uma igual na fila

**Feature-mãe:** `api-ai-squad-v4-fila-por-tenant` (MRs !627/!628).

## Problema

O cliente já tem uma sessão na fila. O usuário envia pela home **o mesmo desafio para o mesmo
squad**, e o sistema reabre a sessão que já estava esperando em vez de pôr outra na fila. A
criação é deduplicada por `squad::desafio` em três camadas:

1. `startKeyRef` no `CanvasView`, contra o StrictMode;
2. `sessionStorage` (`aira-squad:last-create`), por 10 min;
3. `client_key` no servidor, enquanto a run estiver ativa, o que inclui `QUEUED`.

As camadas existem para que um reload não duplique a sessão. Hoje elas não distinguem o reload
de um envio novo feito de propósito.

## Requisito

- **FILA-19:** WHEN o usuário faz um novo envio pela home (mesmo desafio e squad de uma sessão
  viva ou na fila) THEN o sistema SHALL criar uma sessão nova, que entra na fila do tenant.
- **FILA-20:** WHEN a mesma tela de triagem é recarregada (F5 / reload no meio do fluxo) THEN o
  sistema SHALL continuar reaproveitando a sessão já criada (dedupe preservado).

## Solução (só front)

- `HomeView`: cada envio gera um `submissionId` (`crypto.randomUUID()`) no state da navegação
  para `/canvas/triage`. O state sobrevive ao reload (`history.state`).
- `TriageView`: repassa o `submissionId` ao `createSquadSession`.
- `createSquadSession`: `opts.submissionId` entra na chave (`squad::desafio::submissionId`), que
  vale para o `sessionStorage` e para o `client_key`. Sem o id, a chave é a antiga: canvas e
  outros chamadores não mudam.
- Backend: nada muda. O `client_key` vira hash (`session_key_prefix`), sem limite de tamanho.

## Verificação

- `lib/squad-engine.create.test.ts`: dois envios com ids distintos → 2 POSTs com a 1ª ainda
  `queued`; o mesmo id → reaproveita; `client_key` carrega o id. Os testes antigos (sem id)
  seguem verdes.
- `tsc --noEmit`.
