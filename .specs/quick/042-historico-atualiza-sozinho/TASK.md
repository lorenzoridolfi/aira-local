# 042 — Histórico de sessões atualiza sozinho a cada 10 s

**Página:** `/canvas/library/sessions` (`SquadSessionsActivity`). **Feature-mãe:**
`api-ai-squad-v4-fila-por-tenant` (MR !627). Com a fila, o status dos cards muda sem ação do
usuário: na fila → em andamento → aguardando resposta → concluída.

## Requisito

- **FILA-22:** WHILE o usuário está na página THEN o sistema SHALL executar o "Atualizar" a
  cada 10 s.

## Decisões

- **"Na página"** = componente montado **e** aba do navegador visível (Page Visibility). Aba
  oculta pausa o ciclo. Ao voltar, atualiza na hora e o relógio recomeça dali.
- **Silencioso**: sem o spinner do botão. Falha de leitura mantém a lista que está na tela; o
  "Atualizar" manual segue com o comportamento atual (spinner e erro).
- **Sem dobrar requisição**: não roda sem cliente/token, nem durante a observação de um
  cancelamento (que já relê a lista a cada 2 s). Um tique pendente faz o próximo ser pulado.

## Solução

- `lib/use-auto-refresh.ts`: hook `useAutoRefresh(tick, { intervalMs, enabled })`.
- `SquadSessionsActivity.tsx`: `refreshSilently` + `AUTO_REFRESH_MS = 10_000`.

## Verificação

- `lib/use-auto-refresh.test.ts` (7): intervalo, desligado, desmontar, aba oculta/volta,
  aberto oculto, sem sobreposição, tique mais recente sem rearmar.
- Regressão: `SquadSessionsActivity.load.test.tsx` + `.cancel.test.tsx` verdes (17 no total com
  o hook).
- `tsc --noEmit` limpo.
