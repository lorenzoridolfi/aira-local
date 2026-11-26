# 041 — Card do histórico sinaliza a sessão pausada no gate HITL

**Feature-mãe:** `api-ai-squad-v4-fila-por-tenant` (MR !627). A pausa HITL segura a fila do
cliente (D-1), então o usuário precisa ver no histórico qual sessão está esperando por ele.

## Problema

No histórico (`SquadSessionsActivity`), a sessão com status `awaiting` (run `WAITING_HUMAN`) não
tinha linha de status. O card ficava igual ao de uma sessão concluída, e nada indicava que ela
segue em andamento esperando o usuário.

## Requisito

- **FILA-21:** WHEN a sessão está pausada à espera de resposta HITL (`awaiting`) THEN o card do
  histórico SHALL mostrar que ela está em andamento e aguarda a resposta do usuário.

## Solução

Uma linha de status nova no rodapé do card: ícone `MessageCircleQuestion`, cor `text-primary` (a
mesma de "Em andamento") e o texto **"Em andamento · aguardando sua resposta"**. Não tem spinner,
porque nada roda até a resposta, no mesmo critério do selo "Na fila".

Fora do escopo: cancelar pelo card uma sessão `awaiting`. O backend aceita, mas o card não
oferece hoje; fica para pedido próprio.

## Verificação

- `tsc --noEmit` limpo.
- Sem teste de tela, pela regra do projeto. Conferência visual no localhost: pausar uma sessão
  num gate e abrir o histórico.
