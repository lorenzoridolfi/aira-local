# 044 — "Atualizando" por 1,5 s quando o contador zera

**Página:** `/canvas/library/sessions`. **Continua:** quick 042 (atualiza sozinho) e 043
(contador no botão).

## Requisito

- **FILA-24:** WHEN o contador zera THEN o botão SHALL ficar como na carga da página por
  1,5 s: texto "Atualizando", ícone girando e botão desativado. Depois SHALL voltar ao estado
  inicial, "Atualizar (10)".

## Decisões

- **1,5 s é o mínimo**: se a leitura demorar mais, o "Atualizando" segue até ela responder (com
  sucesso ou falha), para a contagem não recomeçar com a leitura em voo. Falha não trava o
  botão.
- **Contagem parada durante o "Atualizando"**: o ciclo completo vira 10 s de contagem + 1,5 s.
  Por isso duas leituras nunca se sobrepõem.
- **O mesmo "Atualizando" vale para a carga da página e o clique manual**, por consistência. A
  contagem só anda fora da carga (`enabled && !loading`), então recomeça em 10 quando a carga
  termina.
- A volta à aba visível também passa pelo "Atualizando".
- Três testes da 043 mudaram de expectativa (o ciclo agora inclui os 1,5 s): o do intervalo, o
  da volta à aba e o da contagem, que foi dividido.

## Solução

- `lib/use-auto-refresh.ts`: `refreshing` + `REFRESHING_MIN_MS = 1_500`.
- `SquadSessionsActivity.tsx` (`RefreshButton`): `busy = loading || refreshing`.

## Verificação

- `lib/use-auto-refresh.test.ts`: 13 testes (novos: 1,5 s e volta a 10, leitura lenta, falha).
- Regressão: `SquadSessionsActivity.load` + `.cancel` verdes, 23 no total.
- `tsc --noEmit` limpo.
